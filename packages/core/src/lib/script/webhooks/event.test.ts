import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { testKeyResolution, signingKey } from '#lib/script/testing/signingKeys.js'
import { DELIVERY, DELIVERY_ID_FORM, TREE_DIGEST, verifiedPayload } from '#lib/script/testing/webhooks.js'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const events = async (): Promise<Parsed> => await importModule('#lib/script/webhooks/event.js')

const EVENT_TYPE = 'genoacms.compositionWebhook.v1'
const BODY = { event: 'composition.built', composition: 'home', treeDigest: TREE_DIGEST }

const TREE = {
  component: 'Page',
  type: 'prebuilt',
  uid: 'a1',
  publicationId: 'p1',
  data: { title: 'Héllo "world"\n', count: 2.5, flags: true, body: [{ component: 'Card', type: 'dynamic', data: {} }] }
}
const REORDERED_TREE = {
  data: { body: [{ data: {}, type: 'dynamic', component: 'Card' }], flags: true, count: 2.5, title: 'Héllo "world"\n' },
  publicationId: 'p1',
  uid: 'a1',
  type: 'prebuilt',
  component: 'Page'
}
const CANONICAL_TREE = '{"component":"Page","data":{"body":[{"component":"Card","data":{},"type":"dynamic"}],"count":2.5,"flags":true,"title":"Héllo \\"world\\"\\n"},"publicationId":"p1","type":"prebuilt","uid":"a1"}'
const TREE_HEX = '3408ff810bbb017ac68c7981f9ad393ae3f5d2ec99cbecd2839c0fda547cad3b'

describe('a composition event', () => {
  it('WEBHOOKS.EVENT-1: a composition event is a genoacms.compositionWebhook.v1 envelope with exactly the five members', async () => {
    const { signCompositionEvent } = await events()
    const now = new Date('2026-12-13T10:20:30.400Z')

    const envelope = await signCompositionEvent(BODY, DELIVERY, now)

    expect(envelope).toMatchObject({ type: EVENT_TYPE, keyId: signingKey.keyId })
    expect((await testKeyResolution.resolveVerificationKey(envelope.keyId)).ok).toBe(true)
    const payload = await verifiedPayload(envelope, EVENT_TYPE)
    expect(payload).toStrictEqual({ event: 'composition.built', deliveryId: DELIVERY, composition: 'home', treeDigest: TREE_DIGEST, sentAt: now.toISOString() })
  })

  it('WEBHOOKS.EVENT-1: two signings of one delivery share the deliveryId and differ in sentAt', async () => {
    const { newDeliveryId, signCompositionEvent } = await events()
    const made = [newDeliveryId(), newDeliveryId()]

    expect(made).toEqual([expect.stringMatching(DELIVERY_ID_FORM), expect.stringMatching(DELIVERY_ID_FORM)])
    expect(made[1]).not.toBe(made[0])

    const first = await signCompositionEvent(BODY, DELIVERY, new Date('2026-12-13T10:00:00.000Z'))
    const second = await signCompositionEvent(BODY, DELIVERY, new Date('2026-12-13T10:00:05.000Z'))

    expect([first.payload.deliveryId, second.payload.deliveryId]).toEqual([DELIVERY, DELIVERY])
    expect(second.payload.sentAt).not.toBe(first.payload.sentAt)
  })

  it('WEBHOOKS.EVENT-2: the tree digest is the SHA-256 of the tree\'s canonical form, in hex', async () => {
    const { compositionTreeDigest } = await events()
    const expected = createHash('sha256').update(CANONICAL_TREE, 'utf8').digest('hex')

    const digests = [compositionTreeDigest(TREE), compositionTreeDigest(REORDERED_TREE)]

    expect(digests).toEqual([expected, expected])
    expect(expected).toMatch(/^[0-9a-f]{64}$/)
    expect(expected).toBe(TREE_HEX)
  })
})
