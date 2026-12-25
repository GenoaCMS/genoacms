import DOMPurify from 'dompurify'
import { parse } from 'marked'
import { ml_dsa65 as mlDsa65 } from '@noble/post-quantum/ml-dsa.js'
import { digest, type JsonValue } from '#lib/script/signing/canonical.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import type { ComponentHeader, ComponentType } from '#lib/script/components/componentHeader/component/types.js'
import type { LinkAttributeValue } from '#lib/script/components/componentHeader/attribute/types.js'
import type { PageContents, ComponentNode } from '#lib/script/components/page/entry/types.js'
import type { ReadableAttributeValue, ReadablePageNode } from '#lib/script/components/page/tree/types.js'
import { pagesLinkedBy, resourceKey } from './clientReferences.js'

const PAGE_DRAFT_DOCUMENT = 'genoacms.pageDraft.v1'
const ALGORITHM = 'ML-DSA-65'

type Contents = PageContents
type Node = ComponentNode
type Headers = Map<string, ComponentHeader>

interface Publication { type: ComponentType, uid?: string, publicationId?: string }

/** COMPONENTS.PREVIEW-1: what the grant answer and the lookups since know, so a draft needs no further reads. */
interface DraftContext {
  publications: Record<string, Publication>
  pageURLs: Record<string, string>
  storageURLs: Record<string, string>
}

function toBase64 (bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** SDK.PREVIEW-4: a key that lives as long as the editor tab and signs only the drafts of the page it was granted for. */
function createEphemeralPreviewSigner () {
  const { publicKey, secretKey } = mlDsa65.keygen()
  const keyId = deriveKeyId(publicKey)
  return {
    keyId,
    publicKeyBase64: toBase64(publicKey),
    signDraft (page: string, root: ReadablePageNode, signedAt: number = Date.now()) {
      const payload = { draft: true, name: page, signedAt, root } as unknown as JsonValue
      const signed = { alg: ALGORITHM, keyId, type: PAGE_DRAFT_DOCUMENT, payload } as JsonValue
      return { alg: ALGORITHM, keyId, type: PAGE_DRAFT_DOCUMENT, payload, signature: toBase64(mlDsa65.sign(digest(signed), secretKey)) }
    }
  }
}

const markdownToHTML = async (markdown: string): Promise<string> => DOMPurify.sanitize(await parse(markdown))

const known = <T>(record: Record<string, T>, key: string): T | undefined => Object.hasOwn(record, key) ? record[key] : undefined

const linkURL = (link: LinkAttributeValue, context: DraftContext): string => {
  if (link.isExternal) return link.url || ''
  return link.pageName ? known(context.pageURLs, link.pageName) ?? '' : ''
}

function requireSlotAtMinimum (node: Node, header: ComponentHeader): void {
  for (const data of Object.values(node.data)) {
    if (data.type !== 'components') continue
    const minItems = (header.attributes[data.uid]?.schema as { minItems?: number } | undefined)?.minItems
    const children = data.value as string[]
    if (minItems !== undefined && children.length < minItems) {
      throw new Error(`pages/slot-under-minimum: ${node.uid}: ${data.uid} needs at least ${minItems} items`)
    }
  }
}

async function attributeValue (data: Node['data'][string], read: (uid: string) => Promise<ReadablePageNode>, context: DraftContext): Promise<ReadableAttributeValue> {
  switch (data.type) {
    case 'boolean': case 'number': case 'string': case 'text': return data.value as string
    case 'markdown': return await markdownToHTML(data.value as string)
    case 'link': return (data.value as LinkAttributeValue[]).map(link => linkURL(link, context))
    case 'storageResource': return (data.value as Array<{ bucket: string, name: string }>).map(resource => known(context.storageURLs, resourceKey(resource)) ?? '')
    case 'documentReference': return data.value as ReadableAttributeValue
    case 'components': return await Promise.all((data.value as string[]).map(read))
  }
}

/** COMPONENTS.PREVIEW-1, SDK.PREVIEW-5: the tree building would write for these contents, each node carrying its editor uid. */
async function buildClientReadableTree (contents: Contents, headers: Headers, context: DraftContext): Promise<ReadablePageNode> {
  for (const node of Object.values(contents.nodes)) {
    const header = headers.get(node.entryReference)
    if (header !== undefined) requireSlotAtMinimum(node, header)
  }
  const read = async (uid: string): Promise<ReadablePageNode> => {
    const node = contents.nodes[uid]
    const header = headers.get(node.entryReference)
    const pin = known(context.publications, node.entryReference) ?? { type: header?.type ?? 'prebuilt' }
    const attributes = Object.values(node.data)
    const values = await Promise.all(attributes.map(async data => await attributeValue(data, read, context)))
    const readable: ReadablePageNode = { component: header?.name ?? node.name, ...pin, nodeUid: node.uid, data: {} }
    attributes.forEach((data, index) => { readable.data[data.name] = values[index] })
    return readable
  }
  return await read(contents.rootNodeUid)
}

/** COMPONENTS.PREVIEW-1: what a draft of these contents names that the context cannot yet answer. */
function unresolvedReferences (contents: Contents, headers: Headers, context: DraftContext) {
  const components = new Set<string>()
  const pages = new Set<string>()
  const resources = new Map<string, { bucket: string, name: string }>()
  for (const node of Object.values(contents.nodes)) {
    if (known(context.publications, node.entryReference) === undefined && headers.has(node.entryReference)) components.add(node.entryReference)
    for (const name of pagesLinkedBy(node)) if (known(context.pageURLs, name) === undefined) pages.add(name)
    for (const data of Object.values(node.data)) {
      if (data.type !== 'storageResource') continue
      for (const resource of data.value as Array<{ bucket: string, name: string }>) {
        if (known(context.storageURLs, resourceKey(resource)) === undefined) resources.set(resourceKey(resource), resource)
      }
    }
  }
  return { components: [...components], pages: [...pages], resources: [...resources.values()] }
}

export { createEphemeralPreviewSigner, buildClientReadableTree, unresolvedReferences }
export type { DraftContext, Publication }
