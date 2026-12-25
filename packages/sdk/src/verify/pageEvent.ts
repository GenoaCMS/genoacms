import { bytesToHex } from '@noble/hashes/utils.js'
import { digest, type JsonValue } from './canonical.js'
import type { ReadablePageNode, Read } from './pageTree.js'

const PAGE_EVENT_DOCUMENT = 'genoacms.pageWebhook.v1'

/** What the CMS tells a webhook after building a page. */
interface PageEvent {
  event: 'page.built'
  deliveryId: string
  page: string
  treeDigest: string
  sentAt: string
}

// SIGNING.VERIFY-4, WEBHOOKS.EVENT-1
const DELIVERY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const TREE_DIGEST = /^[0-9a-f]{64}$/

const isMatch = (pattern: RegExp) => (value: unknown): boolean => typeof value === 'string' && pattern.test(value)

const isInstant = (value: unknown): boolean =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value

// SIGNING.VERIFY-4, WEBHOOKS.EVENT-1
const MEMBERS: ReadonlyArray<[keyof PageEvent, string, (value: unknown) => boolean]> = [
  ['event', 'is not page.built', value => value === 'page.built'],
  ['deliveryId', 'is not a version 4 UUID', isMatch(DELIVERY_ID)],
  ['page', 'is not a page name', value => typeof value === 'string' && value !== ''],
  ['treeDigest', 'is not a SHA-256 digest in hex', isMatch(TREE_DIGEST)],
  ['sentAt', 'is not an instant', isInstant]
]

const malformed = (what: string): Read<PageEvent> => ({ ok: false, reason: `page-event-malformed: ${what}` })

/** Reads a verified payload as a page event, or says which member breaks its shape. */
function readPageEvent (payload: JsonValue): Read<PageEvent> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return malformed('payload is not an object')
  const failed = MEMBERS.find(([name, , holds]) => !holds(payload[name]))
  if (failed !== undefined) return malformed(`${failed[0]} ${failed[1]}`)
  const unexpected = Object.keys(payload).find(key => !MEMBERS.some(([name]) => name === key))
  if (unexpected !== undefined) return malformed(`unexpected member ${unexpected}`)
  return { ok: true, value: payload as unknown as PageEvent }
}

/** The digest an event's `treeDigest` names, of a verified page tree. */
function pageTreeDigest (tree: ReadablePageNode): string {
  return bytesToHex(digest(tree as unknown as JsonValue))
}

export { PAGE_EVENT_DOCUMENT, readPageEvent, pageTreeDigest }
export type { PageEvent }
