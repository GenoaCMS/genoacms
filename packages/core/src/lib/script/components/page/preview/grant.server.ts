import type { DocumentType, SignedEnvelope } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { sign } from '#lib/script/signing/envelope.js'
import { getCurrentSigningKey } from '#lib/script/signing/keyResolution.server.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import type { ComponentType } from '#lib/script/components/componentHeader/component/types.js'
import type { StorageResourcesAttributeValue, LinksAttributeValue } from '#lib/script/components/componentHeader/attribute/types.js'
import type { PageEntry } from '../entry/types'
import type { ComponentHeaderReader } from '../entry'
import { PageEditError } from '../edits'
import { isAbsentPage } from '../absentPage'
import { getStorageResourceURL, publishedReference, readsOfOneBuild, type BuildReads } from '../tree/index'

const PREVIEW_GRANT_DOCUMENT: DocumentType = 'genoacms.previewGrant.v1'
const PREVIEW_GRANT_TTL_MS = 10 * 60_000
const PREVIEW_PUBLIC_KEY_BYTES = 1952
const INVALID_KEY = 'pages/invalid-preview-key: the preview key must be the base64 of a 1952-byte ML-DSA-65 public key'

/** COMPONENTS.PREVIEW-1: what the browser needs to build a draft without asking the server again. */
interface PreviewGrantContext {
  grant: SignedEnvelope
  issuedAt: number
  expiresAt: number
  publications: Record<string, { type: ComponentType, uid?: string, publicationId?: string }>
  pageURLs: Record<string, string>
  storageURLs: Record<string, string>
}

function decodedPreviewKey (publicKey: unknown): Uint8Array {
  if (typeof publicKey !== 'string' || publicKey === '') throw new PageEditError('pages/invalid-preview-key', INVALID_KEY)
  const bytes = new Uint8Array(Buffer.from(publicKey, 'base64'))
  const isCanonical = Buffer.from(bytes).toString('base64') === publicKey
  if (!isCanonical || bytes.length !== PREVIEW_PUBLIC_KEY_BYTES) throw new PageEditError('pages/invalid-preview-key', INVALID_KEY)
  return bytes
}

const storageKey = (bucket: string, name: string): string => JSON.stringify([bucket, name])

const valuesOfType = <T>(page: PageEntry, type: string): T[][] =>
  Object.values(page.contents.nodes).flatMap(node => Object.values(node.data).filter(data => data.type === type).map(data => data.value as T[]))

async function publicationsOf (page: PageEntry, reads: BuildReads): Promise<PreviewGrantContext['publications']> {
  const uids = [...new Set(Object.values(page.contents.nodes).map(node => node.entryReference))]
  const pins = await Promise.all(uids.map(async uid => [uid, await publishedReference(uid, reads)] as const))
  return Object.fromEntries(pins)
}

const previewURLOf = async (name: string, reads: BuildReads): Promise<Array<[string, string]>> => {
  try {
    return [[name, (await reads.page(name)).previewURL ?? '']]
  } catch (cause) {
    if (isAbsentPage(cause)) return []
    throw cause
  }
}

// COMPONENTS.PREVIEW-1
async function pageURLsOf (page: PageEntry, reads: BuildReads): Promise<Record<string, string>> {
  const names = new Set(valuesOfType<LinksAttributeValue[number]>(page, 'link').flat().flatMap(link => link.isExternal || !link.pageName ? [] : [link.pageName]))
  const urls = await Promise.all([...names].map(async name => await previewURLOf(name, reads)))
  return Object.fromEntries(urls.flat())
}

async function storageURLsOf (page: PageEntry): Promise<Record<string, string>> {
  const resources = valuesOfType<StorageResourcesAttributeValue[number]>(page, 'storageResource').flat()
  const urls = await Promise.all(resources.map(async resource => [storageKey(resource.bucket, resource.name), await getStorageResourceURL(resource)] as const))
  return Object.fromEntries(urls)
}

/** SDK.PREVIEW-4, COMPONENTS.PREVIEW-1: a grant for the browser's ephemeral key, with the lookups its drafts need. Writes nothing. */
async function signPreviewGrant (
  page: PageEntry,
  publicKeyBase64: string,
  readHeader?: ComponentHeaderReader,
  now: () => number = Date.now
): Promise<PreviewGrantContext> {
  const publicKey = decodedPreviewKey(publicKeyBase64)
  const issuedAt = now()
  const expiresAt = issuedAt + PREVIEW_GRANT_TTL_MS
  const payload = { page: page.name, alg: 'ML-DSA-65', keyId: deriveKeyId(publicKey), publicKey: publicKeyBase64, issuedAt, expiresAt }
  const reads = readsOfOneBuild(readHeader)
  const [key, publications, pageURLs, storageURLs] = await Promise.all([
    getCurrentSigningKey(), publicationsOf(page, reads), pageURLsOf(page, reads), storageURLsOf(page)
  ])
  return { grant: sign(PREVIEW_GRANT_DOCUMENT, payload as unknown as JsonValue, key), issuedAt, expiresAt, publications, pageURLs, storageURLs }
}

export type { PreviewGrantContext }

export { PREVIEW_GRANT_DOCUMENT, PREVIEW_GRANT_TTL_MS, signPreviewGrant }
