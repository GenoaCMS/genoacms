import { acceptDraft, rememberingDocuments, type Accepting } from './accept.js'
import type { DraftBoard } from './board.js'
import { attachPreviewInspector, type Inspector } from './inspect.js'
import type { SelectionBoard } from './selection.js'

const PROTOCOL = 'genoacms.preview.v1'
const ORIGIN_ERROR = 'preview origin must be an origin such as https://cms.example.com'

/** Where drafts are accepted from. */
interface PreviewOptions {
  /** The origin of the composition editor's window, such as `https://cms.example.com`. */
  origin: string
}

/** What the composition editor posts to a site, and what the site posts back. */
type PreviewMessage =
  | { protocol: typeof PROTOCOL, kind: 'draft', id: string, draft: unknown, grant: unknown }
  | { protocol: typeof PROTOCOL, kind: 'highlight', composition: string, nodeUid: string | null }
  | { protocol: typeof PROTOCOL, kind: 'ready', composition: string }
  | { protocol: typeof PROTOCOL, kind: 'accepted', id: string }
  | { protocol: typeof PROTOCOL, kind: 'refused', id: string, reason: string }
  | { protocol: typeof PROTOCOL, kind: 'select', composition: string, nodeUid: string }

type DraftMessage = Extract<PreviewMessage, { kind: 'draft' }>
type HighlightMessage = Extract<PreviewMessage, { kind: 'highlight' }>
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

// SDK.PREVIEW-2
const requireOrigin = ({ origin }: PreviewOptions): void => {
  if (!isWebOrigin(origin)) throw new TypeError(ORIGIN_ERROR)
}

// SDK.PREVIEW-2
const framedWindow = (): Window | undefined =>
  typeof window === 'undefined' || window.parent === null || window.parent === window ? undefined : window

const isDraftMessage = (data: unknown): data is DraftMessage => {
  const message = data as Partial<DraftMessage> | null | undefined
  return message?.protocol === PROTOCOL && message.kind === 'draft' && typeof message.id === 'string'
}

const sendingTo = (framed: Window, origin: string): Send =>
  message => { framed.parent.postMessage(message, origin) }

const announcingWith = (send: Send) => (composition: string): void => {
  send({ protocol: PROTOCOL, kind: 'ready', composition })
}

const isHighlightMessage = (data: unknown): data is HighlightMessage => {
  const message = data as Partial<HighlightMessage> | null | undefined
  return message?.protocol === PROTOCOL && message.kind === 'highlight' && typeof message.composition === 'string' &&
    (message.nodeUid === null || typeof message.nodeUid === 'string')
}

const answeringWith = (accepting: Accepting, send: Send) => async ({ id, draft, grant }: DraftMessage): Promise<void> => {
  const answer = await acceptDraft(accepting, draft, grant)
  if (answer !== undefined) send({ protocol: PROTOCOL, id, ...answer })
}

// SDK.PREVIEW-2, SDK.PREVIEW-5
const messagesFrom = (
  framed: Window, origin: string, receive: { draft: (message: DraftMessage) => unknown, highlight: (message: HighlightMessage) => unknown }
) => (event: MessageEvent): void => {
  if (event.source !== framed.parent || event.origin !== origin) return
  if (isDraftMessage(event.data)) receive.draft(event.data)
  else if (isHighlightMessage(event.data)) receive.highlight(event.data)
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

/** What an open channel offers its owner. */
interface OpenChannel {
  close: () => void
  /** SDK.PREVIEW-5: tells the editor which node of `composition` the visitor chose. */
  select: (composition: string, nodeUid: string) => void
}

const noChannel: OpenChannel = { close: () => {}, select: () => {} }

const selectingWith = (send: Send, isOpen: () => boolean) => (composition: string, nodeUid: string): void => {
  if (isOpen()) send({ protocol: PROTOCOL, kind: 'select', composition, nodeUid })
}

const closingWith = (steps: Array<() => void>, finish: () => void): (() => void) => {
  let open = true
  return () => {
    if (!open) return
    open = false
    for (const step of steps) step()
    finish()
  }
}

// SDK.PREVIEW-6
type ChannelAccepting = Omit<Accepting, 'isOpen'> & { selection: SelectionBoard }

const openIn = (framed: Window, accepting: ChannelAccepting, origin: string): OpenChannel => {
  let open = true
  const send = sendingTo(framed, origin)
  const select = selectingWith(send, () => open)
  const remembering = { ...accepting, documents: rememberingDocuments(accepting.documents) }
  const inspector: Inspector = attachPreviewInspector({ board: accepting.board, select })
  const answer = answeringWith({ ...remembering, isOpen: () => open }, send)
  const highlight = ({ composition, nodeUid }: HighlightMessage): void => {
    inspector.highlight(composition, nodeUid)
    accepting.selection.highlight(composition, nodeUid)
  }
  const unlisten = listenTo(framed, messagesFrom(framed, origin, { draft: answer, highlight }))
  const unhook = announceShown(accepting.board, announcingWith(send))
  const close = closingWith([() => { open = false }, unlisten, unhook, inspector.close], () => {
    accepting.board.discard()
    accepting.selection.clear()
  })
  return { close, select }
}

// SDK.PREVIEW-2
const openChannel = (accepting: ChannelAccepting, options: PreviewOptions): OpenChannel => {
  requireOrigin(options)
  const framed = framedWindow()
  return framed === undefined ? noChannel : openIn(framed, accepting, options.origin)
}

export { openChannel, requireOrigin }
export type { PreviewOptions, PreviewMessage, OpenChannel }
