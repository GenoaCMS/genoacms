// COMPONENTS.COMPOSITION-18
const MAX_WEBHOOK_URLS = 16
const MAX_WEBHOOK_URL_LENGTH = 2048

const hasWebScheme = (url: URL): boolean => url.protocol === 'https:' || url.protocol === 'http:'
const hasNoCredentials = (url: URL): boolean => url.username === '' && url.password === ''

/**
 * COMPONENTS.COMPOSITION-18's rules for one URL, which WEBHOOKS.DELIVERY-1 applies again before sending: at most
 * MAX_WEBHOOK_URL_LENGTH characters, an absolute `https:` or `http:` URL without a user name or password.
 */
function isWebhookURL (url: string): boolean {
  if (url.length > MAX_WEBHOOK_URL_LENGTH || !URL.canParse(url)) return false
  const parsed = new URL(url)
  return hasWebScheme(parsed) && hasNoCredentials(parsed)
}

interface Refusal {
  code: string
  message: string
}

const refusal = (code: string, detail: string): Refusal => ({ code, message: `${code}: ${detail}` })

function tooMany (urls: string[]): Refusal | undefined {
  return urls.length > MAX_WEBHOOK_URLS ? refusal('compositions/too-many-webhook-urls', `at most ${MAX_WEBHOOK_URLS}`) : undefined
}

function duplicated (urls: string[]): Refusal | undefined {
  const duplicate = urls.find((url, index) => urls.indexOf(url) !== index)
  return duplicate === undefined ? undefined : refusal('compositions/duplicate-webhook-url', duplicate)
}

function invalid (urls: string[]): Refusal | undefined {
  const url = urls.find(candidate => !isWebhookURL(candidate))
  return url === undefined ? undefined : refusal('compositions/invalid-webhook-url', url)
}

function unlisted (urls: string[], origins: readonly string[]): Refusal | undefined {
  const origin = urls.map(url => new URL(url).origin).find(candidate => !origins.includes(candidate))
  return origin === undefined ? undefined : refusal('compositions/webhook-origin-not-allowed', origin)
}

/** COMPONENTS.COMPOSITION-18: the first refusal, in COMPONENTS.COMPOSITION-18's order; undefined when the list is accepted. */
function webhookURLsRefusal (urls: string[], origins: readonly string[]): Refusal | undefined {
  return tooMany(urls) ?? duplicated(urls) ?? invalid(urls) ?? unlisted(urls, origins)
}

export { MAX_WEBHOOK_URLS, MAX_WEBHOOK_URL_LENGTH, hasNoCredentials, isWebhookURL, webhookURLsRefusal }
