import { findKey, isRevoked, type KeyManifest, type RegisteredKey } from './registry'
import { parseKeyFile } from './keyFile'
import type { VerificationKey } from './envelope'

/**
 * Resolving a `keyId` to the public key that verifies its signatures.
 *
 * The registry is held in memory, because otherwise every signature check would cost a storage read
 * and a root-signature verification. The invalidation rule is a **correctness** property rather than
 * a tuning choice: a key rotated on another node has to verify immediately, or artifacts that are
 * perfectly good get rejected in a way that looks exactly like tampering.
 *
 * So: cache, and **refresh when a `keyId` is not recognized**. A signature naming an unknown key is
 * itself the signal that a rotation happened elsewhere, which makes it the right moment to re-read.
 *
 * The loader is a constructor parameter so this policy can be exercised without a bucket.
 */

type RegistryLoader = () => Promise<KeyManifest>

/** Reads a key file: `undefined` when none is stored, and throws when storage cannot answer. */
type KeyFileReader = (keyId: string) => Promise<unknown>

/** SIGNING.VERIFY-1 */
type KeyResolution =
  | { ok: true, key: VerificationKey }
  | { ok: false, reason: string }

const unresolvable = (keyId: string): KeyResolution =>
  ({ ok: false, reason: `key-unresolvable: ${keyId} is unknown or revoked` })

const usableEntry = (manifest: KeyManifest, keyId: string): RegisteredKey | undefined => {
  const entry = findKey(manifest, keyId)
  return entry === undefined || isRevoked(entry) ? undefined : entry
}

const isListed = (manifest: KeyManifest, keyId: string): boolean => findKey(manifest, keyId) !== undefined

const resolutionKey = (entry: RegisteredKey): string => `${entry.keyId}:${entry.digest}`

interface KeyResolverOptions {
  /** How long an id shown to be absent stays recorded as absent. */
  missTtlMs?: number
  /** Bound on the negative cache, so unlimited distinct ids cannot grow it without limit. */
  maxMisses?: number
  /** SIGNING.VERIFY-1: a cached manifest this old is read again, so a revocation elsewhere takes effect within it. */
  manifestMaxAgeMs?: number
  /**
   * SIGNING.VERIFY-1: refreshes driven by unknown ids coalesce and wait until this long after the last
   * reload, so a burst of distinct ids cannot amplify reads, and a newly rotated key is never refused.
   */
  minRefreshIntervalMs?: number
  now?: () => number
  /** Waits for the given milliseconds; replaceable so a test controls the clock. */
  sleep?: (milliseconds: number) => Promise<void>
}

const DEFAULT_MISS_TTL_MS = 60_000
const DEFAULT_MAX_MISSES = 1_024
const DEFAULT_MANIFEST_MAX_AGE_MS = 60_000
const DEFAULT_MIN_REFRESH_INTERVAL_MS = 5_000

const realSleep = async (milliseconds: number): Promise<void> => {
  await new Promise<void>(resolve => setTimeout(resolve, milliseconds))
}

class KeyResolver {
  readonly #load: RegistryLoader
  readonly #readKeyFile: KeyFileReader
  readonly #now: () => number
  readonly #missTtlMs: number
  readonly #maxMisses: number
  readonly #manifestMaxAgeMs: number
  readonly #minRefreshIntervalMs: number
  readonly #sleep: (milliseconds: number) => Promise<void>

  #cached: KeyManifest | undefined
  /** When the cached manifest was read, for `manifestMaxAgeMs`. */
  #cachedAt = 0
  /** When the manifest was last read from storage, for `minRefreshIntervalMs`. */
  #lastLoadedAt: number | undefined
  /** Shared so concurrent unknown ids wait for, and cause, one refresh. */
  #scheduledRefresh: Promise<KeyManifest> | undefined
  /** Counts invalidations, so a read begun before one does not fill the cache after it. */
  #invalidations = 0
  /** Shared so concurrent misses cause one read, not one each. */
  #inFlight: Promise<KeyManifest> | undefined
  /** SIGNING.VERIFY-1 */
  readonly #resolutions = new Map<string, Promise<KeyResolution>>()
  /** keyId -> when it was shown absent by a freshly loaded registry. */
  readonly #misses = new Map<string, number>()

  constructor (load: RegistryLoader, readKeyFile: KeyFileReader, options: KeyResolverOptions = {}) {
    this.#load = load
    this.#readKeyFile = readKeyFile
    this.#now = options.now ?? Date.now
    this.#missTtlMs = options.missTtlMs ?? DEFAULT_MISS_TTL_MS
    this.#maxMisses = options.maxMisses ?? DEFAULT_MAX_MISSES
    this.#manifestMaxAgeMs = options.manifestMaxAgeMs ?? DEFAULT_MANIFEST_MAX_AGE_MS
    this.#minRefreshIntervalMs = options.minRefreshIntervalMs ?? DEFAULT_MIN_REFRESH_INTERVAL_MS
    this.#sleep = options.sleep ?? realSleep
  }

  async #loadOnce (): Promise<KeyManifest> {
    if (this.#inFlight !== undefined) return await this.#inFlight
    const invalidations = this.#invalidations
    const loading: Promise<KeyManifest> = this.#load()
      .then((registry) => {
        if (this.#invalidations === invalidations) this.#remember(registry)
        return registry
      })
      .finally(() => {
        if (this.#inFlight === loading) this.#inFlight = undefined
      })
    this.#inFlight = loading
    return await loading
  }

  #remember (registry: KeyManifest): void {
    this.#cached = registry
    this.#cachedAt = this.#now()
    this.#lastLoadedAt = this.#cachedAt
  }

  #isExpired (): boolean {
    return this.#now() - this.#cachedAt >= this.#manifestMaxAgeMs
  }

  /** The registry as currently held, loading it when this is the first call or the copy is too old. */
  async getRegistry (): Promise<KeyManifest> {
    if (this.#cached !== undefined && !this.#isExpired()) return this.#cached
    return await this.#loadOnce()
  }

  #isKnownAbsent (keyId: string): boolean {
    const recordedAt = this.#misses.get(keyId)
    if (recordedAt === undefined) return false
    if (this.#now() - recordedAt < this.#missTtlMs) return true
    // Expired. Publishing a key before anything signs with it should make a recorded absence
    // permanent and correct, but if that ordering is ever violated the expiry turns a key that
    // could never resolve into one that resolves late.
    this.#misses.delete(keyId)
    return false
  }

  #recordAbsent (keyId: string): void {
    if (this.#misses.size >= this.#maxMisses) {
      const oldest = this.#misses.keys().next()
      if (!(oldest.done ?? false)) this.#misses.delete(oldest.value)
    }
    this.#misses.set(keyId, this.#now())
  }

  #millisecondsUntilRefreshAllowed (): number {
    if (this.#lastLoadedAt === undefined) return 0
    return Math.max(0, this.#lastLoadedAt + this.#minRefreshIntervalMs - this.#now())
  }

  async #waitThenLoad (): Promise<KeyManifest> {
    const wait = this.#millisecondsUntilRefreshAllowed()
    if (wait > 0) await this.#sleep(wait)
    return await this.#loadOnce()
  }

  /** SIGNING.VERIFY-1: every unknown id waiting at once is answered by the same, rate-limited reload. */
  async #coalescedRefresh (): Promise<KeyManifest> {
    if (this.#scheduledRefresh !== undefined) return await this.#scheduledRefresh
    const scheduled: Promise<KeyManifest> = this.#waitThenLoad().finally(() => {
      if (this.#scheduledRefresh === scheduled) this.#scheduledRefresh = undefined
    })
    this.#scheduledRefresh = scheduled
    return await scheduled
  }

  async #resolveFile (entry: RegisteredKey): Promise<KeyResolution> {
    const candidate = await this.#readKeyFile(entry.keyId)
    if (candidate === undefined) return { ok: false, reason: `key-file-absent: ${entry.keyId}` }
    return parseKeyFile(entry, candidate)
  }

  /** SIGNING.VERIFY-1: one read per key and digest, a verdict remembered and a failure to read not. */
  async #keyFor (entry: RegisteredKey): Promise<KeyResolution> {
    const key = resolutionKey(entry)
    const remembered = this.#resolutions.get(key)
    if (remembered !== undefined) return await remembered
    const resolution = this.#resolveFile(entry)
    this.#resolutions.set(key, resolution)
    resolution.catch(() => { this.#resolutions.delete(key) })
    return await resolution
  }

  async #refreshedEntry (keyId: string): Promise<RegisteredKey | undefined> {
    if (this.#isKnownAbsent(keyId)) return undefined
    const joined = this.#inFlight !== undefined
    const first = usableEntry(await this.#coalescedRefresh(), keyId)
    if (first !== undefined) return first
    if (!joined) {
      this.#recordAbsent(keyId)
      return undefined
    }
    // Joined a read begun before this lookup arrived; wait for one fresh refresh before caching absence.
    const second = usableEntry(await this.#coalescedRefresh(), keyId)
    if (second === undefined) this.#recordAbsent(keyId)
    return second
  }

  #forgetRevoked (manifest: KeyManifest): void {
    for (const entry of manifest.keys.filter(isRevoked)) this.#resolutions.delete(resolutionKey(entry))
  }

  /** SIGNING.VERIFY-1: the verification key for a `keyId`, re-reading the manifest when it does not list it. */
  async resolve (keyId: string): Promise<KeyResolution> {
    const manifest = await this.getRegistry()
    this.#forgetRevoked(manifest)
    const known = usableEntry(manifest, keyId)
    if (known !== undefined) this.#misses.delete(keyId)
    const entry = known ?? (isListed(manifest, keyId) ? undefined : await this.#refreshedEntry(keyId))
    if (entry === undefined) return unresolvable(keyId)
    return await this.#keyFor(entry)
  }

  /** Drops the cache, so the next read reloads. Called after this instance writes the registry. */
  invalidate (): void {
    this.#invalidations++
    this.#cached = undefined
    this.#lastLoadedAt = undefined
    this.#inFlight = undefined
    this.#scheduledRefresh = undefined
    this.#misses.clear()
  }
}

export {
  DEFAULT_MISS_TTL_MS,
  DEFAULT_MAX_MISSES,
  DEFAULT_MANIFEST_MAX_AGE_MS,
  DEFAULT_MIN_REFRESH_INTERVAL_MS,
  KeyResolver
}

export type {
  KeyResolverOptions,
  RegistryLoader,
  KeyFileReader,
  KeyResolution
}
