import { ROOT_ALGORITHM, getAlgorithm } from './algorithms.js'
import { peekUnverifiedHeader, rejectBeforeKey, verifyEnvelope } from './envelope.js'
import {
  KEY_REGISTRY_DOCUMENT, readRegistry, readKeyFile, type KeyRegistry, type RegistryKey, type ResolvedKey
} from './registry.js'
import { ManifestCache } from './manifestCache.js'
import { COMPOSITION_TREE_DOCUMENT, readCompositionTree, type ReadableCompositionNode, type Read } from './compositionTree.js'
import {
  PUBLICATION_DOCUMENT,
  WEB_ESMODULE,
  readPublication,
  matchesPin,
  runnableOn,
  type ComponentPublication,
  type PublishedExecutable,
  type ComponentType
} from './publication.js'
import type { JsonValue } from './canonical.js'
import { COMPOSITION_EVENT_DOCUMENT, readCompositionEvent, type CompositionEvent } from './compositionEvent.js'
import { COMPOSITION_DRAFT_DOCUMENT, readCompositionDraft, type CompositionDraft } from './compositionDraft.js'
import {
  PREVIEW_GRANT_DOCUMENT, MAX_PREVIEW_GRANT_TTL_MS, readPreviewGrant, type VerifiedPreviewGrant
} from './previewGrant.js'
import { digest, type JsonValue as Json } from './canonical.js'

/** Either answer a verifier has. Never thrown. */
type Verdict<T> =
  | { valid: true, value: T }
  | { valid: false, reason: string }

/**
 * Where the instance's documents come from.
 *
 * One method, because that is all the SDK needs and everything beyond it is a decision the consumer
 * is better placed to make.
 *
 * **The two failure shapes are different answers and must stay apart.** `undefined` means nothing is
 * stored at that path — an ordinary state, such as a composition that was never published. A **throw** means
 * storage could not be reached, which is not a verdict about any document: a caller that read an
 * outage as "does not verify" would reject good documents whenever the network faltered.
 *
 * Addressed by path alone. All component data lives in the instance's primary bucket today; if that
 * ever stops being true this becomes `read({ bucket, path })`.
 */
interface Source {
  read: (path: string) => Promise<string | undefined>
}

interface VerifierOptions {
  /** The instance's root public key: 32 bytes, embedded at build time. */
  rootPublicKey: Uint8Array
  /** How documents are read. See `Source`. */
  source: Source
  /**
   * Platforms this consumer can execute, defaulting to `web-esmodule`. Of a publication's builds the
   * one for the first of these it has is taken.
   *
   * Configurable because where a component runs is the consumer's choice — verifying on a server and
   * executing in a browser is as valid as doing both in one place — and a runtime that can run
   * something else says so here rather than being told what it is.
   */
  platforms?: readonly string[]
  /**
   * The value of the secret `GENOACMS_KEY_REGISTRY_SEQUENCE`, stored as
   * `<prefix>__GENOACMS_KEY_REGISTRY_SEQUENCE` under an instance prefix, read by the consumer where
   * it can be.
   * A manifest with a lower sequence is refused (SIGNING.VERIFY-2).
   */
  minimumRegistrySequence?: number
}

/** SDK.READ-1 */
const unreachableOnRejection = async <T>(path: string, request: () => Promise<T>): Promise<T> => {
  try {
    return await request()
  } catch (error) {
    throw new UnreachableError('fetch-failed', `${path}: ${String(error)}`)
  }
}

/**
 * A `Source` that reads over HTTP, for a consumer serving artifacts from a CDN or a public origin.
 *
 * A 404 is `undefined` — nothing published there. Any other unsuccessful status throws, because it
 * says the request failed rather than that the object is absent.
 */
const httpSource = (baseURL: string, fetchImpl: typeof globalThis.fetch = globalThis.fetch): Source => {
  const origin = baseURL.replace(/\/+$/, '')
  return {
    read: async (path) => {
      const response = await unreachableOnRejection(path, async () => await fetchImpl(`${origin}/${path}`))
      if (response.status === 404) return undefined
      if (!response.ok) {
        throw new UnreachableError('fetch-failed', `${path}: HTTP ${response.status}`)
      }
      return await unreachableOnRejection(path, async () => await response.text())
    }
  }
}

/** Raised only when the answer could not be reached at all. Never for a document that failed. */
class UnreachableError extends Error {
  constructor (readonly reason: string, message?: string) {
    super(message ?? reason)
    this.name = 'UnreachableError'
  }
}

/** Where the registry lives. Fixed by the specification, not configurable. */
const REGISTRY_PATH = '.genoacms/keys/public.json'

/** Where a key's public key lives (SIGNING.REGISTRY-2). Fetched only when a document it signed is verified. */
const keyFilePath = (keyId: string): string => `.genoacms/keys/public/${keyId}.json`

/** Where a published composition lives. The CMS's layout, which is why a consumer never assembles one. */
const compositionTreePath = (name: string): string => `.genoacms/compositions/readables/${name}`

/**
 * Where a publication lives. Immutable, which is what lets a consumer cache forever.
 *
 * **One object per release.** It used to be a directory holding a signed header and, for a component
 * with code, a signed executable — two documents to fetch, two signatures to check, and a pairing
 * between them that had to be verified separately because neither said the other belonged to it.
 */
const publicationPath = (uid: string, publicationId: string): string =>
  `.genoacms/components/public/${uid}/${publicationId}.json`

/**
 * A publication as a consumer uses it: what the component accepts, and the code to run.
 *
 * `executable` is the **one bundle this runtime will execute**, already selected from however many
 * the release carries. Absent exactly when the component is prebuilt — such a component's code lives
 * in the consuming application, and the description is the whole of what the CMS published.
 */
interface PublishedComponent {
  publication: ComponentPublication
  executable?: PublishedExecutable
}

const ignoreUntilAwaited = (): void => {}

/** SDK.PREVIEW-4: how many verified grants a verifier remembers, oldest forgotten first. */
const GRANT_CACHE_SIZE = 32

/** SDK.PREVIEW-3: how many verified publications a verifier remembers, oldest forgotten first. */
const PUBLICATION_CACHE_SIZE = 256

const hex = (bytes: Uint8Array): string => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')

/** SDK.PREVIEW-4: what a grant is remembered by: the digest of the whole envelope, signature included. */
const grantCacheKey = (candidate: unknown): string | undefined => {
  if (peekUnverifiedHeader(candidate) === undefined) return undefined
  const { alg, keyId, type, payload, signature } = candidate as Record<string, Json>
  try {
    return hex(digest({ alg, keyId, type, payload, signature }))
  } catch {
    return undefined
  }
}

const rememberOldestFirst = <T>(cache: Map<string, T>, key: string, value: T, size: number): void => {
  cache.set(key, value)
  if (cache.size > size) cache.delete(cache.keys().next().value as string)
}

// SDK.PREVIEW-4
const lifetimeRefusal = ({ issuedAt, expiresAt }: VerifiedPreviewGrant, now: number): string | undefined => {
  if (expiresAt - issuedAt > MAX_PREVIEW_GRANT_TTL_MS) return 'preview-grant-ttl-exceeded'
  if (now >= expiresAt) return 'preview-grant-expired'
  return undefined
}

interface RememberedPublication {
  publication: ComponentPublication
  issuerKeyId: string
}

const isMark = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

const initialMark = (minimumRegistrySequence: number | undefined): number => {
  if (minimumRegistrySequence === undefined) return 0
  if (!isMark(minimumRegistrySequence)) {
    throw new TypeError('minimumRegistrySequence must be a non-negative integer')
  }
  return minimumRegistrySequence
}

/** A verifier bound to one instance. */
class Verifier {
  readonly #rootPublicKey: Uint8Array
  readonly #source: Source
  readonly #platforms: readonly string[]

  // SIGNING.VERIFY-2
  #highWaterMark: number
  readonly #manifest = new ManifestCache(async () => await this.#readRegistry())
  // SIGNING.VERIFY-1
  readonly #resolutions = new Map<string, Promise<ResolvedKey | string>>()
  // SDK.PREVIEW-4
  readonly #grants = new Map<string, VerifiedPreviewGrant>()
  // SDK.PREVIEW-3
  readonly #publications = new Map<string, RememberedPublication>()

  constructor (options: VerifierOptions) {
    if (getAlgorithm(ROOT_ALGORITHM) === undefined) {
      throw new UnreachableError('root-algorithm-unavailable', `${ROOT_ALGORITHM} is not built in`)
    }
    this.#rootPublicKey = options.rootPublicKey
    this.#source = options.source
    this.#platforms = options.platforms ?? [WEB_ESMODULE]
    this.#highWaterMark = initialMark(options.minimumRegistrySequence)
  }

  // SDK.READ-1
  async #readJSON (path: string): Promise<unknown | undefined> {
    const text = await this.#source.read(path)
    if (text === undefined) return undefined
    try {
      return JSON.parse(text)
    } catch {
      throw new UnreachableError('not-json', `${path} is not JSON`)
    }
  }

  async loadRegistry (): Promise<Verdict<KeyRegistry>> {
    const verdict = await this.#readRegistry()
    if (verdict.valid) this.#manifest.remember(verdict.value)
    return verdict
  }

  async #readRegistry (): Promise<Verdict<KeyRegistry>> {
    const candidate = await this.#readJSON(REGISTRY_PATH)
    // SDK.READ-1
    if (candidate === undefined) throw new UnreachableError('registry-absent', REGISTRY_PATH)

    const verified = verifyEnvelope(candidate, KEY_REGISTRY_DOCUMENT, { alg: ROOT_ALGORITHM, publicKey: this.#rootPublicKey })
    if (!verified.valid) return { valid: false, reason: verified.reason }

    const registry = readRegistry(verified.payload)
    if (typeof registry === 'string') return { valid: false, reason: registry }

    if (registry.sequence < this.#highWaterMark) {
      return {
        valid: false,
        reason: `registry-rollback: sequence ${registry.sequence} is below ${this.#highWaterMark}`
      }
    }

    this.#highWaterMark = registry.sequence
    return { valid: true, value: registry }
  }

  /** The established registry, read on first use and again once it is old. Callers asking at once share one read. */
  async registry (): Promise<Verdict<KeyRegistry>> {
    return await this.#manifest.current()
  }

  /** SIGNING.VERIFY-1, SIGNING.REGISTRY-2 */
  async #keyFor (entry: RegistryKey): Promise<ResolvedKey | string> {
    const cacheKey = `${entry.keyId}:${entry.digest}`
    let resolution = this.#resolutions.get(cacheKey)
    if (resolution === undefined) {
      resolution = this.#resolveKeyFile(entry)
      this.#resolutions.set(cacheKey, resolution)
      resolution.catch(() => this.#resolutions.delete(cacheKey))
    }
    return await resolution
  }

  async #resolveKeyFile (entry: RegistryKey): Promise<ResolvedKey | string> {
    const candidate = await this.#readJSON(keyFilePath(entry.keyId))
    if (candidate === undefined) return `key-file-absent: ${entry.keyId}`
    return readKeyFile(entry, candidate)
  }

  #startLoadingRegistry (): void {
    this.registry().catch(ignoreUntilAwaited)
  }

  /**
   * Verifies a document that a subordinate key signed.
   *
   * The caller says which type it asked storage for. Nothing read from the envelope before
   * verification is used for anything but finding the key.
   */
  async verifyDocument (candidate: unknown, expectedType: string): Promise<Verdict<JsonValue>> {
    const header = peekUnverifiedHeader(candidate)
    if (header === undefined) return { valid: false, reason: 'not-an-envelope' }
    // SIGNING.ENVELOPE-1: a document of another type is refused without resolving the key that signed it.
    if (header.type !== expectedType) return { valid: false, reason: `envelope-wrong-type: expected ${expectedType}, found ${header.type}` }

    const registry = await this.#manifest.listing(header.keyId) // SDK.READ-4
    if (!registry.valid) return registry

    const entry = registry.value.keys.find(key => key.keyId === header.keyId)
    if (entry === undefined || entry.revokedAt !== undefined) {
      return { valid: false, reason: `key-unresolvable: ${header.keyId} is unknown or revoked` }
    }
    const premature = rejectBeforeKey(candidate, expectedType, entry.alg)
    if (premature !== undefined) return { valid: false, reason: premature }

    const key = await this.#keyFor(entry)
    if (typeof key === 'string') return { valid: false, reason: key }

    const verified = verifyEnvelope(candidate, expectedType, key)
    if (!verified.valid) return { valid: false, reason: verified.reason }
    return { valid: true, value: verified.payload }
  }

  /**
   * An event a webhook received: its signature verified, then its payload read. Fetch the composition's tree
   * with `compositionTree` and compare `compositionTreeDigest` of it with the event's `treeDigest`.
   */
  async compositionEvent (candidate: unknown): Promise<Verdict<CompositionEvent>> {
    const verified = await this.verifyDocument(candidate, COMPOSITION_EVENT_DOCUMENT)
    if (!verified.valid) return verified

    const read = readCompositionEvent(verified.value)
    if (!read.ok) return { valid: false, reason: read.reason }
    return { valid: true, value: read.value }
  }

  /** Why a key that signed something remembered is no longer trusted, or `undefined` while it is (SDK.READ-4). */
  async #issuerRefusal (keyId: string): Promise<{ valid: false, reason: string } | undefined> {
    const registry = await this.#manifest.listing(keyId)
    if (!registry.valid) return registry
    const entry = registry.value.keys.find(key => key.keyId === keyId)
    if (entry !== undefined && entry.revokedAt === undefined) return undefined
    return { valid: false, reason: `key-unresolvable: ${keyId} is unknown or revoked` }
  }

  async #remembered (key: string, now: number): Promise<Verdict<VerifiedPreviewGrant> | undefined> {
    const grant = this.#grants.get(key)
    if (grant === undefined) return undefined
    const refusal = await this.#issuerRefusal(grant.issuerKeyId)
    if (refusal !== undefined) this.#grants.delete(key)
    if (refusal !== undefined) return refusal
    const expired = lifetimeRefusal(grant, now)
    return expired === undefined ? { valid: true, value: grant } : { valid: false, reason: expired }
  }

  /**
   * A grant the CMS signed, delegating the signing of one composition's drafts to a browser's ephemeral key
   * (SDK.PREVIEW-4): its signature verified, its payload read, and its lifetime judged against `now`.
   */
  async previewGrant (candidate: unknown, now: number = Date.now()): Promise<Verdict<VerifiedPreviewGrant>> {
    const key = grantCacheKey(candidate)
    const known = key === undefined ? undefined : await this.#remembered(key, now)
    if (known !== undefined) return known

    const verified = await this.verifyDocument(candidate, PREVIEW_GRANT_DOCUMENT)
    if (!verified.valid) return verified
    const read = readPreviewGrant(verified.value)
    if (!read.ok) return { valid: false, reason: read.reason }

    const grant = { ...read.value, issuerKeyId: (peekUnverifiedHeader(candidate) as { keyId: string }).keyId }
    const refusal = lifetimeRefusal(grant, now)
    if (refusal !== undefined) return { valid: false, reason: refusal }
    if (key !== undefined) rememberOldestFirst(this.#grants, key, grant, GRANT_CACHE_SIZE)
    return { valid: true, value: grant }
  }

  /**
   * A draft the editor's ephemeral key signed under a grant (SDK.PREVIEW-1, SDK.PREVIEW-4): the grant verified first,
   * then the draft against the key the grant delegates, then the composition the grant is scoped to.
   */
  async compositionDraft (candidate: unknown, grant: unknown, now: number = Date.now()): Promise<Verdict<CompositionDraft>> {
    const delegation = await this.previewGrant(grant, now)
    if (!delegation.valid) return delegation
    const { alg, keyId, composition, publicKeyBytes } = delegation.value

    const header = peekUnverifiedHeader(candidate)
    if (header === undefined) return { valid: false, reason: 'not-an-envelope' }
    const premature = rejectBeforeKey(candidate, COMPOSITION_DRAFT_DOCUMENT, alg)
    if (premature !== undefined) return { valid: false, reason: premature }
    if (header.keyId !== keyId) return { valid: false, reason: 'preview-grant-key-mismatch' }

    const verified = verifyEnvelope(candidate, COMPOSITION_DRAFT_DOCUMENT, { alg, publicKey: publicKeyBytes })
    if (!verified.valid) return { valid: false, reason: verified.reason }

    const read = readCompositionDraft(verified.payload)
    if (!read.ok) return { valid: false, reason: read.reason }
    if (read.value.name !== composition) return { valid: false, reason: `preview-grant-wrong-composition: '${read.value.name}'` }
    return { valid: true, value: read.value }
  }

  /**
   * A publication a node pinned: fetched, verified, read, checked against the pin, and resolved to
   * the bundle this runtime will run.
   *
   * **This is the whole component-resolution path**, and it is one method because a publication is
   * one document. It used to be three — a header fetch, an executable fetch, and a binding check
   * between them — and the binding check was the one nothing in the happy path exercised.
   *
   * Four things a valid signature does not settle are checked here, in this order:
   *
   * 1. **Is it shaped like a publication?** A signature attests to bytes, not to their shape, and
   *    whoever holds the signing key can sign a malformed payload. This is also where a prebuilt
   *    component carrying code, and a dynamic one carrying none, are refused.
   * 2. **Is it the publication the composition pinned?** Whoever can write to storage can move a genuine,
   *    correctly signed older release onto the path a newer one occupies, and every signature stays
   *    valid.
   * 3. **Is it the kind the composition said?** Stated in two documents signed at different times, so they
   *    can disagree — see `matchesPin`.
   * 4. **Can this runtime run it?** A release compiled only for other platforms is a correctly
   *    signed artifact meant for somebody else.
   *
   * `undefined` means nothing is published there — a composition pinning a publication that was never
   * written, or has since been deleted. That is an ordinary answer and a different one from a
   * publication that failed to verify.
   */
  async component (
    pin: { uid: string, publicationId: string, type?: ComponentType }
  ): Promise<Verdict<PublishedComponent> | undefined> {
    const read = await this.#publicationOf(pin)
    if (read === undefined) return undefined
    if (!read.ok) return { valid: false, reason: read.reason }

    const pinned = matchesPin(read.value, pin)
    if (!pinned.ok) return { valid: false, reason: pinned.reason }

    const runnable = runnableOn(pinned.value, this.#platforms)
    if (!runnable.ok) return { valid: false, reason: runnable.reason }

    return {
      valid: true,
      value: {
        publication: pinned.value,
        // SDK.PUBLICATION-1
        ...(runnable.value === undefined ? {} : { executable: runnable.value })
      }
    }
  }


  /**
   * The verified, read publication a pin names, from memory while the key that signed it is still
   * trusted (SDK.PREVIEW-3): a publication is immutable, so only that key can change the answer.
   */
  async #publicationOf (
    pin: { uid: string, publicationId: string }
  ): Promise<Read<ComponentPublication> | undefined> {
    const key = `${pin.uid}/${pin.publicationId}`
    const remembered = this.#publications.get(key)
    if (remembered !== undefined) {
      const refusal = await this.#issuerRefusal(remembered.issuerKeyId)
      if (refusal === undefined) return { ok: true, value: remembered.publication }
      this.#publications.delete(key)
    }
    const path = publicationPath(pin.uid, pin.publicationId)
    this.#startLoadingRegistry()
    const candidate = await this.#readJSON(path)
    if (candidate === undefined) return undefined
    const verified = await this.verifyDocument(candidate, PUBLICATION_DOCUMENT)
    if (!verified.valid) return { ok: false, reason: verified.reason }
    const read = readPublication(verified.value)
    if (read.ok) {
      const issuerKeyId = (peekUnverifiedHeader(candidate) as { keyId: string }).keyId
      rememberOldestFirst(this.#publications, key, { publication: read.value, issuerKeyId }, PUBLICATION_CACHE_SIZE)
    }
    return read
  }

  /**
   * Fetches a path and verifies it as the document type the caller expects. The registry starts loading
   * alongside the fetch, so verifying does not wait for it afterwards.
   *
   * Throws if the object cannot be fetched; returns a verdict about it otherwise.
   */
  async fetchVerified (path: string, expectedType: string): Promise<Verdict<JsonValue> | undefined> {
    this.#startLoadingRegistry()
    const candidate = await this.#readJSON(path)
    if (candidate === undefined) return undefined
    return await this.verifyDocument(candidate, expectedType)
  }

  /**
   * The published composition for a name: fetched, verified, and read into a tree.
   *
   * **A tree that does not verify is not returned in any form.** There is no safe degraded shape to
   * fall back to — the plausible tampering repoints a node at a different component, or at an older
   * revision of the same one, and leaves a document that looks entirely ordinary. Rendering it would
   * be rendering whatever was written to the bucket.
   *
   * `undefined` means the composition was never published, which is an ordinary answer and a different one
   * from a composition that failed to verify.
   */
  async compositionTree (name: string): Promise<Verdict<ReadableCompositionNode> | undefined> {
    const verified = await this.fetchVerified(compositionTreePath(name), COMPOSITION_TREE_DOCUMENT)
    if (verified === undefined) return undefined
    if (!verified.valid) return verified

    // SDK.READ-2
    const tree = readCompositionTree(verified.value)
    if (!tree.ok) return { valid: false, reason: tree.reason }
    return { valid: true, value: tree.value }
  }
}

export {
  Verifier, UnreachableError, REGISTRY_PATH, keyFilePath, compositionTreePath, publicationPath, httpSource
}
export type { VerifierOptions, Verdict, Source, PublishedComponent }
