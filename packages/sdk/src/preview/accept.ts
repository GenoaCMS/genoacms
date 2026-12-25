import { UnreachableError, type Verifier } from '../verify/client.js'
import type { PageDraft } from '../verify/pageDraft.js'
import type { Read } from '../verify/pageTree.js'
import type { DocumentResolvers } from '../execute/resolve.js'
import type { Viewed } from '../execute/renderer.js'
import { pageOfTree, unreachableReason } from '../page.js'
import type { DraftBoard, DraftPage } from './board.js'

// SDK.PREVIEW-3
interface Accepting {
  verifier: Verifier
  documents: DocumentResolvers
  board: DraftBoard
  view: (page: DraftPage) => Viewed
  isOpen: () => boolean
}

// SDK.PREVIEW-2, SDK.PREVIEW-3
type Answer = { kind: 'accepted' } | { kind: 'refused', reason: string } | undefined

const refused = (reason: string): Answer => ({ kind: 'refused', reason })

// SDK.PREVIEW-1, SDK.PREVIEW-4
const verifiedDraft = async (verifier: Verifier, candidate: unknown, grant: unknown): Promise<Read<PageDraft>> => {
  const verdict = await verifier.pageDraft(candidate, grant)
  return verdict.valid ? { ok: true, value: verdict.value } : { ok: false, reason: verdict.reason }
}

const boardRefusal = (board: DraftBoard, { name, signedAt }: PageDraft): string | undefined => {
  if (!board.follows(name)) return `preview-page-not-shown: '${name}'`
  if (board.isSuperseded(name, signedAt)) return `preview-draft-superseded: '${name}'`
  return undefined
}

// SDK.RESOLVE-1, SDK.RESOLVE-3
const resolvedDraft = async (
  { verifier, documents }: Accepting, { name, root }: PageDraft
): Promise<Read<DraftPage>> => {
  const page = await pageOfTree(verifier, name, root, documents)
  return page.ok ? { ok: true, value: page } : { ok: false, reason: page.reason }
}

// SDK.RENDER-3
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

// SDK.PREVIEW-3
const judge = async (accepting: Accepting, candidate: unknown, grant: unknown): Promise<Answer> => {
  const draft = await verifiedDraft(accepting.verifier, candidate, grant)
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

const acceptDraft = async (accepting: Accepting, candidate: unknown, grant: unknown): Promise<Answer> => {
  const answer = await judge(accepting, candidate, grant).catch(error => refused(failureReason(error)))
  return accepting.isOpen() ? answer : undefined
}

/**
 * SDK.PREVIEW-3: the resolvers, each remembering what it read until the channel that wraps them closes.
 * A read that failed is not remembered, so the next draft asks again.
 */
const rememberingDocuments = (documents: DocumentResolvers): DocumentResolvers =>
  Object.fromEntries(Object.entries(documents).map(([collection, resolve]) => {
    const reads = new Map<string, Promise<unknown>>()
    return [collection, async (id: string): Promise<unknown> => {
      const known = reads.get(id)
      if (known !== undefined) return await known
      const read = resolve(id)
      reads.set(id, read)
      read.catch(() => { reads.delete(id) })
      return await read
    }]
  }))

export { acceptDraft, rememberingDocuments }
export type { Accepting, Answer }
