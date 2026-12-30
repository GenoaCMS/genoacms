import type { JsonValue } from './canonical.js'
// SDK.PUBLICATION-1
import type { ComponentType } from './publication.js'

// SDK.READ-2, SDK.READ-3

const COMPOSITION_TREE_DOCUMENT = 'genoacms.compositionTree.v1'

/** A document of one of the consumer's collections, as a composition names it. */
interface DocumentReference {
  collection: string
  id: string
}

type ReadableAttributeValue =
  | boolean
  | number
  | string
  | string[]
  | ReadableCompositionNode[]
  | DocumentReference[]

interface ReadableCompositionNode {
  /**
   * Which node of the composition editor's working tree this is. Present in preview drafts only; a
   * published tree carries none, so production renders no preview attribute (SDK.PREVIEW-5).
   */
  nodeUid?: string
  /** The component's name. For a prebuilt node, what the consumer resolves against its own map. */
  component: string
  /**
   * Which kind of component this is.
   *
   * **Stated by the node, not inferred from what is present.** A prebuilt node used to be the one
   * with no pin; both kinds are pinned now, because a prebuilt component publishes a signed
   * description even though its code stays in the consuming application. Absence therefore
   * distinguishes nothing, and this says which of the two to expect at the publication.
   *
   * A consumer must still check it against the **signed publication**, which says the same thing
   * under a signature. The two are separate documents and only one of them is this one.
   */
  type: ComponentType
  /**
   * Which component this is.
   *
   * Present exactly when `publicationId` is. Together they name the publication: documents are
   * published at `{uid}/{publicationId}`, so either alone is a pin that cannot be resolved.
   */
  uid?: string
  /**
   * The publication this node was pinned to.
   *
   * Absent for a component that was never published, which is a node nothing can be fetched for.
   * Absent, not empty — the two are different documents once signed.
   */
  publicationId?: string
  data: Record<string, ReadableAttributeValue>
}

/**
 * Read, or the reason it could not be.
 *
 * A discriminated result rather than "the value, or a string explaining the problem": a string is a
 * perfectly ordinary attribute value, so the two would be indistinguishable and a component whose
 * heading happened to read `node-not-an-object` would be rejected.
 */
type Read<T> =
  | { ok: true, value: T }
  | { ok: false, reason: string }

const failed = (reason: string): Read<never> => ({ ok: false, reason })

const isRecord = (value: unknown): value is Record<string, JsonValue> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isNonEmptyString = (value: unknown): boolean => typeof value === 'string' && value.length > 0

// SDK.READ-3
const isReference = (value: unknown): value is DocumentReference =>
  isRecord(value) && Object.keys(value).length === 2 && isNonEmptyString(value.collection) && isNonEmptyString(value.id)

// SDK.READ-2, SDK.READ-3
const isReferenceList = (value: unknown): value is DocumentReference[] =>
  Array.isArray(value) && value.length > 0 && value.every(isReference)

const isNodeList = (value: ReadableAttributeValue): value is ReadableCompositionNode[] =>
  Array.isArray(value) && !value.every(member => typeof member === 'string') && !isReferenceList(value)

/** SDK.READ-2: whether a node may carry `nodeUid`, which only a preview draft does. */
interface ReadOptions { allowNodeUid?: boolean }

const readAttributeValue = (value: JsonValue, options: ReadOptions): Read<ReadableAttributeValue> => {
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
    return { ok: true, value }
  }
  if (!Array.isArray(value)) return failed('node-attribute-not-a-value')

  // SDK.READ-2, SDK.READ-3
  if (value.every(member => typeof member === 'string')) {
    return { ok: true, value: value as string[] }
  }
  if (isReferenceList(value)) return { ok: true, value }

  const nodes: ReadableCompositionNode[] = []
  for (const member of value) {
    const node = readNode(member, options)
    if (!node.ok) return node
    nodes.push(node.value)
  }
  return { ok: true, value: nodes }
}

// SDK.READ-2
const readNode = (candidate: JsonValue, options: ReadOptions = {}): Read<ReadableCompositionNode> => {
  if (!isRecord(candidate)) return failed('node-not-an-object')

  const { component, type, uid, publicationId, data, nodeUid } = candidate
  if (typeof component !== 'string' || component.length === 0) return failed('node-missing-component')
  // SDK.READ-2
  if (type !== 'prebuilt' && type !== 'dynamic') return failed('node-unknown-type')
  if (publicationId !== undefined && typeof publicationId !== 'string') return failed('node-publication-id-not-a-string')
  if (uid !== undefined && typeof uid !== 'string') return failed('node-uid-not-a-string')
  // SDK.READ-2
  if ((uid === undefined) !== (publicationId === undefined)) return failed('node-half-pinned')
  // SDK.READ-2
  if (nodeUid !== undefined && !options.allowNodeUid) return failed('node-uid-unexpected')
  if (nodeUid !== undefined && (typeof nodeUid !== 'string' || nodeUid.length === 0)) return failed('node-uid-invalid')
  if (!isRecord(data)) return failed('node-missing-data')

  const read: Record<string, ReadableAttributeValue> = {}
  for (const [name, value] of Object.entries(data)) {
    const attribute = readAttributeValue(value, options)
    if (!attribute.ok) return failed(`${attribute.reason} (at '${name}')`)
    read[name] = attribute.value
  }

  return {
    ok: true,
    value: {
      component,
      type,
      ...(nodeUid === undefined ? {} : { nodeUid: nodeUid as string }),
      ...(uid === undefined ? {} : { uid }),
      ...(publicationId === undefined ? {} : { publicationId }),
      data: read
    }
  }
}

/** Reads a verified payload as a composition tree, or names what is wrong with it. */
const readCompositionTree = (payload: JsonValue): Read<ReadableCompositionNode> => readNode(payload)

/** Every node in a tree, parents before children. What a renderer and a prefetcher both walk. */
const walkTree = function * (root: ReadableCompositionNode): Generator<ReadableCompositionNode> {
  yield root
  for (const value of Object.values(root.data)) {
    if (!isNodeList(value)) continue
    for (const member of value) yield * walkTree(member)
  }
}

/**
 * What a node asks a verifier to fetch, and what it claims to be.
 *
 * The `type` travels with the pin so that the verifier can compare the composition's claim against the
 * publication's own signed one. Both are signed, by different documents, at different times — and it
 * is the disagreement between them that says something has been moved.
 */
interface PublicationPin {
  uid: string
  publicationId: string
  type: ComponentType
}

/**
 * What a tree pins, in the order met — enough to fetch each.
 *
 * **Both kinds are included now.** A prebuilt node used to contribute nothing, because there was
 * nothing published for it; there is now a signed header saying what it accepts, and a consumer that
 * skipped it would go on calling such a component from an unsigned local assumption about its
 * parameter order.
 *
 * A node that was never published contributes nothing, because there is no publication to name.
 */
const pinnedPublications = (root: ReadableCompositionNode): PublicationPin[] =>
  [...walkTree(root)]
    .filter((node): node is ReadableCompositionNode & { uid: string, publicationId: string } =>
      node.uid !== undefined && node.publicationId !== undefined)
    .map(node => ({ uid: node.uid, publicationId: node.publicationId, type: node.type }))

export { COMPOSITION_TREE_DOCUMENT, readCompositionTree, readNode, walkTree, pinnedPublications, isNodeList, isReferenceList }
export type { ReadableCompositionNode, ReadableAttributeValue, DocumentReference, PublicationPin, Read, ReadOptions }
