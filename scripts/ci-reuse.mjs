#!/usr/bin/env node
/**
 * Decides which tests a CI run reuses from an earlier run, and gathers the reused reports (WORKFLOW §11.1).
 *
 *   node scripts/ci-reuse.mjs plan       writes the run's plan to $GITHUB_OUTPUT
 *   node scripts/ci-reuse.mjs collect <basis> <reused dir>
 *                                        copies the reused reports into reports/, writes origins.json,
 *                                        and prints the --reused arguments of record.mjs
 *
 * docs/README.md, Testing and release, says what each basis reuses.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { execFileSync } from 'node:child_process'
import { reuseBasis } from '../docs/tools/reuse.mjs'

const ROOT = process.cwd()
const REPORTS = 'reports'
const NEVER_REUSED_LEVELS = new Set(['contract'])
const ORIGINS = 'origins.json'

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf-8' }).trim()
const gitOrNull = (...args) => { try { return git(...args) } catch { return null } }
const treeOrNull = (revision) => gitOrNull('rev-parse', '--verify', '--quiet', `${revision}^{tree}`)
const testedArtifactName = (tree) => `tested-${tree}`

function endToEndTargets () {
  return JSON.parse(execFileSync('node', ['scripts/test-level.mjs', 'e2e', '--list'], { cwd: ROOT, encoding: 'utf-8' }))
}

async function github (path) {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${path}`, {
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' }
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${path}`)
  return await response.json()
}

const isFromThisRepository = (artifact) => artifact.workflow_run.head_repository_id === artifact.workflow_run.repository_id

/** The newest unexpired tested artifact of `tree` written by a run of this repository, not of a fork, or `null`. */
async function testedArtifact (tree) {
  const { artifacts } = await github(`actions/artifacts?name=${testedArtifactName(tree)}&per_page=20`)
  const artifact = artifacts.find(a => !a.expired && isFromThisRepository(a))
  return artifact === undefined ? null : { id: String(artifact.id), run: String(artifact.workflow_run.id) }
}

async function sameTreeSource () {
  const artifact = await testedArtifact(git('rev-parse', 'HEAD^{tree}'))
  return artifact === null ? null : { ...artifact, basis: 'same-tree' }
}

async function versionChangeSource () {
  const parent = gitOrNull('rev-parse', '--verify', '--quiet', 'HEAD^1')
  if (parent === null) return null
  const tree = git('rev-parse', `${parent}^{tree}`)
  if (reuseBasis(ROOT, { commit: parent, tree }).basis !== 'version-change') return null
  const artifact = await testedArtifact(tree)
  return artifact === null ? null : { ...artifact, basis: 'version-change' }
}

function targetsToRun (basis, targets) {
  if (basis === 'same-tree') return []
  if (basis === 'version-change') return targets.filter(t => !t.versionIndependent)
  return targets
}

async function plan () {
  const source = await sameTreeSource() ?? await versionChangeSource()
  const basis = source?.basis ?? ''
  const outputs = {
    basis,
    source_artifact: source?.id ?? '',
    source_run: source?.run ?? '',
    tree: git('rev-parse', 'HEAD^{tree}'),
    run_suite: String(basis !== 'same-tree'),
    e2e_targets: JSON.stringify(targetsToRun(basis, endToEndTargets()))
  }
  appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(outputs).map(([key, value]) => `${key}=${value}\n`).join(''))
  console.log(source === null ? 'nothing to reuse: every level runs' : `reusing run ${source.run} (${basis})`)
}

function reportsUnder (dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true }).map(String).filter(file => file.endsWith('.xml')).map(file => posix.join(REPORTS, file.split('\\').join('/')))
}

const levelOf = (report) => report.split('/')[1]

function isReusedOn (basis, report, versionIndependentReports) {
  if (NEVER_REUSED_LEVELS.has(levelOf(report))) return false
  return basis === 'same-tree' || versionIndependentReports.has(report)
}

function copyReused (reusedDir, reports) {
  for (const report of reports) {
    mkdirSync(dirname(join(ROOT, report)), { recursive: true })
    copyFileSync(join(reusedDir, report), join(ROOT, report))
  }
}

function ownOrigin () {
  return { run: process.env.GITHUB_RUN_ID, commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}') }
}

/** `origin` at the commit of this history that has its tree, or unchanged when neither HEAD nor its first parent has (WORKFLOW §11.1). */
function atLastingCommit (origin) {
  const holder = ['HEAD^1', 'HEAD'].find(revision => treeOrNull(revision) === origin.tree)
  return holder === undefined ? origin : { ...origin, commit: git('rev-parse', holder) }
}

function readOrigins (reusedDir) {
  const origins = JSON.parse(readFileSync(join(reusedDir, ORIGINS), 'utf-8'))
  return Object.fromEntries(Object.entries(origins).map(([report, origin]) => [report, atLastingCommit(origin)]))
}

function collect (basis, reusedDir) {
  const versionIndependentReports = new Set(endToEndTargets().filter(t => t.versionIndependent).map(t => t.report))
  const reusedOrigins = basis === '' ? {} : readOrigins(reusedDir)
  const reused = Object.keys(reusedOrigins).filter(report => isReusedOn(basis, report, versionIndependentReports))
  copyReused(reusedDir, reused)
  const own = reportsUnder(join(ROOT, REPORTS)).filter(report => !reused.includes(report) && !NEVER_REUSED_LEVELS.has(levelOf(report)))
  const origins = Object.fromEntries([...reused.map(report => [report, reusedOrigins[report]]), ...own.map(report => [report, ownOrigin()])])
  writeFileSync(join(ROOT, ORIGINS), `${JSON.stringify(origins, null, 2)}\n`)
  for (const report of reused) {
    const { run, commit, tree } = reusedOrigins[report]
    console.log(`--reused\n${report}=${run}:${commit}:${tree}`)
  }
}

const [command, ...args] = process.argv.slice(2)
if (command === 'plan' && args.length === 0) await plan()
else if (command === 'collect' && args.length === 2) collect(args[0], args[1])
else {
  console.error('usage: ci-reuse.mjs plan | collect <basis> <reused dir>')
  process.exit(2)
}
