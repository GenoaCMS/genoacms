#!/usr/bin/env node
/**
 * Runs the tests of one level and writes a JUnit report per package to reports/<level>/.
 *
 *   node scripts/test-level.mjs unit|integration|conformance|contract|e2e
 *   node scripts/test-level.mjs e2e --list              prints the end-to-end test files as JSON targets
 *   node scripts/test-level.mjs e2e --target <dir>:<file>  runs one of them
 *
 * docs/README.md, "Test levels", says which tests belong to which level.
 */
import { readdirSync, readFileSync, existsSync, mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const REAL_SERVICE_TESTS = 'test/**'
const END_TO_END_TESTS = 'e2e/**'
const GCP_ARCHIVE_TESTS = 'src/deployment/archive.test.ts'
const AWS_STAGE_TESTS = 'src/deployment/stage.test.ts'
const CLI_MAIN_TESTS = 'src/main.test.js'
const SDK_LIQUID_TESTS = 'src/execute/liquid.test.ts'
const SDK_WASM_TESTS = 'src/wasm/run.test.ts'
const TS_WASM_TESTS = 'src/wasm/**'
const INTEGRATION_TESTS = {
  '@genoacms/adapter-gcp': [GCP_ARCHIVE_TESTS],
  '@genoacms/adapter-aws': [AWS_STAGE_TESTS],
  '@genoacms/cli': [CLI_MAIN_TESTS],
  '@genoacms/sdk': [SDK_LIQUID_TESTS, SDK_WASM_TESTS],
  '@genoacms/language-adapter-ts': [TS_WASM_TESTS]
}
const EXCLUDED_FROM_UNIT = new Set(['@genoacms/conformance'])
const SVELTEKIT_PACKAGES = { '@genoacms/core': 'genoa.config/test.ts' }
// docs/README.md, Testing and release
const VERSION_INDEPENDENT_E2E = new Set(['@genoacms/core'])

const runsVitest = (manifest) => /\bvitest\b/.test(manifest.scripts?.['test:unit'] ?? manifest.scripts?.test ?? '')

function workspacePackages () {
  return readdirSync('packages')
    .map(dir => join('packages', dir))
    .filter(dir => existsSync(join(dir, 'package.json')))
    .map(dir => ({ dir, manifest: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) }))
}

function unitRuns () {
  return workspacePackages()
    .filter(({ manifest }) => runsVitest(manifest) && !EXCLUDED_FROM_UNIT.has(manifest.name))
    .map(({ dir, manifest }) => ({
      dir,
      sveltekitConfig: SVELTEKIT_PACKAGES[manifest.name],
      args: ['--exclude', REAL_SERVICE_TESTS, '--exclude', END_TO_END_TESTS, ...(INTEGRATION_TESTS[manifest.name] ?? []).flatMap(tests => ['--exclude', tests])]
    }))
}

const isEndToEndTest = (name) => /\.test\.[jt]s$/.test(name)

function endToEndTargets () {
  return workspacePackages()
    .filter(({ dir, manifest }) => runsVitest(manifest) && existsSync(join(dir, 'e2e')))
    .flatMap(({ dir, manifest }) => readdirSync(join(dir, 'e2e')).filter(isEndToEndTest).sort().map(name => ({
      target: `${dir}:e2e/${name}`,
      dir,
      file: `e2e/${name}`,
      versionIndependent: VERSION_INDEPENDENT_E2E.has(manifest.name),
      sveltekitConfig: SVELTEKIT_PACKAGES[manifest.name]
    })))
}

const endToEndRun = ({ dir, file, sveltekitConfig }) => ({ dir, file, sveltekitConfig, args: ['--mode', 'e2e', file] })

function packageRuns (targets) {
  const packages = new Map(targets.map(({ dir, sveltekitConfig }) => [dir, { dir, sveltekitConfig, args: ['--mode', 'e2e', 'e2e'] }]))
  return [...packages.values()]
}

function endToEndRuns (target) {
  const targets = endToEndTargets()
  if (target === undefined) return packageRuns(targets)
  const chosen = targets.filter(t => t.target === target)
  if (chosen.length === 0) throw new Error(`no end-to-end target ${target}; --list prints them`)
  return chosen.map(endToEndRun)
}

const RUNS = {
  unit: unitRuns,
  integration: () => [
    { dir: 'packages/adapter-gcp', args: [GCP_ARCHIVE_TESTS] },
    { dir: 'packages/adapter-aws', args: [AWS_STAGE_TESTS] },
    { dir: 'packages/cli', args: [CLI_MAIN_TESTS] },
    { dir: 'packages/sdk', args: [SDK_LIQUID_TESTS, SDK_WASM_TESTS] },
    { dir: 'packages/language-adapter-ts', args: ['src/wasm/'] }
  ],
  conformance: () => [
    { dir: 'packages/conformance', args: [] },
    { dir: 'packages/adapter-postgres', args: ['test/conformance.test.js'] },
    { dir: 'packages/authentication-adapter-array', args: ['test/conformance.test.js'] },
    { dir: 'packages/adapter-minio', args: ['test/conformance.test.js'] }
  ],
  contract: () => [
    { dir: 'packages/adapter-gcp', args: ['test/conformance.test.ts', 'test/contract'] },
    { dir: 'packages/adapter-aws', args: ['test/conformance.test.ts', 'test/contract'] }
  ],
  e2e: () => endToEndRuns()
}

const reportName = (dir, file) => [dir, ...(file === undefined ? [] : [basename(file).replace(/\.test\.[jt]s$/, '')])].join('/').replaceAll('/', '-')

function reportPath (level, { dir, file }) {
  const directory = resolve('reports', level)
  mkdirSync(directory, { recursive: true })
  return join(directory, `${reportName(dir, file)}.xml`)
}

function syncSvelteKit (dir, config) {
  const environment = { ...process.env, GENOA_MODE: 'development', GENOA_CONFIG: resolve(dir, config) }
  return spawnSync('pnpm', ['exec', 'svelte-kit', 'sync'], { cwd: dir, stdio: 'inherit', env: environment }).status === 0
}

function runVitest (level, run) {
  const { dir, args, sveltekitConfig } = run
  if (sveltekitConfig !== undefined && !syncSvelteKit(dir, sveltekitConfig)) return false
  const reporterArgs = ['--reporter=default', '--reporter=junit', `--outputFile.junit=${reportPath(level, run)}`, '--passWithNoTests']
  const result = spawnSync('pnpm', ['exec', 'vitest', 'run', ...args, ...reporterArgs], { cwd: dir, stdio: 'inherit' })
  return result.status === 0
}

const USAGE = `usage: test-level.mjs ${Object.keys(RUNS).join('|')} | e2e --list | e2e --target <dir>:<file>`

function parseArguments ([level, option, value, ...rest]) {
  if (!(level in RUNS) || rest.length > 0) return null
  if (option === undefined) return { level }
  if (level !== 'e2e') return null
  if (option === '--list' && value === undefined) return { level, list: true }
  if (option === '--target' && value !== undefined) return { level, target: value }
  return null
}

function listTargets () {
  const listed = endToEndTargets().map(({ target, dir, file, versionIndependent }) => ({ target, report: `reports/e2e/${reportName(dir, file)}.xml`, versionIndependent }))
  console.log(JSON.stringify(listed))
}

function main () {
  const options = parseArguments(process.argv.slice(2))
  if (options === null) {
    console.error(USAGE)
    process.exit(2)
  }
  if (options.list) return listTargets()
  const runs = options.level === 'e2e' ? endToEndRuns(options.target) : RUNS[options.level]()
  const failed = runs.filter(run => !runVitest(options.level, run)).map(run => run.dir)
  if (failed.length > 0) console.error(`${options.level}: failed in ${failed.join(', ')}`)
  process.exit(failed.length > 0 ? 1 : 0)
}

main()
