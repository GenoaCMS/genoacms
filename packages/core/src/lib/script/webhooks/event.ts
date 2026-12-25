import { bytesToHex } from '@noble/hashes/utils.js'
import { digest, type JsonValue } from '#lib/script/signing/canonical.js'
import { sign, type DocumentType, type SignedEnvelope } from '#lib/script/signing/envelope.js'
import { getCurrentSigningKey } from '#lib/script/signing/keyResolution.server.js'
import type { ReadablePageNode } from '#lib/script/components/page/tree/types.js'

const PAGE_EVENT_DOCUMENT: DocumentType = 'genoacms.pageWebhook.v1'

/** What one delivery carries, the same for every envelope of it. */
interface PageEventBody {
  event: 'page.built'
  page: string
  treeDigest: string
}

/** The payload of one signed event (WEBHOOKS.EVENT-1). */
interface PageEvent extends PageEventBody {
  deliveryId: string
  sentAt: string
}

type SignedPageEvent = Omit<SignedEnvelope, 'payload'> & { payload: PageEvent }

const newDeliveryId = (): string => crypto.randomUUID()

/** WEBHOOKS.EVENT-2 */
function pageTreeDigest (tree: ReadablePageNode): string {
  return bytesToHex(digest(tree as unknown as JsonValue))
}

/** WEBHOOKS.EVENT-1 */
async function signPageEvent (body: PageEventBody, deliveryId: string, now: Date = new Date()): Promise<SignedPageEvent> {
  const payload: PageEvent = { event: body.event, deliveryId, page: body.page, treeDigest: body.treeDigest, sentAt: now.toISOString() }
  const envelope = sign(PAGE_EVENT_DOCUMENT, payload as unknown as JsonValue, await getCurrentSigningKey())
  return { ...envelope, payload }
}

export { PAGE_EVENT_DOCUMENT, newDeliveryId, pageTreeDigest, signPageEvent }
export type { PageEvent, PageEventBody, SignedPageEvent }
