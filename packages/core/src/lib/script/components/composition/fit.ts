import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { ComponentNode, CompositionContents } from './entry/types'
import type { EditResult, Refusal } from './edits'

type Contents = CompositionContents<boolean>
type Node = ComponentNode<boolean>
type Headers = Map<string, ComponentHeader>

interface ComponentBuild { platform: string, platformBound: boolean }

/** By component uid. A component that is not in it was never published, or its pointer could not be read. */
type Publications = ReadonlyMap<string, { builds?: readonly ComponentBuild[] }>

interface Placement { node?: string, component: ComponentHeader, above?: ComponentHeader }
type Misfit = Refusal & { node?: string }

// COMPONENTS.COMPOSITION-25
const nodeOf = (contents: Contents, uid: string): Node | undefined =>
  Object.hasOwn(contents.nodes, uid) ? contents.nodes[uid] : undefined

const childrenOf = (node: Node): string[] =>
  Object.values(node.data).filter(data => data.type === 'components').flatMap(data => data.value as string[])

const parentsOf = (contents: Contents): Map<string, string> =>
  new Map(Object.values(contents.nodes).flatMap(node => childrenOf(node).map(child => [child, node.uid] as const)))

/** The nodes that `after` holds and `before` lacks, or holds under another node. */
const placedAnew = (before: Contents, after: Contents): ReadonlySet<string> => {
  const parentsBefore = parentsOf(before)
  const parentsAfter = parentsOf(after)
  return new Set(Object.keys(after.nodes).filter(uid =>
    !Object.hasOwn(before.nodes, uid) || parentsBefore.get(uid) !== parentsAfter.get(uid)))
}

const headerOf = (contents: Contents, headers: Headers, uid: string): ComponentHeader | undefined => {
  const node = nodeOf(contents, uid)
  return node === undefined ? undefined : headers.get(node.entryReference)
}

const placementOf = (component: ComponentHeader, above: ComponentHeader | undefined): Placement =>
  above === undefined ? { component } : { component, above }

const nearestDynamic = (header: ComponentHeader | undefined, above: ComponentHeader | undefined): ComponentHeader | undefined => {
  if (header === undefined) return undefined
  return header.type === 'dynamic' ? header : above
}

/** Depth first from the root: the dynamic nodes, each with the nearest dynamic one above it. With `placed`, only those in it or below one of them. */
const placementsOf = (contents: Contents, headers: Headers, placed?: ReadonlySet<string>): Placement[] => {
  const walk = (uid: string, above: ComponentHeader | undefined, isBelowPlaced: boolean): Placement[] => {
    const node = nodeOf(contents, uid)
    if (node === undefined) return []
    const header = headers.get(node.entryReference)
    const isJudged = isBelowPlaced || placed === undefined || placed.has(uid)
    const own = isJudged && header?.type === 'dynamic' ? [{ node: uid, ...placementOf(header, above) }] : []
    const nearest = nearestDynamic(header, above)
    return [...own, ...childrenOf(node).flatMap(child => walk(child, nearest, isJudged))]
  }
  return walk(contents.rootNodeUid, undefined, false)
}

const dynamicAtOrAbove = (contents: Contents, headers: Headers, uid: string): ComponentHeader | undefined => {
  const parents = parentsOf(contents)
  const nearestFrom = (at: string): ComponentHeader | undefined => {
    const header = headerOf(contents, headers, at)
    const parent = parents.get(at)
    if (header === undefined || header.type === 'dynamic') return header
    return parent === undefined ? undefined : nearestFrom(parent)
  }
  return nearestFrom(uid)
}

/** The placement a new child of `parent` would have, or none for a prebuilt component. */
const placementUnder = (contents: Contents, headers: Headers, parent: string, component: ComponentHeader): Placement | undefined =>
  component.type === 'dynamic' ? placementOf(component, dynamicAtOrAbove(contents, headers, parent)) : undefined

const misfit = (code: string, detail: string, node: string | undefined): Misfit =>
  ({ ok: false, code, message: `${code}: ${detail}`, ...(node === undefined ? {} : { node }) })

const publishAgain = (component: ComponentHeader, node: string | undefined): Misfit =>
  misfit('components/publish-again', `${component.name} was published before components had targets. Publish it again.`, node)

const unmatchedPlatform = (required: readonly ComponentBuild[], offered: readonly ComponentBuild[]): string | undefined =>
  required.find(above => !offered.some(build => build.platform === above.platform || !build.platformBound))?.platform

const misfitOfPlacement = ({ node, component, above }: Placement, publications: Publications): Misfit | undefined => {
  const own = publications.get(component.uid)
  if (own === undefined) return undefined
  if (own.builds === undefined) return publishAgain(component, node)
  const upper = above === undefined ? undefined : publications.get(above.uid)
  if (above === undefined || upper === undefined) return undefined
  if (upper.builds === undefined) return publishAgain(above, node)
  const platform = unmatchedPlatform(upper.builds, own.builds)
  if (platform === undefined) return undefined
  return misfit('compositions/does-not-fit', `${component.name} cannot stand under ${above.name}: it has no build for ${platform}.`, node)
}

const misfitOf = (placements: readonly Placement[], publications: Publications): Misfit | undefined => {
  for (const placement of placements) {
    const refused = misfitOfPlacement(placement, publications)
    if (refused !== undefined) return refused
  }
  return undefined
}

/** The result of an edit, or the refusal of what it placed. Without `publications` nothing is judged. */
const fitting = <R extends EditResult>(before: Contents, result: R, headers: Headers, publications: Publications | undefined): R | Refusal => {
  if (!result.ok || publications === undefined) return result
  const { contents } = result as Extract<EditResult, { ok: true }>
  return misfitOf(placementsOf(contents, headers, placedAnew(before, contents)), publications) ?? result
}

/** The publications that the list of composable components tells of (COMPONENTS.PUBLICATION-7). */
const publicationsOfListed = (components: ReadonlyArray<{ uid: string, publication?: { builds?: readonly ComponentBuild[] } }>): Publications =>
  new Map(components.flatMap(({ uid, publication }) => publication === undefined ? [] : [[uid, publication] as const]))

export { placedAnew, placementsOf, placementUnder, misfitOf, fitting, publicationsOfListed }
export type { ComponentBuild, Publications, Placement, Misfit }
