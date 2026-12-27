import { attributeNames, attributeProps } from '../verify/publication.js'
import { walkTree, isNodeList, isReferenceList } from '../verify/compositionTree.js'
import type { Verifier } from '../verify/client.js'
import type {
  AttributeProp, ComponentPublication, PublishedExecutable
} from '../verify/publication.js'
import type { ReadableCompositionNode, DocumentReference } from '../verify/compositionTree.js'

// SDK.RESOLVE-1, SDK.D-1, SDK.D-2

/** One value a resolved node carries. */
type ResolvedValue =
  | boolean
  | number
  | string
  | readonly string[]
  | readonly ResolvedNode[]
  | readonly unknown[]

/** How the consumer reads a referenced document: one resolver per collection, called with its id. */
type DocumentResolvers = Record<string, (id: string) => Promise<unknown>>

interface ResolvedNodeBase {
  /**
   * What the **composition** called this component.
   *
   * For reporting, and not for resolving anything: it carries whatever the component was named when
   * the composition was built. Use `name` to look a component up.
   */
  component: string
  /**
   * The name the **publication** carries — what a consumer's component map is keyed by.
   *
   * A publication is immutable, so the name it was released under never changes. The composition's name
   * does, whenever somebody renames the component, and the two then differ legitimately.
   */
  name: string
  uid: string
  publicationId: string
  /** Which node of the editor's working tree this is, in a preview draft only (SDK.PREVIEW-5). */
  nodeUid?: string
}

/** A node of a component the consuming application supplies. */
interface ResolvedPrebuiltNode extends ResolvedNodeBase {
  type: 'prebuilt'
  /** Keyed by prop name (SDK.PUBLICATION-2). */
  values: Record<string, ResolvedValue>
  /** The keys of `values` that hold child nodes. */
  slots: string[]
  executable?: never
}

/** A node of a component written in the CMS. */
interface ResolvedDynamicNode extends ResolvedNodeBase {
  type: 'dynamic'
  /** In parameter order (SDK.PUBLICATION-2). */
  values: ResolvedValue[]
  /** The indices of `values` that hold child nodes. */
  slots: number[]
  /** The bundle this runtime will run. A wrapper renders such a subtree through the DOM renderer. */
  executable: PublishedExecutable
}

/**
 * One node, verified and ready to be rendered by anything.
 *
 * `values` is already bound to what the component takes, so a renderer never consults
 * `attributeOrder` itself and never sees the composition's keys. It is plain data: whether a value is a slot
 * travels with it, in `slots`.
 */
type ResolvedNode = ResolvedPrebuiltNode | ResolvedDynamicNode

type Resolution =
  | { ok: true, value: ResolvedNode }
  | { ok: false, reason: string }

// SDK.RESOLVE-1
type BoundValues =
  | { ok: true, values: ResolvedValue[], slots: number[] }
  | { ok: false, reason: string }

// SDK.PUBLICATION-1
type Publication =
  | { ok: true, value: { publication: ComponentPublication, executable?: PublishedExecutable } }
  | { ok: false, reason: string }

const refuse = (reason: string): Resolution => ({ ok: false, reason })

const ignoreUntilAwaited = (): void => {}

// SDK.RESOLVE-3
const documentList = (documents: unknown[]): readonly unknown[] =>
  Object.freeze(documents.filter(document => document !== undefined))

// SDK.RESOLVE-3
const missingResolvers = (tree: ReadableCompositionNode, documents: DocumentResolvers): string[] => {
  const referenced = [...walkTree(tree)]
    .flatMap(node => Object.values(node.data).filter(isReferenceList).flat())
    .map(reference => reference.collection)
  return [...new Set(referenced)]
    .filter(collection => !Object.hasOwn(documents, collection) || typeof documents[collection] !== 'function')
}

// SDK.RESOLVE-3
const documentRequests = (documents: DocumentResolvers): (reference: DocumentReference) => Promise<unknown> => {
  const requests = new Map<string, Promise<unknown>>()
  return async ({ collection, id }) => {
    const key = JSON.stringify([collection, id])
    const request = requests.get(key) ?? (async () => await documents[collection](id))()
    requests.set(key, request)
    return await request
  }
}

// SDK.RESOLVE-2
const slotValues = (node: ResolvedNode): ReadonlyArray<readonly ResolvedNode[]> =>
  node.type === 'prebuilt'
    ? node.slots.map(prop => node.values[prop] as readonly ResolvedNode[])
    : node.slots.map(index => node.values[index] as readonly ResolvedNode[])

const childrenOf = (node: ResolvedNode): ResolvedNode[] => slotValues(node).flat()

/** Every published name a resolved tree asks for, each once, in the order first met. */
const componentsUsed = (root: ResolvedNode): string[] => {
  const names: string[] = []
  const walk = (node: ResolvedNode): void => {
    if (!names.includes(node.name)) names.push(node.name)
    childrenOf(node).forEach(walk)
  }
  walk(root)
  return names
}

/**
 * The names a tree needs that a consumer has not supplied.
 *
 * **Here rather than in each wrapper**, because the rule that goes with it is easy to get wrong in a
 * way nothing reveals: a composition naming a component the consumer does not have must be **refused**, not
 * rendered with a gap. A missing component is not a fault in the composition — it is an application that has
 * not been given the components the composition is built from, and dropping the section would serve a composition
 * quietly missing part of itself.
 *
 * Dynamic components are skipped: their code came from the CMS, so a consumer is not expected to
 * supply anything for them.
 */
const missingComponents = (root: ResolvedNode, supplied: Iterable<string>): string[] => {
  const available = new Set(supplied)
  const wanted = componentsUsed(root)
  const dynamic = new Set<string>()
  const walk = (node: ResolvedNode): void => {
    if (node.type === 'dynamic') dynamic.add(node.name)
    childrenOf(node).forEach(walk)
  }
  walk(root)
  return wanted.filter(name => !dynamic.has(name) && !available.has(name))
}

// SDK.RESOLVE-1, SDK.D-3
const resolveTree = async (
  verifier: Verifier, tree: ReadableCompositionNode, documents: DocumentResolvers
): Promise<Resolution> => {
  const missing = missingResolvers(tree, documents)
  if (missing.length > 0) {
    return refuse(`document-resolver-missing: ${missing.map(collection => `'${collection}'`).join(', ')}`)
  }

  const documentFor = documentRequests(documents)

  // SDK.RESOLVE-3
  const documentsFor = async (references: DocumentReference[]): Promise<readonly unknown[]> => {
    const answered: unknown[] = []
    for (const reference of references) answered.push(await documentFor(reference))
    return documentList(answered)
  }

  // SDK.RESOLVE-1, SDK.D-3
  const cache = new Map<string, Promise<Publication>>()

  const publicationFor = async (node: ReadableCompositionNode): Promise<Publication> => {
    if (node.uid === undefined || node.publicationId === undefined) {
      return {
        ok: false,
        reason: `node-unpublished: '${node.component}' was never published, so nothing can be run for it`
      }
    }

    const key = `${node.uid}/${node.publicationId}`
    const remembered = cache.get(key)
    if (remembered !== undefined) return await remembered

    const pending = fetchPublication(node, node.uid, node.publicationId)
    cache.set(key, pending)
    return await pending
  }

  const startFetching = (node: ReadableCompositionNode): void => {
    publicationFor(node).catch(ignoreUntilAwaited)
    for (const value of Object.values(node.data)) {
      if (isNodeList(value)) value.forEach(startFetching)
      if (isReferenceList(value)) value.forEach(requestDocument)
    }
  }

  const requestDocument = (reference: DocumentReference): void => {
    documentFor(reference).catch(ignoreUntilAwaited)
  }

  const fetchPublication = async (
    node: ReadableCompositionNode, uid: string, publicationId: string
  ): Promise<Publication> => {
    const verdict = await verifier.component({ uid, publicationId, type: node.type })
    if (verdict === undefined) {
      return { ok: false, reason: `node-publication-absent: nothing is published at ${uid}/${publicationId}` }
    }
    if (!verdict.valid) return { ok: false, reason: verdict.reason }
    return { ok: true, value: verdict.value }
  }

  // SDK.RESOLVE-1
  const valuesFor = async (node: ReadableCompositionNode, keys: readonly string[]): Promise<BoundValues> => {
    const values: ResolvedValue[] = []
    const slots: number[] = []
    for (const key of keys) {
      if (!Object.hasOwn(node.data, key)) {
        return {
          ok: false,
          reason: `node-missing-attribute: '${node.component}' takes "${key}", which this composition ` +
            'holds no value for'
        }
      }
      const value = node.data[key]
      if (isReferenceList(value)) {
        values.push(await documentsFor(value))
        continue
      }
      if (!isNodeList(value)) {
        values.push(value)
        continue
      }
      const children: ResolvedNode[] = []
      for (const child of value) {
        const resolved = await resolveNode(child)
        if (!resolved.ok) return { ok: false, reason: resolved.reason }
        children.push(resolved.value)
      }
      slots.push(values.length)
      values.push(children)
    }
    return { ok: true, values, slots }
  }

  const namedValues = (props: AttributeProp[], values: ResolvedValue[]): Record<string, ResolvedValue> =>
    Object.fromEntries(props.map((prop, index) => [prop.name, values[index]]))

  // SDK.RESOLVE-1
  const resolvePrebuilt = async (
    node: ReadableCompositionNode, identity: ResolvedNodeBase, publication: ComponentPublication
  ): Promise<Resolution> => {
    const props = attributeProps(publication)
    if (!props.ok) return refuse(props.reason)

    const bound = await valuesFor(node, props.value.map(prop => prop.key))
    if (!bound.ok) return refuse(bound.reason)

    const values = namedValues(props.value, bound.values)
    const slots = bound.slots.map(index => props.value[index].name)
    return { ok: true, value: { ...identity, type: 'prebuilt', values, slots } }
  }

  // SDK.RESOLVE-1
  const resolveDynamic = async (
    node: ReadableCompositionNode, identity: ResolvedNodeBase, publication: ComponentPublication,
    executable: PublishedExecutable
  ): Promise<Resolution> => {
    const keys = attributeNames(publication)
    if (!keys.ok) return refuse(keys.reason)

    const bound = await valuesFor(node, keys.value)
    if (!bound.ok) return refuse(bound.reason)

    const { values, slots } = bound
    return { ok: true, value: { ...identity, type: 'dynamic', values, slots, executable } }
  }

  const identityOf = (node: ReadableCompositionNode, publication: ComponentPublication): ResolvedNodeBase => ({
    component: node.component,
    name: publication.name,
    uid: publication.uid,
    publicationId: publication.publicationId,
    ...(node.nodeUid === undefined ? {} : { nodeUid: node.nodeUid })
  })

  const resolveNode = async (node: ReadableCompositionNode): Promise<Resolution> => {
    const published = await publicationFor(node)
    if (!published.ok) return refuse(published.reason)

    const { publication, executable } = published.value
    const identity = identityOf(node, publication)

    return publication.type === 'prebuilt'
      ? await resolvePrebuilt(node, identity, publication)
      : await resolveDynamic(node, identity, publication, executable as PublishedExecutable)
  }

  startFetching(tree)
  return await resolveNode(tree)
}

export { resolveTree, slotValues, componentsUsed, missingComponents }
export type {
  ResolvedNode, ResolvedNodeBase, ResolvedPrebuiltNode, ResolvedDynamicNode, ResolvedValue, Resolution,
  DocumentResolvers
}
