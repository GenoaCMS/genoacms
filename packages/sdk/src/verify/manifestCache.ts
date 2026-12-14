import type { Verdict } from './client.js'
import type { KeyRegistry } from './registry.js'

// TRD-4
const MANIFEST_MAX_AGE_MS = 60_000
const MIN_REFRESH_INTERVAL_MS = 5_000
const MISS_TTL_MS = 60_000
const MAX_MISSES = 1_024

type ManifestLoader = () => Promise<Verdict<KeyRegistry>>

interface AcceptedManifest {
  registry: KeyRegistry
  at: number
}

const lists = (registry: KeyRegistry, keyId: string): boolean =>
  registry.keys.some(key => key.keyId === keyId)

const sleep = async (milliseconds: number): Promise<void> => {
  await new Promise<void>(resolve => setTimeout(resolve, milliseconds))
}

/** TRD-4: the last accepted key manifest, and when it is read again. */
class ManifestCache {
  readonly #load: ManifestLoader
  #accepted: AcceptedManifest | undefined
  #inFlight: Promise<Verdict<KeyRegistry>> | undefined
  #scheduledRefresh: Promise<Verdict<KeyRegistry>> | undefined
  readonly #misses = new Map<string, number>()

  constructor (load: ManifestLoader) {
    this.#load = load
  }

  /** The fresh copy, or a read of the manifest. */
  async current (): Promise<Verdict<KeyRegistry>> {
    if (this.#accepted !== undefined && !this.#isExpired(this.#accepted)) {
      return { valid: true, value: this.#accepted.registry }
    }
    return await this.#loadOnce()
  }

  /** The manifest to look `keyId` up in, read again once when the current one does not list it. */
  async listing (keyId: string): Promise<Verdict<KeyRegistry>> {
    const current = await this.current()
    if (!current.valid) return current
    if (!lists(current.value, keyId)) return await this.#refreshedListing(keyId, current)
    this.#misses.delete(keyId)
    return current
  }

  remember (registry: KeyRegistry): void {
    this.#accepted = { registry, at: Date.now() }
  }

  #isExpired (accepted: AcceptedManifest): boolean {
    return Date.now() - accepted.at >= MANIFEST_MAX_AGE_MS
  }

  async #refreshedListing (keyId: string, current: Verdict<KeyRegistry>): Promise<Verdict<KeyRegistry>> {
    if (this.#isKnownAbsent(keyId)) return current
    const joined = this.#inFlight !== undefined
    const first = await this.#coalescedRefresh()
    if (!first.valid || lists(first.value, keyId)) return first
    return joined ? await this.#refreshedOnceMore(keyId) : this.#recordedAbsent(keyId, first)
  }

  async #refreshedOnceMore (keyId: string): Promise<Verdict<KeyRegistry>> {
    const second = await this.#coalescedRefresh()
    if (!second.valid || lists(second.value, keyId)) return second
    return this.#recordedAbsent(keyId, second)
  }

  /** Every lookup waiting at once is answered by the same, rate-limited read. */
  async #coalescedRefresh (): Promise<Verdict<KeyRegistry>> {
    this.#scheduledRefresh ??= this.#waitThenLoad()
    return await this.#scheduledRefresh
  }

  async #waitThenLoad (): Promise<Verdict<KeyRegistry>> {
    const wait = this.#millisecondsUntilRefreshAllowed()
    if (wait > 0) await sleep(wait)
    return await this.#loadOnce()
  }

  #millisecondsUntilRefreshAllowed (): number {
    if (this.#accepted === undefined) return 0
    return Math.max(0, this.#accepted.at + MIN_REFRESH_INTERVAL_MS - Date.now())
  }

  async #loadOnce (): Promise<Verdict<KeyRegistry>> {
    this.#inFlight ??= this.#read()
    return await this.#inFlight
  }

  /**
   * A read is over in the step it answers: its manifest is held, and no later lookup joins it or the
   * refresh that asked for it.
   */
  async #read (): Promise<Verdict<KeyRegistry>> {
    try {
      const verdict = await this.#load()
      if (verdict.valid) this.remember(verdict.value)
      return verdict
    } finally {
      this.#inFlight = undefined
      this.#scheduledRefresh = undefined
    }
  }

  #isKnownAbsent (keyId: string): boolean {
    const recordedAt = this.#misses.get(keyId)
    if (recordedAt === undefined) return false
    if (Date.now() - recordedAt < MISS_TTL_MS) return true
    this.#misses.delete(keyId)
    return false
  }

  #recordedAbsent (keyId: string, registry: Verdict<KeyRegistry>): Verdict<KeyRegistry> {
    this.#dropOldestMiss()
    this.#misses.set(keyId, Date.now())
    return registry
  }

  #dropOldestMiss (): void {
    if (this.#misses.size < MAX_MISSES) return
    const oldest = this.#misses.keys().next()
    if (oldest.done !== true) this.#misses.delete(oldest.value)
  }
}

export { ManifestCache }
export type { ManifestLoader }
