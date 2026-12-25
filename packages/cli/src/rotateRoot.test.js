import { test, describe, vi, beforeEach } from 'vitest'
import assert from 'node:assert/strict'
import { confirm, outro, log } from '@clack/prompts'
import { loadConfig } from '@genoacms/config/load'
import { runCoreScript } from './vite.js'
import rotateRoot from './rotateRoot.js'

const CANCEL = Symbol('clack:cancel')

vi.mock('@clack/prompts', async (importOriginal) => ({
  ...await importOriginal(),
  confirm: vi.fn(),
  isCancel: (value) => value === CANCEL,
  log: { warn: vi.fn(), info: vi.fn(), message: vi.fn() },
  outro: vi.fn()
}))
vi.mock('@genoacms/config/load', async (importOriginal) => ({ ...await importOriginal(), loadConfig: vi.fn() }))
vi.mock('./vite.js', () => ({ spawnVite: vi.fn(), runCoreScript: vi.fn() }))

const ctx = { root: '/project', file: '/project/genoa.config/production.ts', coreDir: '/core', mode: 'production' }

const PASSKEYS_LINE = '  - end every passkey, setup link and session signed in with a passkey'

const configWith = (authentication) => ({ config: { authentication } })

beforeEach(() => {
  vi.clearAllMocks()
  loadConfig.mockResolvedValue(configWith({ providers: {} }))
})

describe('rotateRoot', () => {
  test('CLI.COMMAND-9: changes nothing when declined or cancelled', async () => {
    for (const answer of [false, CANCEL]) {
      vi.clearAllMocks()
      confirm.mockResolvedValue(answer)
      await rotateRoot(ctx)
      assert.equal(confirm.mock.calls[0][0].initialValue, false)
      assert.deepEqual(outro.mock.calls, [['Cancelled. Nothing was changed.']])
      assert.equal(runCoreScript.mock.calls.length, 0)
    }
  })

  test('CLI.COMMAND-9: runs core\'s script with the confirmation set when confirmed', async () => {
    confirm.mockResolvedValue(true)
    await rotateRoot(ctx)
    assert.deepEqual(runCoreScript.mock.calls, [['/core', 'scripts/rotate-root.ts', {
      GENOA_PROJECT: '/project',
      GENOA_MODE: 'production',
      GENOA_CONFIG: '/project/genoa.config/production.ts',
      GENOACMS_CONFIRM_ROOT_ROTATION: '1'
    }]])
  })

  test('CLI.COMMAND-9: the warning names the passkeys when the config has them or cannot be loaded', async () => {
    const cases = [
      { name: 'with passkeys', load: async () => configWith({ providers: {}, passkeys: { origin: 'https://cms.example.com' } }), named: true },
      { name: 'cannot be loaded', load: async () => { throw new Error('config/not-found: no config file') }, named: true },
      { name: 'without passkeys', load: async () => configWith({ providers: {} }), named: false }
    ]
    for (const { name, load, named } of cases) {
      log.message.mockClear()
      loadConfig.mockImplementation(load)
      let warned
      confirm.mockImplementation(async () => {
        warned = log.message.mock.calls.flatMap(([message]) => message.split('\n'))
        return false
      })

      await rotateRoot(ctx)

      assert.equal(warned.includes(PASSKEYS_LINE), named, name)
    }
  })
})
