// SDK.PREVIEW-6
type SelectionListener = (nodeUid?: string) => void

// SDK.PREVIEW-6
interface SelectionBoard {
  /** The node of `composition` selected in the composition editor, if any (SDK.PREVIEW-6). */
  selected: (composition: string) => string | undefined
  /** Calls `listener` when the node of `composition` selected in the composition editor changes (SDK.PREVIEW-6). */
  follow: (composition: string, listener: SelectionListener) => () => void
  highlight: (composition: string, nodeUid: string | null) => void
  clear: () => void
}

interface Held { composition: string, nodeUid: string }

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
  const compositions = new Map<string, Set<Follower>>()

  const selected = (composition: string): string | undefined => held?.composition === composition ? held.nodeUid : undefined

  const isStillDue = (composition: string, follower: Follower, expected: string | undefined): boolean =>
    compositions.get(composition)?.has(follower) === true && selected(composition) === expected

  const deliver = (composition: string, expected: string | undefined): void => {
    for (const follower of [...compositions.get(composition) ?? []]) {
      if (isStillDue(composition, follower, expected)) hand(follower, expected)
    }
  }

  const unfollow = (composition: string, follower: Follower): void => {
    const followers = compositions.get(composition)
    if (followers?.delete(follower) !== true) return
    if (followers.size === 0) compositions.delete(composition)
  }

  const follow: SelectionBoard['follow'] = (composition, listener) => {
    const follower = { notify: listener }
    const followers = compositions.get(composition) ?? new Set<Follower>()
    compositions.set(composition, followers)
    followers.add(follower)
    if (held?.composition === composition) hand(follower, held.nodeUid)
    return () => { unfollow(composition, follower) }
  }

  const clearHeld = (composition: string): void => {
    held = undefined
    deliver(composition, undefined)
  }

  const replaceHeld = (composition: string, nodeUid: string): void => {
    const previous = held
    held = { composition, nodeUid }
    if (previous !== undefined && previous.composition !== composition) deliver(previous.composition, undefined)
    deliver(composition, nodeUid)
  }

  const highlight: SelectionBoard['highlight'] = (composition, nodeUid) => {
    if (nodeUid === null) {
      if (held?.composition === composition) clearHeld(composition)
      return
    }
    if (selected(composition) === nodeUid) return
    replaceHeld(composition, nodeUid)
  }

  const clear = (): void => {
    if (held !== undefined) clearHeld(held.composition)
  }

  return { selected, follow, highlight, clear }
}

export { createSelectionBoard }
export type { SelectionBoard, SelectionListener }
