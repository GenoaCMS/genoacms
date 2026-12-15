import { acceptDraft, type Accepting } from './accept.js'
import type { DraftBoard } from './board.js'

const PROTOCOL = 'genoacms.preview.v1'
const ORIGIN_ERROR = 'preview origin must be an origin such as https://cms.example.com'

/** Where drafts are accepted from. */
interface PreviewOptions {
  /** The origin of the page editor's window, such as `https://cms.example.com`. */
  origin: string
}

/** What the page editor posts to a site, and what the site posts back. */
type PreviewMessage =
  | { protocol: typeof PROTOCOL, kind: 'draft', id: string, draft: unknown }
  | { protocol: typeof PROTOCOL, kind: 'ready', page: string }
  | { protocol: typeof PROTOCOL, kind: 'accepted', id: string }
  | { protocol: typeof PROTOCOL, kind: 'refused', id: string, reason: string }

type DraftMessage = Extract<PreviewMessage, { kind: 'draft' }>
type Send = (message: PreviewMessage) => void

const parsedURL = (text: string): URL | undefined => {
  try {
    return new URL(text)
  } catch {
    return undefined
  }
}

const isWebOrigin = (origin: string): boolean => {
  const url = parsedURL(origin)
  return url !== undefined && url.origin === origin && ['http:', 'https:'].includes(url.protocol)
}

// PRV-2
const requireOrigin = ({ origin }: PreviewOptions): void => {
  if (!isWebOrigin(origin)) throw new TypeError(ORIGIN_ERROR)
}

// PRV-2
const framedWindow = (): Window | undefined =>
  typeof window === 'undefined' || window.parent === null || window.parent === window ? undefined : window

const isDraftMessage = (data: unknown): data is DraftMessage => {
  const message = data as Partial<DraftMessage> | null | undefined
  return message?.protocol === PROTOCOL && message.kind === 'draft' && typeof message.id === 'string'
}

const sendingTo = (framed: Window, origin: string): Send =>
  message => { framed.parent.postMessage(message, origin) }

const announcingWith = (send: Send) => (page: string): void => {
  send({ protocol: PROTOCOL, kind: 'ready', page })
}

const answeringWith = (accepting: Accepting, send: Send) => async ({ id, draft }: DraftMessage): Promise<void> => {
  const answer = await acceptDraft(accepting, draft)
  if (answer !== undefined) send({ protocol: PROTOCOL, id, ...answer })
}

// PRV-2
const draftsFrom = (framed: Window, origin: string, receive: (message: DraftMessage) => unknown) =>
  (event: MessageEvent): void => {
    if (event.source !== framed.parent || event.origin !== origin) return
    if (isDraftMessage(event.data)) receive(event.data)
  }

const listenTo = (framed: Window, listener: (event: MessageEvent) => void): (() => void) => {
  framed.addEventListener('message', listener)
  return () => { framed.removeEventListener('message', listener) }
}

const announceShown = (board: DraftBoard, announce: (name: string) => void): (() => void) => {
  const unhook = board.onfollow(announce)
  board.followed().forEach(announce)
  return unhook
}

const openIn = (framed: Window, accepting: Omit<Accepting, 'isOpen'>, origin: string): (() => void) => {
  let open = true
  const send = sendingTo(framed, origin)
  const answer = answeringWith({ ...accepting, isOpen: () => open }, send)
  const unlisten = listenTo(framed, draftsFrom(framed, origin, answer))
  const unhook = announceShown(accepting.board, announcingWith(send))
  return () => {
    if (!open) return
    open = false
    unlisten()
    unhook()
    accepting.board.discard()
  }
}

// PRV-2
const openChannel = (accepting: Omit<Accepting, 'isOpen'>, options: PreviewOptions): (() => void) => {
  requireOrigin(options)
  const framed = framedWindow()
  return framed === undefined ? () => {} : openIn(framed, accepting, options.origin)
}

export { openChannel, requireOrigin }
export type { PreviewOptions, PreviewMessage }
