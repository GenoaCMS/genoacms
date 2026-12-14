import type { Page } from '../page.js'

/** A draft as a page. */
type DraftPage = Extract<Page, { ok: true }>

/** Shows a draft, or, given nothing, the published page again. */
type ShowDraft = (draft?: DraftPage) => void

/** The pages one hoisted SDK shows, and the drafts held for them. */
interface DraftBoard {
  follow: (name: string, show: ShowDraft) => () => void
  follows: (name: string) => boolean
  followed: () => string[]
  isSuperseded: (name: string, signedAt: number) => boolean
  show: (page: DraftPage, signedAt: number) => void
  discard: () => void
  onfollow: (hook: (name: string) => void) => () => void
}

interface Listener { show: ShowDraft }

interface FollowedPage {
  listeners: Set<Listener>
  held?: { page: DraftPage, signedAt: number }
}

// PRV-3
const hand = (listener: Listener, draft?: DraftPage): void => {
  try {
    listener.show(draft)
  } catch (error) {
    console.error(error)
  }
}

const isStillDue = (followed: FollowedPage, listener: Listener, draft: DraftPage): boolean =>
  followed.held?.page === draft && followed.listeners.has(listener)

const handOut = (followed: FollowedPage, draft: DraftPage): void => {
  for (const listener of [...followed.listeners]) {
    if (isStillDue(followed, listener, draft)) hand(listener, draft)
  }
}

const takeBack = (followed: FollowedPage): void => {
  if (followed.held === undefined) return
  followed.held = undefined
  for (const listener of [...followed.listeners]) hand(listener)
}

// PRV-2, PRV-3
const createDraftBoard = (): DraftBoard => {
  const pages = new Map<string, FollowedPage>()
  const hooks = new Set<(name: string) => void>()

  const pageNamed = (name: string): FollowedPage => {
    const followed = pages.get(name) ?? { listeners: new Set<Listener>() }
    pages.set(name, followed)
    return followed
  }

  const unfollow = (name: string, listener: Listener): void => {
    const followed = pages.get(name)
    if (followed?.listeners.delete(listener) !== true) return
    if (followed.listeners.size === 0) pages.delete(name)
  }

  return {
    follow: (name, show) => {
      const listener = { show }
      const followed = pageNamed(name)
      followed.listeners.add(listener)
      for (const hook of hooks) hook(name)
      if (followed.held !== undefined) hand(listener, followed.held.page)
      return () => { unfollow(name, listener) }
    },
    follows: name => pages.has(name),
    followed: () => [...pages.keys()],
    isSuperseded: (name, signedAt) => signedAt < (pages.get(name)?.held?.signedAt ?? 0),
    show: (page, signedAt) => {
      const followed = pages.get(page.name)
      if (followed === undefined) return
      followed.held = { page, signedAt }
      handOut(followed, page)
    },
    discard: () => {
      for (const followed of [...pages.values()]) takeBack(followed)
    },
    onfollow: hook => {
      hooks.add(hook)
      return () => { hooks.delete(hook) }
    }
  }
}

export { createDraftBoard }
export type { DraftBoard, DraftPage, ShowDraft }
