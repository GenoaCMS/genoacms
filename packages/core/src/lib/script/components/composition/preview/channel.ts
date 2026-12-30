import type { SignedEnvelope } from '#lib/script/signing/envelope.js'

const PROTOCOL = 'genoacms.preview.v1'

/** COMPONENTS.PREVIEW-3: a locally signed draft with the grant that lets the frame verify it. */
interface PreviewDraft {
  envelope: SignedEnvelope
  grant: SignedEnvelope
  signedAt: number
  built: boolean
}

type PreviewStatus =
  | { kind: 'quiet' }
  | { kind: 'unavailable', reason: string }
  | { kind: 'refused', reason: string }

interface EditorChannelOptions {
  composition: string
  origin: string
  host: Pick<Window, 'addEventListener' | 'removeEventListener'>
  frame: () => Pick<Window, 'postMessage'> | null
  newId?: () => string
  onstatus: (status: PreviewStatus) => void
  onselect?: (nodeUid: string) => void
}

interface EditorChannel {
  opened: (draft: PreviewDraft) => void
  saved: (draft: PreviewDraft) => void
  highlight: (nodeUid: string | null) => void
  unavailable: (reason: string) => void
  halted: (reason: string) => void
  close: () => void
}

type Obtained = 'opened' | 'saved'

const QUIET: PreviewStatus = { kind: 'quiet' }

const isSuperseded = (held: PreviewDraft | undefined, draft: PreviewDraft): boolean =>
  held !== undefined && draft.signedAt < held.signedAt

const isHeldWhenObtained = (draft: PreviewDraft, obtained: Obtained): boolean => obtained === 'saved' || !draft.built

/** COMPONENTS.PREVIEW-3: the draft held once `draft` is obtained. */
const heldAfter = (held: PreviewDraft | undefined, draft: PreviewDraft, obtained: Obtained): PreviewDraft | undefined =>
  !isSuperseded(held, draft) && isHeldWhenObtained(draft, obtained) ? draft : held

const isRecord = (data: unknown): data is Record<string, unknown> => typeof data === 'object' && data !== null

const isPreviewMessage = (data: unknown): data is Record<string, unknown> => isRecord(data) && data.protocol === PROTOCOL

/** COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4 */
const openEditorChannel = (options: EditorChannelOptions, initiallyHeld?: PreviewDraft): EditorChannel => {
  const newId = options.newId ?? (() => crypto.randomUUID())
  let held = initiallyHeld
  let latestId: string | undefined
  let isUnavailable = false
  let closed = false

  const post = (): void => {
    if (held === undefined) return
    latestId = newId()
    options.frame()?.postMessage({ protocol: PROTOCOL, kind: 'draft', id: latestId, draft: held.envelope, grant: held.grant }, options.origin)
  }

  const obtain = (draft: PreviewDraft, obtained: Obtained): void => {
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

  const halted = (reason: string): void => {
    held = undefined
    unavailable(reason)
  }

  const isAnswerToLatest = (message: Record<string, unknown>): boolean =>
    !isUnavailable && latestId !== undefined && message.id === latestId

  const answered = (message: Record<string, unknown>): void => {
    if (!isAnswerToLatest(message)) return
    if (message.kind === 'accepted') options.onstatus(QUIET)
    if (message.kind === 'refused' && typeof message.reason === 'string') options.onstatus({ kind: 'refused', reason: message.reason })
  }

  const selected = (message: Record<string, unknown>): void => {
    if (message.composition !== options.composition || typeof message.nodeUid !== 'string' || message.nodeUid === '') return
    options.onselect?.(message.nodeUid)
  }

  const read = (message: Record<string, unknown>): void => {
    if (message.kind === 'ready' && message.composition === options.composition) post()
    else if (message.kind === 'select') selected(message)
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
    highlight: nodeUid => {
      if (closed) return
      options.frame()?.postMessage({ protocol: PROTOCOL, kind: 'highlight', composition: options.composition, nodeUid }, options.origin)
    },
    unavailable,
    halted,
    close: () => {
      closed = true
      options.host.removeEventListener('message', onmessage)
    }
  }
}

export type { PreviewDraft, PreviewStatus, EditorChannel, EditorChannelOptions }

export { heldAfter, openEditorChannel }
