import type { WebhookSettings } from '@genoacms/config'
import { governingPolicy } from '#lib/script/securityPolicy/policy.server.js'
import { isWebhookURL, MAX_WEBHOOK_URLS } from '#lib/script/components/composition/webhookURLs.js'
import { signCompositionEvent, type CompositionEventBody, type SignedCompositionEvent } from './event'
import { deliverySettings } from './settings.server'

interface DeliveryOutcome {
  delivered: string[]
  failed: Array<{ url: string, reason: string }>
}

type Sleep = (ms: number) => Promise<void>

type Attempt = { ok: true } | { ok: false, reason: string }

const sleepFor: Sleep = async ms => { await new Promise(resolve => setTimeout(resolve, ms)) }

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

function verdictOf (response: Response): Attempt {
  if (response.type === 'opaqueredirect') return { ok: false, reason: 'redirect 0' }
  const { status } = response
  if (status >= 200 && status <= 299) return { ok: true }
  if (status >= 300 && status <= 399) return { ok: false, reason: `redirect ${status}` }
  return { ok: false, reason: `status ${status}` }
}

function failureReason (error: unknown): string {
  if (error instanceof Error && error.name === 'TimeoutError') return 'timeout'
  const cause = error instanceof Error ? error.cause : undefined
  const message = cause instanceof Error && cause.message !== '' ? cause.message : messageOf(error)
  return `network: ${message}`
}

/** WEBHOOKS.EVENT-3: one request, never throwing. */
async function postEvent (url: string, body: string, timeoutMs: number): Promise<Attempt> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs)
    })
    await response.body?.cancel().catch(() => undefined)
    return verdictOf(response)
  } catch (error) {
    return { ok: false, reason: failureReason(error) }
  }
}

/** WEBHOOKS.DELIVERY-1: every URL failed with one reason, nothing sent. */
const failEvery = (urls: string[], reason: string): DeliveryOutcome => ({
  delivered: [],
  failed: [...new Set(urls)].map(url => ({ url, reason }))
})

interface Plan {
  body: string
  settings: WebhookSettings
  deadline: number
  sleep: Sleep
}

const attemptTime = ({ settings, deadline }: Plan): number =>
  Math.max(0, Math.min(settings.attemptTimeoutSeconds * 1000, deadline - Date.now()))

// WEBHOOKS.DELIVERY-1
async function deliverTo (url: string, plan: Plan): Promise<string | undefined> {
  for (let attempt = 1; ; attempt++) {
    const sent = await postEvent(url, plan.body, attemptTime(plan))
    if (sent.ok) return undefined
    const delay = plan.settings.backoffMilliseconds * 2 ** (attempt - 1)
    if (attempt >= plan.settings.attempts || Date.now() + delay >= plan.deadline) return sent.reason
    await plan.sleep(delay)
    if (Date.now() >= plan.deadline) return sent.reason
  }
}

function refusalOf (url: string, origins: readonly string[]): string | undefined {
  if (!isWebhookURL(url)) return 'invalid-url'
  const { origin } = new URL(url)
  return origins.includes(origin) ? undefined : `origin-not-allowed: ${origin}`
}

interface Result {
  url: string
  reason: string | undefined
}

const outcomeOf = (results: Result[]): DeliveryOutcome => ({
  delivered: results.filter(result => result.reason === undefined).map(result => result.url),
  failed: results.flatMap(({ url, reason }) => reason === undefined ? [] : [{ url, reason }])
})

/** WEBHOOKS.DELIVERY-1, after the reads and the signing: checks each URL by itself, then sends to the rest at once. */
async function deliverEvent (
  envelope: SignedCompositionEvent,
  urls: string[],
  settings: WebhookSettings,
  origins: readonly string[],
  sleep: Sleep = sleepFor
): Promise<DeliveryOutcome> {
  const plan: Plan = { body: JSON.stringify(envelope), settings, deadline: Date.now() + settings.budgetSeconds * 1000, sleep }
  const results = await Promise.all([...new Set(urls)].map(async (url, index): Promise<Result> => {
    if (index >= MAX_WEBHOOK_URLS) return { url, reason: 'too-many-urls' }
    return { url, reason: refusalOf(url, origins) ?? await deliverTo(url, plan) }
  }))
  return outcomeOf(results)
}

type AllowedOrigins =
  | { ok: true, origins: readonly string[] }
  | { ok: false, reason: string }

async function allowedOrigins (): Promise<AllowedOrigins> {
  try {
    const policy = await governingPolicy()
    if (!policy.ok) return { ok: false, reason: 'security-policy/damaged' }
    return { ok: true, origins: policy.policy.webhookOrigins }
  } catch (error) {
    return { ok: false, reason: `security-policy/unreachable: ${messageOf(error)}` }
  }
}

/** WEBHOOKS.DELIVERY-1, whole: reads the policy, then the settings, then signs, then delivers; never throws. */
async function sendCompositionEvent (
  body: CompositionEventBody,
  deliveryId: string,
  urls: string[],
  sleep?: Sleep
): Promise<DeliveryOutcome> {
  if (urls.length === 0) return { delivered: [], failed: [] }
  const allowed = await allowedOrigins()
  if (!allowed.ok) return failEvery(urls, allowed.reason)
  const settings = await deliverySettings()
  let envelope: SignedCompositionEvent
  try {
    envelope = await signCompositionEvent(body, deliveryId)
  } catch (error) {
    return failEvery(urls, `unsigned: ${messageOf(error)}`)
  }
  return await deliverEvent(envelope, urls, settings, allowed.origins, sleep)
}

export { postEvent, failEvery, deliverEvent, sendCompositionEvent }
export type { DeliveryOutcome, Sleep }
