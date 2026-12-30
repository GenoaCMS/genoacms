import type { Composition } from '../composition.js'

/** A draft as a composition. */
type DraftComposition = Extract<Composition, { ok: true }>

// SDK.PREVIEW-2
type ShowDraft = (draft?: DraftComposition) => void

// SDK.PREVIEW-2, SDK.PREVIEW-3
interface DraftBoard {
  follow: (name: string, show: ShowDraft) => () => void
  follows: (name: string) => boolean
  followed: () => string[]
  isSuperseded: (name: string, signedAt: number) => boolean
  show: (composition: DraftComposition, signedAt: number) => void
  discard: () => void
  onfollow: (hook: (name: string) => void) => () => void
  /** The names of the compositions that have a draft on show (SDK.PREVIEW-5). */
  shown: () => string[]
  /** Calls `hook` with the name of a composition each time a draft of it is shown (SDK.PREVIEW-5). */
  onshow: (hook: (name: string) => void) => () => void
}

interface Listener { show: ShowDraft }

interface FollowedComposition {
  listeners: Set<Listener>
  held?: { composition: DraftComposition, signedAt: number }
}

// SDK.PREVIEW-3
const hand = (listener: Listener, draft?: DraftComposition): void => {
  try {
    listener.show(draft)
  } catch (error) {
    console.error(error)
  }
}

const isStillDue = (followed: FollowedComposition, listener: Listener, draft: DraftComposition): boolean =>
  followed.held?.composition === draft && followed.listeners.has(listener)

const handOut = (followed: FollowedComposition, draft: DraftComposition): void => {
  for (const listener of [...followed.listeners]) {
    if (isStillDue(followed, listener, draft)) hand(listener, draft)
  }
}

const takeBack = (followed: FollowedComposition): void => {
  if (followed.held === undefined) return
  followed.held = undefined
  for (const listener of [...followed.listeners]) hand(listener)
}

// SDK.PREVIEW-2, SDK.PREVIEW-3
const createDraftBoard = (): DraftBoard => {
  const compositions = new Map<string, FollowedComposition>()
  const hooks = new Set<(name: string) => void>()
  const shownHooks = new Set<(name: string) => void>()

  const compositionNamed = (name: string): FollowedComposition => {
    const followed = compositions.get(name) ?? { listeners: new Set<Listener>() }
    compositions.set(name, followed)
    return followed
  }

  const unfollow = (name: string, listener: Listener): void => {
    const followed = compositions.get(name)
    if (followed?.listeners.delete(listener) !== true) return
    if (followed.listeners.size === 0) compositions.delete(name)
  }

  return {
    follow: (name, show) => {
      const listener = { show }
      const followed = compositionNamed(name)
      followed.listeners.add(listener)
      for (const hook of hooks) hook(name)
      if (followed.held !== undefined) hand(listener, followed.held.composition)
      return () => { unfollow(name, listener) }
    },
    follows: name => compositions.has(name),
    followed: () => [...compositions.keys()],
    isSuperseded: (name, signedAt) => signedAt < (compositions.get(name)?.held?.signedAt ?? 0),
    show: (composition, signedAt) => {
      const followed = compositions.get(composition.name)
      if (followed === undefined) return
      followed.held = { composition, signedAt }
      handOut(followed, composition)
      for (const hook of [...shownHooks]) hook(composition.name)
    },
    shown: () => [...compositions.entries()].filter(([, followed]) => followed.held !== undefined).map(([name]) => name),
    onshow: hook => {
      shownHooks.add(hook)
      return () => { shownHooks.delete(hook) }
    },
    discard: () => {
      for (const followed of [...compositions.values()]) takeBack(followed)
    },
    onfollow: hook => {
      hooks.add(hook)
      return () => { hooks.delete(hook) }
    }
  }
}

export { createDraftBoard }
export type { DraftBoard, DraftComposition, ShowDraft }
