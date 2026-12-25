/** How an operation on a selection ended: the items done, and those that failed with their error. */
interface SelectionOutcome<T> {
  done: T[]
  failed: Array<{ item: T, error: unknown }>
}

/** Acts on each item in turn and stops at the first failure: the items after it are in neither list (ACTIVITY.RECORD-2). */
async function untilFirstFailure<T> (items: T[], act: (item: T) => Promise<unknown>): Promise<SelectionOutcome<T>> {
  const done: T[] = []
  for (const item of items) {
    try {
      await act(item)
    } catch (error) {
      return { done, failed: [{ item, error }] }
    }
    done.push(item)
  }
  return { done, failed: [] }
}

/** Acts on each item in turn, carrying on past a failure. */
async function eachInTurn<T> (items: T[], act: (item: T) => Promise<unknown>): Promise<SelectionOutcome<T>> {
  const outcome: SelectionOutcome<T> = { done: [], failed: [] }
  for (const item of items) {
    try {
      await act(item)
      outcome.done.push(item)
    } catch (error) {
      outcome.failed.push({ item, error })
    }
  }
  return outcome
}

/** Acts on every item at once; `failed` keeps the order of `items`. */
async function allAtOnce<T> (items: T[], act: (item: T) => Promise<unknown>): Promise<SelectionOutcome<T>> {
  const settled = await Promise.allSettled(items.map(act))
  const outcome: SelectionOutcome<T> = { done: [], failed: [] }
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') outcome.done.push(items[index])
    else outcome.failed.push({ item: items[index], error: result.reason })
  })
  return outcome
}

export { untilFirstFailure, eachInTurn, allAtOnce }
export type { SelectionOutcome }
