import type {
  AttributeData,
  ComponentNode,
  ComponentNodes,
  CompositionEntry
} from '#lib/script/components/composition/entry/types.js'
import type { ReadableAttributeValue, ReadableCompositionNode } from '#lib/script/components/composition/tree/types.js'
import type { ObjectReference } from '@genoacms/contracts/storage'
import type {
  ComponentNodeReference,
  DocumentReferencesAttributeValue,
  LinkAttributeValue,
  LinksAttributeValue,
  StorageResourcesAttributeValue
} from '#lib/script/components/componentHeader/attribute/types.js'
import type { ComponentHeader, ComponentType } from '#lib/script/components/componentHeader/component/types.js'
import { JSDOM } from 'jsdom'
import dompurify from 'dompurify'
import { markdownToHTML } from '#lib/script/markdown.js'
import { getPublicURL } from '#lib/script/storage/storage.server.js'
import { getCompositionEntry } from '#lib/script/components/composition/composition.server.js'
import { getComponentHeader } from '#lib/script/components/componentHeader/io.server.js'
import { getPublishedComponent } from '#lib/script/components/publication/io.server.js'
import type { ComponentHeaderReader } from '#lib/script/components/composition/entry/index.js'
import { CompositionEditError } from '#lib/script/components/composition/edits.js'
import { placementsOf } from '#lib/script/components/composition/fit.js'
import { misfitAmong } from '#lib/script/components/composition/fit.server.js'
import type { PublishedBuild } from '#lib/script/components/publication/types.js'
import { readingOnceEach, settle, settledValue } from '#lib/script/utils.js'

/** The reads one build makes, each made at most once per key. */
interface BuildReads {
  header: ComponentHeaderReader
  publication: typeof getPublishedComponent
  composition: typeof getCompositionEntry
}

const readsOfOneBuild = (readHeader: ComponentHeaderReader = readingOnceEach(getComponentHeader)): BuildReads => ({
  header: readHeader,
  publication: readingOnceEach(getPublishedComponent),
  composition: readingOnceEach(getCompositionEntry)
})

let purifier: ReturnType<typeof dompurify> | undefined
const sharedPurifier = () => {
  purifier ??= dompurify(new JSDOM('').window)
  return purifier
}

const parseMarkdown = (markdown: string): string => markdownToHTML(markdown, sharedPurifier())

const linkToURL = async (link: LinkAttributeValue, reads: BuildReads): Promise<string> => {
  if (link.isExternal) {
    return link.url || ''
  }
  if (!link.compositionName) return ''
  const destinationCompositionEntry = await reads.composition(link.compositionName)
  return destinationCompositionEntry.previewURL
}

/** Both attribute types are lists, so both resolve to a list of URLs, in the author's order. */
const linksToURLs = async (links: LinksAttributeValue, reads: BuildReads): Promise<Array<string>> =>
  await Promise.all(links.map(async link => await linkToURL(link, reads)))

/** COMPONENTS.PREVIEW-1: the public URL of a stored object, empty when it has none. */
const getStorageResourceURL = async (reference: ObjectReference) => {
  let url: string
  try {
    url = await getPublicURL(reference)
  } catch {
    return ''
  }
  return url
}

const storageResourcesToURLs = async (
  resources: StorageResourcesAttributeValue
): Promise<Array<string>> => await Promise.all(resources.map(getStorageResourceURL))

const componentNodesToReadableNodes = async (
  component: Array<ComponentNodeReference>,
  componentNodes: ComponentNodes,
  reads: BuildReads
) => {
  const readableNodePromises: Array<Promise<ReadableCompositionNode>> = component
    .map(component => componentNodeToReadableCompositionNode(componentNodes[component], componentNodes, reads))
  const nodes = await Promise.all(readableNodePromises)
  // console.log(JSON.stringify(nodes, null, 2))
  return nodes
}

const attributeDataToNodeValue = async (
  data: AttributeData,
  componentNodes: ComponentNodes,
  reads: BuildReads
): Promise<ReadableAttributeValue> => {
  switch (data.type) {
    case 'boolean':
    case 'number':
    case 'string':
    case 'text':
      return data.value as string
    case 'markdown':
      return parseMarkdown(data.value as string)
    case 'link':
      return await linksToURLs(data.value as LinksAttributeValue, reads)
    case 'storageResource':
      return await storageResourcesToURLs(data.value as StorageResourcesAttributeValue)
    case 'documentReference': // COMPONENTS.TREE-5
      return data.value as DocumentReferencesAttributeValue
    case 'components':
      return await componentNodesToReadableNodes(data.value as Array<ComponentNodeReference>, componentNodes, reads)
  }
}

/**
 * What a node says about the component it references: its kind, and the publication it pins.
 *
 * The pin is read at build time and written into the tree, which is what makes it a pin: the composition
 * names the publication that was current when it was built, and keeps naming it after the component
 * has moved on. Resolving the latest at render time instead would make every published composition follow
 * the newest publication, which is the behavior this exists to prevent.
 *
 * **Both kinds are pinned.** A prebuilt component publishes a signed header describing what it
 * accepts, so it has a publication like any other; only its *code* is the consuming application's.
 * The pin used to be read from the dynamic component's definition, which could not answer for a
 * prebuilt one at all — the pointer record can, and holds the same value for both.
 *
 * A component that has never been published has nothing to pin and nothing to serve. Its pin is left
 * absent rather than reported here: building a composition is not the place to discover that one of its
 * components was never published, and the consumer's own verification is what refuses to render it.
 *
 * `uid` and `publicationId` travel together: a publication lives at `{uid}/{publicationId}`, so
 * either alone is a pin nobody can resolve.
 */
const publishedReference = async (
  entryReference: string,
  reads: BuildReads
): Promise<{ type: ComponentType, uid?: string, publicationId?: string }> => {
  const [header, publication] = await Promise.all([
    reads.header(entryReference),
    settle(reads.publication(entryReference))
  ])
  // A node referencing a header that is gone is one nothing can be said about. Read as prebuilt and
  // left unpinned, which is the shape a consumer refuses rather than renders.
  if (header === null) return { type: 'prebuilt' } // COMPONENTS.TREE-2, COMPONENTS.D-14
  const published = settledValue(publication)
  if (published === null) return { type: header.type }
  return { type: header.type, uid: entryReference, publicationId: published.publicationId }
}

// COMPONENTS.PREVIEW-1
const previewPublication = async (
  entryReference: string,
  reads: BuildReads
): Promise<{ type: ComponentType, uid?: string, publicationId?: string, builds?: PublishedBuild[] }> => {
  const reference = await publishedReference(entryReference, reads)
  if (reference.publicationId === undefined) return reference
  const builds = (await reads.publication(entryReference))?.builds
  return builds === undefined ? reference : { ...reference, builds }
}

const componentNodeToReadableCompositionNode = async (node: ComponentNode,
  componentNodes: ComponentNodes, reads: BuildReads): Promise<ReadableCompositionNode> => {
  const attributes = Object.values(node.data)
  const [reference, values] = await Promise.all([
    publishedReference(node.entryReference, reads),
    Promise.all(attributes.map(async data => await attributeDataToNodeValue(data, componentNodes, reads)))
  ])
  const readableNode: ReadableCompositionNode = {
    component: node.name,
    // Spread rather than assigned, because the pair is omitted entirely when a component has never
    // been published: the tree is signed, and canonicalization drops an undefined member silently
    // while refusing to represent it — so an explicit `publicationId: undefined` would sign as
    // though the key had never been written.
    ...reference,
    data: {}
  }
  attributes.forEach((data, index) => {
    readableNode.data[data.name] = values[index]
  })
  return readableNode
}

const requireSlotsAtMinimum = (node: ComponentNode, header: ComponentHeader): void => {
  for (const data of Object.values(node.data)) {
    if (data.type !== 'components') continue
    const minItems = (header.attributes[data.uid]?.schema as { minItems?: number } | undefined)?.minItems
    const children = data.value as Array<ComponentNodeReference>
    if (minItems !== undefined && children.length < minItems) {
      throw new CompositionEditError('compositions/slot-under-minimum', `compositions/slot-under-minimum: ${node.uid}: ${data.uid} needs at least ${minItems} items`)
    }
  }
}

// COMPONENTS.TREE-1
const requireEverySlotAtMinimum = async (componentNodes: ComponentNodes, reads: BuildReads): Promise<void> => {
  for (const node of Object.values(componentNodes)) {
    const header = await reads.header(node.entryReference)
    if (header !== null) requireSlotsAtMinimum(node, header)
  }
}

// COMPONENTS.TREE-7
const requireEveryNodeToFit = async (contents: CompositionEntry['contents'], reads: BuildReads): Promise<void> => {
  const headers = new Map<string, ComponentHeader>()
  for (const node of Object.values(contents.nodes)) {
    const header = await reads.header(node.entryReference)
    if (header !== null) headers.set(node.entryReference, header)
  }
  const misfit = await misfitAmong(placementsOf(contents, headers), reads.publication)
  if (misfit !== undefined) throw new CompositionEditError(misfit.code, `${misfit.message} (node ${misfit.node})`)
}

const compositionEntryToReadableTree = async (
  composition: CompositionEntry,
  readHeader?: ComponentHeaderReader
): Promise<ReadableCompositionNode> => {
  const componentNodes = composition.contents.nodes
  const rootNode = componentNodes[composition.contents.rootNodeUid]

  const reads = readsOfOneBuild(readHeader)
  await requireEverySlotAtMinimum(componentNodes, reads)
  await requireEveryNodeToFit(composition.contents, reads)
  return await componentNodeToReadableCompositionNode(rootNode, componentNodes, reads)
}

export {
  compositionEntryToReadableTree,
  readsOfOneBuild,
  previewPublication,
  getStorageResourceURL
}
export type { BuildReads }
