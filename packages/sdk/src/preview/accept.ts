import { UnreachableError, type Verifier } from '../verify/client.js'
import type { PageDraft } from '../verify/pageDraft.js'
import type { Read } from '../verify/pageTree.js'
import type { DocumentResolvers } from '../execute/resolve.js'
import type { Viewed } from '../execute/renderer.js'
import { pageOfTree, unreachableReason } from '../page.js'
import type { DraftBoard, DraftPage } from './board.js'

/** What a draft is judged with, and shown on. */
interface Accepting {
  verifier: Verifier
  documents: DocumentResolvers
  board: DraftBoard
  view: (page: DraftPage) => Viewed
  isOpen: () => boolean
}

/** What the sender of a draft is told, nothing once the channel is closed. */
type Answer = { kind: 'accepted' } | { kind: 'refused', reason: string } | undefined

const refused = (reason: string): Answer => ({ kind: 'refused', reason })

// PRV-1
const verifiedDraft = async (verifier: Verifier, candidate: unknown): Promise<Read<PageDraft>> => {
  const verdict = await verifier.pageDraft(candidate)
  return verdict.valid ? { ok: true, value: verdict.value } : { ok: false, reason: verdict.reason }
}

const boardRefusal = (board: DraftBoard, { name, signedAt }: PageDraft): string | undefined => {
  if (!board.follows(name)) return `preview-page-not-shown: '${name}'`
  if (board.isSuperseded(name, signedAt)) return `preview-draft-superseded: '${name}'`
  return undefined
}

// RSL-1, RSL-3
const resolvedDraft = async (
  { verifier, documents }: Accepting, { name, root }: PageDraft
): Promise<Read<DraftPage>> => {
  const page = await pageOfTree(verifier, name, root, documents)
  return page.ok ? { ok: true, value: page } : { ok: false, reason: page.reason }
}

// RND-3
const viewRefusal = ({ view }: Accepting, page: DraftPage): string | undefined => {
  const viewed = view(page)
  return viewed.ok ? undefined : viewed.reason
}

const showUnlessRefused = (accepting: Accepting, draft: PageDraft, page: DraftPage): Answer => {
  const refusal = viewRefusal(accepting, page) ?? boardRefusal(accepting.board, draft)
  if (refusal !== undefined) return refused(refusal)
  accepting.board.show(page, draft.signedAt)
  return { kind: 'accepted' }
}

// PRV-3
const judge = async (accepting: Accepting, candidate: unknown): Promise<Answer> => {
  const draft = await verifiedDraft(accepting.verifier, candidate)
  if (!draft.ok) return refused(draft.reason)
  const early = boardRefusal(accepting.board, draft.value)
  if (early !== undefined) return refused(early)
  const page = await resolvedDraft(accepting, draft.value)
  if (!page.ok) return refused(page.reason)
  if (!accepting.isOpen()) return undefined
  return showUnlessRefused(accepting, draft.value, page.value)
}

const failureReason = (error: unknown): string => {
  if (error instanceof UnreachableError) return unreachableReason(error)
  console.error(error)
  return `preview-failed: ${String(error)}`
}

const acceptDraft = async (accepting: Accepting, candidate: unknown): Promise<Answer> => {
  const answer = await judge(accepting, candidate).catch(error => refused(failureReason(error)))
  return accepting.isOpen() ? answer : undefined
}

export { acceptDraft }
export type { Accepting, Answer }
