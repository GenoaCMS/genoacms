import { hasNoCredentials } from '../webhookURLs'

const INVALID_PREVIEW_URL = 'compositions/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials'

const hasWebScheme = (url: URL): boolean => url.protocol === 'https:' || url.protocol === 'http:'

/** COMPONENTS.COMPOSITION-6, COMPONENTS.PREVIEW-2: the origin of an absolute `http:` or `https:` URL without credentials. */
const previewOrigin = (previewURL: string): string | undefined => {
  const parsed = URL.parse(previewURL)
  if (parsed === null || !hasWebScheme(parsed) || !hasNoCredentials(parsed)) return undefined
  return parsed.origin
}

/** COMPONENTS.COMPOSITION-6: empty, or a URL with an origin (COMPONENTS.PREVIEW-2). */
const isAcceptedPreviewURL = (value: string): boolean => value === '' || previewOrigin(value) !== undefined

export { INVALID_PREVIEW_URL, previewOrigin, isAcceptedPreviewURL }
