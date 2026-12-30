import type { ComponentHeaderReference } from '../../componentHeader/component/types'
import type { ReadableCompositionNode } from './types'

import {
  defaultBucketId,
  fullyQualifiedNameToFilename,
  getInternalObjectFlatted,
  listWholeDirectory
} from '#lib/script/storage/storage.server.js'
import { CompositionEditError } from '../edits'
import { compositionReadableTreePath, getReadableCompositionTree } from './io.server'

/**
 * Which published compositions depend on a component.
 *
 * **Deleting a component was once allowed to break the compositions pinning it. It no longer does.** The
 * break is invisible from inside the CMS: a published tree goes on naming a publication that is no
 * longer there, and a consumer resolving that pin gets nothing back — which it cannot tell apart
 * from a component that never existed or a bucket it cannot reach. Nobody is notified, and the composition
 * renders short.
 *
 * Q4 first answered this by *informing*: the confirmation named the compositions that would break, and the
 * author decided. Using it showed why that is not enough. A warning is attached to a surface, and
 * there are four ways to delete a component — two single-component dialogs and two bulk selections —
 * so the one that carries no warning is the one that silently breaks a site. **The refusal is here,
 * below every surface**, and the warning stays as the explanation an author reads before meeting it.
 *
 * The CMS already holds every published tree, and every tree already names the components it pins,
 * so both the warning and the refusal are a scan rather than a new record to keep in step with the
 * truth.
 *
 * ## Published trees and current drafts
 *
 * A **published** tree is the one already being served to visitors. A **current draft** entry is
 * checked too (COMPONENTS.D-18): deleting the component would leave a composition that cannot be opened or built.
 * Only an entry's current `contents.nodes` count — not the `history` and `future` undo stacks.
 *
 * ## A tree that cannot be read is reported, never skipped
 *
 * `getReadableCompositionTree` refuses a tree that does not verify, and rightly: there is no safe degraded
 * reading of a document whose plausible tampering is repointing a node at another component. But a
 * scan must not fail because one composition is in that state, and it equally must not quietly leave that
 * composition out — an author would be told nothing depends on the component when the truth is that nobody
 * can say. So those compositions come back under a separate heading and the caller shows both. That holds
 * for a draft entry as for a tree.
 */

const compositionEntriesPath = '.genoacms/compositions/entries/'

interface StoredNode {
  entryReference?: unknown
  data?: Record<string, { type?: unknown, value?: unknown }>
}

/** A published composition that pins the component, and how much of it does. */
interface PinnedComposition {
  name: string
  /** How many nodes in the tree pin it. One component may appear in a composition more than once. */
  nodes: number
}

/**
 * What depends on a component, as far as anything can be established.
 *
 * Two lists rather than one, because "no composition pins this" and "no composition that could be read pins this"
 * are different assurances and only one of them is a reason to proceed calmly.
 */
interface ComponentDependents {
  compositions: PinnedComposition[]
  /** Published compositions whose tree did not verify, so nothing can be promised about them. */
  unreadable: string[]
}

// COMPONENTS.TREE-3, COMPONENTS.TREE-5
const isNode = (member: unknown): member is ReadableCompositionNode =>
  typeof member === 'object' && member !== null && 'data' in member

/** Every node in a tree, parents before children. */
const walkTree = function * (root: ReadableCompositionNode): Generator<ReadableCompositionNode> {
  yield root
  for (const value of Object.values(root.data)) {
    if (!Array.isArray(value)) continue
    for (const member of value) {
      if (isNode(member)) yield * walkTree(member)
    }
  }
}

/**
 * How many of a tree's nodes pin the component.
 *
 * Compared on `uid` rather than on the component's **name**. A name is a label an author may reuse
 * or change, and a node carries both — matching on it would warn about compositions using a different
 * component that happens to share a name, and miss compositions using this one under an old one.
 */
const pinsIn = (tree: ReadableCompositionNode, uid: ComponentHeaderReference): number =>
  [...walkTree(tree)].filter(node => node.uid === uid).length

/** Every composition that has been published, by name. The filenames are the names. */
const listPublishedCompositionNames = async (): Promise<string[]> => {
  const listing = await listWholeDirectory({
    bucket: defaultBucketId,
    // The trailing slash is what makes this a *directory* to the storage abstraction. Without it the
    // listing comes back empty rather than failing, and an empty listing here reads as "no composition
    // depends on this component" — which is the one answer this must never invent.
    name: `${compositionReadableTreePath}/`
  })
  return listing.files.map(file => fullyQualifiedNameToFilename(file.name))
}

/**
 * Reads one composition's tree, keeping "did not verify" apart from "not published".
 *
 * `null` for a composition with no tree, which is ordinary. `undefined` for one whose tree is there and
 * unreadable, which is the case the caller has to surface rather than absorb.
 */
const readTree = async (name: string): Promise<ReadableCompositionNode | null | undefined> => {
  try {
    return await getReadableCompositionTree(name)
  } catch {
    return undefined
  }
}

/**
 * Every published composition pinning a component, and every composition that could not be checked.
 *
 * Read in parallel: this runs when someone opens a deletion dialog and is waited on, and the compositions
 * are independent of one another.
 */
const scanPublishedTrees = async (uid: ComponentHeaderReference): Promise<ComponentDependents> => {
  const names = await listPublishedCompositionNames()
  const trees = await Promise.all(names.map(readTree))

  const compositions: PinnedComposition[] = []
  const unreadable: string[] = []

  names.forEach((name, index) => {
    const tree = trees[index]
    if (tree === undefined) {
      unreadable.push(name)
      return
    }
    if (tree === null) return

    const nodes = pinsIn(tree, uid)
    if (nodes > 0) compositions.push({ name, nodes })
  })

  return { compositions, unreadable }
}

/** Every composition that has a draft entry, by name. */
const listDraftCompositionNames = async (): Promise<string[]> => {
  const listing = await listWholeDirectory({ bucket: defaultBucketId, name: compositionEntriesPath })
  return listing.files.map(file => fullyQualifiedNameToFilename(file.name))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isStoredNode = (value: unknown): value is StoredNode =>
  isRecord(value) &&
  (value.data === undefined || (isRecord(value.data) && Object.values(value.data).every(isRecord)))

/** COMPONENTS.D-18: the current nodes of a stored draft entry, or `undefined` when it cannot be read as one. */
const readDraftNodes = async (name: string): Promise<StoredNode[] | undefined> => {
  try {
    const entry = await getInternalObjectFlatted(`${compositionEntriesPath}${name}`) as { contents?: { nodes?: unknown } } | null
    const nodes = entry?.contents?.nodes
    if (!isRecord(nodes)) return undefined
    const values = Object.values(nodes)
    if (!values.every(isStoredNode)) return undefined
    return values
  } catch {
    return undefined
  }
}

interface DraftReads {
  names: string[]
  nodes: Array<StoredNode[] | undefined>
}

const readDrafts = async (names: string[]): Promise<DraftReads> =>
  ({ names, nodes: await Promise.all(names.map(readDraftNodes)) })

/** COMPONENTS.CATALOG-10, COMPONENTS.D-18: draft entries whose current nodes reference the component. */
const scanDraftEntries = async (uid: ComponentHeaderReference): Promise<ComponentDependents> => {
  const drafts = await readDrafts(await listDraftCompositionNames())
  const compositions: PinnedComposition[] = []
  const unreadable: string[] = []

  drafts.names.forEach((name, index) => {
    const nodes = drafts.nodes[index]
    if (nodes === undefined) {
      unreadable.push(name)
      return
    }
    const pinned = nodes.filter(node => node.entryReference === uid).length
    if (pinned > 0) compositions.push({ name, nodes: pinned })
  })

  return { compositions, unreadable }
}

const mergePinnedCompositions = (published: PinnedComposition[], drafts: PinnedComposition[]): PinnedComposition[] => {
  const byName = new Map(published.map(composition => [composition.name, composition]))
  for (const draft of drafts) {
    const known = byName.get(draft.name)
    byName.set(draft.name, known === undefined ? draft : { name: draft.name, nodes: Math.max(known.nodes, draft.nodes) })
  }
  return [...byName.values()]
}

/** COMPONENTS.CATALOG-10, COMPONENTS.D-12, COMPONENTS.D-18: the published trees and the current draft entries that pin the component. */
const listCompositionsPinning = async (
  uid: ComponentHeaderReference
): Promise<ComponentDependents> => {
  const [published, drafts] = await Promise.all([scanPublishedTrees(uid), scanDraftEntries(uid)])
  return {
    compositions: mergePinnedCompositions(published.compositions, drafts.compositions),
    unreadable: [...new Set([...published.unreadable, ...drafts.unreadable])]
  }
}

/** Raised instead of breaking a published composition. Carries the compositions, so a caller can name them. */
class ComponentInUseError extends Error {
  constructor (readonly compositions: PinnedComposition[]) {
    super(
      `components/in-use: this component is used by ${compositions.length === 1 ? 'a composition' : `${compositions.length} compositions`} ` +
      `(${compositions.map(composition => composition.name).join(', ')}). Remove it from ` +
      `${compositions.length === 1 ? 'that composition' : 'those compositions'} and rebuild ` +
      `${compositions.length === 1 ? 'it' : 'them'}, or delete the ${compositions.length === 1 ? 'composition' : 'compositions'}, and then delete the component.`
    )
    this.name = 'ComponentInUseError'
  }
}

/**
 * Whether a failure is the dependants refusal.
 *
 * A predicate rather than `instanceof`, for the reason `io.server.ts` states about
 * `PublicationExistsError`: a route and a library reached through different module graphs can hold
 * different copies of the same class, and `instanceof` then answers `false` for the very error it
 * was written to catch. That failure is silent and reads as an unrelated server error — which is
 * exactly what it did here, turning a refusal an author was meant to read into a 500.
 */
const isComponentInUse = (error: unknown): boolean =>
  error instanceof Error && error.name === 'ComponentInUseError'

/** Refuses to delete a component a published composition or a current draft is built on (COMPONENTS.CATALOG-9, COMPONENTS.CATALOG-10, COMPONENTS.D-12, COMPONENTS.D-18). */
const requireNoPublishedDependents = async (uid: ComponentHeaderReference): Promise<void> => {
  const { compositions } = await listCompositionsPinning(uid)
  if (compositions.length === 0) return
  throw new ComponentInUseError(compositions)
}

const linksTo = (node: StoredNode, compositionName: string): boolean =>
  Object.values(node.data ?? {}).some(attribute =>
    attribute.type === 'link' && Array.isArray(attribute.value) &&
    attribute.value.some((link: { isExternal?: unknown, compositionName?: unknown }) => link?.isExternal === false && link.compositionName === compositionName))

/** COMPONENTS.COMPOSITION-8, COMPONENTS.D-18: the other draft compositions, outside `excludingBatch`, whose current nodes link to `compositionName`. Unreadable entries are left out. */
const listCompositionsLinking = async (compositionName: string, excludingBatch: ReadonlySet<string>): Promise<string[]> => {
  const names = (await listDraftCompositionNames()).filter(name => name !== compositionName && !excludingBatch.has(name))
  const drafts = await readDrafts(names)
  return drafts.names.filter((_name, index) => drafts.nodes[index]?.some(node => linksTo(node, compositionName)))
}

/** Refuses to delete a composition another draft composition links to (COMPONENTS.COMPOSITION-8, COMPONENTS.D-18). */
const requireNoLinkingCompositions = async (compositionName: string, excludingBatch: ReadonlySet<string> = new Set()): Promise<void> => {
  const linking = await listCompositionsLinking(compositionName, excludingBatch)
  if (linking.length === 0) return
  throw new CompositionEditError('compositions/in-use', `compositions/in-use: linked by ${linking.join(', ')}`)
}

export { listCompositionsPinning, requireNoPublishedDependents, requireNoLinkingCompositions, ComponentInUseError, isComponentInUse }
export type { ComponentDependents, PinnedComposition }
