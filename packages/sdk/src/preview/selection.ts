// SDK.PREVIEW-6
type SelectionListener = (nodeUid?: string) => void

// SDK.PREVIEW-6
interface SelectionBoard {
  /** The node of `page` selected in the page editor, if any (SDK.PREVIEW-6). */
  selected: (page: string) => string | undefined
  /** Calls `listener` when the node of `page` selected in the page editor changes (SDK.PREVIEW-6). */
  follow: (page: string, listener: SelectionListener) => () => void
  highlight: (page: string, nodeUid: string | null) => void
  clear: () => void
}

interface Held { page: string, nodeUid: string }

interface Follower { notify: SelectionListener }

// SDK.PREVIEW-6
const hand = (follower: Follower, nodeUid?: string): void => {
  try {
    follower.notify(nodeUid)
  } catch (error) {
    console.error(error)
  }
}

// SDK.PREVIEW-6
const createSelectionBoard = (): SelectionBoard => {
  let held: Held | undefined
  const pages = new Map<string, Set<Follower>>()

  const selected = (page: string): string | undefined => held?.page === page ? held.nodeUid : undefined

  const isStillDue = (page: string, follower: Follower, expected: string | undefined): boolean =>
    pages.get(page)?.has(follower) === true && selected(page) === expected

  const deliver = (page: string, expected: string | undefined): void => {
    for (const follower of [...pages.get(page) ?? []]) {
      if (isStillDue(page, follower, expected)) hand(follower, expected)
    }
  }

  const unfollow = (page: string, follower: Follower): void => {
    const followers = pages.get(page)
    if (followers?.delete(follower) !== true) return
    if (followers.size === 0) pages.delete(page)
  }

  const follow: SelectionBoard['follow'] = (page, listener) => {
    const follower = { notify: listener }
    const followers = pages.get(page) ?? new Set<Follower>()
    pages.set(page, followers)
    followers.add(follower)
    if (held?.page === page) hand(follower, held.nodeUid)
    return () => { unfollow(page, follower) }
  }

  const clearHeld = (page: string): void => {
    held = undefined
    deliver(page, undefined)
  }

  const replaceHeld = (page: string, nodeUid: string): void => {
    const previous = held
    held = { page, nodeUid }
    if (previous !== undefined && previous.page !== page) deliver(previous.page, undefined)
    deliver(page, nodeUid)
  }

  const highlight: SelectionBoard['highlight'] = (page, nodeUid) => {
    if (nodeUid === null) {
      if (held?.page === page) clearHeld(page)
      return
    }
    if (selected(page) === nodeUid) return
    replaceHeld(page, nodeUid)
  }

  const clear = (): void => {
    if (held !== undefined) clearHeld(held.page)
  }

  return { selected, follow, highlight, clear }
}

export { createSelectionBoard }
export type { SelectionBoard, SelectionListener }
