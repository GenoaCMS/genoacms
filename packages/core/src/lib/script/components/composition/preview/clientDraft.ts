import DOMPurify from 'dompurify'
import { ml_dsa65 as mlDsa65 } from '@noble/post-quantum/ml-dsa.js'
import { digest, type JsonValue } from '#lib/script/signing/canonical.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import type { ComponentHeader, ComponentType } from '#lib/script/components/componentHeader/component/types.js'
import type { LinkAttributeValue } from '#lib/script/components/componentHeader/attribute/types.js'
import type { CompositionContents, ComponentNode } from '#lib/script/components/composition/entry/types.js'
import type { ReadableAttributeValue, ReadableCompositionNode } from '#lib/script/components/composition/tree/types.js'
import { markdownToHTML } from '#lib/script/markdown.js'
import { compositionsLinkedBy, resourceKey } from './clientReferences.js'
import { misfitOf, placementsOf, type ComponentBuild, type Publications } from '../fit.js'

const COMPOSITION_DRAFT_DOCUMENT = 'genoacms.compositionDraft.v1'
const ALGORITHM = 'ML-DSA-65'

type Contents = CompositionContents
type Node = ComponentNode
type Headers = Map<string, ComponentHeader>

interface Publication { type: ComponentType, uid?: string, publicationId?: string, builds?: ComponentBuild[] }

/** COMPONENTS.PREVIEW-1: what the grant answer and the lookups since know, so a draft needs no further reads. */
interface DraftContext {
  publications: Record<string, Publication>
  compositionURLs: Record<string, string>
  storageURLs: Record<string, string>
}

function toBase64 (bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** SDK.PREVIEW-4: a key that lives as long as the editor tab and signs only the drafts of the composition it was granted for. */
function createEphemeralPreviewSigner () {
  const { publicKey, secretKey } = mlDsa65.keygen()
  const keyId = deriveKeyId(publicKey)
  return {
    keyId,
    publicKeyBase64: toBase64(publicKey),
    signDraft (composition: string, root: ReadableCompositionNode, signedAt: number = Date.now()) {
      const payload = { draft: true, name: composition, signedAt, root } as unknown as JsonValue
      const signed = { alg: ALGORITHM, keyId, type: COMPOSITION_DRAFT_DOCUMENT, payload } as JsonValue
      return { alg: ALGORITHM, keyId, type: COMPOSITION_DRAFT_DOCUMENT, payload, signature: toBase64(mlDsa65.sign(digest(signed), secretKey)) }
    }
  }
}

const known = <T>(record: Record<string, T>, key: string): T | undefined => Object.hasOwn(record, key) ? record[key] : undefined

const linkURL = (link: LinkAttributeValue, context: DraftContext): string => {
  if (link.isExternal) return link.url || ''
  return link.compositionName ? known(context.compositionURLs, link.compositionName) ?? '' : ''
}

function requireSlotAtMinimum (node: Node, header: ComponentHeader): void {
  for (const data of Object.values(node.data)) {
    if (data.type !== 'components') continue
    const minItems = (header.attributes[data.uid]?.schema as { minItems?: number } | undefined)?.minItems
    const children = data.value as string[]
    if (minItems !== undefined && children.length < minItems) {
      throw new Error(`compositions/slot-under-minimum: ${node.uid}: ${data.uid} needs at least ${minItems} items`)
    }
  }
}

const publishedAmong = (context: DraftContext): Publications =>
  new Map(Object.entries(context.publications).filter(([, publication]) => publication.publicationId !== undefined))

// COMPONENTS.TREE-7
function requireEveryNodeToFit (contents: Contents, headers: Headers, context: DraftContext): void {
  const misfit = misfitOf(placementsOf(contents, headers), publishedAmong(context))
  if (misfit !== undefined) throw new Error(`${misfit.message} (node ${misfit.node})`)
}

// COMPONENTS.PREVIEW-1, COMPONENTS.TREE-2
const pinOf = ({ type, uid, publicationId }: Publication): Publication =>
  publicationId === undefined ? { type } : { type, uid, publicationId }

async function attributeValue (data: Node['data'][string], read: (uid: string) => Promise<ReadableCompositionNode>, context: DraftContext): Promise<ReadableAttributeValue> {
  switch (data.type) {
    case 'boolean': case 'number': case 'string': case 'text': return data.value as string
    case 'markdown': return markdownToHTML(data.value as string, DOMPurify)
    case 'link': return (data.value as LinkAttributeValue[]).map(link => linkURL(link, context))
    case 'storageResource': return (data.value as Array<{ bucket: string, name: string }>).map(resource => known(context.storageURLs, resourceKey(resource)) ?? '')
    case 'documentReference': return data.value as ReadableAttributeValue
    case 'components': return await Promise.all((data.value as string[]).map(read))
  }
}

/** COMPONENTS.PREVIEW-1, SDK.PREVIEW-5: the tree building would write for these contents, each node carrying its editor uid. */
async function buildClientReadableTree (contents: Contents, headers: Headers, context: DraftContext): Promise<ReadableCompositionNode> {
  for (const node of Object.values(contents.nodes)) {
    const header = headers.get(node.entryReference)
    if (header !== undefined) requireSlotAtMinimum(node, header)
  }
  requireEveryNodeToFit(contents, headers, context)
  const read = async (uid: string): Promise<ReadableCompositionNode> => {
    const node = contents.nodes[uid]
    const header = headers.get(node.entryReference)
    const pin = pinOf(known(context.publications, node.entryReference) ?? { type: header?.type ?? 'prebuilt' })
    const attributes = Object.values(node.data)
    const values = await Promise.all(attributes.map(async data => await attributeValue(data, read, context)))
    const readable: ReadableCompositionNode = { component: header?.name ?? node.name, ...pin, nodeUid: node.uid, data: {} }
    attributes.forEach((data, index) => { readable.data[data.name] = values[index] })
    return readable
  }
  return await read(contents.rootNodeUid)
}

/** COMPONENTS.PREVIEW-1: what a draft of these contents names that the context cannot yet answer. */
function unresolvedReferences (contents: Contents, headers: Headers, context: DraftContext) {
  const components = new Set<string>()
  const compositions = new Set<string>()
  const resources = new Map<string, { bucket: string, name: string }>()
  for (const node of Object.values(contents.nodes)) {
    if (known(context.publications, node.entryReference) === undefined && headers.has(node.entryReference)) components.add(node.entryReference)
    for (const name of compositionsLinkedBy(node)) if (known(context.compositionURLs, name) === undefined) compositions.add(name)
    for (const data of Object.values(node.data)) {
      if (data.type !== 'storageResource') continue
      for (const resource of data.value as Array<{ bucket: string, name: string }>) {
        if (known(context.storageURLs, resourceKey(resource)) === undefined) resources.set(resourceKey(resource), resource)
      }
    }
  }
  return { components: [...components], compositions: [...compositions], resources: [...resources.values()] }
}

export { createEphemeralPreviewSigner, buildClientReadableTree, unresolvedReferences }
export type { DraftContext, Publication }
