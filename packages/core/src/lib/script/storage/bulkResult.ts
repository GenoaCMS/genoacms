import type { SelectionOutcome } from '#lib/script/activity/selections.js'

type BulkVerb = 'uploaded' | 'moved' | 'deleted'

interface BulkResult {
  done: number
  failed: string[]
}

// STORAGE.BROWSER-14
const bulkFailureMessage = (done: number, total: number, verb: BulkVerb, failed: string[]): string =>
  `${done} of ${total} ${verb}. Failed: ${failed.join(', ')}`

const isBulkResult = (data: unknown): data is BulkResult =>
  typeof data === 'object' && data !== null &&
  typeof (data as BulkResult).done === 'number' && Array.isArray((data as BulkResult).failed)

// STORAGE.BROWSER-14
function bulkResultOf<T> ({ done, failed }: SelectionOutcome<T>, nameOf: (item: T) => string): BulkResult {
  for (const { item, error } of failed) console.error(`storage/item-failed: ${nameOf(item)}`, error)
  return { done: done.length, failed: failed.map(({ item }) => nameOf(item)) }
}

export type { BulkVerb, BulkResult }
export { bulkFailureMessage, isBulkResult, bulkResultOf }
