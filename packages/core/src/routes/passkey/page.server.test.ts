import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, rootSigned } from '#lib/script/testing/keyManifests.js'
import { softwarePasskey } from '#lib/script/testing/softwarePasskey.js'
import { toBase64 } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'

vi.setConfig({ testTimeout: 60_000 })

const ORIGIN = 'https://cms.example.com'
const DOMAIN = 'cms.example.com'

const configured = vi.hoisted(() => ({ passkeys: undefined as undefined | { origin: string } }))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const replaced: Record<PropertyKey, () => unknown> = {
    passkeys: () => configured.passkeys,
    authorization: () => ({ roles: {}, assignments: {} }),
    logging: () => async () => undefined
  }
  return {
    host: new Proxy(host, {
      get: (target, key) => Object.hasOwn(replaced, key) ? replaced[key]() : Reflect.get(target, key)
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const PATH = '.genoacms/security/passkeys.json'
const TOKEN = randomBytes(32).toString('base64url')

type Handler = (event: unknown) => Promise<unknown>

interface Route { load: Handler, actions: Record<'open' | 'add', Handler> }

const routeModule: string = './+page.server'

async function route (): Promise<Route> {
  return await import(/* @vite-ignore */ routeModule) as unknown as Route
}

async function storeOpenLink (): Promise<void> {
  const link = {
    tokenHash: createHash('sha256').update(TOKEN, 'utf8').digest('hex'),
    expiresAt: Date.now() + 86_400_000
  }
  const payload = { sequence: 1, endedAt: 0, people: { ada: { passkeys: [], link } } }
  memory.set(PATH, JSON.stringify(rootSigned('genoacms.passkeys.v1', payload as unknown as JsonValue)))
  memorySecrets.set('GENOACMS_PASSKEYS_SEQUENCE', '1')
  const { writeUsersManifest } = await import('#lib/script/authorization/manifests.server.js')
  await writeUsersManifest([{ subject: 'passkey:ada', email: 'ada@example.com', roles: [] }])
}

const rightCredential = (): string => JSON.stringify(softwarePasskey().created({
  challenge: createHash('sha256').update(`genoacms.passkeySetup.v1:${TOKEN}`, 'utf8').digest('base64url'),
  rpId: DOMAIN,
  origin: ORIGIN,
  subject: 'ada'
}))

function untouchedCookies () {
  return { get: vi.fn(), set: vi.fn(), delete: vi.fn(), getAll: vi.fn(() => []), serialize: vi.fn(() => '') }
}

function formEvent (action: string, members: Record<string, string>, cookies = untouchedCookies()) {
  const body = new FormData()
  for (const [name, value] of Object.entries(members)) body.set(name, value)
  const url = new URL(`${ORIGIN}/passkey?/${action}`)
  return { locals: {}, cookies, url, request: new Request(url, { method: 'POST', body }), getClientAddress: () => '127.0.0.1' }
}

const addEvent = (credential: string, cookies = untouchedCookies()) =>
  formEvent('add', { token: TOKEN, name: 'Laptop', credential }, cookies)

async function answerOf (run: () => unknown): Promise<unknown> {
  try {
    return await run()
  } catch (thrown) {
    return thrown
  }
}

beforeEach(() => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  configured.passkeys = { origin: ORIGIN }
  captureConsole()
})

afterEach(() => { vi.restoreAllMocks() })

describe('the route of the setup page', () => {
  it.fails('PKY-8, PKY-9: without passkeys in the config the address does not exist', async () => {
    configured.passkeys = undefined
    const { load, actions } = await route()
    const missing = { status: 404 }

    const url = new URL(`${ORIGIN}/passkey`)
    expect(await answerOf(() => load({ locals: {}, cookies: untouchedCookies(), url }))).toMatchObject(missing)
    expect(await answerOf(() => actions.open(formEvent('open', { token: TOKEN })))).toMatchObject(missing)
    expect(await answerOf(() => actions.add(addEvent(rightCredential())))).toMatchObject(missing)
    expect(memory.has(PATH)).toBe(false)
  })

  it.fails('PKY-9: a passkey that was added leads to the login page, and opens no session', async () => {
    await storeOpenLink()
    const { actions } = await route()
    const cookies = untouchedCookies()

    const answer = await answerOf(() => actions.add(addEvent(rightCredential(), cookies)))

    expect(answer).toMatchObject({ status: 303, location: '/login?provider=passkey' })
    expect(cookies.set).not.toHaveBeenCalled()
    expect(cookies.serialize).not.toHaveBeenCalled()
  })

  it.fails('PKY-9: a refusal answers 400 with its reason', async () => {
    await storeOpenLink()
    const { actions } = await route()

    const answer = await answerOf(() => actions.add(addEvent('{"id": ')))

    expect(answer).toMatchObject({ status: 400, data: { reason: 'not-accepted' } })
  })
})
