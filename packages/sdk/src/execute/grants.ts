type Fetch = (url: string, init?: unknown) => Promise<unknown>

/**
 * What the site makes available to every component written in the CMS. A prebuilt component receives
 * none of it.
 */
interface Grants {
  /** `true` for the environment's `fetch`, or a function of the site's own. No network when absent. */
  fetch?: boolean | Fetch
  /** Passed to every dynamic component, by reference. One render may override keys of it. */
  passthrough?: Record<string, unknown>
  /** The document dynamic components' nodes are made for, instead of the environment's. */
  document?: Document
}

const environmentFetch: Fetch = async (url, init) => await (globalThis.fetch as Fetch)(url, init)

// SDK.INIT-2
const grantedFetch = (grant: Grants['fetch']): Fetch | undefined => {
  if (grant === true) return environmentFetch
  return typeof grant === 'function' ? grant : undefined
}

export { grantedFetch }
export type { Grants, Fetch }
