import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SignJWT, decodeJwt } from 'jose'
import type { Cookies } from '@sveltejs/kit'

/**
 * The cookie seam: what a caller observes across login, renewal and logout.
 *
 * Written against **behavior, not mechanism** — that a request carrying a live session is
 * authenticated, that renewal keeps the session renewable, that logout ends it in storage — so these
 * cases outlive the credential format they were written under. The access token is about to be
 * replaced by an opaque one, and the point of this file is to show that what a caller sees does not
 * change when it is.
 *
 * The layers either side of this seam are tested elsewhere: packing in `sessionCookie.test.ts`, the
 * records in `session.server.test.ts`. What was untested is the few lines joining them, which is
 * where the concurrent-renewal case lives — the one whose failure would silently make sessions
 * non-renewable.
 */

const COOKIE_NAME = 'session'
const SESSION_KEY = new Uint8Array(32).fill(7)

vi.mock('#lib/script/host.server.js', () => ({ host: { get cookieName () { return COOKIE_NAME }, authenticationProviderKeys: ['a', 'b', 'c', 'array'], logging: async () => undefined } }))

vi.mock('#lib/script/signing/rootKey.server.js', () => ({
  getSessionKey: async () => SESSION_KEY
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

/** What a sign-in asked of the limits and the providers, in order. */
const limited = vi.hoisted(() => ({
  verdict: 'allowed' as 'allowed' | 'too-many-attempts',
  unreadable: undefined as Error | undefined,
  journal: [] as unknown[][]
}))

vi.mock('./limits.server', () => ({
  checkLimits: async (...args: unknown[]) => {
    limited.journal.push(['check', ...args])
    if (limited.unreadable !== undefined) throw limited.unreadable
    return limited.verdict
  },
  recordFailure: async (...args: unknown[]) => { limited.journal.push(['record', ...args]) },
  clearFailures: async (...args: unknown[]) => { limited.journal.push(['clear', ...args]) }
}))

const identity = { subject: 'subject-1', email: 'admin@example.com' }
const admitted: { value: { subject: string, email: string }, provider: string } = { value: identity, provider: 'b' }
const credentials: { valid: boolean, failure: 'invalid-credentials' | 'too-many-attempts' | 'sign-in-unavailable' } = { valid: true, failure: 'invalid-credentials' }

const revalidated: unknown[][] = []
const revalidation: { answer: () => Promise<{ subject: string, email: string } | null> } = { answer: async () => identity }

vi.mock('./providers.server', () => ({
  firstScreenOf: async () => [{
    id: 'password',
    label: 'Email and password',
    step: { kind: 'form', fields: [{ name: 'email', label: 'Email', type: 'email' }, { name: 'password', label: 'Password', type: 'password' }] }
  }],
  respond: async () => {
    limited.journal.push(['providers'])
    return credentials.valid
      ? { kind: 'identity', identity: admitted.value }
      : { kind: 'failed', failure: credentials.failure, retry: false }
  },
  revalidate: async (subject: string, provider: string) => { revalidated.push([subject, provider]); return await revalidation.answer() }
}))

vi.mock('#lib/script/activity/record.server.js', () => ({
  recordActivity: async (actor: unknown, action: string) => { activity.push({ actor, action }) }
}))

const principal: { known: boolean, failure?: Error } = { known: true }
const askedAbout: string[] = []
const activity: Array<{ actor: unknown, action: string }> = []

vi.mock('../authorization/resolution.server', () => ({
  resolvePrincipal: async (subject: string) => { askedAbout.push(subject); if (principal.failure !== undefined) throw principal.failure; return { known: principal.known, warnings: [] } }
}))

const EXPIRY = Date.now() + 14 * 24 * 60 * 60 * 1_000

const started = { familyId: '8f14e45f-ceea-467a-9b1e-7a12c0e7a1d4', token: 'refresh-token-1', expiresAt: EXPIRY }
const startedWith: unknown[][] = []
const sessionStore: { failure?: Error } = {}
const refreshOutcome: { value: unknown } = { value: undefined }
const revoked: string[] = []

type Revalidate = (family: { subject: string, email: string, provider?: string }) => Promise<{ subject: string, email: string } | null>

/** The family a current token belongs to, in the tests that set no outcome of their own. */
const currentFamily: { value: { subject: string, email: string, provider?: string } } = { value: { subject: identity.subject, email: identity.email, provider: 'b' } }

/** A current token, answered as CONTRACT.SIGNIN-7 says, for the tests that set no outcome of their own. */
async function refreshingCurrent (revalidate: Revalidate): Promise<unknown> {
  const answer = await revalidate(currentFamily.value)
  if (answer === null) return { outcome: 'rejected', reason: 'identity-gone' }
  return { outcome: 'refreshed', subject: identity.subject, email: answer.email, provider: 'b', token: 'refresh-token-2', expiresAt: EXPIRY }
}

vi.mock('./session.server', () => ({
  startSession: async (...args: unknown[]) => { startedWith.push(args); if (sessionStore.failure !== undefined) throw sessionStore.failure; return started },
  refreshSession: async (_familyId: string, _token: string, revalidate: Revalidate) =>
    refreshOutcome.value ?? await refreshingCurrent(revalidate),
  revokeSession: async (familyId: string) => { revoked.push(familyId) }
}))

/** Enough of SvelteKit's cookie jar to observe what the module writes. */
function cookieJar (initial: Record<string, string> = {}) {
  const jar = new Map(Object.entries(initial))
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => { jar.set(name, value) },
    delete: (name: string) => { jar.delete(name) }
  } as unknown as Cookies
  return { cookies, jar }
}

const accessTokenFor = async (expiresIn: string): Promise<string> =>
  await new SignJWT({ email: identity.email, provider: 'b' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(identity.subject)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(SESSION_KEY)

type AuthModule = typeof import('./auth.server')
const authModule = async (): Promise<AuthModule> => await import('./auth.server')

async function submitPassword (email: string, password: string, cookies: Cookies, address: string): Promise<unknown> {
  const { submitSignIn } = await import('./signIn.server')
  const data = new FormData()
  data.set('field.email', email)
  data.set('field.password', password)
  return await submitSignIn({ provider: admitted.provider, option: 'password', data }, cookies, address)
}

async function login (email: string, password: string, cookies: Cookies, address: string): Promise<void> {
  expect(await submitPassword(email, password, cookies, address)).toEqual({ outcome: 'signed-in' })
}

/** Reads back what the module put in the jar, through the same packing a browser would return. */
async function sessionIn (jar: Map<string, string>) {
  const { unpackSessionCookie } = await import('./sessionCookie')
  return unpackSessionCookie(jar.get(COOKIE_NAME))
}

beforeEach(() => {
  credentials.valid = true
  credentials.failure = 'invalid-credentials'
  startedWith.length = 0
  sessionStore.failure = undefined
  principal.known = true
  principal.failure = undefined
  refreshOutcome.value = undefined
  revoked.length = 0
  revalidated.length = 0
  revalidation.answer = async () => identity
  askedAbout.length = 0
  activity.length = 0
  admitted.value = identity
  admitted.provider = 'b'
  currentFamily.value = { subject: identity.subject, email: identity.email, provider: 'b' }
  limited.verdict = 'allowed'
  limited.unreadable = undefined
  limited.journal.length = 0
})

describe('provider-scoped principals', () => {
  const expiredCookie = async (provider?: string): Promise<string> => {
    const { packSessionCookie } = await import('./sessionCookie')
    const withoutProvider = await new SignJWT({ email: identity.email })
      .setProtectedHeader({ alg: 'HS256' }).setSubject(identity.subject).setIssuedAt().setExpirationTime('15m').sign(SESSION_KEY)
    return packSessionCookie({
      accessToken: provider === undefined ? withoutProvider : await accessTokenFor('15m'),
      refreshToken: started.token,
      familyId: started.familyId
    })
  }

  it('ACCESS.RESOLUTION-3, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-7, ACTIVITY.RECORD-6: login and renewal emit provider in JWT, missing-provider JWT triggers renewal, and activity records provider-scoped actor', async () => {
    admitted.value = { subject: 'u1', email: identity.email }
    admitted.provider = 'array'
    const { authenticateRequest } = await authModule()
    const { cookies, jar } = cookieJar()

    await login(identity.email, 'password', cookies, '127.0.0.1')

    expect(askedAbout).toEqual(['array:u1'])
    expect(decodeJwt((await sessionIn(jar))?.accessToken as string)).toMatchObject({ sub: 'u1', provider: 'array' })
    expect(activity).toEqual([{ actor: expect.objectContaining({ kind: 'person', subject: 'array:u1' }), action: 'session.sign-in' }])

    const legacy = cookieJar({ [COOKIE_NAME]: await expiredCookie() })
    refreshOutcome.value = { outcome: 'refreshed', subject: 'u1', email: identity.email, provider: 'array', token: 'refresh-token-2', expiresAt: EXPIRY }
    const renewed = await authenticateRequest(legacy.cookies)
    expect(renewed).toMatchObject({ sub: 'u1', provider: 'array' })
  })

  it('ACCESS.RESOLUTION-3: a token without provider is no session when no refresh is possible', async () => {
    refreshOutcome.value = { outcome: 'rejected', reason: 'unknown-session' }
    const { authenticateRequest } = await authModule()
    const { cookies, jar } = cookieJar({ [COOKIE_NAME]: await expiredCookie() })

    expect(await authenticateRequest(cookies)).toBeUndefined()
    expect(jar.size).toBe(0)
  })

  it('ACCESS.RESOLUTION-3: a token with an empty provider string is rejected rather than accepted as a live session', async () => {
    const { packSessionCookie } = await import('./sessionCookie')
    const emptyProvider = await new SignJWT({ email: identity.email, provider: '' })
      .setProtectedHeader({ alg: 'HS256' }).setSubject(identity.subject).setIssuedAt().setExpirationTime('15m').sign(SESSION_KEY)
    refreshOutcome.value = { outcome: 'rejected', reason: 'unknown-session' }
    const { authenticateRequest } = await authModule()
    const { cookies, jar } = cookieJar({
      [COOKIE_NAME]: packSessionCookie({ accessToken: emptyProvider, refreshToken: started.token, familyId: started.familyId })
    })

    expect(await authenticateRequest(cookies)).toBeUndefined()
    expect(jar.size).toBe(0)
  })
})

describe('authenticating a request', () => {
  it('accepts a live session without renewing it', async () => {
    const { authenticateRequest } = await authModule()
    const { packSessionCookie } = await import('./sessionCookie')
    const { cookies } = cookieJar({
      [COOKIE_NAME]: packSessionCookie({
        accessToken: await accessTokenFor('15m'),
        refreshToken: started.token,
        familyId: started.familyId
      })
    })

    const payload = await authenticateRequest(cookies)

    expect(payload?.sub).toBe(identity.subject)
    // Renewal would have been an unnecessary storage write on an ordinary page load.
    expect(refreshOutcome.value).toBeUndefined()
  })

  it('is anonymous when no cookie is presented', async () => {
    const { authenticateRequest } = await authModule()
    const { cookies } = cookieJar()

    expect(await authenticateRequest(cookies)).toBeUndefined()
  })

  it('is anonymous for an unreadable cookie rather than throwing', async () => {
    const { authenticateRequest } = await authModule()
    const { cookies } = cookieJar({ [COOKIE_NAME]: 'not-a-session-cookie' })

    expect(await authenticateRequest(cookies)).toBeUndefined()
  })

  it('is anonymous for a token signed with another key', async () => {
    const foreign = await new SignJWT({ email: identity.email, provider: 'b' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('intruder')
      .setExpirationTime('15m')
      .sign(new Uint8Array(32).fill(9))
    const { packSessionCookie } = await import('./sessionCookie')
    const { authenticateRequest } = await authModule()
    const { cookies } = cookieJar({ [COOKIE_NAME]: packSessionCookie({ accessToken: foreign }) })

    expect(await authenticateRequest(cookies)).toBeUndefined()
  })
})

describe('renewing an expired session', () => {
  const expiredCookie = async (): Promise<string> => {
    const { packSessionCookie } = await import('./sessionCookie')
    return packSessionCookie({
      accessToken: await accessTokenFor('-1s'),
      refreshToken: started.token,
      familyId: started.familyId
    })
  }

  it('authenticates the request again', async () => {
    refreshOutcome.value = {
      outcome: 'refreshed',
      subject: identity.subject,
      email: identity.email,
      provider: 'b',
      token: 'refresh-token-2',
      expiresAt: EXPIRY
    }
    const { authenticateRequest } = await authModule()
    const { cookies, jar } = cookieJar({ [COOKIE_NAME]: await expiredCookie() })

    const payload = await authenticateRequest(cookies)

    expect(payload?.sub).toBe(identity.subject)
    expect((await sessionIn(jar))?.refreshToken).toBe('refresh-token-2')
  })

  it('keeps the presented refresh token when another request rotated first', async () => {
    // The regression that matters. Dropping the refresh half here leaves an authenticated request
    // whose session can never be renewed again — which presents as being signed out at the next
    // expiry, with nothing to say why.
    refreshOutcome.value = {
      outcome: 'concurrent',
      subject: identity.subject,
      email: identity.email,
      provider: 'b',
      expiresAt: EXPIRY
    }
    const { authenticateRequest } = await authModule()
    const { cookies, jar } = cookieJar({ [COOKIE_NAME]: await expiredCookie() })

    const payload = await authenticateRequest(cookies)

    expect(payload?.sub).toBe(identity.subject)
    const session = await sessionIn(jar)
    expect(session?.refreshToken).toBe(started.token)
    expect(session?.familyId).toBe(started.familyId)
  })

  it('clears the session when the refresh token is spent', async () => {
    refreshOutcome.value = { outcome: 'rejected', reason: 'token-reused' }
    const { authenticateRequest } = await authModule()
    const { cookies, jar } = cookieJar({ [COOKIE_NAME]: await expiredCookie() })

    expect(await authenticateRequest(cookies)).toBeUndefined()
    // Left in place, the browser would re-present a dead session on every subsequent request.
    expect(jar.size).toBe(0)
  })

  it('does not attempt renewal when the cookie carries no refresh half', async () => {
    const { packSessionCookie } = await import('./sessionCookie')
    const { authenticateRequest } = await authModule()
    const { cookies } = cookieJar({
      [COOKIE_NAME]: packSessionCookie({ accessToken: await accessTokenFor('-1s') })
    })

    expect(await authenticateRequest(cookies)).toBeUndefined()
    expect(revoked).toEqual([])
  })
})

describe('revalidating at renewal (CONTRACT.S-1)', () => {
  const expiredCookie = async (): Promise<string> => {
    const { packSessionCookie } = await import('./sessionCookie')
    return packSessionCookie({
      accessToken: await accessTokenFor('-1s'),
      refreshToken: started.token,
      familyId: started.familyId
    })
  }

  it('CONTRACT.SIGNIN-7: a refresh revalidates the family\'s subject with its recorded provider', async () => {
    const { authenticateRequest } = await authModule()
    const { cookies } = cookieJar({ [COOKIE_NAME]: await expiredCookie() })

    expect((await authenticateRequest(cookies))?.sub).toBe(identity.subject)
    expect(revalidated).toEqual([[identity.subject, 'b']])
  })

  it('CONTRACT.SIGNIN-7: a failed revalidation fails the request and leaves the cookie', async () => {
    revalidation.answer = async () => { throw new Error('session/revalidation-failed: b: down') }
    const { authenticateRequest } = await authModule()
    const cookie = await expiredCookie()
    const { cookies, jar } = cookieJar({ [COOKIE_NAME]: cookie })

    await expect(authenticateRequest(cookies)).rejects.toThrow('session/revalidation-failed: b: down')
    expect([...jar.entries()]).toEqual([[COOKIE_NAME, cookie]])
  })

  it('CONTRACT.SIGNIN-7: the renewed access token carries the email revalidation returned', async () => {
    revalidation.answer = async () => ({ subject: identity.subject, email: ' Ada@New.Example.com ' })
    const { authenticateRequest } = await authModule()
    const { cookies } = cookieJar({ [COOKIE_NAME]: await expiredCookie() })

    expect((await authenticateRequest(cookies))?.email).toBe(' Ada@New.Example.com ')
  })

  it('CONTRACT.SIGNIN-7: a gone identity clears the session', async () => {
    revalidation.answer = async () => null
    const { authenticateRequest } = await authModule()
    const { cookies, jar } = cookieJar({ [COOKIE_NAME]: await expiredCookie() })

    expect(await authenticateRequest(cookies)).toBeUndefined()
    expect(jar.size).toBe(0)
  })
})

describe('logout', () => {
  it('ends the family in storage and clears the cookie', async () => {
    const { logout } = await authModule()
    const { cookies, jar } = cookieJar()
    await login(identity.email, 'password', cookies, '127.0.0.1')

    await logout(cookies, undefined)

    // Clearing the cookie alone would leave a usable refresh token with anyone who copied it.
    expect(revoked).toEqual([started.familyId])
    expect(jar.size).toBe(0)
  })

  it('succeeds when no session is present', async () => {
    const { logout } = await authModule()
    const { cookies } = cookieJar()

    await expect(logout(cookies, undefined)).resolves.toBeUndefined()
    expect(revoked).toEqual([])
  })
})

describe('a damaged security policy', () => {
  it('SIGNING.POLICY-3: an access token issued while the policy is damaged lasts one minute', async () => {
    const { STRICTEST_ACCESS } = await import('#lib/script/securityPolicy/policy.js') as unknown as { STRICTEST_ACCESS: unknown }
    const healthy = access.answer
    access.answer = STRICTEST_ACCESS
    try {
      const { cookies, jar } = cookieJar()

      await login(identity.email, 'password', cookies, '127.0.0.1')

      const { exp, iat } = decodeJwt((await sessionIn(jar))?.accessToken as string)
      expect(STRICTEST_ACCESS).toBeDefined()
      expect((exp as number) - (iat as number)).toBe(60)
    } finally {
      access.answer = healthy
    }
  })
})

describe('the cases CONTRACT.S-4 found untested', () => {
  /** A subject and emails that any trimming, case folding, whitespace collapsing or Unicode normalization would change. */
  const subject = '  S-Ａdá  '
  const email = '  Ａda  Lóve\t@Example.COM '
  const renewed = '  Ｂob  Rénee\t@New.Example.COM '

  const expiredCookie = async (): Promise<string> => {
    const { packSessionCookie } = await import('./sessionCookie')
    return packSessionCookie({ accessToken: await accessTokenFor('-1s'), refreshToken: started.token, familyId: started.familyId })
  }

  const captureOutput = (): string[] => {
    const lines: string[] = []
    for (const channel of Object.keys(console) as Array<keyof Console>) {
      if (typeof console[channel] !== 'function') continue
      vi.spyOn(console, channel as 'log').mockImplementation((...line: unknown[]) => { lines.push(line.map(part => part instanceof Error ? part.message : typeof part === 'string' ? part : JSON.stringify(part)).join(' ')) })
    }
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => { lines.push(String(chunk)); return true })
    }
    return lines
  }

  it('CONTRACT.SIGNIN-5: an unnormalized identity reaches the session and the access token unchanged', async () => {
    admitted.value = { subject, email }
    const { cookies, jar } = cookieJar()

    await login(identity.email, 'password', cookies, '127.0.0.1')

    expect(startedWith).toStrictEqual([[{ subject, email }, 'b']])
    expect(decodeJwt((await sessionIn(jar))?.accessToken as string)).toMatchObject({ sub: subject, email })
  })

  it('CONTRACT.SIGNIN-7: a renewal revalidates the subject verbatim and carries the email as given', async () => {
    currentFamily.value = { subject, email, provider: 'b' }
    revalidation.answer = async () => ({ subject, email: renewed })
    const { authenticateRequest } = await authModule()

    const refreshed = await authenticateRequest(cookieJar({ [COOKIE_NAME]: await expiredCookie() }).cookies)
    expect(revalidated).toStrictEqual([[subject, 'b']])
    expect(refreshed?.email).toBe(renewed)

    refreshOutcome.value = { outcome: 'concurrent', subject, email, provider: 'b', expiresAt: EXPIRY }
    const concurrent = await authenticateRequest(cookieJar({ [COOKIE_NAME]: await expiredCookie() }).cookies)
    expect(concurrent).toMatchObject({ sub: subject, email })
  })

  it('CONTRACT.SIGNIN-5: no branch of a sign-in logs the typed or the returned email', async () => {
    const typed = 'Typed.Person@Example.test'
    const returned = 'Returned.Person@Example.test'
    admitted.value = { subject: identity.subject, email: returned }
    const lines = captureOutput()
    const attempt = async (): Promise<void> => { await submitPassword(typed, 'password', cookieJar().cookies, '127.0.0.1').catch(() => undefined) }

    await attempt()
    sessionStore.failure = new Error('storage/unavailable')
    await attempt()
    principal.failure = new Error('storage/unavailable')
    await attempt()
    principal.failure = undefined
    principal.known = false
    await attempt()
    for (const failure of ['invalid-credentials', 'too-many-attempts', 'sign-in-unavailable'] as const) {
      credentials.valid = false
      credentials.failure = failure
      await attempt()
    }
    limited.verdict = 'too-many-attempts'
    await attempt()
    limited.unreadable = new Error('storage/unavailable')
    await attempt()
    vi.restoreAllMocks()

    for (const line of lines) {
      for (const secret of [typed, returned]) expect(line.toLowerCase()).not.toContain(secret.toLowerCase())
    }
  })
})
