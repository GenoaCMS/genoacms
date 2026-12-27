import { bytesToHex } from '@noble/hashes/utils.js'
import { digest, type JsonValue } from '#lib/script/signing/canonical.js'
import { sign, type DocumentType, type SignedEnvelope } from '#lib/script/signing/envelope.js'
import { getCurrentSigningKey } from '#lib/script/signing/keyResolution.server.js'
import type { ReadableCompositionNode } from '#lib/script/components/composition/tree/types.js'

const COMPOSITION_EVENT_DOCUMENT: DocumentType = 'genoacms.compositionWebhook.v1'

/** What one delivery carries, the same for every envelope of it. */
interface CompositionEventBody {
  event: 'composition.built'
  composition: string
  treeDigest: string
}

/** The payload of one signed event (WEBHOOKS.EVENT-1). */
interface CompositionEvent extends CompositionEventBody {
  deliveryId: string
  sentAt: string
}

type SignedCompositionEvent = Omit<SignedEnvelope, 'payload'> & { payload: CompositionEvent }

const newDeliveryId = (): string => crypto.randomUUID()

/** WEBHOOKS.EVENT-2 */
function compositionTreeDigest (tree: ReadableCompositionNode): string {
  return bytesToHex(digest(tree as unknown as JsonValue))
}

/** WEBHOOKS.EVENT-1 */
async function signCompositionEvent (body: CompositionEventBody, deliveryId: string, now: Date = new Date()): Promise<SignedCompositionEvent> {
  const payload: CompositionEvent = { event: body.event, deliveryId, composition: body.composition, treeDigest: body.treeDigest, sentAt: now.toISOString() }
  const envelope = sign(COMPOSITION_EVENT_DOCUMENT, payload as unknown as JsonValue, await getCurrentSigningKey())
  return { ...envelope, payload }
}

export { COMPOSITION_EVENT_DOCUMENT, newDeliveryId, compositionTreeDigest, signCompositionEvent }
export type { CompositionEvent, CompositionEventBody, SignedCompositionEvent }
