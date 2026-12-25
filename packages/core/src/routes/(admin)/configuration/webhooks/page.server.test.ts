import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { isHttpError } from '@sveltejs/kit'
import type { Permission } from '#lib/script/authorization/permissions.js'
import { memory, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { clearDeclarations } from '#lib/script/testing/host.js'
import { startReceiver, closeReceivers } from '#lib/script/testing/receiver.js'
import {
  DELIVERIES_PATH, DELIVERY, OTHER_DELIVERY, SETTINGS_PATH, recordPath, deliveryRecord, storeRecord, storeSettings,
  storeWebhookPolicy
} from '#lib/script/testing/webhooks.js'
import { importModule, principal, runAction, type ActionOutcome, type Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).spyableProviders)
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const route = async (): Promise<Parsed> => await importModule('/src/routes/(admin)/configuration/webhooks/+page.server')

const MANAGE: string = 'config:webhooks:manage'
const admin = principal([MANAGE as Permission], 'u1')
const UNREADABLE = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

const act = async (action: string, fields: Record<string, string>): Promise<ActionOutcome> =>
  await runAction((await route()).actions, action, fields, { auth: admin, path: '/configuration/webhooks' })

const load = async (): Promise<Parsed> => {
  const { load } = await route()
  return await load({ locals: { auth: admin }, params: {}, url: new URL('http://localhost/configuration/webhooks'), depends: () => {} })
}

const refusedLoad = async (): Promise<Parsed> => await load().then(
  () => { throw new Error('load answered') },
  (error: unknown) => error
)

const shownValue = (data: Parsed, name: string): unknown => data.settings.find((item: Parsed) => item.setting === name)?.value

beforeEach(() => {
  memory.clear()
  memorySecrets.clear()
  clearDeclarations()
})

afterEach(async () => {
  vi.restoreAllMocks()
  await closeReceivers()
})

describe('the webhooks screen actions', () => {
  it('WEBHOOKS.SETTINGS-6, WEBHOOKS.DELIVERY-4: delete answers deleted, and refuses a missing or malformed id', async () => {
    storeRecord(deliveryRecord(['https://hooks.test/h']))

    expect(await act('delete', {})).toEqual({ status: 400, data: { reason: 'webhooks/delivery-id-required' } })
    expect(await act('delete', { deliveryId: '' })).toEqual({ status: 400, data: { reason: 'webhooks/delivery-id-required' } })
    expect(await act('delete', { deliveryId: 'junk' })).toEqual({ status: 409, data: { reason: 'webhooks/no-such-delivery: junk' } })
    expect(await act('delete', { deliveryId: DELIVERY })).toEqual({ status: 200, data: { deleted: true } })
    expect(memory.has(recordPath(DELIVERY))).toBe(false)
  })

  it('WEBHOOKS.SETTINGS-6: resend answers its outcome, and refuses a missing or unknown delivery', async () => {
    const receiver = await startReceiver({ status: 200 })
    storeWebhookPolicy([receiver.origin])
    storeRecord(deliveryRecord([receiver.url]))

    expect(await act('resend', {})).toEqual({ status: 400, data: { reason: 'webhooks/delivery-id-required' } })
    expect(await act('resend', { deliveryId: '' })).toEqual({ status: 400, data: { reason: 'webhooks/delivery-id-required' } })
    expect(await act('resend', { deliveryId: OTHER_DELIVERY }))
      .toEqual({ status: 409, data: { reason: `webhooks/no-such-delivery: ${OTHER_DELIVERY}` } })
    expect(await act('resend', { deliveryId: DELIVERY })).toEqual({ status: 200, data: { delivered: [receiver.url], failed: [] } })
  })

  it('WEBHOOKS.SETTINGS-5: a blank field restores the default, a non-numeric one is refused', async () => {
    storeSettings({ backoffMilliseconds: 500, attempts: 4 })

    const saved = await act('save', { backoffMilliseconds: '', attempts: '4', version: memory.versionOf(SETTINGS_PATH) as string })

    expect(saved).toEqual({ status: 200, data: { success: true } })
    expect(memory.json(SETTINGS_PATH).payload).toEqual({ attempts: 4 })
    expect(shownValue(await load(), 'backoffMilliseconds')).toBe(1000)

    const before = memory.text(SETTINGS_PATH)
    const refused = await act('save', { attempts: 'abc', version: memory.versionOf(SETTINGS_PATH) as string })

    expect(refused).toEqual({ status: 409, data: { reason: 'webhooks/invalid-setting: attempts must be an integer from 1 to 5' } })
    expect(memory.text(SETTINGS_PATH)).toBe(before)
  })

  it('WEBHOOKS.SETTINGS-6, ACCESS.CHECK-1: resend and delete refuse a principal without the permission before reading the deliveryId', async () => {
    const denied = { status: 403, data: { reason: 'permission-denied' } }
    const stranger = async (action: string, fields: Record<string, string>): Promise<ActionOutcome> =>
      await runAction((await route()).actions, action, fields, { auth: principal([], 'u2'), path: '/configuration/webhooks' })

    expect(await stranger('resend', {})).toEqual(denied)
    expect(await stranger('delete', { deliveryId: '' })).toEqual(denied)
  })
})

describe('loading the webhooks screen', () => {
  const expectUnavailable = (error: unknown, reason: string): void => {
    expect(isHttpError(error)).toBe(true)
    expect(error).toMatchObject({ status: 503, body: { message: expect.stringContaining(reason) } })
  }

  it('WEBHOOKS.SETTINGS-4: unreachable stored settings answer 503', async () => {
    refuseStorage('getObject', SETTINGS_PATH, 'storage/unavailable')

    expectUnavailable(await refusedLoad(), 'storage/unavailable')
  })

  it('WEBHOOKS.SETTINGS-6: a deliveries directory that cannot be listed answers 503', async () => {
    refuseStorage('listDirectory', DELIVERIES_PATH, 'storage/unlistable')

    expectUnavailable(await refusedLoad(), 'storage/unlistable')
  })

  it('WEBHOOKS.SETTINGS-6: records list newest first, then each unreadable file by its name, with its deliveryId only when named by one', async () => {
    const older = deliveryRecord(['https://hooks.test/h'], DELIVERY, '2026-01-01T10:00:00.000Z')
    const newer = deliveryRecord(['https://hooks.test/h'], OTHER_DELIVERY, '2026-01-02T10:00:00.000Z')
    memory.set(`${DELIVERIES_PATH}junk.json`, 'not json')
    storeRecord(older)
    memory.set(recordPath(UNREADABLE), '{}')
    storeRecord(newer)

    const { deliveries } = await load()

    expect(deliveries).toEqual([
      { ok: true, record: newer },
      { ok: true, record: older },
      { ok: false, name: `${UNREADABLE}.json`, deliveryId: UNREADABLE },
      { ok: false, name: 'junk.json' }
    ])
    expect(deliveries[3]).not.toHaveProperty('deliveryId')
  })
})
