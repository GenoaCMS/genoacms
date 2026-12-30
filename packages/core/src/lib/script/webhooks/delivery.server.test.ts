import { describe, it, expect, vi, afterEach } from 'vitest'
import { startReceiver, closeReceivers, refusedURL } from '#lib/script/testing/receiver.js'
import { DELIVERY, TREE_DIGEST } from '#lib/script/testing/webhooks.js'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

const delivery = async (): Promise<Parsed> => await importModule('#lib/script/webhooks/delivery.server.js')

const ENVELOPE = {
  alg: 'ML-DSA-65',
  keyId: 'key-1',
  type: 'genoacms.compositionWebhook.v1',
  payload: { event: 'composition.built', deliveryId: DELIVERY, composition: 'home', treeDigest: TREE_DIGEST, sentAt: '2026-12-13T10:00:00.000Z' },
  signature: 'c2lnbmF0dXJl'
}
const SETTINGS = { attempts: 3, attemptTimeoutSeconds: 5, backoffMilliseconds: 1_000, budgetSeconds: 10 }
const ONCE = { ...SETTINGS, attempts: 1 }

const instantSleep = () => vi.fn(async (_ms: number) => {})

interface Delivery { urls: string[], settings?: typeof SETTINGS, origins?: string[], sleep?: (ms: number) => Promise<void> }

async function deliver ({ urls, settings = SETTINGS, origins, sleep }: Delivery): Promise<Parsed> {
  const { deliverEvent } = await delivery()
  return await deliverEvent(ENVELOPE, urls, settings, origins ?? originsOf(urls), sleep)
}

const originsOf = (urls: string[]): string[] => [...new Set(urls.filter(url => URL.canParse(url)).map(url => new URL(url).origin))]

async function timed<T> (run: () => Promise<T>): Promise<{ result: T, elapsed: number }> {
  const started = performance.now()
  const result = await run()
  return { result, elapsed: performance.now() - started }
}

afterEach(async () => { await closeReceivers() })

describe('the request', () => {
  it('WEBHOOKS.EVENT-3: an event is one POST of the envelope as JSON', async () => {
    const receiver = await startReceiver({ status: 204 })

    const outcome = await deliver({ urls: [receiver.url] })

    expect(outcome).toEqual({ delivered: [receiver.url], failed: [] })
    expect(receiver.requests).toHaveLength(1)
    expect(receiver.requests[0]).toMatchObject({ method: 'POST', path: '/hook' })
    expect(receiver.requests[0]?.headers['content-type']).toBe('application/json')
    expect(JSON.parse(receiver.requests[0]?.body ?? '')).toEqual(ENVELOPE)
  })

  it('WEBHOOKS.EVENT-3: a redirect is a failure and is not followed', async () => {
    const target = await startReceiver({ status: 204 })
    const receiver = await startReceiver({ status: 302, headers: { location: target.url } })

    const outcome = await deliver({ urls: [receiver.url], settings: ONCE, origins: [receiver.origin, target.origin] })

    expect(outcome).toEqual({ delivered: [], failed: [{ url: receiver.url, reason: 'redirect 302' }] })
    expect(receiver.requests).toHaveLength(1)
    expect(target.requests).toEqual([])
  })

  it('WEBHOOKS.EVENT-3: other statuses, silence and a refused connection fail with their reasons', async () => {
    const failing = await startReceiver({ status: 500 })
    const silent = await startReceiver('never')
    const refused = await refusedURL()

    const outcome = await deliver({ urls: [failing.url, silent.url, refused], settings: { ...ONCE, attemptTimeoutSeconds: 1 } })

    expect(outcome.delivered).toEqual([])
    expect(outcome.failed).toEqual([
      { url: failing.url, reason: 'status 500' },
      { url: silent.url, reason: 'timeout' },
      { url: refused, reason: expect.stringMatching(/^network: ./) }
    ])
  })
})

describe('delivering an event', () => {
  it('WEBHOOKS.DELIVERY-1: a URL is retried until it answers 2xx, waiting backoff then twice it', async () => {
    let asked = 0
    const receiver = await startReceiver(() => ({ status: ++asked <= 2 ? 503 : 200 }))
    const sleep = instantSleep()

    const outcome = await deliver({ urls: [receiver.url], settings: { ...SETTINGS, backoffMilliseconds: 100 }, sleep })

    expect(outcome).toEqual({ delivered: [receiver.url], failed: [] })
    expect(receiver.requests).toHaveLength(3)
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 200])

    const failing = await startReceiver({ status: 503 })
    const waits = instantSleep()

    const exhausted = await deliver({ urls: [failing.url], settings: { ...SETTINGS, backoffMilliseconds: 100 }, sleep: waits })

    expect(exhausted).toEqual({ delivered: [], failed: [{ url: failing.url, reason: 'status 503' }] })
    expect(failing.requests).toHaveLength(3)
    expect(waits).toHaveBeenCalledTimes(2)
  })

  it('WEBHOOKS.DELIVERY-1: no attempt starts after the budget', async () => {
    const receiver = await startReceiver('never')
    const settings = { attempts: 5, attemptTimeoutSeconds: 30, backoffMilliseconds: 0, budgetSeconds: 1 }

    const { result, elapsed } = await timed(async () => await deliver({ urls: [receiver.url], settings }))

    expect(result).toEqual({ delivered: [], failed: [{ url: receiver.url, reason: 'timeout' }] })
    expect(elapsed).toBeLessThan(1_500)
    expect(receiver.requests).toHaveLength(1)
  })

  it('WEBHOOKS.DELIVERY-1: a wait that ends past the deadline starts no further attempt', async () => {
    const receiver = await startReceiver({ status: 503 })
    const settings = { ...SETTINGS, backoffMilliseconds: 100, budgetSeconds: 1 }
    const now = Date.now.bind(Date)
    let slept = 0
    vi.spyOn(Date, 'now').mockImplementation(() => now() + slept)
    const sleep = vi.fn(async (_ms: number) => { slept += settings.budgetSeconds * 1_000 })

    try {
      const outcome = await deliver({ urls: [receiver.url], settings, sleep })

      expect(receiver.requests).toHaveLength(1)
      expect(outcome).toEqual({ delivered: [], failed: [{ url: receiver.url, reason: 'status 503' }] })
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('WEBHOOKS.DELIVERY-1: every URL is sent at once', async () => {
    const first = await startReceiver({ status: 200, delayMs: 800 })
    const second = await startReceiver({ status: 200, delayMs: 800 })

    const outcome = await deliver({ urls: [first.url, second.url], settings: { ...SETTINGS, budgetSeconds: 1 } })

    expect(outcome).toEqual({ delivered: [first.url, second.url], failed: [] })
  })

  it('WEBHOOKS.DELIVERY-1: when the next wait would reach the budget, it stops at once', async () => {
    const receiver = await startReceiver({ status: 500 })
    const sleep = instantSleep()
    const settings = { attempts: 5, attemptTimeoutSeconds: 5, backoffMilliseconds: 10_000, budgetSeconds: 1 }

    const { result, elapsed } = await timed(async () => await deliver({ urls: [receiver.url], settings, sleep }))

    expect(result).toEqual({ delivered: [], failed: [{ url: receiver.url, reason: 'status 500' }] })
    expect(elapsed).toBeLessThan(500)
    expect(receiver.requests).toHaveLength(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it('WEBHOOKS.DELIVERY-1: a composition is told at most 16 distinct URLs', async () => {
    const receiver = await startReceiver({ status: 204 })
    const distinct = Array.from({ length: 17 }, (_, index) => `${receiver.url}/${index + 1}`)
    const urls = [distinct[0] as string, ...distinct]
    const told = distinct.slice(0, 16)
    const excess = distinct[16] as string

    const outcome = await deliver({ urls })

    expect(urls).toHaveLength(18)
    expect(outcome).toEqual({ delivered: told, failed: [{ url: excess, reason: 'too-many-urls' }] })
    expect(receiver.requests.map(request => `${receiver.origin}${request.path}`).sort()).toEqual([...told].sort())
  })

  it('WEBHOOKS.DELIVERY-1: an origin the policy does not list is sent nothing', async () => {
    const listed = await startReceiver(async request => ({ status: 204, delayMs: request.path === '/hook/slow' ? 100 : 0 }))
    const unlisted = await startReceiver({ status: 204 })
    const urls = [`${listed.url}/slow`, `${unlisted.url}/1`, `${listed.url}/fast`, `${unlisted.url}/2`]
    const reason = `origin-not-allowed: ${unlisted.origin}`

    const outcome = await deliver({ urls, origins: [listed.origin] })

    expect(outcome).toEqual({ delivered: [urls[0], urls[2]], failed: [{ url: urls[1], reason }, { url: urls[3], reason }] })
    expect(listed.requests).toHaveLength(2)
    expect(unlisted.requests).toEqual([])
  })

  it('WEBHOOKS.DELIVERY-1: a URL breaking COMPONENTS.COMPOSITION-18\'s rules is sent nothing and fails with invalid-url, before its origin is checked', async () => {
    const receiver = await startReceiver({ status: 204 })
    const unlisted = await startReceiver({ status: 204 })
    const { port } = new URL(unlisted.url)
    const prefix = `http://127.0.0.1:${port}/`
    const invalid = [
      'not a url',
      `ftp://127.0.0.1:${port}/h`,
      `http://user:pw@127.0.0.1:${port}/h`,
      `${prefix}${'a'.repeat(2049 - prefix.length)}`
    ]

    const outcome = await deliver({ urls: [...invalid, receiver.url], origins: [receiver.origin] })

    expect(invalid[3]).toHaveLength(2049)
    expect(outcome).toEqual({ delivered: [receiver.url], failed: invalid.map(url => ({ url, reason: 'invalid-url' })) })
    expect(receiver.requests.map(request => request.path)).toEqual(['/hook'])
    expect(unlisted.requests).toEqual([])
  })
})
