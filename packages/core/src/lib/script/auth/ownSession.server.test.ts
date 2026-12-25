import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { randomBytes, randomUUID } from 'node:crypto'
import type { Cookies } from '@sveltejs/kit'
import { memory, type refuseStorage as RefuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed } from '#lib/script/testing/keyManifests.js'
import { toBase64 } from '#lib/script/signing/envelope.js'
import type { Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

const COOKIE_NAME = '__session'
const MINUTE_MS = 60_000
const PAST_THE_ACCESS_TOKEN_MS = 20 * MINUTE_MS
const SESSIONS = '.genoacms/security/sessions/'

const mockedStorage = vi.hoisted(() => ({ refuse: undefined as unknown as typeof RefuseStorage }))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const replaced: Record<PropertyKey, unknown> = { logging: async () => undefined }
  return {
    host: new Proxy(host, {
      get: (target, key) => Object.hasOwn(replaced, key) ? replaced[key] : Reflect.get(target, key)
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { spyableProviders, refuseStorage } = await import('#lib/script/testing/memoryStorage.js')
  mockedStorage.refuse = refuseStorage
  return spyableProviders
})
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testPolicyReaders)
vi.mock('./providers.server', () => ({
  revalidate: async (subject: string) => ({ subject, email: `${subject}@example.com` })
}))

const authModulePath = './auth.server'
const sessionCookieModulePath = './sessionCookie'
const authModule = async () => await import(/* @vite-ignore */ authModulePath)
const sessionCookieModule = async () => await import(/* @vite-ignore */ sessionCookieModulePath)

const ADA = { sub: 'ada', provider: 'passkey' }

const SIGNED_IN_AT = Date.UTC(2026, 11, 24, 12)

interface Jar { cookies: Cookies, jar: Map<string, string> }

function cookieJar (value?: string): Jar {
  const jar = new Map(value === undefined ? [] : [[COOKIE_NAME, value]])
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, next: string) => { jar.set(name, next) },
    delete: (name: string) => { jar.delete(name) }
  } as unknown as Cookies
  return { cookies, jar }
}

async function signedIn (subject = 'ada', provider = 'passkey'): Promise<Jar> {
  const { openSession } = await authModule()
  const jar = cookieJar()
  await openSession(jar.cookies, { subject, email: `${subject}@example.com` }, provider)
  return jar
}

async function partsOf ({ jar }: Jar): Promise<Parsed> {
  const { unpackSessionCookie } = await sessionCookieModule()
  return unpackSessionCookie(jar.get(COOKIE_NAME))
}

async function withParts (parts: object): Promise<Jar> {
  const { packSessionCookie } = await sessionCookieModule()
  return cookieJar(packSessionCookie(parts as never))
}

async function renew ({ cookies }: Jar): Promise<unknown> {
  const { authenticateRequest } = await authModule()
  return await authenticateRequest(cookies)
}

async function ownSessionOf ({ cookies }: Jar, user = ADA): Promise<unknown> {
  const { ownSession } = await authModule()
  return await ownSession(cookies, user)
}

beforeEach(() => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  captureConsole()
  vi.useFakeTimers({ toFake: ['Date'], now: SIGNED_IN_AT })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the session of a request and when it began', () => {
  it('PASSKEYS.KEY-13, CONTRACT.SIGNIN-6: the session record says when the session began, also after a renewal', async () => {
    const session = await signedIn()
    const first = await partsOf(session)
    const own = { id: first.familyId, beganAt: SIGNED_IN_AT }
    expect(await ownSessionOf(session)).toEqual(own)
    vi.setSystemTime(SIGNED_IN_AT + PAST_THE_ACCESS_TOKEN_MS)
    expect(await renew(session)).toBeDefined()
    expect((await partsOf(session)).refreshToken).not.toBe(first.refreshToken)

    expect(await ownSessionOf(session)).toEqual(own)
  })

  const NOT_THE_PERSONS: Array<{ name: string, session: () => Promise<Jar> }> = [
    {
      name: 'a cookie that names no record',
      session: async () => await withParts({ ...await partsOf(await signedIn()), familyId: randomUUID() })
    },
    { name: 'a record of another subject', session: async () => await signedIn('grace') },
    { name: 'a record of another provider', session: async () => await signedIn('ada', 'array') }
  ]

  it.each(NOT_THE_PERSONS)('PASSKEYS.KEY-13: a record that is not the person\'s says nothing: $name', async ({ session }) => {
    const request = await session()

    expect(await ownSessionOf(request)).toBeUndefined()
  })

  const BORROWED: Array<{ name: string, token: (own: string) => string | undefined }> = [
    { name: 'its own refresh token', token: own => own },
    { name: 'a made up refresh token', token: () => randomBytes(32).toString('base64url') },
    { name: 'no refresh token', token: () => undefined }
  ]

  it.each(BORROWED)('PASSKEYS.KEY-13: the identifier of a recent session is not enough: $name', async ({ token }) => {
    const old = await partsOf(await signedIn())
    vi.setSystemTime(SIGNED_IN_AT + PAST_THE_ACCESS_TOKEN_MS)
    const recent = await signedIn()
    const { familyId } = await partsOf(recent)

    const borrowed = await withParts({ accessToken: old.accessToken, refreshToken: token(old.refreshToken), familyId })

    expect(await ownSessionOf(borrowed)).toBeUndefined()
    vi.setSystemTime(SIGNED_IN_AT + 2 * PAST_THE_ACCESS_TOKEN_MS)
    expect(await renew(recent)).toMatchObject({ sub: 'ada' })
  })

  it('PASSKEYS.KEY-13: a request that raced a renewal still counts, for 10 seconds', async () => {
    const session = await signedIn()
    const replaced = await partsOf(session)
    const renewedAt = SIGNED_IN_AT + PAST_THE_ACCESS_TOKEN_MS
    vi.setSystemTime(renewedAt)
    expect(await renew(session)).toBeDefined()
    const raced = await withParts(replaced)

    vi.setSystemTime(renewedAt + 5_000)
    expect(await ownSessionOf(raced)).toEqual({ id: replaced.familyId, beganAt: SIGNED_IN_AT })
    vi.setSystemTime(renewedAt + 11_000)
    expect(await ownSessionOf(raced)).toBeUndefined()

    vi.setSystemTime(renewedAt + PAST_THE_ACCESS_TOKEN_MS)
    expect(await renew(session)).toMatchObject({ sub: 'ada' })
  })

  it('PASSKEYS.KEY-13, PASSKEYS.KEY-3: a session record that cannot be read is not taken for an old session', async () => {
    const session = await signedIn()
    mockedStorage.refuse('getObject', SESSIONS, 'storage unreachable')

    await expect(ownSessionOf(session)).rejects.toThrow('storage unreachable')
  })
})
