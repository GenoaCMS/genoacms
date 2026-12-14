import { attributeNames, attributeProps } from '../verify/publication.js'
import { walkTree, isNodeList, isReferenceList } from '../verify/pageTree.js'
import type { Verifier } from '../verify/client.js'
import type {
  AttributeProp, ComponentPublication, PublishedExecutable
} from '../verify/publication.js'
import type { ReadablePageNode, DocumentReference } from '../verify/pageTree.js'

/**
 * A verified page, prepared for rendering — by anything.
 *
 * ## What this is for
 *
 * Rendering is framework-specific and verification is not. Everything between them is *also* not:
 * fetching each node's publication, checking it against the pin, joining the page's keyed values to
 * what the component takes, and doing the same for every child. That work is identical
 * whether the answer ends up as DOM, as React elements, as Vue vnodes, or as anything else — and
 * until this file existed it was welded to the DOM renderer, so a consumer wanting framework
 * components of its own had to either reimplement it or give up on them.
 *
 * **Nothing here touches a document.** No node is created, no module is evaluated, and no component
 * is called. What comes out is a description: which component each node is, and what to call it with.
 *
 * ## The two halves of a wrapper, and why a dynamic component is different
 *
 * A **prebuilt** component's code is the consuming application's, so a framework wrapper renders it
 * with its own component of that name — a React component, a Svelte one — and that is the whole point
 * of resolving without rendering.
 *
 * A **dynamic** component's code was authored in the CMS and compiled for the web. It is a function
 * that returns a DOM node and takes its slot as `Node[]`, so it cannot be handed React children and
 * cannot itself be a React element. A wrapper meeting one hands that **whole subtree** to the DOM
 * renderer and places the node it gets back. That is not a limitation of this design; it is what
 * compiling a component to `web-esmodule` means, and every wrapper does the same thing with it.
 *
 * ## Failures here are the page's
 *
 * Everything this file can discover is a fact about the *documents*: a publication that is absent,
 * does not verify, is not the one the page pinned, or describes parameters the page holds no value
 * for. Each of those is either tampering or two signed documents disagreeing, and the plausible
 * tampering leaves something that looks entirely ordinary — so there is nothing safe to degrade to
 * and resolution fails whole.
 *
 * The other kind of failure — a verified artifact whose *code* will not run — cannot happen here,
 * because nothing here runs anything. It belongs to whoever renders, which is what makes the split
 * between this file and `render.ts` the same split as the one between the two failure rules.
 */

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
   * What the **page** called this component.
   *
   * For reporting, and not for resolving anything: it carries whatever the component was named when
   * the page was built. Use `name` to look a component up.
   */
  component: string
  /**
   * The name the **publication** carries — what a consumer's component map is keyed by.
   *
   * A publication is immutable, so the name it was released under never changes. The page's name
   * does, whenever somebody renames the component, and the two then differ legitimately.
   */
  name: string
  uid: string
  publicationId: string
}

/** A node of a component the consuming application supplies. */
interface ResolvedPrebuiltNode extends ResolvedNodeBase {
  type: 'prebuilt'
  /** Keyed by prop name (PBL-2). */
  values: Record<string, ResolvedValue>
  /** The keys of `values` that hold child nodes. */
  slots: string[]
  executable?: never
}

/** A node of a component written in the CMS. */
interface ResolvedDynamicNode extends ResolvedNodeBase {
  type: 'dynamic'
  /** In parameter order (PBL-2). */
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
 * `attributeOrder` itself and never sees the page's keys. It is plain data: whether a value is a slot
 * travels with it, in `slots`.
 */
type ResolvedNode = ResolvedPrebuiltNode | ResolvedDynamicNode

type Resolution =
  | { ok: true, value: ResolvedNode }
  | { ok: false, reason: string }

/** A node's values in parameter order, and which of them are slots. */
type BoundValues =
  | { ok: true, values: ResolvedValue[], slots: number[] }
  | { ok: false, reason: string }

/** A verified publication and the bundle this runtime selected, or why neither is available. */
type Publication =
  | { ok: true, value: { publication: ComponentPublication, executable?: PublishedExecutable } }
  | { ok: false, reason: string }

const refuse = (reason: string): Resolution => ({ ok: false, reason })

const ignoreUntilAwaited = (): void => {}

// RSL-3
const documentList = (documents: unknown[]): readonly unknown[] =>
  Object.freeze(documents.filter(document => document !== undefined))

// RSL-3
const missingResolvers = (tree: ReadablePageNode, documents: DocumentResolvers): string[] => {
  const referenced = [...walkTree(tree)]
    .flatMap(node => Object.values(node.data).filter(isReferenceList).flat())
    .map(reference => reference.collection)
  return [...new Set(referenced)]
    .filter(collection => !Object.hasOwn(documents, collection) || typeof documents[collection] !== 'function')
}

// RSL-3
const documentRequests = (documents: DocumentResolvers): (reference: DocumentReference) => Promise<unknown> => {
  const requests = new Map<string, Promise<unknown>>()
  return async ({ collection, id }) => {
    const key = JSON.stringify([collection, id])
    const request = requests.get(key) ?? (async () => await documents[collection](id))()
    requests.set(key, request)
    return await request
  }
}

// RSL-2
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
 * way nothing reveals: a page naming a component the consumer does not have must be **refused**, not
 * rendered with a gap. A missing component is not a fault in the page — it is an application that has
 * not been given the components the page is built from, and dropping the section would serve a page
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

/**
 * Verifies every node of a page, resolves its references, and binds its values (RSL-1).
 *
 * The tree must already be verified — `Verifier.pageTree` returns one, and refuses an unverifiable
 * page rather than degrading to it. What this adds is the *second* signature on every node: the
 * publication it pinned, which is a separate document signed at a separate time.
 *
 * Each publication is fetched and verified **once**, however many nodes pin it. A page placing one
 * card twenty times is one signature check, not twenty.
 *
 * Every publication the page pins is requested at once, whatever its depth, so a page costs one wave
 * of fetches rather than one per node. The answer does not depend on which arrives first: a page with
 * several faults reports the first in depth-first page order.
 */
const resolveTree = async (
  verifier: Verifier, tree: ReadablePageNode, documents: DocumentResolvers
): Promise<Resolution> => {
  const missing = missingResolvers(tree, documents)
  if (missing.length > 0) {
    return refuse(`document-resolver-missing: ${missing.map(collection => `'${collection}'`).join(', ')}`)
  }

  const documentFor = documentRequests(documents)

  // RSL-3
  const documentsFor = async (references: DocumentReference[]): Promise<readonly unknown[]> => {
    const answered: unknown[] = []
    for (const reference of references) answered.push(await documentFor(reference))
    return documentList(answered)
  }

  /**
   * The verified publication for each pin, fetched once.
   *
   * The **publication** is cached and the resolved node is not, and the difference matters: two
   * nodes of one component share a publication and carry different values, so caching the node would
   * render the second with the first's content. A failure is cached too — the same broken
   * publication pinned twenty times is one answer, not twenty round trips to reach it.
   */
  const cache = new Map<string, Promise<Publication>>()

  const publicationFor = async (node: ReadablePageNode): Promise<Publication> => {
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

  const startFetching = (node: ReadablePageNode): void => {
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
    node: ReadablePageNode, uid: string, publicationId: string
  ): Promise<Publication> => {
    const verdict = await verifier.component({ uid, publicationId, type: node.type })
    if (verdict === undefined) {
      return { ok: false, reason: `node-publication-absent: nothing is published at ${uid}/${publicationId}` }
    }
    if (!verdict.valid) return { ok: false, reason: verdict.reason }
    return { ok: true, value: verdict.value }
  }

  /**
   * The values for one node under the given page keys, with its children resolved first.
   *
   * Depth first, because a parent's slot *is* its resolved children — there is no node to describe
   * until everything beneath it has been described.
   */
  const valuesFor = async (node: ReadablePageNode, keys: readonly string[]): Promise<BoundValues> => {
    const values: ResolvedValue[] = []
    const slots: number[] = []
    for (const key of keys) {
      if (!Object.hasOwn(node.data, key)) {
        return {
          ok: false,
          reason: `node-missing-attribute: '${node.component}' takes "${key}", which this page ` +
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

  // RSL-1
  const resolvePrebuilt = async (
    node: ReadablePageNode, identity: ResolvedNodeBase, publication: ComponentPublication
  ): Promise<Resolution> => {
    const props = attributeProps(publication)
    if (!props.ok) return refuse(props.reason)

    const bound = await valuesFor(node, props.value.map(prop => prop.key))
    if (!bound.ok) return refuse(bound.reason)

    const values = namedValues(props.value, bound.values)
    const slots = bound.slots.map(index => props.value[index].name)
    return { ok: true, value: { ...identity, type: 'prebuilt', values, slots } }
  }

  // RSL-1
  const resolveDynamic = async (
    node: ReadablePageNode, identity: ResolvedNodeBase, publication: ComponentPublication,
    executable: PublishedExecutable
  ): Promise<Resolution> => {
    const keys = attributeNames(publication)
    if (!keys.ok) return refuse(keys.reason)

    const bound = await valuesFor(node, keys.value)
    if (!bound.ok) return refuse(bound.reason)

    const { values, slots } = bound
    return { ok: true, value: { ...identity, type: 'dynamic', values, slots, executable } }
  }

  const identityOf = (node: ReadablePageNode, publication: ComponentPublication): ResolvedNodeBase => ({
    component: node.component,
    name: publication.name,
    uid: publication.uid,
    publicationId: publication.publicationId
  })

  const resolveNode = async (node: ReadablePageNode): Promise<Resolution> => {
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
