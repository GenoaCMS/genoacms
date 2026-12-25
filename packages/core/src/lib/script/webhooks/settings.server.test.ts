import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { clearDeclarations, declareWebhooks } from '#lib/script/testing/host.js'
import { SETTINGS_PATH, SETTINGS_TYPE, storeSettings, verifiedPayload } from '#lib/script/testing/webhooks.js'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).spyableProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const settingsServer = async (): Promise<Parsed> => await importModule('#lib/script/webhooks/settings.server.js')

const CONFLICT = /^conflict\/modified-since:/
const warningFor = (reason: string): string =>
  `[genoacms:webhooks] the stored webhook settings could not be read (${reason}). ` +
  'Delivery uses genoa.config and the defaults until they are saved on /configuration/webhooks.'

beforeEach(() => {
  memory.clear()
  clearDeclarations()
})

afterEach(() => { vi.restoreAllMocks() })

describe('the stored settings', () => {
  it('WEBHOOKS.SETTINGS-3: stored settings are a signed genoacms.webhookSettings.v1 document', async () => {
    const { writeStoredSettings, readStoredSettings } = await settingsServer()

    await writeStoredSettings({ attempts: 2, budgetSeconds: 30 }, '')

    const raw = memory.json(SETTINGS_PATH)
    expect(raw.type).toBe(SETTINGS_TYPE)
    expect(await verifiedPayload(raw, SETTINGS_TYPE)).toEqual({ attempts: 2, budgetSeconds: 30 })
    expect(await readStoredSettings())
      .toEqual({ state: 'stored', settings: { attempts: 2, budgetSeconds: 30 }, version: memory.versionOf(SETTINGS_PATH) })
  })

  it('WEBHOOKS.SETTINGS-3: damaged or unreachable settings fall back to the declared ones and the defaults, with a warning', async () => {
    const { readStoredSettings, deliverySettings } = await settingsServer()
    declareWebhooks({ budgetSeconds: 7 })
    const fallback = { attempts: 3, attemptTimeoutSeconds: 5, backoffMilliseconds: 1000, budgetSeconds: 7 }
    const cases = [
      { arrange: () => { memory.set(SETTINGS_PATH, 'not json') }, state: 'damaged', reason: /./ },
      { arrange: () => { storeSettings({ attempts: 2 }, 'genoacms.roles.v1') }, state: 'damaged', reason: /./ },
      { arrange: () => { storeSettings({ attempts: 2, foo: 1 }) }, state: 'damaged', reason: /^settings have unexpected fields: foo$/ },
      { arrange: () => { refuseStorage('getObject', SETTINGS_PATH, 'storage/unavailable') }, state: 'unreachable', reason: /storage\/unavailable/ }
    ]

    for (const { arrange, state, reason } of cases) {
      memory.clear()
      vi.restoreAllMocks()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      arrange()

      const stored = await readStoredSettings()
      const effective = await deliverySettings()

      expect(stored).toMatchObject({ state, reason: expect.stringMatching(reason) })
      expect(effective).toEqual(fallback)
      expect(warn).toHaveBeenCalledWith(warningFor(stored.reason))
    }
  })

  it('WEBHOOKS.SETTINGS-5: an empty version writes only where nothing is stored, and a lost race of either condition is a conflict', async () => {
    const { writeStoredSettings } = await settingsServer()

    await expect(writeStoredSettings({ attempts: 2 }, '')).resolves.toBeUndefined()
    await expect(writeStoredSettings({ attempts: 3 }, '')).rejects.toThrow(CONFLICT)
    await expect(writeStoredSettings({ attempts: 4 }, undefined)).rejects.toThrow(CONFLICT)
    expect(memory.json(SETTINGS_PATH).payload).toEqual({ attempts: 2 })

    const older = memory.versionOf(SETTINGS_PATH) as string
    await writeStoredSettings({ attempts: 5 }, older)
    await expect(writeStoredSettings({ attempts: 1 }, older)).rejects.toThrow(CONFLICT)
    expect(memory.json(SETTINGS_PATH).payload).toEqual({ attempts: 5 })
  })
})
