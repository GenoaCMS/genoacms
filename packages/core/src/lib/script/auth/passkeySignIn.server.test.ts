import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SignJWT, decodeJwt } from 'jose'
import type { Cookies } from '@sveltejs/kit'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, passkeySigned } from '#lib/script/testing/keyManifests.js'
import { softwarePasskey } from '#lib/script/testing/softwarePasskey.js'
import { toBase64 } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'

vi.setConfig({ testTimeout: 60_000 })

const COOKIE_NAME = '__session'
const ORIGIN = 'https://cms.example.com'
const DOMAIN = 'cms.example.com'
const ADDRESS = '127.0.0.1'

const configured = vi.hoisted(() => ({
  providers: {} as Record<string, unknown>,
  passkeys: undefined as undefined | { origin: string, label?: string }
}))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const replaced: Record<PropertyKey, () => unknown> = {
    passkeys: () => configured.passkeys,
    authorization: () => ({ roles: {}, assignments: {} }),
    authenticationProviderKeys: () => Object.keys(configured.providers),
    authenticationProviderLabels: () => Object.fromEntries(Object.keys(configured.providers).map(key => [key, key])),
    authentication: () => async (key: string) => {
      const adapter = configured.providers[key]
      if (adapter === undefined) throw new Error(`provider/not-found: ${key}`)
      return adapter
    }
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
vi.mock('#lib/script/securityPolicy/policy.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testPolicyReaders)

const PATH = '.genoacms/security/passkeys.json'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'
const SESSIONS = '.genoacms/security/sessions/'

const PASSWORD_OPTION = {
  id: 'password',
  label: 'Sign in with a password',
  step: {
    kind: 'form',
    fields: [{ name: 'email', label: 'Email', type: 'email' }, { name: 'password', label: 'Password', type: 'password' }]
  }
}
const ARRAY_ADAPTER = { signIn: [PASSWORD_OPTION], respond: async () => ({ rejected: 'credentials' }), getIdentity: async () => null }

const device = softwarePasskey()
const ADA = { subject: 'ada', email: 'ada@example.com' }

const signedTexts = new Map<string, string>()

function signedText (payload: unknown): string {
  const key = JSON.stringify(payload)
  const text = signedTexts.get(key) ?? JSON.stringify(passkeySigned(payload as JsonValue))
  signedTexts.set(key, text)
  return text
}

function storePasskeys (sequence = 1, endedAt?: number): void {
  const passkeys = [{ id: device.id, publicKey: device.publicKey, name: 'Laptop', addedAt: 1_000 }]
  const ada = endedAt === undefined ? { passkeys } : { passkeys, endedAt }
  memory.set(PATH, signedText({ sequence, endedAt: 0, people: { ada } }))
  memorySecrets.set(MARK, String(sequence))
}

async function storeAccount (): Promise<void> {
  const { writeUsersManifest } = await import('#lib/script/authorization/manifests.server.js')
  await writeUsersManifest([{ subject: 'passkey:ada', email: ADA.email, roles: [] }])
}

function cookieJar (initial: Record<string, string> = {}) {
  const jar = new Map(Object.entries(initial))
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => { jar.set(name, value) },
    delete: (name: string) => { jar.delete(name) }
  } as unknown as Cookies
  return { cookies, jar }
}

const loginPageModule: string = './loginPage.server'
const signInModule: string = './signIn.server'
const authModule: string = './auth.server'
const sessionCookieModule: string = './sessionCookie'
const rootKeyModule: string = '#lib/script/signing/rootKey.server.js'

async function loginPageFor (cookies: Cookies) {
  const { loginPage } = await import(/* @vite-ignore */ loginPageModule)
  return await loginPage(cookies, new URL('/login', ORIGIN))
}

async function submit (cookies: Cookies, data: FormData): Promise<unknown> {
  const { submitSignIn } = await import(/* @vite-ignore */ signInModule)
  return await submitSignIn({ provider: 'passkey', option: 'passkey', data }, cookies, ADDRESS)
}

async function authenticate (cookies: Cookies): Promise<unknown> {
  const { authenticateRequest } = await import(/* @vite-ignore */ authModule)
  return await authenticateRequest(cookies)
}

function answerForm (request: { challenge: string }, pending: string): FormData {
  const answer = device.answer({ challenge: request.challenge, rpId: DOMAIN, origin: ORIGIN, subject: ADA.subject })
  const data = new FormData()
  data.set('credential', JSON.stringify(answer))
  data.set('pending', pending)
  return data
}

async function signedInWithPasskey () {
  const { cookies, jar } = cookieJar()
  expect(await submit(cookies, new FormData())).toEqual({ outcome: 'next-step' })
  const pendingToken = jar.get(COOKIE_NAME) as string
  const page = await loginPageFor(cookies)
  const form = answerForm(page.options[0].step.request, page.pending)
  expect(await submit(cookies, form)).toEqual({ outcome: 'signed-in' })
  return { cookies, jar, form, pendingToken }
}

async function sessionIn (jar: Map<string, string>) {
  const { unpackSessionCookie } = await import(/* @vite-ignore */ sessionCookieModule)
  return unpackSessionCookie(jar.get(COOKIE_NAME))
}

async function expireAccessToken (jar: Map<string, string>): Promise<void> {
  const { packSessionCookie } = await import(/* @vite-ignore */ sessionCookieModule)
  const { getSessionKey } = await import(/* @vite-ignore */ rootKeyModule)
  const expired = await new SignJWT({ email: ADA.email, provider: 'passkey' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(ADA.subject)
    .setIssuedAt(0)
    .setExpirationTime(1)
    .sign(await getSessionKey())
  jar.set(COOKIE_NAME, packSessionCookie({ ...await sessionIn(jar), accessToken: expired }))
}

async function sessionOfAda () {
  const { openSession } = await import(/* @vite-ignore */ authModule)
  const { cookies, jar } = cookieJar()
  await openSession(cookies, ADA, 'passkey')
  await expireAccessToken(jar)
  return { cookies, jar }
}

const families = (): string[] => memory.names().filter(name => name.startsWith(SESSIONS))

beforeEach(async () => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  configured.providers = { array: ARRAY_ADAPTER }
  configured.passkeys = { origin: ORIGIN }
  captureConsole()
  await storeAccount()
  storePasskeys()
})

afterEach(() => { vi.restoreAllMocks() })

describe('signing in with a stored passkey', () => {
  it('PASSKEYS.KEY-4, CONTRACT.SIGNIN-15: passkeys are offered after the providers of the config, under their label', async () => {
    const offered = (name: string) => [
      { provider: 'array', option: 'password' },
      {
        provider: 'passkey',
        option: 'passkey',
        name,
        label: 'Sign in with a passkey',
        address: '/login?provider=passkey&option=passkey',
        step: { kind: 'form', fields: [] }
      }
    ]

    expect((await loginPageFor(cookieJar().cookies)).entries).toMatchObject(offered('Passkey'))
    configured.passkeys = { origin: ORIGIN, label: 'Security key' }
    expect((await loginPageFor(cookieJar().cookies)).entries).toMatchObject(offered('Security key'))
  })

  it('PASSKEYS.KEY-4, CONTRACT.SIGNIN-15: alone, the entry is named by its option', async () => {
    configured.providers = {}

    const page = await loginPageFor(cookieJar().cookies)

    expect(page.entries).toMatchObject([{ provider: 'passkey', name: 'Sign in with a passkey' }])
    expect(page.entries).toHaveLength(1)
  })

  it('PASSKEYS.KEY-5, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-18: a person signs in with a passkey', async () => {
    const { jar } = await signedInWithPasskey()

    const session = await sessionIn(jar)

    expect(decodeJwt(session.accessToken)).toMatchObject({ sub: ADA.subject, email: ADA.email, provider: 'passkey' })
    expect(families()).toEqual([`${SESSIONS}${session.familyId}.json`])
    expect(memory.json(families()[0]).payload).toMatchObject({ subject: ADA.subject, provider: 'passkey' })
  })

  it('PASSKEYS.KEY-5, CONTRACT.SIGNIN-16: an answer that was used signs nobody in again', async () => {
    const { form, pendingToken } = await signedInWithPasskey()
    const replay = cookieJar({ [COOKIE_NAME]: pendingToken })

    expect(await submit(replay.cookies, form)).toEqual({ outcome: 'failed', failure: 'sign-in-expired', kept: {} })

    expect(replay.jar.size).toBe(0)
    expect(families()).toHaveLength(1)
  })

  it('PASSKEYS.KEY-6, CONTRACT.SIGNIN-7: a session that is not ended is renewed, and an ended one is signed out', async () => {
    const { cookies, jar } = await sessionOfAda()
    const expired = (await sessionIn(jar)).accessToken

    expect(await authenticate(cookies)).toMatchObject({ sub: ADA.subject, provider: 'passkey' })
    expect((await sessionIn(jar)).accessToken).not.toBe(expired)

    storePasskeys(2, Date.now())
    await expireAccessToken(jar)

    expect(await authenticate(cookies)).toBeUndefined()
    expect(jar.size).toBe(0)
    expect(families()).toEqual([])
  })

  it('PASSKEYS.KEY-3, CONTRACT.SIGNIN-7: a renewal fails and keeps the session while the passkeys cannot be read', async () => {
    const { cookies, jar } = await sessionOfAda()
    const cookie = jar.get(COOKIE_NAME)
    const family = memory.text(families()[0])
    memory.set(PATH, 'not json {')

    await expect(authenticate(cookies)).rejects.toThrow('session/revalidation-failed: passkey: ')

    expect(jar.get(COOKIE_NAME)).toBe(cookie)
    expect(memory.text(families()[0])).toBe(family)
  })

  it('PASSKEYS.KEY-4: without the stanza core offers no passkeys', async () => {
    configured.passkeys = undefined
    const { cookies, jar } = await sessionOfAda()

    const page = await loginPageFor(cookieJar().cookies)

    expect(page.entries.map((entry: { provider: string }) => entry.provider)).toEqual(['array'])
    expect(await submit(cookieJar().cookies, new FormData()))
      .toEqual({ outcome: 'failed', failure: 'sign-in-expired', kept: {} })
    expect(await authenticate(cookies)).toBeUndefined()
    expect(jar.size).toBe(0)
  })
})
