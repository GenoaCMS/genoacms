import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, memoryProviders, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { clearDeclarations, declareWebhooks } from '#lib/script/testing/host.js'
import { startReceiver, closeReceivers } from '#lib/script/testing/receiver.js'
import {
  DELIVERIES_PATH, DELIVERY, OTHER_DELIVERY, DELIVERY_ID_FORM, CREATED_AT, recordPath, recordNames, deliveryRecord, storeRecord,
  storeWebhookPolicy, verifiedPayload
} from '#lib/script/testing/webhooks.js'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).spyableProviders)
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const EVENT_TYPE = 'genoacms.compositionWebhook.v1'
const TREE = { component: 'Hero', type: 'prebuilt', data: { heading: 'built' } }
const INVALID_IDS = ['../security/policy', 'junk', DELIVERY.toUpperCase(), '3f2b8c1a-5d6e-1f70-8a9b-0c1d2e3f4a5b']

const records = async (): Promise<Parsed> => await importModule('#lib/script/webhooks/records.server.js')
const tell = async (urls: string[]): Promise<Parsed> => {
  const { tellCompositionBuilt } = await importModule('#lib/script/webhooks/compositionBuilt.server.js')
  return await tellCompositionBuilt('home', urls, TREE)
}
const resend = async (deliveryId: string): Promise<Parsed> => await (await records()).resendDelivery(deliveryId)
const remove = async (deliveryId: string): Promise<void> => { await (await records()).deleteDelivery(deliveryId) }

const storedRecord = (deliveryId = DELIVERY): Parsed => memory.json(recordPath(deliveryId))
const removeObject = async (name: string): Promise<void> => { await memoryProviders.deleteObject({ bucket: memory.bucket, name }) }

async function listedReceiver (status: number): Promise<Awaited<ReturnType<typeof startReceiver>>> {
  const receiver = await startReceiver({ status })
  storeWebhookPolicy([receiver.origin])
  return receiver
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  memory.clear()
  memorySecrets.clear()
  clearDeclarations()
  declareWebhooks({ attempts: 1 })
})

afterEach(async () => {
  vi.restoreAllMocks()
  await closeReceivers()
})

describe('the delivery record', () => {
  it('WEBHOOKS.DELIVERY-2: the record lists every URL as pending before the first request', async () => {
    const receiver = await listedReceiver(204)
    const read: Parsed[] = []
    receiver.answer(() => {
      read.push(...recordNames().map(name => memory.json(name)))
      return { status: 204 }
    })
    const urls = [receiver.url, `${receiver.url}/2`]

    await tell(urls)

    expect(read).toHaveLength(2)
    expect(read[0]).toEqual({
      deliveryId: expect.stringMatching(DELIVERY_ID_FORM),
      event: { event: 'composition.built', composition: 'home', treeDigest: expect.stringMatching(/^[0-9a-f]{64}$/) },
      createdAt: expect.any(String),
      outstanding: urls.map(url => ({ url, reason: 'pending', at: expect.any(String) }))
    })
  })

  it('WEBHOOKS.DELIVERY-2: a delivery that reached every URL leaves no record, and one that did not keeps only its failures', async () => {
    const first = await startReceiver({ status: 200 })
    const second = await startReceiver({ status: 503 })
    storeWebhookPolicy([first.origin, second.origin])

    await tell([first.url, second.url])

    expect(recordNames()).toHaveLength(1)
    const kept = memory.json(recordNames()[0] as string)
    expect(kept.outstanding).toEqual([{ url: second.url, reason: 'status 503', at: expect.any(String) }])

    await removeObject(recordNames()[0] as string)
    second.answer({ status: 200 })
    const outcome = await tell([first.url, second.url])

    expect(outcome).toEqual({ delivered: [first.url, second.url], failed: [] })
    expect(recordNames()).toEqual([])
  })

  it('WEBHOOKS.DELIVERY-2: a record that cannot be written sends nothing', async () => {
    const receiver = await listedReceiver(204)
    refuseStorage('uploadObject', DELIVERIES_PATH, 'storage/refused')
    const urls = [receiver.url, `${receiver.url}/2`]

    const outcome = await tell(urls)

    expect(outcome).toEqual({ delivered: [], failed: urls.map(url => ({ url, reason: 'record-unwritten: storage/refused' })) })
    expect(receiver.requests).toEqual([])
  })

  it('WEBHOOKS.DELIVERY-2: a record that cannot be settled leaves the answer as it is', async () => {
    const receiver = await listedReceiver(200)
    refuseStorage('deleteObject', DELIVERIES_PATH, 'storage/refused')

    const outcome = await tell([receiver.url])

    expect(outcome).toEqual({ delivered: [receiver.url], failed: [] })
    const kept = memory.json(recordNames()[0] ?? '')
    expect(kept.outstanding).toEqual([{ url: receiver.url, reason: 'pending', at: expect.any(String) }])
    expect(console.warn).toHaveBeenCalledWith(`[genoacms:webhooks] delivery ${kept.deliveryId} ended but its record was not updated: storage/refused`)
  })

  it('WEBHOOKS.DELIVERY-2: a record listing one URL twice does not match', async () => {
    storeRecord(deliveryRecord(['https://hooks.test/h', 'https://hooks.test/h']))

    const listed = await (await records()).listDeliveryRecords()

    expect(listed).toEqual([{ ok: false, name: `${DELIVERY}.json`, deliveryId: DELIVERY }])
  })
})

describe('resending a delivery', () => {
  it('WEBHOOKS.DELIVERY-3: a resend signs the same event and deliveryId with a new sentAt, to the record\'s URLs only', async () => {
    const receiver = await listedReceiver(204)
    const record = deliveryRecord([receiver.url])
    storeRecord(record)

    const outcome = await resend(DELIVERY)

    expect(outcome).toEqual({ delivered: [receiver.url], failed: [] })
    expect(receiver.requests).toHaveLength(1)
    const payload = await verifiedPayload(JSON.parse(receiver.requests[0]?.body ?? ''), EVENT_TYPE)
    expect(payload).toStrictEqual({ ...record.event, deliveryId: DELIVERY, sentAt: expect.any(String) })
    expect(Date.parse(payload.sentAt)).toBeGreaterThan(Date.parse(record.createdAt))
    expect(recordNames()).toEqual([])
  })

  it('WEBHOOKS.DELIVERY-3: a resend that fails again keeps the record with the new reasons and its createdAt', async () => {
    const receiver = await listedReceiver(500)
    storeRecord(deliveryRecord([receiver.url]))

    await resend(DELIVERY)

    expect(storedRecord()).toEqual({
      ...deliveryRecord([receiver.url]),
      createdAt: CREATED_AT,
      outstanding: [{ url: receiver.url, reason: 'status 500', at: expect.any(String) }]
    })
  })

  it('WEBHOOKS.DELIVERY-3: an absent, unreadable or changed record is refused', async () => {
    const receiver = await listedReceiver(500)
    const unreadable = [
      'not json',
      '{}',
      JSON.stringify(deliveryRecord([receiver.url], OTHER_DELIVERY)),
      JSON.stringify(deliveryRecord([]))
    ]

    await expect(resend(DELIVERY)).rejects.toMatchObject({ message: `webhooks/no-such-delivery: ${DELIVERY}` })
    for (const text of unreadable) {
      memory.set(recordPath(DELIVERY), text)
      await expect(resend(DELIVERY), text).rejects.toMatchObject({ message: `webhooks/unreadable-delivery: ${DELIVERY}` })
    }
    expect(receiver.requests).toEqual([])

    storeRecord(deliveryRecord([receiver.url]))
    const rewritten = JSON.stringify(deliveryRecord([receiver.url, `${receiver.url}/2`]))
    receiver.answer(() => {
      memory.set(recordPath(DELIVERY), rewritten)
      return { status: 500 }
    })

    await expect(resend(DELIVERY)).rejects.toThrow(/^conflict\/modified-since:/)
    expect(receiver.requests).toHaveLength(1)
    expect(memory.text(recordPath(DELIVERY))).toBe(rewritten)
  })

  it('WEBHOOKS.DELIVERY-3: an id that is not a version 4 UUID is refused before anything is read', async () => {
    const receiver = await listedReceiver(204)
    storeRecord(deliveryRecord([receiver.url]))
    const reads = vi.spyOn(memoryProviders, 'getObject')

    for (const id of INVALID_IDS) {
      await expect(resend(id)).rejects.toMatchObject({ message: `webhooks/no-such-delivery: ${id}` })
    }

    expect(reads).not.toHaveBeenCalled()
    expect(receiver.requests).toEqual([])
  })

  it('WEBHOOKS.DELIVERY-3: a resend that delivered everywhere does not delete a record changed or gone since it was read', async () => {
    const receiver = await listedReceiver(200)
    storeRecord(deliveryRecord([receiver.url]))
    const rewritten = JSON.stringify(deliveryRecord([receiver.url, `${receiver.url}/2`]))
    receiver.answer(() => {
      memory.set(recordPath(DELIVERY), rewritten)
      return { status: 200 }
    })

    await expect(resend(DELIVERY)).rejects.toThrow(/^conflict\/modified-since:/)
    expect(receiver.requests).toHaveLength(1)
    expect(memory.text(recordPath(DELIVERY))).toBe(rewritten)

    storeRecord(deliveryRecord([receiver.url]))
    receiver.answer(async () => {
      await removeObject(recordPath(DELIVERY))
      return { status: 200 }
    })

    await expect(resend(DELIVERY)).rejects.toThrow(/^conflict\/modified-since:/)
    expect(receiver.requests).toHaveLength(2)
    expect(memory.has(recordPath(DELIVERY))).toBe(false)
  })

  it('WEBHOOKS.DELIVERY-3: a resend checks the origins again', async () => {
    const receiver = await startReceiver({ status: 204 })
    storeWebhookPolicy([])
    storeRecord(deliveryRecord([receiver.url]))
    const reason = `origin-not-allowed: ${receiver.origin}`

    const outcome = await resend(DELIVERY)

    expect(outcome).toEqual({ delivered: [], failed: [{ url: receiver.url, reason }] })
    expect(receiver.requests).toEqual([])
    expect(storedRecord().outstanding).toEqual([{ url: receiver.url, reason, at: expect.any(String) }])
  })
})

describe('deleting a delivery', () => {
  it('WEBHOOKS.DELIVERY-4: deleting removes the record and sends nothing', async () => {
    const receiver = await listedReceiver(204)
    storeRecord(deliveryRecord([receiver.url]))

    await remove(DELIVERY)

    expect(recordNames()).toEqual([])
    expect(receiver.requests).toEqual([])
  })

  it('WEBHOOKS.DELIVERY-4: an unreadable file is deleted too, and an absent one is not an error', async () => {
    memory.set(recordPath(DELIVERY), '{}')

    await remove(DELIVERY)

    expect(memory.has(recordPath(DELIVERY))).toBe(false)

    storeRecord(deliveryRecord(['https://hooks.test/h'], OTHER_DELIVERY))
    const before = memory.snapshot()
    await expect(remove(DELIVERY)).resolves.toBeUndefined()
    expect(memory.snapshot()).toEqual(before)
  })

  it('WEBHOOKS.DELIVERY-4: an id that is not a version 4 UUID touches nothing', async () => {
    const receiver = await listedReceiver(204)
    storeRecord(deliveryRecord([receiver.url]))
    const before = memory.snapshot()

    for (const id of INVALID_IDS) {
      await expect(remove(id)).rejects.toMatchObject({ message: `webhooks/no-such-delivery: ${id}` })
    }

    expect(memory.snapshot()).toEqual(before)
  })
})
