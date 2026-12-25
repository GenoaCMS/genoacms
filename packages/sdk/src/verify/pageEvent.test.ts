import { describe, it, expect } from 'vitest'
import type { JsonValue } from './canonical.js'

const PAGE_EVENT_MODULE = './pageEvent.js'

type Read = { ok: true, value: unknown } | { ok: false, reason: string }

interface PageEventModule {
  readPageEvent: (payload: JsonValue) => Read
  pageTreeDigest: (tree: unknown) => string
}

const pageEvents = async (): Promise<PageEventModule> => await import(/* @vite-ignore */ PAGE_EVENT_MODULE) as PageEventModule

const EVENT: Record<string, string> = {
  event: 'page.built',
  deliveryId: '3f2b8c1a-5d6e-4f70-8a9b-0c1d2e3f4a5b',
  page: 'home',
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

describe('a page event\'s payload', () => {
  it('SIGNING.VERIFY-4: a payload breaking WEBHOOKS.EVENT-1 is refused as malformed', async () => {
    const { readPageEvent } = await pageEvents()
    const refusedNaming = async (payload: Record<string, string>, member: string): Promise<void> => {
      expect(readPageEvent(payload), JSON.stringify(payload))
        .toEqual({ ok: false, reason: expect.stringMatching(new RegExp(`^page-event-malformed: .*\\b${member}\\b`)) })
    }

    expect(readPageEvent(EVENT)).toEqual({ ok: true, value: EVENT })
    for (const member of Object.keys(EVENT)) await refusedNaming(without(member), member)
    await refusedNaming({ ...EVENT, event: 'page.deleted' }, 'event')
    await refusedNaming({ ...EVENT, deliveryId: EVENT.deliveryId.toUpperCase() }, 'deliveryId')
    await refusedNaming({ ...EVENT, deliveryId: '3f2b8c1a-5d6e-1f70-8a9b-0c1d2e3f4a5b' }, 'deliveryId')
    await refusedNaming({ ...EVENT, page: '' }, 'page')
    expect(readPageEvent(null)).toEqual({ ok: false, reason: expect.stringMatching(/^page-event-malformed: /) })
    const several = Object.fromEntries(Object.entries({ ...EVENT, page: '', treeDigest: 'short', sentAt: 'yesterday' }).reverse())
    await refusedNaming(several, 'page')
    expect(readPageEvent(several)).not.toEqual({ ok: false, reason: expect.stringMatching(/treeDigest|sentAt/) })
    await refusedNaming({ ...EVENT, treeDigest: EVENT.treeDigest.slice(1) }, 'treeDigest')
    await refusedNaming({ ...EVENT, sentAt: '2026-12-13' }, 'sentAt')
    await refusedNaming({ ...EVENT, sentAt: 'yesterday' }, 'sentAt')
    expect(readPageEvent({ ...EVENT, tree: 'home' })).toEqual({ ok: false, reason: 'page-event-malformed: unexpected member tree' })
  })

  it('SIGNING.VERIFY-4, WEBHOOKS.EVENT-2: pageTreeDigest equals core\'s digest of the same tree', async () => {
    const { pageTreeDigest } = await pageEvents()

    expect(pageTreeDigest(TREE)).toBe(TREE_HEX)
  })
})
