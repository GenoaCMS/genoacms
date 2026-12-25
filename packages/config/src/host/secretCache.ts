interface SecretCache {
  /** Concurrent callers share one fetch per key; only a fetch that resolves to a value is kept. */
  get: (key: string, fetch: () => Promise<string | undefined>) => Promise<string | undefined>
  clear: () => void
}

/**
 * Resolved option secrets, for the life of the host.
 *
 * A missing key and a rejected read are not kept, so a secret added later, or a store that was
 * briefly unreachable, is asked again.
 */
function createSecretCache (): SecretCache {
  const entries = new Map<string, Promise<string | undefined>>()
  return {
    async get (key, fetch) {
      const cached = entries.get(key)
      if (cached !== undefined) return await cached
      const fetching = fetch()
      entries.set(key, fetching)
      // SECRETS.REFERENCE-5
      const forget = (): void => { if (entries.get(key) === fetching) entries.delete(key) }
      fetching.then(value => { if (value === undefined) forget() }, forget)
      return await fetching
    },
    clear () { entries.clear() }
  }
}

export { createSecretCache }
export type { SecretCache }
