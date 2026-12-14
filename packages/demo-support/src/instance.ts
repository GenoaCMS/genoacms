import { fromBase64 } from '@genoacms/sdk'

/** The pages the demo scenarios publish. Kept in step with `core/demo/demo.ts` and `core/demo/site.ts`. */
const PAGES = {
  /** The Sagittarius Line voyage site, with prebuilt and dynamic components. What the demos show by default. */
  site: 'siteHome',
  /** Depth four, siblings, and one component used twice. */
  home: 'demoHome',
  /** Siblings and no nesting. */
  flat: 'demoFlat',
  /** A slot with nothing in it. */
  empty: 'demoEmpty'
} as const

/** A setting that is missing or cannot be used. */
class ConfigurationError extends Error {}

/** What a consumer knows about the instance it renders. Every value here is public. */
interface Instance {
  rootPublicKey: Uint8Array
  /** The page to render. */
  pageName: string
  /** Where the SDK fetches from — the dev server's own artifact route by default. */
  origin: string
  /** The origin of the CMS whose page editor may preview drafts here; '' turns the preview off. */
  cmsOrigin: string
}

const rootPublicKeyOf = (encoded = ''): Uint8Array => {
  if (encoded === '') {
    throw new ConfigurationError('VITE_GENOACMS_ROOT_PUBLIC_KEY is not set. Copy it from the CMS, under ' +
      'Configuration → Keys → Root trust anchor.')
  }
  const key = fromBase64(encoded)
  if (key === undefined) throw new ConfigurationError('VITE_GENOACMS_ROOT_PUBLIC_KEY is not base64.')
  return key
}

const pageNameOf = (name: string = PAGES.site): string => {
  if (name === '') throw new ConfigurationError('VITE_GENOACMS_PAGE is not set.')
  return name
}

const isOrigin = (text: string): boolean => {
  try {
    return new URL(text).origin === text
  } catch {
    return false
  }
}

const cmsOriginOf = (origin = ''): string => {
  if (origin !== '' && !isOrigin(origin)) {
    throw new ConfigurationError(
      'VITE_GENOACMS_CMS_ORIGIN is not an origin such as https://cms.example.com (no path, no trailing slash).'
    )
  }
  return origin
}

/** What the application was built with, or a thrown `ConfigurationError` naming what is wrong. */
const configured = (env: Record<string, string | undefined>): Instance => ({
  rootPublicKey: rootPublicKeyOf(env.VITE_GENOACMS_ROOT_PUBLIC_KEY),
  pageName: pageNameOf(env.VITE_GENOACMS_PAGE),
  origin: env.VITE_GENOACMS_ORIGIN ?? '/artifacts',
  cmsOrigin: cmsOriginOf(env.VITE_GENOACMS_CMS_ORIGIN)
})

export { PAGES, ConfigurationError, configured }
export type { Instance }
