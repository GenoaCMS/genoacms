import type { ReadableCompositionNode } from '#lib/script/components/composition/tree/types.js'
import { failEvery, sendCompositionEvent, type DeliveryOutcome } from './delivery.server'
import { newDeliveryId, compositionTreeDigest, type CompositionEventBody } from './event'
import { settleRecord, writePendingRecord, type DeliveryRecord } from './records.server'

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

/** COMPONENTS.TREE-6, WEBHOOKS.DELIVERY-2: nothing for an empty list. */
async function tellCompositionBuilt (composition: string, urls: string[], tree: ReadableCompositionNode): Promise<DeliveryOutcome> {
  if (urls.length === 0) return { delivered: [], failed: [] }
  const deliveryId = newDeliveryId()
  const body: CompositionEventBody = { event: 'composition.built', composition, treeDigest: compositionTreeDigest(tree) }
  let record: DeliveryRecord
  try {
    record = await writePendingRecord(deliveryId, body, urls)
  } catch (error) {
    return failEvery(urls, `record-unwritten: ${messageOf(error)}`)
  }
  const outcome = await sendCompositionEvent(body, deliveryId, urls)
  await settleRecord(record, outcome)
  return outcome
}

export { tellCompositionBuilt }
