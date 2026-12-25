import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import { decodeJwt } from 'jose'
import type { Cookies } from '@sveltejs/kit'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { signingKey } from '#lib/script/testing/signingKeys.js'
import { sign } from '#lib/script/signing/envelope.js'
import { serializeRolesManifest, serializeUsersManifest } from '../authorization/manifests'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { unpackSessionCookie, packSessionCookie } from './sessionCookie'

const COOKIE_NAME = 'session'
const SESSION_KEY = new Uint8Array(32).fill(7)
const ADDRESS = '127.0.0.1'
const PENDING_PREFIX = '.genoacms/security/sign-in/pending-'
const MINUTE = 60_000
const START = 1_700_000_000_000

type Operation = 'read' | 'write' | 'delete'
interface Submitted { option: string, values: Record<string, string>, state?: string, credential?: unknown }
interface FakeAdapter {
  signIn: unknown[]
  respond: (submission: Submitted) => Promise<unknown>
  getIdentity: (subject: string) => Promise<null>
}

const configured = vi.hoisted(() => ({ adapters: {} as Record<string, unknown> }))
const storage = vi.hoisted(() => ({ fails: (_operation: string, _name: string): boolean => false }))

vi.mock('#lib/script/host.server.js', () => ({
  host: {
    get cookieName () { return COOKIE_NAME },
    get authenticationProviderKeys () { return Object.keys(configured.adapters) },
    authentication: async (key: string) => {
      if (!Object.hasOwn(configured.adapters, key)) throw new Error(`provider/not-found: ${key}`)
      const adapter = configured.adapters[key]
      if (adapter instanceof Error) throw adapter
      return adapter
    },
    defaultBucket: 'genoacms-tests',
    buckets: ['genoacms-tests'],
    logging: async () => undefined
  }
}))
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  type Reference = Parameters<typeof memoryProviders.getObject>[0]
  const attempt = (operation: Operation, { name }: Reference): void => {
    if (storage.fails(operation, name)) throw new Error('storage/outage')
  }
  return {
    ...memoryProviders,
    getObject: async (reference: Reference) => { attempt('read', reference); return await memoryProviders.getObject(reference) },
    uploadObject: async (reference: Reference, data: string, options?: object) => { attempt('write', reference); await memoryProviders.uploadObject(reference, data, options) },
    deleteObject: async (reference: Reference) => { attempt('delete', reference); await memoryProviders.deleteObject(reference) }
  }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
const sessionKey = vi.hoisted(() => ({ failure: undefined as Error | undefined }))

vi.mock('#lib/script/signing/rootKey.server.js', () => ({
  getSessionKey: async () => {
    if (sessionKey.failure !== undefined) throw sessionKey.failure
    return SESSION_KEY
  }
}))

const access = vi.hoisted(() => ({
  answer: {
    accessTokenMinutes: 15,
    refreshTokenDays: 14,
    grantCacheSeconds: 30,
    signInFailuresPerPair: 5,
    signInFailuresPerAddress: 50,
    signInWindowMinutes: 15
  } as unknown
}))

vi.mock('#lib/script/securityPolicy/policy.server.js', () => ({
  accessPolicy: async () => access.answer,
  cachedAccessPolicy: async () => access.answer
}))

/** What a submission asked of the limits and the providers, in order. */
const limited = vi.hoisted(() => ({
  verdict: 'allowed' as 'allowed' | 'too-many-attempts',
  unreadable: undefined as Error | undefined,
  journal: [] as unknown[][]
}))

vi.mock('./limits.server', () => ({
  checkLimits: async (attempt: object) => {
    limited.journal.push(['check', { ...attempt }])
    if (limited.unreadable !== undefined) throw limited.unreadable
    return limited.verdict
  },
  recordFailure: async (attempt: object) => { limited.journal.push(['record', { ...attempt }]) },
  clearFailures: async (attempt: object) => { limited.journal.push(['clear', { ...attempt }]) }
}))

const identity = { subject: 'subject-1', email: 'admin@example.com' }
const admitted: { value: { subject: string, email: string }, provider: string } = { value: identity, provider: 'b' }
const credentials: { valid: boolean, failure: 'invalid-credentials' | 'too-many-attempts' | 'sign-in-unavailable' } = { valid: true, failure: 'invalid-credentials' }

vi.mock('#lib/script/activity/record.server.js', () => ({
  recordActivity: async (actor: unknown, action: string) => { activity.push({ actor, action }) }
}))

const principal: { known: boolean, declarationsOnly: boolean, failure?: Error } = { known: true, declarationsOnly: false }
const askedAbout: string[] = []
const activity: Array<{ actor: unknown, action: string }> = []

vi.mock('../authorization/resolution.server', () => ({
  resolvePrincipal: async (subject: string) => { askedAbout.push(subject); if (principal.failure !== undefined) throw principal.failure; return { known: principal.known, context: { fromDeclarationsOnly: principal.declarationsOnly }, warnings: [] } }
}))

const EXPIRY = Date.now() + 14 * 24 * 60 * 60 * 1_000

const started = { familyId: '8f14e45f-ceea-467a-9b1e-7a12c0e7a1d4', token: 'refresh-token-1', expiresAt: EXPIRY }
const startedWith: unknown[][] = []
const sessionStore: { failure?: Error } = {}

vi.mock('./session.server', () => ({
  startSession: async (...args: unknown[]) => { startedWith.push(args); if (sessionStore.failure !== undefined) throw sessionStore.failure; return started },
  refreshSession: async () => ({ outcome: 'rejected', reason: 'unknown-session' }),
  revokeSession: async () => undefined
}))

/** Enough of SvelteKit's cookie jar to observe what the module writes. */
function cookieJar (initial: Record<string, string> = {}) {
  const jar = new Map(Object.entries(initial))
  const attributes: object[] = []
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, options: object) => { jar.set(name, value); attributes.push(options) },
    delete: (name: string) => { jar.delete(name) }
  } as unknown as Cookies
  return { cookies, jar, attributes }
}

/** Reads back what the module put in the jar, through the same packing a browser would return. */
function sessionIn (jar: Map<string, string>) {
  return unpackSessionCookie(jar.get(COOKIE_NAME))
}

const field = (name: string, type: string) => ({ name, label: name, type })
const option = (id: string, ...fields: Array<ReturnType<typeof field>>) => ({ id, label: id, step: { kind: 'form', fields } })

const PASSWORD_OPTION = option('password', field('email', 'email'), field('password', 'password'))
const CODE_OPTION = option('code', field('code', 'code'))
const BACKUP_OPTION = option('backup', field('backup', 'text'))
const CODE_CHALLENGE = { options: [CODE_OPTION], state: 'state-code' }
const BACKUP_CHALLENGE = { options: [BACKUP_OPTION], state: 'state-backup' }
const WRONG_CODE = { rejected: 'credentials', retry: true }

const asked: Array<[string, Submitted]> = []

function credentialsAnswer (): unknown {
  if (credentials.valid) return admitted.value
  if (credentials.failure === 'invalid-credentials') return { rejected: 'credentials' }
  throw new Error(credentials.failure === 'too-many-attempts' ? 'authentication/throttled' : 'authentication/provider-failed: 503 down')
}

const passwordProvider = (): FakeAdapter => ({
  signIn: [PASSWORD_OPTION],
  respond: async () => { limited.journal.push(['providers']); return credentialsAnswer() },
  getIdentity: async () => null
})

function stepped (key: string, answers: Record<string, (submission: Submitted) => unknown>, signIn: unknown[] = [PASSWORD_OPTION]): FakeAdapter {
  return {
    signIn,
    respond: async submission => {
      asked.push([key, structuredClone(submission)])
      return await answers[submission.option](submission)
    },
    getIdentity: async () => null
  }
}

const codeProvider = (key = 'b', code: () => unknown = () => admitted.value): FakeAdapter =>
  stepped(key, { password: () => CODE_CHALLENGE, code })

const askedFor = (optionId: string) => asked.filter(([, submission]) => submission.option === optionId)

interface Posted { provider?: string | null, option: string, values?: Record<string, string>, pending?: string, credential?: string }

function posted ({ provider = null, option: optionId, values = {}, pending, credential }: Posted) {
  const data = new FormData()
  if (pending !== undefined) data.set('pending', pending)
  if (credential !== undefined) data.set('credential', credential)
  for (const [name, value] of Object.entries(values)) data.set(`field.${name}`, value)
  return { provider, option: optionId, data }
}

const passwordForm = (provider = 'b', email = identity.email, password = 'password'): Posted =>
  ({ provider, option: 'password', values: { email, password } })
const codeForm = (pending: string, code = '123456'): Posted => ({ option: 'code', values: { code }, pending })

const signInModulePath = './signIn.server'
const signInModule = async () => await import(/* @vite-ignore */ signInModulePath)

interface Outcome { outcome: string, failure?: string, kept?: Record<string, string> }

async function submit (cookies: Cookies, form: Posted, address = ADDRESS): Promise<Outcome> {
  const { submitSignIn } = await signInModule()
  return await submitSignIn(posted(form), cookies, address)
}

class SignInError extends Error {
  constructor (readonly code: string | undefined) {
    super(code)
  }
}

async function login (email: string, password: string, cookies: Cookies, address: string): Promise<void> {
  const result = await submit(cookies, passwordForm(admitted.provider, email, password), address)
  if (result.outcome === 'failed') throw new SignInError(result.failure)
  expect(result.outcome).toBe('signed-in')
}

const hashOf = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex')
const pendingName = (token: string): string => `${PENDING_PREFIX}${hashOf(token)}.json`
const pendingNames = (): string[] => memory.names().filter(name => name.startsWith(PENDING_PREFIX)).sort()
const payloadOf = (token: string) => memory.json(pendingName(token)).payload

async function startPending (provider = 'b') {
  const { cookies, jar, attributes } = cookieJar()
  expect(await submit(cookies, passwordForm(provider))).toEqual({ outcome: 'next-step' })
  const token = jar.get(COOKIE_NAME) as string
  return { cookies, jar, attributes, token, hash: hashOf(token) }
}

function resetProviders (): void {
  configured.adapters = Object.fromEntries(['a', 'b', 'c', 'array'].map(key => [key, passwordProvider()]))
}

beforeEach(() => {
  resetProviders()
  memory.clear()
  storage.fails = () => false
  credentials.valid = true
  credentials.failure = 'invalid-credentials'
  startedWith.length = 0
  sessionStore.failure = undefined
  sessionKey.failure = undefined
  principal.known = true
  principal.declarationsOnly = false
  principal.failure = undefined
  askedAbout.length = 0
  asked.length = 0
  activity.length = 0
  admitted.value = identity
  admitted.provider = 'b'
  limited.verdict = 'allowed'
  limited.unreadable = undefined
  limited.journal.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('login', () => {
  it('leaves the request able to authenticate and to renew', async () => {
    const { cookies, jar } = cookieJar()

    await login(identity.email, 'password', cookies, '127.0.0.1')

    const session = sessionIn(jar)
    expect(session?.accessToken).toBeDefined()
    // Both halves, or the session is authenticated now and dead at the first expiry.
    expect(session?.refreshToken).toBe(started.token)
    expect(session?.familyId).toBe(started.familyId)
  })

  it('writes exactly one cookie', async () => {
    const { cookies, jar } = cookieJar()

    await login(identity.email, 'password', cookies, '127.0.0.1')

    // Hosts that forward only `__session` strip the rest; a second cookie would not arrive.
    expect([...jar.keys()]).toEqual([COOKIE_NAME])
  })

  it('refuses invalid credentials without writing a cookie', async () => {
    credentials.valid = false
    const { cookies, jar } = cookieJar()

    await expect(login(identity.email, 'wrong', cookies, '127.0.0.1')).rejects.toThrow('invalid-credentials')
    expect(jar.size).toBe(0)
  })

  it('CONTRACT.SIGNIN-5: a sign-in authorization does not know fails as invalid credentials', async () => {
    principal.known = false
    const { cookies, jar } = cookieJar()

    const refusal = login(identity.email, 'password', cookies, '127.0.0.1')
    await expect(refusal).rejects.toBeInstanceOf(SignInError)
    await expect(refusal).rejects.toMatchObject({ code: 'invalid-credentials' })
    expect(jar.size).toBe(0)
    expect(startedWith).toEqual([])
  })

  it('CONTRACT.SIGNIN-5: a failing authorization check admits nobody', async () => {
    await signInModule()
    principal.failure = new Error('storage/unavailable')
    const { cookies, jar } = cookieJar()

    await expect(login(identity.email, 'password', cookies, '127.0.0.1')).rejects.toThrow()
    expect(startedWith).toEqual([])
    expect(jar.size).toBe(0)
  })

  it('CONTRACT.SIGNIN-5: login logs neither the email nor the password', async () => {
    const PASSWORD = 'correct horse battery staple'
    const lines: string[] = []
    for (const channel of Object.keys(console) as Array<keyof Console>) {
      if (typeof console[channel] !== 'function') continue
      vi.spyOn(console, channel as 'log').mockImplementation((...line: unknown[]) => { lines.push(line.map(part => typeof part === 'string' ? part : JSON.stringify(part)).join(' ')) })
    }
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => { lines.push(String(chunk)); return true })
    }

    await login(identity.email, PASSWORD, cookieJar().cookies, '127.0.0.1')
    for (const failure of ['invalid-credentials', 'too-many-attempts', 'sign-in-unavailable'] as const) {
      credentials.valid = false
      credentials.failure = failure
      await login(identity.email, PASSWORD, cookieJar().cookies, '127.0.0.1').catch(() => undefined)
    }
    credentials.valid = true
    principal.known = false
    await login(identity.email, PASSWORD, cookieJar().cookies, '127.0.0.1').catch(() => undefined)
    limited.verdict = 'too-many-attempts'
    await login(identity.email, PASSWORD, cookieJar().cookies, '127.0.0.1').catch(() => undefined)
    limited.unreadable = new Error('storage/unavailable')
    await login(identity.email, PASSWORD, cookieJar().cookies, '127.0.0.1').catch(() => undefined)
    vi.restoreAllMocks()

    for (const line of lines) {
      expect(line).not.toContain(identity.email)
      expect(line).not.toContain(PASSWORD)
    }
  })

  it('CONTRACT.SIGNIN-5: the session and the access token carry the identity as the provider returned it', async () => {
    admitted.value = { subject: identity.subject, email: ' Ada@Example.COM ' }
    const { cookies, jar } = cookieJar()

    await login(identity.email, 'password', cookies, '127.0.0.1')

    expect(startedWith).toEqual([[{ subject: identity.subject, email: ' Ada@Example.COM ' }, 'b']])
    expect(decodeJwt(sessionIn(jar)?.accessToken as string).email).toBe(' Ada@Example.COM ')
  })

  it('CONTRACT.SIGNIN-5: authorization is asked about the subject', async () => {
    const { cookies } = cookieJar()

    await login(identity.email, 'password', cookies, '127.0.0.1')

    expect(askedAbout).toEqual(['b:subject-1'])
  })

  it('CONTRACT.SIGNIN-5: each failure reaches the caller as its code', async () => {
    for (const failure of ['invalid-credentials', 'too-many-attempts', 'sign-in-unavailable'] as const) {
      credentials.valid = false
      credentials.failure = failure
      const { cookies, jar } = cookieJar()

      const refusal = login(identity.email, 'password', cookies, '127.0.0.1')
      await expect(refusal).rejects.toBeInstanceOf(SignInError)
      await expect(refusal).rejects.toMatchObject({ code: failure, message: failure })
      expect(jar.size).toBe(0)
    }
  })

  it('CONTRACT.SIGNIN-6: a session records the provider that signed it in', async () => {
    const { cookies } = cookieJar()

    await login(identity.email, 'password', cookies, '127.0.0.1')

    expect(startedWith).toEqual([[identity, 'b']])
  })
})

describe('the sign-in limits', () => {
  const ATTEMPT = { provider: 'b', identifier: identity.email, address: ADDRESS, passwordAccepted: false }
  const CHECKED = ['check', ATTEMPT]
  const RECORDED = ['record', ATTEMPT]
  const CLEARED = ['clear', expect.objectContaining({ provider: 'b', identifier: identity.email, address: ADDRESS })]

  const attempt = async (): Promise<{ code?: string, jar: Map<string, string> }> => {
    const { cookies, jar } = cookieJar()
    try {
      await login(identity.email, 'password', cookies, ADDRESS)
      return { jar }
    } catch (error) {
      return { code: (error as { code?: string }).code, jar }
    }
  }

  it('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-9: an attempt over a limit reaches no provider and records nothing', async () => {
    limited.verdict = 'too-many-attempts'

    const { code, jar } = await attempt()

    expect(code).toBe('too-many-attempts')
    expect(limited.journal).toEqual([CHECKED])
    expect(startedWith).toEqual([])
    expect(jar.size).toBe(0)
  })

  it('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-8: a counter that cannot be read makes the sign-in unavailable, before any provider', async () => {
    limited.unreadable = new Error('storage/unavailable')
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const { code, jar } = await attempt()

    expect(code).toBe('sign-in-unavailable')
    expect(limited.journal).toEqual([CHECKED])
    expect(logged.mock.calls).toEqual([['[genoacms:auth] could not read the sign-in failures: storage/unavailable']])
    expect(jar.size).toBe(0)
    logged.mockRestore()
  })

  it('CONTRACT.SIGNIN-9: credentials the providers reject are recorded', async () => {
    credentials.valid = false

    expect((await attempt()).code).toBe('invalid-credentials')
    expect(limited.journal).toEqual([CHECKED, ['providers'], RECORDED])
  })

  it('CONTRACT.SIGNIN-9: a principal authorization does not know is recorded', async () => {
    principal.known = false

    expect((await attempt()).code).toBe('invalid-credentials')
    expect(limited.journal).toEqual([CHECKED, ['providers'], RECORDED])
  })

  it('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9: an identity not known from the declarations alone is unavailable and not recorded', async () => {
    principal.known = false
    principal.declarationsOnly = true

    const { code, jar } = await attempt()

    expect(code).toBe('sign-in-unavailable')
    expect(limited.journal).toEqual([CHECKED, ['providers']])
    expect(jar.size).toBe(0)
    expect(startedWith).toEqual([])
  })

  it.each(['too-many-attempts', 'sign-in-unavailable'] as const)('CONTRACT.SIGNIN-9: a sign-in the providers fail with %s records nothing', async (failure) => {
    credentials.valid = false
    credentials.failure = failure

    expect((await attempt()).code).toBe(failure)
    expect(limited.journal).toEqual([CHECKED, ['providers']])
  })

  it('CONTRACT.SIGNIN-9: a sign-in whose authorization check fails records nothing', async () => {
    principal.failure = new Error('storage/unavailable')

    expect((await attempt()).jar.size).toBe(0)
    expect(limited.journal).toEqual([CHECKED, ['providers']])
  })

  it('CONTRACT.SIGNIN-9: a successful sign-in clears the pair and records nothing', async () => {
    const { code, jar } = await attempt()

    expect(code).toBeUndefined()
    expect(jar.size).toBe(1)
    expect(limited.journal).toEqual([CHECKED, ['providers'], CLEARED])
  })

  it('CONTRACT.SIGNIN-9: clearing uses the typed email even when the provider returns an alias', async () => {
    admitted.value = { subject: identity.subject, email: 'alias@example.com' }

    const { code, jar } = await attempt()

    expect(code).toBeUndefined()
    expect(jar.size).toBe(1)
    expect(limited.journal).toEqual([CHECKED, ['providers'], CLEARED])
  })

  it('CONTRACT.SIGNIN-9: a session-start failure does not clear the pair counter', async () => {
    sessionStore.failure = new Error('storage/unavailable')

    const { jar } = await attempt()

    expect(jar.size).toBe(0)
    expect(limited.journal).toEqual([CHECKED, ['providers']])
  })
})

describe('a sign-in core cannot complete', () => {
  const PASSWORD = 'recognizable-password'
  const CAUSE = 'storage/unavailable'
  const LOGGED = `[genoacms:auth] the sign-in could not be completed: ${CAUSE}`
  const counted = () => limited.journal.filter(([name]) => name === 'record' || name === 'clear')
  const unavailable = { outcome: 'failed', failure: 'sign-in-unavailable' }

  async function submitted () {
    const lines = captureConsole()
    const { cookies, jar } = cookieJar()
    const outcome = await submit(cookies, passwordForm('b', identity.email, PASSWORD))
    return { outcome, jar, lines }
  }

  function expectRefused ({ outcome, jar, lines }: Awaited<ReturnType<typeof submitted>>): void {
    expect(outcome).toStrictEqual({ ...unavailable, kept: { email: identity.email } })
    expect(jar.size).toBe(0)
    expect(counted()).toEqual([])
    expect(activity).toEqual([])
    expect(lines).toEqual([LOGGED])
    expect(lines.join()).not.toContain(identity.email)
    expect(lines.join()).not.toContain(PASSWORD)
  }

  it.each([
    { name: 'the session store rejects', arrange: () => { sessionStore.failure = new Error(CAUSE) } },
    { name: 'the access token cannot be signed', arrange: () => { sessionKey.failure = new Error(CAUSE) } }
  ])('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9: a session that cannot be opened is unavailable: $name', async ({ arrange }) => {
    arrange()

    expectRefused(await submitted())
  })

  it('CONTRACT.SIGNIN-5: authorization data that cannot be asked is unavailable', async () => {
    principal.failure = new Error(CAUSE)

    expectRefused(await submitted())
    expect(startedWith).toEqual([])
  })

  it('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-16: a later step whose session cannot be stored keeps the pending sign-in', async () => {
    configured.adapters.b = codeProvider()
    const { cookies, jar, token, hash } = await startPending()
    const objects = memory.snapshot()
    sessionStore.failure = new Error(CAUSE)
    const lines = captureConsole()

    expect(await submit(cookies, codeForm(hash))).toMatchObject(unavailable)
    expect(lines).toEqual([LOGGED])
    for (const secret of ['123456', token, CODE_CHALLENGE.state]) expect(lines.join()).not.toContain(secret)
    expect(memory.snapshot()).toEqual(objects)
    expect(jar.get(COOKIE_NAME)).toBe(token)
    expect(counted()).toEqual([])

    sessionStore.failure = undefined

    expect(await submit(cookies, codeForm(hash))).toEqual({ outcome: 'signed-in' })
    expect(pendingNames()).toEqual([])
    expect(sessionIn(jar)?.familyId).toBe(started.familyId)
  })
})

describe('a sign-in of several steps', () => {
  beforeEach(() => { configured.adapters.b = codeProvider() })

  it('CONTRACT.J-1f, CONTRACT.SIGNIN-16: a challenge starts no session and keeps a pending sign-in', async () => {
    const { cookies, jar } = cookieJar()

    const outcome = await submit(cookies, passwordForm())

    expect(outcome).toEqual({ outcome: 'next-step' })
    const token = jar.get(COOKIE_NAME) as string
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(pendingNames()).toEqual([pendingName(token)])
    expect(startedWith).toEqual([])
    expect(activity).toEqual([])
    expect(limited.journal.filter(([name]) => name === 'record' || name === 'clear')).toEqual([])
  })

  it('CONTRACT.SIGNIN-16: members the contract does not name are not kept', async () => {
    const extended = {
      ...CODE_CHALLENGE,
      secret: 'challenge',
      options: [{ ...CODE_OPTION, secret: 'option', step: { kind: 'form', secret: 'step', fields: [{ ...field('code', 'code'), secret: 'field' }] } }]
    }
    configured.adapters.b = stepped('b', { password: () => extended })

    const { token } = await startPending()

    expect(payloadOf(token).challenge).toStrictEqual(CODE_CHALLENGE)
  })

  it('CONTRACT.J-1f, CONTRACT.SIGNIN-16, CONTRACT.SIGNIN-6: the next step goes to the same provider with its state', async () => {
    configured.adapters.a = codeProvider('a')
    const { cookies, jar, hash } = await startPending('b')
    asked.length = 0

    const outcome = await submit(cookies, { option: 'code', values: { code: '123456', role: 'Administrator' }, pending: hash })

    expect(outcome).toEqual({ outcome: 'signed-in' })
    expect(asked).toStrictEqual([['b', { option: 'code', values: { code: '123456' }, state: 'state-code' }]])
    expect(startedWith).toEqual([[identity, 'b']])
    expect([...jar.keys()]).toEqual([COOKIE_NAME])
    expect(sessionIn(jar)).toMatchObject({ refreshToken: started.token, familyId: started.familyId })
    expect(pendingNames()).toEqual([])
  })

  it('CONTRACT.SIGNIN-16: a further challenge keeps the expiry and changes the token', async () => {
    configured.adapters.b = stepped('b', { password: () => CODE_CHALLENGE, code: () => BACKUP_CHALLENGE, backup: () => admitted.value })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(START)
    const { cookies, jar, token, hash } = await startPending()
    const { expiresAt } = payloadOf(token)
    vi.setSystemTime(START + 4 * MINUTE)

    expect(await submit(cookies, codeForm(hash))).toEqual({ outcome: 'next-step' })

    const next = jar.get(COOKIE_NAME) as string
    expect(next).not.toBe(token)
    expect(pendingNames()).toEqual([pendingName(next)])
    expect(payloadOf(next)).toStrictEqual({ provider: 'b', identifier: identity.email, passwordAccepted: true, challenge: BACKUP_CHALLENGE, expiresAt })
  })

  const answering = { code: (): unknown => undefined }

  interface Result {
    name: string
    arrange?: () => void
    form?: Partial<Posted>
    outcome: object
    leaves: 'a session' | 'a new step' | 'the step' | 'the first screen'
    calls: number
  }

  const failedWith = (failure: string) => ({ outcome: 'failed', failure })
  const answer = (value: unknown) => () => { answering.code = () => value }
  const throwing = (message: string) => () => { answering.code = () => { throw new Error(message) } }

  const RESULTS: Result[] = [
    { name: 'signed in', arrange: () => { answering.code = () => admitted.value }, outcome: { outcome: 'signed-in' }, leaves: 'a session', calls: 1 },
    { name: 'another challenge', arrange: answer(BACKUP_CHALLENGE), outcome: { outcome: 'next-step' }, leaves: 'a new step', calls: 1 },
    { name: 'a rejection with retry', arrange: answer(WRONG_CODE), outcome: failedWith('invalid-credentials'), leaves: 'the step', calls: 1 },
    { name: 'a credentials rejection', arrange: answer({ rejected: 'credentials' }), outcome: failedWith('invalid-credentials'), leaves: 'the first screen', calls: 1 },
    { name: 'a disabled rejection', arrange: answer({ rejected: 'disabled' }), outcome: failedWith('invalid-credentials'), leaves: 'the first screen', calls: 1 },
    { name: 'an unsupported step', arrange: answer({ rejected: 'unsupported-step' }), outcome: failedWith('unsupported-step'), leaves: 'the first screen', calls: 1 },
    { name: 'an expired rejection', arrange: answer({ rejected: 'expired' }), outcome: failedWith('sign-in-expired'), leaves: 'the first screen', calls: 1 },
    { name: 'an identity that is not admitted', arrange: () => { answering.code = () => admitted.value; principal.known = false }, outcome: failedWith('invalid-credentials'), leaves: 'the first screen', calls: 1 },
    { name: 'an option that was not offered', form: { option: 'backup', values: { backup: 'abc' } }, outcome: failedWith('sign-in-expired'), leaves: 'the first screen', calls: 0 },
    { name: 'a missing field', form: { values: {} }, outcome: failedWith('sign-in-expired'), leaves: 'the first screen', calls: 0 },
    { name: 'a reached limit', arrange: () => { limited.verdict = 'too-many-attempts' }, outcome: failedWith('too-many-attempts'), leaves: 'the step', calls: 0 },
    { name: 'a throttled provider', arrange: throwing('authentication/throttled'), outcome: failedWith('too-many-attempts'), leaves: 'the step', calls: 1 },
    { name: 'a failing provider', arrange: throwing('authentication/provider-failed: 503 down'), outcome: failedWith('sign-in-unavailable'), leaves: 'the step', calls: 1 },
    { name: 'an answer that is none of the three', arrange: answer(null), outcome: failedWith('sign-in-unavailable'), leaves: 'the step', calls: 1 },
    { name: 'an unreadable counter', arrange: () => { limited.unreadable = new Error('storage/unavailable') }, outcome: failedWith('sign-in-unavailable'), leaves: 'the step', calls: 0 }
  ]

  it.each(RESULTS)('CONTRACT.SIGNIN-16: each result keeps or ends the pending sign-in: $name', async ({ arrange, form, outcome, leaves, calls }) => {
    configured.adapters.b = codeProvider('b', () => answering.code())
    const { cookies, jar, token, hash } = await startPending()
    const object = memory.text(pendingName(token))
    arrange?.()

    const result = await submit(cookies, { ...codeForm(hash), ...form })

    expect(result).toMatchObject(outcome)
    expect(askedFor('code').length + askedFor('backup').length).toBe(calls)
    const held = jar.get(COOKIE_NAME)
    if (leaves === 'a session') {
      expect(pendingNames()).toEqual([])
      expect(sessionIn(jar)).toMatchObject({ refreshToken: started.token })
    }
    if (leaves === 'a new step') {
      expect(held).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(held).not.toBe(token)
      expect(pendingNames()).toEqual([pendingName(held as string)])
    }
    if (leaves === 'the step') {
      expect(held).toBe(token)
      expect(pendingNames()).toEqual([pendingName(token)])
      expect(memory.text(pendingName(token))).toBe(object)
    }
    if (leaves === 'the first screen') {
      expect(held).toBeUndefined()
      expect(pendingNames()).toEqual([])
    }
  })

  it('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9, CONTRACT.SIGNIN-16: an identity not known from the declarations alone keeps the step', async () => {
    configured.adapters.b = codeProvider()
    const { cookies, jar, token, hash } = await startPending()
    principal.known = false
    principal.declarationsOnly = true

    expect(await submit(cookies, codeForm(hash))).toMatchObject(failedWith('sign-in-unavailable'))

    expect(jar.get(COOKIE_NAME)).toBe(token)
    expect(pendingNames()).toEqual([pendingName(token)])
    expect(limited.journal.filter(([call]) => call === 'record')).toEqual([])
    expect(startedWith).toEqual([])
  })

  it('CONTRACT.SIGNIN-16: a sign-in ends 10 minutes after its first submission', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(START)
    configured.adapters.b = stepped('b', {
      password: () => { vi.setSystemTime(START + MINUTE); return CODE_CHALLENGE },
      code: () => admitted.value
    })
    const { cookies, jar, token, hash } = await startPending()
    expect(payloadOf(token).expiresAt).toBe(START + 10 * MINUTE)
    vi.setSystemTime(START + 10 * MINUTE)

    expect(await submit(cookies, codeForm(hash))).toMatchObject({ outcome: 'failed', failure: 'sign-in-expired' })

    expect(askedFor('code')).toEqual([])
    expect(jar.size).toBe(0)
  })

  it('CONTRACT.SIGNIN-16: an older form changes nothing', async () => {
    const older = await startPending()
    const newer = await startPending()
    const objects = memory.snapshot()

    const outcome = await submit(newer.cookies, codeForm(older.hash))

    expect(outcome).toEqual({ outcome: 'next-step' })
    expect(askedFor('code')).toEqual([])
    expect(memory.snapshot()).toEqual(objects)
    expect(newer.jar.get(COOKIE_NAME)).toBe(newer.token)
  })

  it('CONTRACT.SIGNIN-16: a later step without a cookie is expired', async () => {
    const session = packSessionCookie({ accessToken: 'header.payload.signature', refreshToken: 'refresh', familyId: '8f14e45f-ceea-467a-9b1e-7a12c0e7a1d4' })
    const jars = [cookieJar(), cookieJar({ [COOKIE_NAME]: 'no-token' }), cookieJar({ [COOKIE_NAME]: session })]
    const other = hashOf(randomBytes(32).toString('base64url'))

    for (const { cookies } of jars) {
      expect(await submit(cookies, codeForm(other))).toMatchObject({ outcome: 'failed', failure: 'sign-in-expired' })
    }
    expect(asked).toEqual([])
  })

  it('CONTRACT.SIGNIN-16: an older form is expired when the cookie\'s sign-in is too', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(START)
    const older = await startPending()
    const newer = await startPending()
    vi.setSystemTime(START + 10 * MINUTE)

    expect(await submit(newer.cookies, codeForm(older.hash))).toMatchObject({ outcome: 'failed', failure: 'sign-in-expired' })

    expect(askedFor('code')).toEqual([])
    expect(newer.jar.size).toBe(0)
  })

  it('CONTRACT.SIGNIN-16: a first screen ends the sign-in under way', async () => {
    let attempts = 0
    configured.adapters.b = stepped('b', { password: () => attempts++ === 0 ? CODE_CHALLENGE : { rejected: 'credentials' } })
    const { cookies, jar, token } = await startPending()

    const outcome = await submit(cookies, passwordForm('b', identity.email, 'wrong'))

    expect(outcome).toMatchObject({ outcome: 'failed', failure: 'invalid-credentials' })
    expect(memory.has(pendingName(token))).toBe(false)
    expect(pendingNames()).toEqual([])
    expect(jar.get(COOKIE_NAME)).toBeUndefined()
  })

  it('CONTRACT.SIGNIN-16: a storage that fails is unavailable and keeps the step', async () => {
    configured.adapters.b = codeProvider('b', () => BACKUP_CHALLENGE)
    const { cookies, jar, token, hash } = await startPending()
    const objects = memory.snapshot()
    storage.fails = (operation, name) => operation === 'write' && name.startsWith(PENDING_PREFIX)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const outcome = await submit(cookies, codeForm(hash))

    expect(outcome).toMatchObject({ outcome: 'failed', failure: 'sign-in-unavailable' })
    expect(askedFor('code')).toHaveLength(1)
    expect(memory.snapshot()).toEqual(objects)
    expect(jar.get(COOKIE_NAME)).toBe(token)
  })

  it('CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-16: the account counts from the step after the password', async () => {
    configured.adapters.b = codeProvider('b', () => WRONG_CODE)
    const { cookies, hash } = await startPending()

    await submit(cookies, codeForm(hash))

    const attemptSoFar = { provider: 'b', identifier: identity.email, address: ADDRESS }
    expect(limited.journal).toEqual([
      ['check', { ...attemptSoFar, passwordAccepted: false }],
      ['check', { ...attemptSoFar, passwordAccepted: true }],
      ['record', { ...attemptSoFar, passwordAccepted: true }]
    ])
  })

  it('CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-16: an identifier given in a later step is kept from there', async () => {
    const button = option('start')
    const username = option('who', field('handle', 'username'))
    configured.adapters.b = stepped('b', {
      start: () => ({ options: [username], state: 'state-who' }),
      who: () => CODE_CHALLENGE,
      code: () => admitted.value
    }, [button])
    const { cookies, jar } = cookieJar()
    const shown = (): string => hashOf(jar.get(COOKIE_NAME) as string)

    expect(await submit(cookies, { provider: 'b', option: 'start' })).toEqual({ outcome: 'next-step' })
    expect(await submit(cookies, { option: 'who', values: { handle: ' Ada.L ' }, pending: shown() })).toEqual({ outcome: 'next-step' })
    expect(await submit(cookies, codeForm(shown()))).toEqual({ outcome: 'signed-in' })

    const checked = limited.journal.filter(([name]) => name === 'check').map(([, attempt]) => (attempt as { identifier: unknown }).identifier)
    expect(checked).toEqual([null, 'ada.l', 'ada.l'])
  })

  it('CONTRACT.SIGNIN-16: the cookie of a pending sign-in is protected as a session\'s is, and ends with it', async () => {
    configured.adapters.b = stepped('b', { password: () => CODE_CHALLENGE, code: () => BACKUP_CHALLENGE })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(START)
    const { cookies, attributes, hash } = await startPending()
    vi.setSystemTime(START + 4 * MINUTE)
    await submit(cookies, codeForm(hash))

    const protectedCookie = { path: '/', httpOnly: true, sameSite: 'lax' }
    expect(attributes).toEqual([
      expect.objectContaining({ ...protectedCookie, maxAge: 600 }),
      expect.objectContaining({ ...protectedCookie, maxAge: 360 })
    ])
  })

  it('CONTRACT.SIGNIN-16: a pending sign-in that cannot be read is unavailable and stays', async () => {
    const { cookies, jar, token, hash } = await startPending()
    const objects = memory.snapshot()
    storage.fails = (operation, name) => operation === 'read' && name.startsWith(PENDING_PREFIX)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    expect(await submit(cookies, codeForm(hash))).toMatchObject({ outcome: 'failed', failure: 'sign-in-unavailable' })

    expect(askedFor('code')).toEqual([])
    expect(memory.snapshot()).toEqual(objects)
    expect(jar.get(COOKIE_NAME)).toBe(token)
  })

  it('CONTRACT.SIGNIN-17: a failure gives back the email and nothing else', async () => {
    configured.adapters.b = stepped('b', { password: () => ({ rejected: 'credentials' }) })

    const outcome = await submit(cookieJar().cookies, passwordForm('b', ' Ada@Example.COM ', 'wrong'))

    expect(outcome).toEqual({ outcome: 'failed', failure: 'invalid-credentials', kept: { email: ' Ada@Example.COM ' } })
  })

  it('CONTRACT.SIGNIN-16: starting again ends the pending sign-in', async () => {
    const { startAgain } = await signInModule()
    const { cookies, jar } = await startPending()

    await startAgain(cookies)

    expect(pendingNames()).toEqual([])
    expect(jar.size).toBe(0)
  })
})

describe('a sign-in with a passkey step', () => {
  const PASSKEY_OPTION = { id: 'passkey', label: 'Use a passkey', step: { kind: 'webauthn', request: { challenge: 'Y2hhbGxlbmdl', rpId: 'localhost' } } }
  const PASSKEY_CHALLENGE = { options: [PASSKEY_OPTION], state: 'state-passkey' }
  const CREDENTIAL = {
    id: 'Y3JlZGVudGlhbA',
    rawId: 'Y3JlZGVudGlhbA',
    type: 'public-key',
    response: { clientDataJSON: 'e30', authenticatorData: 'ZGF0YQ', signature: 'not a signature' },
    clientExtensionResults: {}
  }

  beforeEach(() => {
    configured.adapters.b = stepped('b', { password: () => PASSKEY_CHALLENGE, passkey: () => admitted.value })
  })

  it('CONTRACT.SIGNIN-18: a credential goes to the provider with the state, and its identity signs the user in', async () => {
    const { cookies, jar, hash } = await startPending()
    asked.length = 0

    const outcome = await submit(cookies, { option: 'passkey', pending: hash, credential: JSON.stringify(CREDENTIAL) })

    expect(outcome).toEqual({ outcome: 'signed-in' })
    expect(asked).toStrictEqual([['b', { option: 'passkey', values: {}, state: 'state-passkey', credential: CREDENTIAL }]])
    expect(startedWith).toEqual([[identity, 'b']])
    expect(sessionIn(jar)).toMatchObject({ refreshToken: started.token, familyId: started.familyId })
    expect(pendingNames()).toEqual([])
  })

  it('CONTRACT.SIGNIN-18: a webauthn step without a credential is refused as expired, and no provider is asked', async () => {
    const { cookies, jar, hash } = await startPending()
    asked.length = 0
    limited.journal.length = 0

    const outcome = await submit(cookies, { option: 'passkey', pending: hash })

    expect(outcome).toEqual({ outcome: 'failed', failure: 'sign-in-expired', kept: {} })
    expect(asked).toEqual([])
    expect(limited.journal).toEqual([])
    expect(pendingNames()).toEqual([])
    expect(jar.size).toBe(0)
  })
})

describe('forms and challenges that are refused', () => {
  it('CONTRACT.SIGNIN-5: a form that was not offered reaches no provider', async () => {
    configured.adapters.b = codeProvider()
    const expired = { outcome: 'failed', failure: 'sign-in-expired' }
    const firstScreens: Posted[] = [
      { provider: 'gone', option: 'password', values: { email: identity.email, password: 'password' } },
      { provider: 'b', option: 'passkey', values: { email: identity.email, password: 'password' } },
      { provider: 'b', option: 'password', values: { email: identity.email } }
    ]
    for (const form of firstScreens) {
      expect(await submit(cookieJar().cookies, form), JSON.stringify(form)).toMatchObject(expired)
    }
    expect(asked).toEqual([])
    expect(limited.journal).toEqual([])

    const laterSteps: Array<[string, Partial<Posted>, () => void]> = [
      ['an unknown option', { option: 'passkey' }, () => undefined],
      ['a missing field', { values: {} }, () => undefined],
      ['an unknown provider', {}, () => { delete configured.adapters.b }]
    ]
    for (const [name, changes, arrange] of laterSteps) {
      configured.adapters.b = codeProvider()
      const { cookies, hash } = await startPending()
      asked.length = 0
      limited.journal.length = 0
      arrange()

      expect(await submit(cookies, { ...codeForm(hash), ...changes }), name).toMatchObject(expired)
      expect(asked, name).toEqual([])
      expect(limited.journal, name).toEqual([])
    }
  })

  it('CONTRACT.SIGNIN-5: a provider that cannot be constructed makes its first screen unavailable', async () => {
    const lines: string[] = []
    for (const channel of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, channel).mockImplementation((...parts: unknown[]) => { lines.push(parts.map(String).join(' ')) })
    }
    configured.adapters.broken = new Error('provider/secret-unavailable: no such secret')
    const { cookies, jar } = cookieJar()

    expect(await submit(cookies, passwordForm('broken'))).toMatchObject({ outcome: 'failed', failure: 'sign-in-unavailable' })

    expect(lines).toEqual(['[genoacms:auth] provider broken failed: provider/secret-unavailable: no such secret'])
    expect(jar.size).toBe(0)
  })

  it('CONTRACT.SIGNIN-5: a challenge that cannot be signed is unavailable', async () => {
    const lines: string[] = []
    for (const channel of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, channel).mockImplementation((...parts: unknown[]) => { lines.push(parts.map(String).join(' ')) })
    }
    configured.adapters['unsignable-provider'] = stepped('unsignable-provider', { password: () => ({ options: [CODE_OPTION], state: 'state-\ud800' }) })
    const { cookies, jar } = cookieJar()

    const outcome = await submit(cookies, passwordForm('unsignable-provider'))

    expect(outcome).toMatchObject({ outcome: 'failed', failure: 'sign-in-unavailable' })
    expect(lines.filter(line => line.includes('unsignable-provider'))).not.toEqual([])
    expect(pendingNames()).toEqual([])
    expect(jar.size).toBe(0)
  })
})

describe('what a sign-in writes to the log', () => {
  const EMAIL = 'Recognizable.Person@Example.test'
  const PASSWORD = 'recognizable-password'
  const CODE = '918 273'
  const BACKUP = 'recognizable-backup'
  const STATE = 'recognizable-state'
  const ENTERED = [EMAIL, PASSWORD, CODE, '918273', BACKUP, STATE]

  const challenged = { options: [CODE_OPTION, BACKUP_OPTION], state: STATE }
  const answering = { password: (): unknown => undefined, code: (): unknown => undefined }
  const throwing = (message: string) => (): never => { throw new Error(message) }

  const OTHER_ANSWERS: Array<() => unknown> = [
    () => ({ rejected: 'credentials' }),
    () => ({ rejected: 'disabled' }),
    () => ({ rejected: 'unsupported-step' }),
    () => ({ rejected: 'expired' }),
    () => ({ subject: '', email: EMAIL }),
    () => ({ subject: 'agent:x', email: EMAIL }),
    throwing('authentication/throttled'),
    throwing('authentication/provider-failed: 503 down')
  ]

  function captured (): string[] {
    const lines: string[] = []
    const text = (part: unknown): string => part instanceof Error ? part.message : typeof part === 'string' ? part : String(JSON.stringify(part))
    for (const channel of Object.keys(console) as Array<keyof Console>) {
      if (typeof console[channel] !== 'function') continue
      vi.spyOn(console, channel as 'log').mockImplementation((...parts: unknown[]) => { lines.push(parts.map(text).join(' ')) })
    }
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => { lines.push(String(chunk)); return true })
    }
    return lines
  }

  it('CONTRACT.SIGNIN-5: nothing written holds a value, a state or a token', async () => {
    const lines = captured()
    const tokens = new Set<string>()
    const { startAgain } = await signInModule()
    configured.adapters.b = stepped('b', {
      password: () => answering.password(),
      code: () => answering.code(),
      backup: () => ({ options: [CODE_OPTION], state: `${STATE}-further` })
    })
    configured.adapters.broken = new Error('provider/secret-unavailable: broken')

    const send = async (cookies: Cookies, form: Posted): Promise<void> => {
      await submit(cookies, form).catch(() => undefined)
      const held = cookies.get(COOKIE_NAME)
      if (held !== undefined && /^[A-Za-z0-9_-]{43}$/.test(held)) tokens.add(held)
    }
    const first = passwordForm('b', EMAIL, PASSWORD)
    const hashIn = (cookies: Cookies): string => hashOf(cookies.get(COOKIE_NAME) ?? '')
    const step = async (act: (cookies: Cookies) => Promise<void>): Promise<void> => {
      resetFaults()
      const { cookies } = cookieJar()
      answering.password = () => challenged
      await send(cookies, first)
      await act(cookies)
    }
    const resetFaults = (): void => {
      storage.fails = () => false
      principal.known = true
      principal.failure = undefined
      sessionStore.failure = undefined
      sessionKey.failure = undefined
      limited.verdict = 'allowed'
      limited.unreadable = undefined
    }
    const code = (cookies: Cookies): Posted => codeForm(hashIn(cookies), CODE)
    const backup = (cookies: Cookies): Posted => ({ option: 'backup', values: { backup: BACKUP }, pending: hashIn(cookies) })

    for (const answer of [() => ({ subject: 'subject-1', email: EMAIL }), ...OTHER_ANSWERS]) {
      resetFaults()
      answering.password = answer
      await send(cookieJar().cookies, first)
      await step(async cookies => { answering.code = answer; await send(cookies, code(cookies)) })
    }
    answering.password = () => ({ subject: 'subject-1', email: EMAIL })
    for (const arrange of [
      () => { principal.known = false },
      () => { principal.failure = new Error('storage/unavailable') },
      () => { sessionStore.failure = new Error('storage/unavailable') },
      () => { sessionKey.failure = new Error('storage/unavailable') },
      () => { limited.verdict = 'too-many-attempts' },
      () => { limited.unreadable = new Error('storage/unavailable') }
    ]) {
      resetFaults()
      arrange()
      await send(cookieJar().cookies, first)
    }
    resetFaults()
    await send(cookieJar().cookies, passwordForm('broken', EMAIL, PASSWORD))
    await send(cookieJar().cookies, passwordForm('gone', EMAIL, PASSWORD))
    await send(cookieJar().cookies, { ...first, option: 'passkey' })
    await send(cookieJar().cookies, { ...first, values: { password: PASSWORD } })
    answering.password = () => ({ options: [CODE_OPTION], state: `${STATE}-\ud800` })
    await send(cookieJar().cookies, first)

    await step(async cookies => { answering.code = () => WRONG_CODE; await send(cookies, code(cookies)) })
    await step(async cookies => { await send(cookies, backup(cookies)) })
    await step(async cookies => { await send(cookies, { ...code(cookies), option: 'passkey' }) })
    await step(async cookies => { await send(cookies, { ...code(cookies), pending: hashOf('older') }) })
    await step(async cookies => {
      const older = code(cookies)
      cookies.delete(COOKIE_NAME, { path: '/' })
      await send(cookies, older)
    })
    await step(async cookies => {
      storage.fails = operation => operation === 'write'
      await send(cookies, backup(cookies))
    })
    await step(async cookies => {
      storage.fails = operation => operation === 'read'
      await send(cookies, code(cookies))
    })
    await step(async cookies => {
      storage.fails = operation => operation === 'delete'
      answering.code = () => ({ subject: 'subject-1', email: EMAIL })
      await send(cookies, code(cookies))
    })
    await step(async cookies => {
      memory.set(pendingName(cookies.get(COOKIE_NAME) ?? ''), 'not json {')
      await send(cookies, code(cookies))
    })
    await step(async cookies => { await startAgain(cookies) })
    vi.restoreAllMocks()

    expect(tokens.size).toBeGreaterThan(10)
    expect(askedFor('code').length).toBeGreaterThan(8)
    const written = lines.join('\n').toLowerCase()
    for (const secret of [...ENTERED, ...tokens]) expect(written).not.toContain(secret.toLowerCase())
  })
})

/** The real limits over memory storage, except where `fault` makes the bucket fail. */
async function withRealLimits (fault: (operation: Operation, name: string) => boolean): Promise<void> {
  vi.resetModules()
  vi.doUnmock('./limits.server')
  vi.doMock('#lib/script/host.server.js', async (importOriginal) => {
    const { withDeclarations } = await import('#lib/script/testing/host.js')
    const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
    const declared = withDeclarations(host)
    return { host: new Proxy(declared, { get: (target, key) => key === 'authentication' ? async () => passwordProvider() : Reflect.get(target, key) }) }
  })
  vi.doMock('#lib/script/storage/providers.server.js', async () => {
    const { memoryProviders, memory } = await import('#lib/script/testing/memoryStorage.js')
    memory.clear()
    type Reference = Parameters<typeof memoryProviders.getObject>[0]
    const failing = (operation: Operation, { name }: Reference): void => {
      if (fault(operation, name)) throw new Error('storage/outage')
    }
    return {
      ...memoryProviders,
      getObject: async (reference: Reference) => { failing('read', reference); return await memoryProviders.getObject(reference) },
      uploadObject: async (reference: Reference, data: string) => { failing('write', reference); await memoryProviders.uploadObject(reference, data) },
      deleteObject: async (reference: Reference) => { failing('delete', reference); await memoryProviders.deleteObject(reference) }
    }
  })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
}

describe('a counter that cannot be written', () => {
  it('CONTRACT.SIGNIN-9: a failure that cannot be recorded still fails as invalid credentials', async () => {
    await withRealLimits(operation => operation === 'write')
    admitted.provider = 'array'
    credentials.valid = false
    const { cookies } = cookieJar()

    await expect(login(identity.email, 'wrong', cookies, '127.0.0.1')).rejects.toMatchObject({ code: 'invalid-credentials' })

    expect(console.warn).toHaveBeenCalledWith('[genoacms:auth] could not record a failed sign-in: storage/outage')
  })

  it('CONTRACT.SIGNIN-9: a pair that cannot be cleared still signs in', async () => {
    await withRealLimits(operation => operation === 'delete')
    admitted.provider = 'array'
    const { cookies, jar } = cookieJar()

    await login(identity.email, 'password', cookies, '127.0.0.1')

    expect(jar.size).toBe(1)
    expect(console.warn).toHaveBeenCalledWith('[genoacms:auth] could not clear sign-in failures: storage/outage')
  })
})

describe('a storage outage during sign-in', () => {
  const DECLARED_ADMINISTRATOR = 'cc0Xb1senAPCfF7oKfErZjXSeT03'
  const isSignInCounter = (name: string): boolean => name.startsWith('.genoacms/security/sign-in/')

  const manifestPath = (name: string): string => `.genoacms/security/${name}`
  const signedRoles = () => sign('genoacms.roles.v1', serializeRolesManifest([]) as unknown as JsonValue, signingKey)
  const signedAccount = (subject: string) =>
    sign('genoacms.users.v1', serializeUsersManifest([{ subject, email: 'admin@example.com', roles: [] }]) as unknown as JsonValue, signingKey)

  let keysUnreachable = false
  beforeEach(() => { keysUnreachable = false })

  interface SignInUnderFault { login: Promise<void>, session: () => ReturnType<typeof unpackSessionCookie> }

  /** A sign-in with the real policy and resolution, over a failing bucket. */
  async function signInAs (subject: string, fault: (name: string) => boolean, stored: Record<string, object> = {}): Promise<SignInUnderFault> {
    await withRealLimits((operation, name) => operation === 'read' && fault(name))
    vi.doUnmock('#lib/script/securityPolicy/policy.server.js')
    vi.doUnmock('../authorization/resolution.server')
    vi.doMock('#lib/script/signing/keyResolution.server.js', async () => {
      const { testKeyResolution } = await import('#lib/script/testing/signingKeys.js')
      const resolveVerificationKey = async (keyId: string) => {
        if (keysUnreachable) throw new Error('storage/outage')
        return await testKeyResolution.resolveVerificationKey(keyId)
      }
      return { ...testKeyResolution, resolveVerificationKey }
    })
    admitted.value = { subject, email: 'admin@example.com' }
    admitted.provider = 'array'
    const { host } = await import('#lib/script/host.server.js')
    await signInModule()
    for (const [name, document] of Object.entries(stored)) memory.set(manifestPath(name), JSON.stringify(document))
    const { cookies, jar } = cookieJar()
    return {
      login: login('admin@example.com', 'password', cookies, '127.0.0.1'),
      session: () => unpackSessionCookie(jar.get(host.cookieName))
    }
  }

  const signInAsDeclared = async (fault: (name: string) => boolean): Promise<SignInUnderFault> =>
    await signInAs(DECLARED_ADMINISTRATOR, fault)

  it('ACCESS.DECLARATION-3, SIGNING.POLICY-3: a declared administrator can sign in while the stored policy and authorization data cannot be read', async () => {
    const { login, session } = await signInAsDeclared(name => !isSignInCounter(name))

    await login

    const { exp, iat, sub } = decodeJwt(session()?.accessToken as string)
    expect(sub).toBe(DECLARED_ADMINISTRATOR)
    expect((exp as number) - (iat as number)).toBe(60)
    expect(startedWith).toHaveLength(1)
  })

  it.each(['roles.json', 'users.json'])('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9, ACCESS.DECLARATION-3: while %s cannot be read, somebody not declared is not refused', async (manifest) => {
    const { login, session } = await signInAs('stored-1', name => name.endsWith(`/${manifest}`))

    await expect(login).rejects.toMatchObject({ code: 'sign-in-unavailable' })

    expect(memory.names().filter(isSignInCounter)).toEqual([])
    expect(session()).toBeUndefined()
    expect(startedWith).toEqual([])
  })

  it('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9, ACCESS.MANIFEST-3: while the keys of the manifests cannot be read, a stored account is not refused and nothing is replaced', async () => {
    keysUnreachable = true
    const roles = signedRoles()
    const { login, session } = await signInAs('stored-1', () => false, { 'roles.json': roles, 'users.json': signedAccount('array:stored-1') })

    await expect(login).rejects.toMatchObject({ code: 'sign-in-unavailable' })

    expect(memory.names().filter(isSignInCounter)).toEqual([])
    expect(memory.json(manifestPath('roles.json'))).toEqual(roles)
    expect(session()).toBeUndefined()
  })

  it('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9, ACCESS.MANIFEST-3: the reading that rejects a manifest refuses no stored account', async () => {
    const { login: first } = await signInAs('stored-1', () => false, { 'roles.json': { damaged: true }, 'users.json': signedAccount('array:stored-1') })

    await expect(first).rejects.toMatchObject({ code: 'sign-in-unavailable' })

    expect(memory.names().filter(isSignInCounter)).toEqual([])
    await login('admin@example.com', 'password', cookieJar().cookies, ADDRESS)
    expect(startedWith).toHaveLength(1)
  })

  it('CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-9: with every manifest readable, somebody unknown is refused and recorded', async () => {
    const { login } = await signInAs('stranger', () => false)

    await expect(login).rejects.toMatchObject({ code: 'invalid-credentials' })

    expect(memory.names().filter(isSignInCounter)).not.toEqual([])
  })

  it('ACCESS.DECLARATION-3, CONTRACT.SIGNIN-8: while the default bucket cannot be reached, a new sign-in is unavailable', async () => {
    const { login, session } = await signInAsDeclared(() => true)

    await expect(login).rejects.toMatchObject({ code: 'sign-in-unavailable' })

    expect(limited.journal).toEqual([])
    expect(session()).toBeUndefined()
    expect(startedWith).toEqual([])
  })
})
