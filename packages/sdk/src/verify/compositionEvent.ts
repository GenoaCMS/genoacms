import { bytesToHex } from '@noble/hashes/utils.js'
import { digest, type JsonValue } from './canonical.js'
import type { ReadableCompositionNode, Read } from './compositionTree.js'

const COMPOSITION_EVENT_DOCUMENT = 'genoacms.compositionWebhook.v1'

/** What the CMS tells a webhook after building a composition. */
interface CompositionEvent {
  event: 'composition.built'
  deliveryId: string
  composition: string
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
const MEMBERS: ReadonlyArray<[keyof CompositionEvent, string, (value: unknown) => boolean]> = [
  ['event', 'is not composition.built', value => value === 'composition.built'],
  ['deliveryId', 'is not a version 4 UUID', isMatch(DELIVERY_ID)],
  ['composition', 'is not a composition name', value => typeof value === 'string' && value !== ''],
  ['treeDigest', 'is not a SHA-256 digest in hex', isMatch(TREE_DIGEST)],
  ['sentAt', 'is not an instant', isInstant]
]

const malformed = (what: string): Read<CompositionEvent> => ({ ok: false, reason: `composition-event-malformed: ${what}` })

/** Reads a verified payload as a composition event, or says which member breaks its shape. */
function readCompositionEvent (payload: JsonValue): Read<CompositionEvent> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return malformed('payload is not an object')
  const failed = MEMBERS.find(([name, , holds]) => !holds(payload[name]))
  if (failed !== undefined) return malformed(`${failed[0]} ${failed[1]}`)
  const unexpected = Object.keys(payload).find(key => !MEMBERS.some(([name]) => name === key))
  if (unexpected !== undefined) return malformed(`unexpected member ${unexpected}`)
  return { ok: true, value: payload as unknown as CompositionEvent }
}

/** The digest an event's `treeDigest` names, of a verified composition tree. */
function compositionTreeDigest (tree: ReadableCompositionNode): string {
  return bytesToHex(digest(tree as unknown as JsonValue))
}

export { COMPOSITION_EVENT_DOCUMENT, readCompositionEvent, compositionTreeDigest }
export type { CompositionEvent }
