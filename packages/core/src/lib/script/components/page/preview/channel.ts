import type { SavedPageDraft } from '../draft.server'

const PROTOCOL = 'genoacms.preview.v1'

type PreviewStatus =
  | { kind: 'quiet' }
  | { kind: 'unavailable', reason: string }
  | { kind: 'refused', reason: string }

interface EditorChannelOptions {
  page: string
  origin: string
  host: Pick<Window, 'addEventListener' | 'removeEventListener'>
  frame: () => Pick<Window, 'postMessage'> | null
  newId?: () => string
  onstatus: (status: PreviewStatus) => void
}

interface EditorChannel {
  opened: (draft: SavedPageDraft) => void
  saved: (draft: SavedPageDraft) => void
  unavailable: (reason: string) => void
  close: () => void
}

type Obtained = 'opened' | 'saved'

const QUIET: PreviewStatus = { kind: 'quiet' }

const isSuperseded = (held: SavedPageDraft | undefined, draft: SavedPageDraft): boolean =>
  held !== undefined && draft.signedAt < held.signedAt

const isHeldWhenObtained = (draft: SavedPageDraft, obtained: Obtained): boolean => obtained === 'saved' || !draft.built

/** DRF-3: the draft held once `draft` is obtained. */
const heldAfter = (held: SavedPageDraft | undefined, draft: SavedPageDraft, obtained: Obtained): SavedPageDraft | undefined =>
  !isSuperseded(held, draft) && isHeldWhenObtained(draft, obtained) ? draft : held

const isRecord = (data: unknown): data is Record<string, unknown> => typeof data === 'object' && data !== null

const isPreviewMessage = (data: unknown): data is Record<string, unknown> => isRecord(data) && data.protocol === PROTOCOL

/** DRF-3, DRF-4 */
const openEditorChannel = (options: EditorChannelOptions, initiallyHeld?: SavedPageDraft): EditorChannel => {
  const newId = options.newId ?? (() => crypto.randomUUID())
  let held = initiallyHeld
  let latestId: string | undefined
  let isUnavailable = false
  let closed = false

  const post = (): void => {
    if (held === undefined) return
    latestId = newId()
    options.frame()?.postMessage({ protocol: PROTOCOL, kind: 'draft', id: latestId, draft: held.envelope }, options.origin)
  }

  const obtain = (draft: SavedPageDraft, obtained: Obtained): void => {
    if (closed || isSuperseded(held, draft)) return
    isUnavailable = false
    options.onstatus(QUIET)
    if (!isHeldWhenObtained(draft, obtained)) return
    held = draft
    post()
  }

  const unavailable = (reason: string): void => {
    if (closed) return
    isUnavailable = true
    options.onstatus({ kind: 'unavailable', reason })
  }

  const isAnswerToLatest = (message: Record<string, unknown>): boolean =>
    !isUnavailable && latestId !== undefined && message.id === latestId

  const answered = (message: Record<string, unknown>): void => {
    if (!isAnswerToLatest(message)) return
    if (message.kind === 'accepted') options.onstatus(QUIET)
    if (message.kind === 'refused' && typeof message.reason === 'string') options.onstatus({ kind: 'refused', reason: message.reason })
  }

  const read = (message: Record<string, unknown>): void => {
    if (message.kind === 'ready' && message.page === options.page) post()
    else answered(message)
  }

  const isFromFrame = ({ origin, source }: MessageEvent): boolean => {
    const frame = options.frame()
    return frame !== null && source === frame && origin === options.origin
  }

  const onmessage = (event: Event): void => {
    const message = event as MessageEvent
    if (isFromFrame(message) && isPreviewMessage(message.data)) read(message.data)
  }

  options.host.addEventListener('message', onmessage)

  return {
    opened: draft => { obtain(draft, 'opened') },
    saved: draft => { obtain(draft, 'saved') },
    unavailable,
    close: () => {
      closed = true
      options.host.removeEventListener('message', onmessage)
    }
  }
}

export type { PreviewStatus, EditorChannel, EditorChannelOptions }

export { heldAfter, openEditorChannel }
