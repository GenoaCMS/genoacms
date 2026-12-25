import { test, describe, afterAll, vi } from 'vitest'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parse } from 'yaml'
import { exec } from 'node:child_process'
import { select } from '@clack/prompts'
import { init, initTemplateValues, renderTemplate, prepareConfig } from './init.js'

vi.mock('node:child_process', async (importOriginal) => ({ ...await importOriginal(), exec: vi.fn() }))
vi.mock('@clack/prompts', async (importOriginal) => ({
  ...await importOriginal(),
  select: vi.fn(async () => 'npm'),
  spinner: () => ({ start: vi.fn(), stop: vi.fn() }),
  intro: vi.fn(),
  outro: vi.fn(),
  log: { message: vi.fn(), info: vi.fn(), warn: vi.fn() }
}))

const TEMPLATE_NAMES = ['development.ts', 'production.ts', 'collections.ts', 'authorization.ts', 'security.ts', 'languages.ts']
const template = (name) => readFileSync(new URL(`./templates/${name}`, import.meta.url), 'utf-8')
const rendered = (name, suite) => renderTemplate(template(name), initTemplateValues(suite, 'array'))

const roots = []
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }) })

function emptyDirectory () {
  const root = mkdtempSync(join(tmpdir(), 'genoa-cli-init-'))
  roots.push(root)
  return root
}

const snapshot = (root) => Object.fromEntries([
  ...TEMPLATE_NAMES.map(name => [name, readFileSync(join(root, 'genoa.config', name), 'utf-8')]),
  ['.gitignore', readFileSync(join(root, '.gitignore'), 'utf-8')]
])

describe('the rendered templates', () => {
  for (const suite of ['gcp', 'aws', null]) {
    test(`CLI.COMMAND-13: leave no placeholder for the ${suite ?? 'no'} suite`, () => {
      for (const name of TEMPLATE_NAMES) assert.doesNotMatch(rendered(name, suite), /%[a-z]+%/, name)
    })
  }

  test('CLI.COMMAND-13: give GCP its secrets store and deployment target', () => {
    const production = rendered('production.ts', 'gcp')
    assert.match(production, /'@genoacms\/adapter-gcp\/secrets'/)
    assert.match(production, /'@genoacms\/adapter-gcp\/deployment'/)
  })

  test('CLI.COMMAND-13: the AWS suite scaffolds @genoacms/adapter-aws/secrets', () => {
    assert.equal(initTemplateValues('aws', 'array').secrets, '@genoacms/adapter-aws/secrets')
    const production = rendered('production.ts', 'aws')
    assert.match(production, /'@genoacms\/adapter-aws\/secrets'/)
    assert.match(production, /'@genoacms\/adapter-aws\/deployment'/)
    assert.doesNotMatch(production, /TODO: secrets adapter/)
  })

  test('CLI.COMMAND-13: leave storage and database to do without a suite', () => {
    const development = rendered('development.ts', null)
    assert.match(development, /'TODO: storage adapter'/)
    assert.match(development, /'TODO: database adapter'/)
  })

  test('CLI.COMMAND-13: renders every value of the suites\' table', () => {
    const SUITE_VALUES = [
      ['gcp', { storage: '@genoacms/adapter-gcp/storage', database: '@genoacms/adapter-gcp/database', secrets: '@genoacms/adapter-gcp/secrets', deployment: '@genoacms/adapter-gcp/deployment', target: 'gcp' }],
      ['aws', { storage: '@genoacms/adapter-aws/storage', database: '@genoacms/adapter-aws/database', secrets: '@genoacms/adapter-aws/secrets', deployment: '@genoacms/adapter-aws/deployment', target: 'aws' }],
      [null, { storage: 'TODO: storage adapter', database: 'TODO: database adapter', secrets: 'TODO: secrets adapter', deployment: 'TODO: deployment adapter', target: 'cloud' }]
    ]
    const AUTHENTICATION_VALUES = [['array', '@genoacms/authentication-adapter-array'], [null, 'TODO: authentication adapter']]
    for (const [suite, values] of SUITE_VALUES) {
      for (const [authentication, adapter] of AUTHENTICATION_VALUES) {
        const expected = { ...values, authentication: adapter }
        assert.deepEqual(initTemplateValues(suite, authentication), expected, `${suite} ${authentication}`)
        const production = renderTemplate(template('production.ts'), initTemplateValues(suite, authentication))
        for (const value of Object.values(expected)) assert.ok(production.includes(`'${value}'`), `${suite} ${authentication}: ${value}`)
      }
    }
  })
})

describe('prepareConfig', () => {
  test('CLI.COMMAND-12: writes the six files and ignores .genoacms/ once', async () => {
    const root = emptyDirectory()
    await prepareConfig(root, initTemplateValues('gcp', 'array'))
    assert.deepEqual(readdirSync(join(root, 'genoa.config')).sort(), [...TEMPLATE_NAMES].sort())
    assert.equal(readFileSync(join(root, '.gitignore'), 'utf-8').split('\n').filter(line => line === '.genoacms/').length, 1)
  })

  test('CLI.COMMAND-12: refuses to run twice, and changes nothing', async () => {
    const root = emptyDirectory()
    await prepareConfig(root, initTemplateValues('gcp', 'array'))
    const before = snapshot(root)
    await assert.rejects(prepareConfig(root, initTemplateValues('aws', 'array')), /^Error: cli\/config-exists/)
    assert.deepEqual(snapshot(root), before)
  })

  test('CLI.COMMAND-12: refuses with cli/config-exists before writing anything', async () => {
    const root = emptyDirectory()
    mkdirSync(join(root, 'genoa.config'))
    writeFileSync(join(root, 'genoa.config', 'security.ts'), '// mine\n')
    const existing = join(root, 'genoa.config', 'security.ts')
    await assert.rejects(prepareConfig(root, initTemplateValues('gcp', 'array')), { message: `cli/config-exists: ${existing}` })
    assert.deepEqual(readdirSync(join(root, 'genoa.config')), ['security.ts'])
    assert.equal(readFileSync(existing, 'utf-8'), '// mine\n')
    assert.equal(existsSync(join(root, '.gitignore')), false)

    const single = emptyDirectory()
    writeFileSync(join(single, 'genoa.config.ts'), 'export default {}\n')
    await assert.rejects(prepareConfig(single, initTemplateValues('gcp', 'array')), { message: `cli/config-exists: ${join(single, 'genoa.config.ts')}` })
    assert.deepEqual(readdirSync(single), ['genoa.config.ts'])
  })

  test('CLI.COMMAND-12: appends .genoacms/ to .gitignore once', async () => {
    const unterminated = emptyDirectory()
    writeFileSync(join(unterminated, '.gitignore'), 'node_modules')
    await prepareConfig(unterminated, initTemplateValues(null, null))
    assert.equal(readFileSync(join(unterminated, '.gitignore'), 'utf-8'), 'node_modules\n.genoacms/\n')

    const ignored = emptyDirectory()
    writeFileSync(join(ignored, '.gitignore'), '.genoacms/\nnode_modules\n')
    await prepareConfig(ignored, initTemplateValues(null, null))
    assert.equal(readFileSync(join(ignored, '.gitignore'), 'utf-8'), '.genoacms/\nnode_modules\n')
  })
})

describe('init', () => {
  test('CLI.COMMAND-12: init refuses an existing config before any prompt or install', async () => {
    exec.mockImplementation((command, options, callback) => (callback ?? options)(null, '', ''))
    for (const name of TEMPLATE_NAMES) {
      const root = emptyDirectory()
      mkdirSync(join(root, 'genoa.config'))
      const existing = join(root, 'genoa.config', name)
      writeFileSync(existing, '// mine\n')
      const working = process.cwd()
      process.chdir(root)
      try {
        await assert.rejects(init(), { message: `cli/config-exists: ${existing}` })
      } finally {
        process.chdir(working)
      }
      assert.equal(select.mock.calls.length, 0, name)
      assert.equal(exec.mock.calls.length, 0, name)
      assert.deepEqual(readdirSync(root), ['genoa.config'], name)
      assert.deepEqual(readdirSync(join(root, 'genoa.config')), [name], name)
    }
  })
})

const PNPM_ADD = /^pnpm add /
const INSTALL = /^(npm install|pnpm add|yarn add) /
const CORE_PACKAGES = ['@genoacms/core', '@genoacms/config', '@genoacms/contracts', '@genoacms/adapter-secrets-env', '@genoacms/adapter-node', '@genoacms/language-adapter-ts']
const WORKSPACE_FILE = 'pnpm-workspace.yaml'

function assertNoAncestorWorkspace (directory) {
  for (let current = dirname(directory); ; current = dirname(current)) {
    assert.equal(existsSync(join(current, WORKSPACE_FILE)), false, current)
    if (dirname(current) === current) return
  }
}

function execResult (stdout) {
  return Object.assign(new String(stdout), { stdout, stderr: '' })
}

function mockedExec (exec, { pnpmVersion, onInstall }) {
  const commands = []
  let firstInstallSeen = false
  exec.mockImplementation((command, ...rest) => {
    const callback = rest.at(-1)
    commands.push(command)
    if (INSTALL.test(command) && !firstInstallSeen) {
      firstInstallSeen = true
      onInstall?.()
    }
    if (command === 'pnpm --version') {
      if (pnpmVersion instanceof Error) return callback(pnpmVersion)
      return callback(null, execResult(pnpmVersion ?? ''), '')
    }
    callback(null, execResult(''), '')
  })
  return commands
}

async function runInitIn (directory, { manager, pnpmVersion, onInstall }) {
  vi.resetModules()
  const { exec: freshExec } = await import('node:child_process')
  const { select: freshSelect } = await import('@clack/prompts')
  const { init: freshInit } = await import('./init.js')
  freshSelect.mockImplementation(async ({ message }) => message.includes('package manager') ? manager : null)
  const commands = mockedExec(freshExec, { pnpmVersion, onInstall })
  const working = process.cwd()
  process.chdir(directory)
  try {
    await freshInit()
  } finally {
    process.chdir(working)
  }
  return commands
}

const installedPackages = (commands, pattern) => commands.filter(command => pattern.test(command)).map(command => command.replace(pattern, ''))
const readWorkspace = (directory) => parse(readFileSync(join(directory, WORKSPACE_FILE), 'utf-8'))

describe('init with each package manager', () => {
  test('CLI.COMMAND-12: runs manager-specific init and install commands for npm, pnpm, and yarn', async () => {
    const expectations = [
      ['npm', 'npm init -y', 'npm install '],
      ['pnpm', 'pnpm init', 'pnpm add '],
      ['yarn', 'yarn init -y', 'yarn add ']
    ]
    for (const [manager, initCommand, installPrefix] of expectations) {
      const root = emptyDirectory()
      assertNoAncestorWorkspace(root)
      const commands = await runInitIn(root, { manager }).then(all => all.filter(command => !command.endsWith('--version')))
      assert.deepEqual(commands, [initCommand, ...CORE_PACKAGES.map(name => `${installPrefix}${name}`)], manager)
    }
  })
})

describe('init and pnpm-workspace.yaml', () => {
  test('CLI.COMMAND-22: creates pnpm-workspace.yaml with refused esbuild and protobufjs on pnpm 11+', async () => {
    const root = emptyDirectory()
    assertNoAncestorWorkspace(root)
    let atFirstInstall
    await runInitIn(root, { manager: 'pnpm', pnpmVersion: '11.29.0', onInstall: () => { atFirstInstall = readWorkspace(root) } })
    assert.deepEqual(atFirstInstall, { allowBuilds: { esbuild: false, protobufjs: false } })
    assert.deepEqual(readWorkspace(root), { allowBuilds: { esbuild: false, protobufjs: false } })
  })

  test('CLI.COMMAND-22: updates nearest ancestor pnpm-workspace.yaml preserving comments and existing values', async () => {
    const parent = emptyDirectory()
    assertNoAncestorWorkspace(parent)
    const child = join(parent, 'child')
    mkdirSync(child)
    writeFileSync(join(parent, WORKSPACE_FILE), '# workspace comment\npackages:\n  - packages/*\n# build policy\nallowBuilds:\n  esbuild: true # mine\n')
    let atFirstInstall
    await runInitIn(child, { manager: 'pnpm', pnpmVersion: '12.30.0', onInstall: () => { atFirstInstall = readFileSync(join(parent, WORKSPACE_FILE), 'utf-8') } })
    for (const source of [atFirstInstall, readFileSync(join(parent, WORKSPACE_FILE), 'utf-8')]) {
      assert.match(source, /# workspace comment/)
      assert.match(source, /# build policy/)
      assert.match(source, /# mine/)
      assert.deepEqual(parse(source), { packages: ['packages/*'], allowBuilds: { esbuild: true, protobufjs: false } })
    }
    assert.equal(existsSync(join(child, WORKSPACE_FILE)), false)
  })

  test('CLI.COMMAND-22: does not rewrite pnpm-workspace.yaml when both entries already exist', async () => {
    const root = emptyDirectory()
    assertNoAncestorWorkspace(root)
    const path = join(root, WORKSPACE_FILE)
    const source = '# mine\nallowBuilds:\n  esbuild: true\n  protobufjs: false\n'
    writeFileSync(path, source)
    const past = new Date('2001-01-01T00:00:00Z')
    utimesSync(path, past, past)
    const before = statSync(path).mtimeMs
    await runInitIn(root, { manager: 'pnpm', pnpmVersion: '12.30.0' })
    assert.equal(readFileSync(path, 'utf-8'), source)
    assert.equal(statSync(path).mtimeMs, before)
  })

  test('CLI.COMMAND-22: writes no pnpm-workspace.yaml below pnpm 11 or when the version cannot be read', async () => {
    for (const pnpmVersion of ['9.15.0', '10.34.0', 'unknown', new Error('pnpm: command failed')]) {
      const root = emptyDirectory()
      assertNoAncestorWorkspace(root)
      const commands = await runInitIn(root, { manager: 'pnpm', pnpmVersion })
      assert.equal(existsSync(join(root, WORKSPACE_FILE)), false, String(pnpmVersion))
      assert.deepEqual(installedPackages(commands, PNPM_ADD), CORE_PACKAGES, String(pnpmVersion))
    }
  })

  test('CLI.COMMAND-22: leaves a pnpm-workspace.yaml it cannot extend as it is', async () => {
    const sources = ['packages: [a\nallowBuilds: {\n', '- esbuild\n- protobufjs\n', 'allowBuilds: [esbuild]\n']
    for (const source of sources) {
      const root = emptyDirectory()
      assertNoAncestorWorkspace(root)
      writeFileSync(join(root, WORKSPACE_FILE), source)
      const commands = await runInitIn(root, { manager: 'pnpm', pnpmVersion: '12.30.0' })
      assert.equal(readFileSync(join(root, WORKSPACE_FILE), 'utf-8'), source)
      assert.deepEqual(installedPackages(commands, PNPM_ADD), CORE_PACKAGES, source)
    }
  })
})
