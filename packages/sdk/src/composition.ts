import { UnreachableError, type Verifier } from './verify/client.js'
import type { ReadableCompositionNode } from './verify/compositionTree.js'
import { resolveTree, type DocumentResolvers, type ResolvedNode } from './execute/resolve.js'

/**
 * Why a composition is not shown: nothing is published under the name, what is published is refused, or it
 * could not be read.
 */
type CompositionFailureKind = 'absent' | 'refused' | 'unreachable'

/** A composition read by name, as plain data. */
type Composition =
  | { ok: true, name: string, root: ResolvedNode }
  | { ok: false, name: string, kind: CompositionFailureKind, reason: string }

const failedComposition = (name: string, kind: CompositionFailureKind, reason: string): Composition =>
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

// SDK.RESOLVE-4
const answeringOutages = async (name: string, read: () => Promise<Composition>): Promise<Composition> => {
  try {
    return await read()
  } catch (error) {
    if (!(error instanceof UnreachableError)) throw error
    return failedComposition(name, 'unreachable', unreachableReason(error))
  }
}

const resolvedComposition = async (
  verifier: Verifier, name: string, tree: ReadableCompositionNode, documents: DocumentResolvers,
  platforms: readonly string[]
): Promise<Composition> => {
  const resolved = await resolveTree(verifier, tree, documents, platforms)
  if (!resolved.ok) return failedComposition(name, 'refused', resolved.reason)
  return { ok: true, name, root: resolved.value }
}

// SDK.RESOLVE-4, SDK.PREVIEW-3
const compositionOfTree = async (
  verifier: Verifier, name: string, tree: ReadableCompositionNode, documents: DocumentResolvers,
  platforms: readonly string[]
): Promise<Composition> =>
  await answeringOutages(name, async () =>
    await resolvedComposition(verifier, name, tree, namingOutages(documents), platforms))

const publishedComposition = async (
  verifier: Verifier, name: string, documents: DocumentResolvers, platforms: readonly string[]
): Promise<Composition> => {
  const tree = await verifier.compositionTree(name)
  if (tree === undefined) return failedComposition(name, 'absent', `composition-absent: nothing is published as '${name}'`)
  if (!tree.valid) return failedComposition(name, 'refused', tree.reason)
  return await compositionOfTree(verifier, name, tree.value, documents, platforms)
}

// SDK.RESOLVE-4
const readComposition = async (
  verifier: Verifier, name: string, documents: DocumentResolvers, platforms: readonly string[]
): Promise<Composition> =>
  await answeringOutages(name, async () => await publishedComposition(verifier, name, documents, platforms))

export { readComposition, compositionOfTree, unreachableReason }
export type { Composition, CompositionFailureKind }
