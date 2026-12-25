import { test, describe, vi, beforeEach, afterAll } from 'vitest'
import assert from 'node:assert/strict'
import { text, confirm } from '@clack/prompts'
import { loadConfig } from '@genoacms/config/load'
import { runCoreScript } from './vite.js'

const CANCEL = Symbol('clack:cancel')
const SUBJECT_QUESTION = 'Whose setup link? (the subject, without passkey:)'
const emailQuestion = (subject) => `Which email should GenoaCMS show for ${subject}?`
const CANCELLED = 'Cancelled. Nothing was changed.'
const LINK = 'https://cms.example.com/passkey#pJ3x-Zk9q_TnB7cVfR2mLwYd8sHgKeUa4iNo6PtQ1Qw'

const printed = vi.hoisted(() => ({ out: [], error: [] }))
const core = vi.hoisted(() => ({ describePerson: vi.fn(), createSetupLink: vi.fn(), resetPasskeys: vi.fn() }))

vi.mock('@clack/prompts', async (importOriginal) => {
  const show = (mark) => vi.fn((message) => { printed.out.push(`${mark} ${message}`) })
  return {
    ...await importOriginal(),
    text: vi.fn(),
    confirm: vi.fn(),
    isCancel: (value) => value === CANCEL,
    intro: show('┌'),
    note: show('│'),
    outro: show('└'),
    log: { warn: show('▲'), info: show('●'), message: show('│'), success: show('◆'), step: show('◇'), error: show('■') },
    spinner: () => ({ start: show('◒'), stop: show('◇'), message: show('◒') })
  }
})
vi.mock('@genoacms/config/load', async (importOriginal) => ({ ...await importOriginal(), loadConfig: vi.fn() }))
vi.mock('./vite.js', () => ({ spawnVite: vi.fn(), runCoreScript: vi.fn() }))
vi.mock('./project.js', () => ({
  resolveProject: () => ({ root: '/project', file: '/project/genoa.config/production.ts', coreDir: '/core' })
}))

const restorers = []
afterAll(() => { for (const restore of restorers) restore() })

function overrideProperty (target, key, value) {
  const original = Object.getOwnPropertyDescriptor(target, key)
  Object.defineProperty(target, key, { value, configurable: true, writable: true })
  restorers.push(() => original === undefined ? delete target[key] : Object.defineProperty(target, key, original))
}

function inTerminal (answer) {
  overrideProperty(process.stdin, 'isTTY', answer)
  overrideProperty(process.stdout, 'isTTY', answer)
}

function recordOutput () {
  const record = (stream) => (...parts) => { stream.push(parts.join(' ')) }
  for (const channel of ['log', 'info']) vi.spyOn(console, channel).mockImplementation(record(printed.out))
  for (const channel of ['error', 'warn']) vi.spyOn(console, channel).mockImplementation(record(printed.error))
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    printed.out.push(String(chunk).replace(/\n$/, ''))
    return true
  })
}

const outputLines = () => printed.out.flatMap(entry => entry.split('\n'))

async function watchedCommand () {
  const { findCommand } = await import('./commands.js')
  const command = findCommand('passkey-link')
  assert.ok(command, 'passkey-link is a command')
  const load = command.load
  const finished = new Promise(resolve => {
    command.load = async () => {
      const run = await load()
      return async (context) => {
        try {
          await run(context)
        } finally {
          resolve()
        }
      }
    }
  })
  return { commandUsage: (await import('./help.js')).commandUsage, finished }
}

async function genoaPasskeyLink (...args) {
  vi.resetModules()
  const { commandUsage, finished } = await watchedCommand()
  overrideProperty(process, 'argv', [process.execPath, 'genoa', 'passkey-link', ...args])
  await import('./index.js')
  await finished
  await new Promise(resolve => setImmediate(resolve))
  return { usage: commandUsage('passkey-link') }
}

const configWith = (authentication) => ({ config: { authentication } })

const configured = () => configWith({ providers: {}, passkeys: { origin: 'https://cms.example.com' } })

const person = (subject, email, declared) => ({ subject, email, declared })

function answering (answers) {
  text.mockImplementation(async ({ message }) => {
    assert.ok(Object.hasOwn(answers, message), `unexpected prompt: ${message}`)
    return answers[message]
  })
}

const createdWith = () => core.createSetupLink.mock.calls

beforeEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  printed.out.length = 0
  printed.error.length = 0
  recordOutput()
  overrideProperty(process, 'exit', vi.fn())
  inTerminal(true)
  text.mockReset()
  confirm.mockReset()
  loadConfig.mockResolvedValue(configured())
  runCoreScript.mockImplementation(async (coreDir, script, env, use) => { await use?.(core) })
  core.describePerson.mockResolvedValue(person('ada', 'ada@example.com', false))
  core.createSetupLink.mockResolvedValue(LINK)
})

describe('passkey-link', () => {
  test('CLI.COMMAND-23: prints the link as the last line, and the only one outside a terminal', async () => {
    core.describePerson.mockResolvedValue(person('filip', '', true))
    answering({ [emailQuestion('filip')]: 'filip@example.com' })

    await genoaPasskeyLink('filip')

    assert.equal(outputLines().at(-1), LINK)
    assert.equal(process.exit.mock.calls.length, 0)
    assert.deepEqual(runCoreScript.mock.calls[0].slice(0, 3), ['/core', 'scripts/passkeys.ts', {
      GENOA_PROJECT: '/project',
      GENOA_MODE: 'development',
      GENOA_CONFIG: '/project/genoa.config/production.ts'
    }])

    printed.out.length = 0
    inTerminal(false)

    await genoaPasskeyLink('filip')

    assert.deepEqual(outputLines(), [LINK])
    assert.equal(process.exit.mock.calls.length, 0)
  })

  test('CLI.COMMAND-23: asks for the subject only in a terminal', async () => {
    answering({ [SUBJECT_QUESTION]: 'ada' })

    await genoaPasskeyLink()

    assert.equal(text.mock.calls[0][0].message, SUBJECT_QUESTION)
    assert.equal(createdWith()[0][0], 'ada')
    assert.equal(outputLines().at(-1), LINK)

    vi.mocked(text).mockClear()
    loadConfig.mockClear()
    inTerminal(false)

    const { usage } = await genoaPasskeyLink()

    assert.equal(printed.error.join('\n'), `cli/missing-subject\n${usage}`)
    assert.deepEqual(process.exit.mock.calls, [[1]])
    assert.equal(text.mock.calls.length, 0)
    assert.equal(loadConfig.mock.calls.length, 0)
    assert.equal(createdWith().length, 1)
  })

  test('CLI.COMMAND-23: asks for the email of a declared person, offering the stored one', async () => {
    const cases = [
      { found: person('filip', 'filip@example.com', true), offered: 'filip@example.com', answer: 'new@example.com' },
      { found: person('linus', '', true), offered: '', answer: 'linus@example.com' }
    ]
    for (const { found, offered, answer } of cases) {
      vi.mocked(text).mockClear()
      core.createSetupLink.mockClear()
      core.describePerson.mockResolvedValue(found)
      answering({ [emailQuestion(found.subject)]: answer })

      await genoaPasskeyLink(found.subject)

      assert.equal(text.mock.calls.length, 1)
      assert.equal(text.mock.calls[0][0].initialValue ?? '', offered)
      assert.deepEqual(createdWith(), [[found.subject, answer]])
    }

    vi.mocked(text).mockClear()
    core.createSetupLink.mockClear()
    core.describePerson.mockResolvedValue(person('ada', 'ada@example.com', false))

    await genoaPasskeyLink('ada')

    assert.equal(text.mock.calls.length, 0)
    assert.equal(createdWith()[0][0], 'ada')
    assert.equal(createdWith()[0][1], undefined)
  })

  test('CLI.COMMAND-23: outside a terminal the email stays as it is', async () => {
    inTerminal(false)
    core.describePerson.mockResolvedValue(person('filip', 'filip@example.com', true))

    await genoaPasskeyLink('filip')

    assert.equal(text.mock.calls.length, 0)
    assert.equal(createdWith().length, 1)
    assert.equal(createdWith()[0][0], 'filip')
    assert.equal(createdWith()[0][1], undefined)
  })

  test('CLI.COMMAND-23: a cancelled question changes nothing', async () => {
    core.describePerson.mockResolvedValue(person('filip', 'filip@example.com', true))
    const cases = [
      { args: [], question: SUBJECT_QUESTION },
      { args: ['filip'], question: emailQuestion('filip') }
    ]
    for (const { args, question } of cases) {
      printed.out.length = 0
      answering({ [question]: CANCEL })

      await genoaPasskeyLink(...args)

      assert.ok(outputLines().some(line => line.includes(CANCELLED)), question)
      assert.equal(createdWith().length, 0)
      assert.equal(process.exit.mock.calls.length, 0)
    }
  })

  test('CLI.COMMAND-23: without passkeys in the config it fails before it asks', async () => {
    loadConfig.mockResolvedValue(configWith({ providers: {} }))

    await genoaPasskeyLink('filip')

    assert.match(printed.error.join('\n'), /passkeys\/not-configured/)
    assert.deepEqual(process.exit.mock.calls, [[1]])
    assert.equal(text.mock.calls.length, 0)
    assert.equal(runCoreScript.mock.calls.length, 0)
  })
})
