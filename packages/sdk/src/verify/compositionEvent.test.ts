import { describe, it, expect } from 'vitest'
import type { JsonValue } from './canonical.js'
import { Verifier } from './index.js'
import * as keys from '../../test/keyManifests.js'
import { root, signed, bucket } from '../../test/drafts.js'

const COMPOSITION_EVENT_MODULE = './compositionEvent.js'

type Read = { ok: true, value: unknown } | { ok: false, reason: string }

interface CompositionEventModule {
  readCompositionEvent: (payload: JsonValue) => Read
  compositionTreeDigest: (tree: unknown) => string
}

const compositionEvents = async (): Promise<CompositionEventModule> => await import(/* @vite-ignore */ COMPOSITION_EVENT_MODULE) as CompositionEventModule

const EVENT: Record<string, string> = {
  event: 'composition.built',
  deliveryId: '3f2b8c1a-5d6e-4f70-8a9b-0c1d2e3f4a5b',
  composition: 'home',
  treeDigest: 'ab'.repeat(32),
  sentAt: '2026-12-13T10:00:00.000Z'
}

const without = (member: string): Record<string, string> =>
  Object.fromEntries(Object.entries(EVENT).filter(([name]) => name !== member))

const TREE = {
  component: 'Page',
  type: 'prebuilt',
  uid: 'a1',
  publicationId: 'p1',
  data: { title: 'Héllo "world"\n', count: 2.5, flags: true, body: [{ component: 'Card', type: 'dynamic', data: {} }] }
}
const TREE_HEX = '3408ff810bbb017ac68c7981f9ad393ae3f5d2ec99cbecd2839c0fda547cad3b'

describe('a composition event\'s payload', () => {
  it('SIGNING.VERIFY-4: a payload breaking WEBHOOKS.EVENT-1 is refused as malformed', async () => {
    const { readCompositionEvent } = await compositionEvents()
    const refusedNaming = async (payload: Record<string, string>, member: string): Promise<void> => {
      expect(readCompositionEvent(payload), JSON.stringify(payload))
        .toEqual({ ok: false, reason: expect.stringMatching(new RegExp(`^composition-event-malformed: .*\\b${member}\\b`)) })
    }

    expect(readCompositionEvent(EVENT)).toEqual({ ok: true, value: EVENT })
    for (const member of Object.keys(EVENT)) await refusedNaming(without(member), member)
    await refusedNaming({ ...EVENT, event: 'composition.deleted' }, 'event')
    await refusedNaming({ ...EVENT, deliveryId: EVENT.deliveryId.toUpperCase() }, 'deliveryId')
    await refusedNaming({ ...EVENT, deliveryId: '3f2b8c1a-5d6e-1f70-8a9b-0c1d2e3f4a5b' }, 'deliveryId')
    await refusedNaming({ ...EVENT, composition: '' }, 'composition')
    expect(readCompositionEvent(null)).toEqual({ ok: false, reason: expect.stringMatching(/^composition-event-malformed: /) })
    const several = Object.fromEntries(Object.entries({ ...EVENT, composition: '', treeDigest: 'short', sentAt: 'yesterday' }).reverse())
    await refusedNaming(several, 'composition')
    expect(readCompositionEvent(several)).not.toEqual({ ok: false, reason: expect.stringMatching(/treeDigest|sentAt/) })
    await refusedNaming({ ...EVENT, treeDigest: EVENT.treeDigest.slice(1) }, 'treeDigest')
    await refusedNaming({ ...EVENT, sentAt: '2026-12-13' }, 'sentAt')
    await refusedNaming({ ...EVENT, sentAt: 'yesterday' }, 'sentAt')
    expect(readCompositionEvent({ ...EVENT, tree: 'home' })).toEqual({ ok: false, reason: 'composition-event-malformed: unexpected member tree' })
  })

  it('SIGNING.VERIFY-4, WEBHOOKS.EVENT-2: compositionTreeDigest equals core\'s digest of the same tree', async () => {
    const { compositionTreeDigest } = await compositionEvents()

    expect(compositionTreeDigest(TREE)).toBe(TREE_HEX)
  })
})

const SIGNING_MS = 60_000

const received = async (type: string, payload: Record<string, string>): Promise<unknown> => {
  const { source } = keys.recordingSource(bucket())
  const verifier = new Verifier({ rootPublicKey: root.publicKey, source })
  return await verifier.compositionEvent(signed(type, payload))
}

const delivered = {
  deliveryId: '3f2b8c1a-5d6e-4f70-8a9b-0c1d2e3f4a5b',
  treeDigest: 'ab'.repeat(32),
  sentAt: '2026-12-13T10:00:00.000Z'
}

describe('an event of before', () => {
  it.each([
    { given: 'event', names: { event: 'page.built', composition: 'home' } },
    { given: 'page', names: { event: 'composition.built', page: 'home' } }
  ])('SIGNING.VERIFY-4: an event with a name of before is refused: $given', async ({ names }) => {
    expect(await received('genoacms.compositionWebhook.v1', { ...delivered, ...names }))
      .toEqual({ valid: false, reason: expect.stringMatching(/^composition-event-malformed: /) })
  }, SIGNING_MS)

  it('SIGNING.VERIFY-4: an event signed under the type of before is refused', async () => {
    const payload = { ...delivered, event: 'composition.built', composition: 'home' }

    expect(await received('genoacms.pageWebhook.v1', payload)).toEqual({
      valid: false,
      reason: 'envelope-wrong-type: expected genoacms.compositionWebhook.v1, found genoacms.pageWebhook.v1'
    })
  }, SIGNING_MS)
})
