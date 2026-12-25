import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { permissions, type Permission } from '#lib/script/authorization/permissions.js'
import { withRequestIdentity } from '#lib/script/authorization/context.js'
import { memory, memoryProviders, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { clearDeclarations, clearLoggingAdapter, declareWebhooks } from '#lib/script/testing/host.js'
import { startReceiver, closeReceivers } from '#lib/script/testing/receiver.js'
import {
  DELIVERIES_PATH, DELIVERY, SETTINGS_PATH, SETTINGS_TYPE, recordPath, deliveryRecord, storeRecord, storeSettings,
  storeWebhookPolicy, verifiedPayload, recordingEntries
} from '#lib/script/testing/webhooks.js'
import { importModule, principal, type Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).spyableProviders)
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const screen = async (): Promise<Parsed> => await importModule('#lib/script/webhooks/user.server.js')

const MANAGE: string = 'config:webhooks:manage'
const admin = withRequestIdentity(principal([MANAGE as Permission], 'u1'), { email: 'admin@example.com', address: '203.0.113.7' })
const CONFLICT = /^conflict\/modified-since:/

const read = async (): Promise<Parsed> => await (await screen()).readUserWebhookScreen(admin)
const save = async (submitted: Record<string, unknown>, version: string | undefined): Promise<Parsed> =>
  await (await screen()).saveUserWebhookSettings(admin, submitted, version)

const settingsVersion = (): string => memory.versionOf(SETTINGS_PATH) ?? ''
const setting = (value: Parsed, name: string): Parsed => value.settings.find((item: Parsed) => item.setting === name)

beforeEach(() => {
  memory.clear()
  memorySecrets.clear()
  clearDeclarations()
})

afterEach(async () => {
  vi.restoreAllMocks()
  clearLoggingAdapter()
  await closeReceivers()
})

describe('the webhooks screen', () => {
  it('WEBHOOKS.SETTINGS-4, ACCESS.CHECK-3: the screen and its actions need config:webhooks:manage', async () => {
    const { readUserWebhookScreen, saveUserWebhookSettings, resendUserDelivery, deleteUserDelivery } = await screen()
    const others = principal(permissions.filter(permission => permission !== MANAGE), 'u2')
    storeRecord(deliveryRecord(['https://hooks.test/h']))
    const storage = [
      vi.spyOn(memoryProviders, 'getObject'),
      vi.spyOn(memoryProviders, 'uploadObject'),
      vi.spyOn(memoryProviders, 'deleteObject'),
      vi.spyOn(memoryProviders, 'listDirectory')
    ]

    await expect(readUserWebhookScreen(others)).rejects.toBeInstanceOf(PermissionDeniedError)
    await expect(saveUserWebhookSettings(others, { attempts: 2 }, '')).rejects.toBeInstanceOf(PermissionDeniedError)
    await expect(resendUserDelivery(others, DELIVERY)).rejects.toBeInstanceOf(PermissionDeniedError)
    await expect(deleteUserDelivery(others, DELIVERY)).rejects.toBeInstanceOf(PermissionDeniedError)
    for (const call of storage) expect(call).not.toHaveBeenCalled()
  })

  it('WEBHOOKS.SETTINGS-4: a declared setting is marked declared with its declared value', async () => {
    declareWebhooks({ budgetSeconds: 7 })
    storeSettings({ budgetSeconds: 60 })

    const result = await read()

    expect(result.ok).toBe(true)
    expect(result.value.settings).toHaveLength(4)
    expect(setting(result.value, 'budgetSeconds')).toEqual({ setting: 'budgetSeconds', value: 7, min: 1, max: 120, declared: true })
    expect(setting(result.value, 'attempts')).toMatchObject({ declared: false })
    expect(setting(result.value, 'attemptTimeoutSeconds')).toMatchObject({ declared: false })
    expect(setting(result.value, 'backoffMilliseconds')).toMatchObject({ declared: false })
  })

  it('WEBHOOKS.SETTINGS-4: damaged stored settings give their reason, the declared values and the defaults, and their version', async () => {
    declareWebhooks({ budgetSeconds: 7 })
    storeSettings({ attempts: 2, foo: 1 })

    const result = await read()

    expect(result.ok).toBe(true)
    expect(result.value.damaged).toContain('foo')
    expect(result.value.version).toBe(settingsVersion())
    expect(result.value.settings.map(({ setting, value, declared }: Parsed) => [setting, value, declared]).sort()).toEqual([
      ['attemptTimeoutSeconds', 5, false],
      ['attempts', 3, false],
      ['backoffMilliseconds', 1000, false],
      ['budgetSeconds', 7, true]
    ])
  })

  it('WEBHOOKS.SETTINGS-4, WEBHOOKS.SETTINGS-6: unreachable settings or an unlistable deliveries directory answer not ok', async () => {
    const { readUserWebhookScreen } = await screen()

    refuseStorage('getObject', SETTINGS_PATH, 'storage/unavailable')
    const unreachable = await readUserWebhookScreen(admin)
    vi.restoreAllMocks()
    refuseStorage('listDirectory', DELIVERIES_PATH, 'storage/unlistable')
    const unlistable = await readUserWebhookScreen(admin)

    expect(unreachable).toEqual({ ok: false, reason: expect.stringContaining('storage/unavailable') })
    expect(unlistable).toEqual({ ok: false, reason: expect.stringContaining('storage/unlistable') })
  })
})

describe('saving the settings', () => {
  it('WEBHOOKS.SETTINGS-5: saving stores exactly the settings that are not declared', async () => {
    declareWebhooks({ attempts: 1 })

    const result = await save({ attempts: 4, budgetSeconds: 30 }, '')

    expect(result).toEqual({ ok: true })
    expect(await verifiedPayload(memory.json(SETTINGS_PATH), SETTINGS_TYPE)).toEqual({ budgetSeconds: 30 })
  })

  it('WEBHOOKS.SETTINGS-5: an out-of-bounds value or a stale version writes nothing', async () => {
    storeSettings({ attempts: 2 })
    const older = settingsVersion()
    storeSettings({ attempts: 3 })
    const before = memory.text(SETTINGS_PATH)

    const refused = await save({ budgetSeconds: 500 }, settingsVersion())
    const stale = await save({ budgetSeconds: 30 }, older)

    expect(refused).toEqual({ ok: false, reason: 'webhooks/invalid-setting: budgetSeconds must be an integer from 1 to 120' })
    expect(stale).toEqual({ ok: false, reason: expect.stringMatching(CONFLICT) })
    expect(memory.text(SETTINGS_PATH)).toBe(before)
  })

  it('WEBHOOKS.SETTINGS-5: saving replaces damaged settings, and a first save loses to one that landed first', async () => {
    memory.set(SETTINGS_PATH, 'not json')

    const replaced = await save({ attempts: 2 }, settingsVersion())

    expect(replaced).toEqual({ ok: true })
    expect(await verifiedPayload(memory.json(SETTINGS_PATH), SETTINGS_TYPE)).toEqual({ attempts: 2 })

    memory.clear()
    const first = await save({ attempts: 4 }, '')
    const second = await save({ attempts: 5 }, '')

    expect(first).toEqual({ ok: true })
    expect(second).toEqual({ ok: false, reason: expect.stringMatching(CONFLICT) })
    expect(memory.json(SETTINGS_PATH).payload).toEqual({ attempts: 4 })
  })
})

describe('the activity record', () => {
  const summaries = (entries: Parsed[]): Parsed[] => entries.map(({ action, target, outcome, error }) => ({ action, target, outcome, error }))

  it('ACTIVITY.RECORD-1, WEBHOOKS.DELIVERY-4: deleting a delivery is recorded', async () => {
    const { deleteUserDelivery } = await screen()
    storeRecord(deliveryRecord(['https://hooks.test/h']))
    const entries = recordingEntries()

    await deleteUserDelivery(admin, DELIVERY)

    expect(memory.has(recordPath(DELIVERY))).toBe(false)
    expect(summaries(await entries())).toEqual([{ action: 'webhooks.delete', target: { delivery: DELIVERY }, outcome: 'succeeded' }])
  })

  it('ACTIVITY.RECORD-1: saving the settings and resending are recorded, a refused save as failed', async () => {
    const { resendUserDelivery } = await screen()
    const receiver = await startReceiver({ status: 204 })
    storeWebhookPolicy([receiver.origin])
    storeRecord(deliveryRecord([receiver.url]))
    const entries = recordingEntries()

    await save({ attempts: 2 }, '')
    await save({ budgetSeconds: 500 }, settingsVersion())
    await resendUserDelivery(admin, DELIVERY)

    expect(summaries(await entries())).toEqual([
      { action: 'webhooks.settings.update', target: {}, outcome: 'succeeded' },
      { action: 'webhooks.settings.update', target: {}, outcome: 'failed', error: 'webhooks/invalid-setting' },
      { action: 'webhooks.resend', target: { delivery: DELIVERY }, outcome: 'succeeded' }
    ])
  })
})
