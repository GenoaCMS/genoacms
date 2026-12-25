import { test, describe, vi, beforeEach } from 'vitest'
import assert from 'node:assert/strict'
import { confirm } from '@clack/prompts'
import { loadConfig } from '@genoacms/config/load'
import { runCoreScript } from './vite.js'

const CANCEL = Symbol('clack:cancel')
const CANCELLED = 'Cancelled. Nothing was changed.'
const WARNING = [
  'Resetting the passkeys will end:',
  '  - every passkey',
  '  - every open setup link',
  '  - every session signed in with a passkey'
]
const DONE = 'The passkeys are reset. Make new setup links with genoa passkey-link.'

const printed = vi.hoisted(() => [])
const core = vi.hoisted(() => ({ describePerson: vi.fn(), createSetupLink: vi.fn(), resetPasskeys: vi.fn() }))

vi.mock('@clack/prompts', async (importOriginal) => {
  const show = () => vi.fn((message) => { printed.push(String(message)) })
  return {
    ...await importOriginal(),
    confirm: vi.fn(),
    isCancel: (value) => value === CANCEL,
    intro: show(),
    note: show(),
    outro: show(),
    log: { warn: show(), info: show(), message: show(), success: show(), step: show() },
    spinner: () => ({ start: show(), stop: show(), message: show() })
  }
})
vi.mock('@genoacms/config/load', async (importOriginal) => ({ ...await importOriginal(), loadConfig: vi.fn() }))
vi.mock('./vite.js', () => ({ spawnVite: vi.fn(), runCoreScript: vi.fn() }))

const ctx = { root: '/project', file: '/project/genoa.config/production.ts', coreDir: '/core', mode: 'development' }

const configWith = (authentication) => ({ config: { authentication } })

async function passkeyReset () {
  const { findCommand } = await import('./commands.js')
  const command = findCommand('passkey-reset')
  assert.ok(command, 'passkey-reset is a command')
  const run = await command.load()
  await run(ctx)
}

const shown = () => printed.join('\n')

beforeEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  printed.length = 0
  for (const channel of ['log', 'info', 'warn']) vi.spyOn(console, channel).mockImplementation((...parts) => { printed.push(parts.join(' ')) })
  loadConfig.mockResolvedValue(configWith({ providers: {}, passkeys: { origin: 'https://cms.example.com' } }))
  runCoreScript.mockImplementation(async (coreDir, script, env, use) => { await use?.(core) })
})

describe('passkey-reset', () => {
  test('CLI.COMMAND-24: warns, asks with No as the default, and resets when confirmed', async () => {
    let warned
    confirm.mockImplementation(async () => {
      warned = shown()
      return true
    })

    await passkeyReset()

    for (const line of WARNING) assert.ok(warned.includes(line), line)
    assert.equal(confirm.mock.calls.length, 1)
    assert.equal(confirm.mock.calls[0][0].message, 'Reset the passkeys?')
    assert.equal(confirm.mock.calls[0][0].initialValue, false)
    assert.deepEqual(runCoreScript.mock.calls[0].slice(0, 3), ['/core', 'scripts/passkeys.ts', {
      GENOA_PROJECT: '/project',
      GENOA_MODE: 'development',
      GENOA_CONFIG: '/project/genoa.config/production.ts'
    }])
    assert.equal(core.resetPasskeys.mock.calls.length, 1)
    assert.ok(shown().includes(DONE))
  })

  test('CLI.COMMAND-24: changes nothing when declined or cancelled', async () => {
    for (const answer of [false, CANCEL]) {
      printed.length = 0
      runCoreScript.mockClear()
      confirm.mockResolvedValue(answer)

      await passkeyReset()

      assert.ok(shown().includes(CANCELLED))
      assert.ok(!shown().includes(DONE))
      assert.equal(runCoreScript.mock.calls.length, 0)
    }
    assert.equal(core.resetPasskeys.mock.calls.length, 0)
  })

  test('CLI.COMMAND-24: without passkeys in the config it fails before it asks', async () => {
    loadConfig.mockResolvedValue(configWith({ providers: {} }))

    await assert.rejects(passkeyReset(), /passkeys\/not-configured/)

    assert.equal(confirm.mock.calls.length, 0)
    assert.equal(runCoreScript.mock.calls.length, 0)
  })
})
