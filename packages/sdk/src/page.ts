import { UnreachableError, type Verifier } from './verify/client.js'
import type { ReadablePageNode } from './verify/pageTree.js'
import { resolveTree, type DocumentResolvers, type ResolvedNode } from './execute/resolve.js'

/**
 * Why a page is not shown: nothing is published under the name, what is published is refused, or it
 * could not be read.
 */
type PageFailureKind = 'absent' | 'refused' | 'unreachable'

/** A page read by name, as plain data. */
type Page =
  | { ok: true, name: string, root: ResolvedNode }
  | { ok: false, name: string, kind: PageFailureKind, reason: string }

const failedPage = (name: string, kind: PageFailureKind, reason: string): Page =>
  ({ ok: false, name, kind, reason })

const namedOutage = (error: unknown, collection: string, id: string): unknown =>
  error instanceof UnreachableError
    ? new UnreachableError('resolver-failed', `${collection}/${id}: ${error.reason}: ${error.message}`)
    : error

const namingOutage = (documents: DocumentResolvers, collection: string) => async (id: string): Promise<unknown> => {
  try {
    return await documents[collection](id)
  } catch (error) {
    throw namedOutage(error, collection, id)
  }
}

const namingOutages = (documents: DocumentResolvers): DocumentResolvers =>
  Object.fromEntries(Object.entries(documents).map(([collection, resolver]) =>
    [collection, typeof resolver === 'function' ? namingOutage(documents, collection) : resolver]))

const unreachableReason = (error: UnreachableError): string => `${error.reason}: ${error.message}`

// RSL-4
const answeringOutages = async (name: string, read: () => Promise<Page>): Promise<Page> => {
  try {
    return await read()
  } catch (error) {
    if (!(error instanceof UnreachableError)) throw error
    return failedPage(name, 'unreachable', unreachableReason(error))
  }
}

const resolvedPage = async (
  verifier: Verifier, name: string, tree: ReadablePageNode, documents: DocumentResolvers
): Promise<Page> => {
  const resolved = await resolveTree(verifier, tree, documents)
  if (!resolved.ok) return failedPage(name, 'refused', resolved.reason)
  return { ok: true, name, root: resolved.value }
}

/** A verified tree as a page, published or drafted. */
const pageOfTree = async (
  verifier: Verifier, name: string, tree: ReadablePageNode, documents: DocumentResolvers
): Promise<Page> =>
  await answeringOutages(name, async () => await resolvedPage(verifier, name, tree, namingOutages(documents)))

const publishedPage = async (verifier: Verifier, name: string, documents: DocumentResolvers): Promise<Page> => {
  const tree = await verifier.pageTree(name)
  if (tree === undefined) return failedPage(name, 'absent', `page-absent: nothing is published as '${name}'`)
  if (!tree.valid) return failedPage(name, 'refused', tree.reason)
  return await pageOfTree(verifier, name, tree.value, documents)
}

// RSL-4
const readPage = async (verifier: Verifier, name: string, documents: DocumentResolvers): Promise<Page> =>
  await answeringOutages(name, async () => await publishedPage(verifier, name, documents))

export { readPage, pageOfTree, unreachableReason }
export type { Page, PageFailureKind }
