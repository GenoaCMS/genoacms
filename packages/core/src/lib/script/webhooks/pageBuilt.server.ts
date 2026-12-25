import type { ReadablePageNode } from '#lib/script/components/page/tree/types.js'
import { failEvery, sendPageEvent, type DeliveryOutcome } from './delivery.server'
import { newDeliveryId, pageTreeDigest, type PageEventBody } from './event'
import { settleRecord, writePendingRecord, type DeliveryRecord } from './records.server'

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

/** COMPONENTS.TREE-6, WEBHOOKS.DELIVERY-2: nothing for an empty list. */
async function tellPageBuilt (page: string, urls: string[], tree: ReadablePageNode): Promise<DeliveryOutcome> {
  if (urls.length === 0) return { delivered: [], failed: [] }
  const deliveryId = newDeliveryId()
  const body: PageEventBody = { event: 'page.built', page, treeDigest: pageTreeDigest(tree) }
  let record: DeliveryRecord
  try {
    record = await writePendingRecord(deliveryId, body, urls)
  } catch (error) {
    return failEvery(urls, `record-unwritten: ${messageOf(error)}`)
  }
  const outcome = await sendPageEvent(body, deliveryId, urls)
  await settleRecord(record, outcome)
  return outcome
}

export { tellPageBuilt }
