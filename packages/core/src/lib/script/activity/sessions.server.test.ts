import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Cookies } from '@sveltejs/kit'
import type { LogRecord } from '@genoacms/contracts/logging'
import { verify } from '#lib/script/signing/envelope.js'
import { testKeyResolution } from '#lib/script/testing/signingKeys.js'
import type { Parsed } from '#lib/script/testing/requests.js'

const COOKIE_NAME = 'session'
const IDENTITY = { subject: 'subject-1', email: 'admin@example.com' }
const ADDRESS = '203.0.113.7'

const logged = vi.hoisted(() => ({ records: [] as LogRecord[], held: undefined as Promise<void> | undefined, signIn: 'signed-in' as 'signed-in' | 'failed' }))

vi.mock('#lib/script/host.server.js', () => ({
  host: {
    get cookieName () { return COOKIE_NAME },
    authenticationProviderKeys: ['array'],
    logging: async () => ({ write: async (record: LogRecord) => { await logged.held; logged.records.push(record) } })
  }
}))
vi.mock('#lib/script/signing/rootKey.server.js', () => ({ getSessionKey: async () => new Uint8Array(32).fill(7) }))
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', () => ({
  accessPolicy: async () => ({ accessTokenMinutes: 15, refreshTokenDays: 14, grantCacheSeconds: 30 })
}))
vi.mock('#lib/script/auth/providers.server.js', () => ({
  firstScreenOf: async () => [{
    id: 'password',
    label: 'Email and password',
    step: { kind: 'form', fields: [{ name: 'email', label: 'Email', type: 'email' }, { name: 'password', label: 'Password', type: 'password' }] }
  }],
  respond: async () => logged.signIn === 'failed'
    ? { kind: 'failed', failure: 'invalid-credentials', retry: false }
    : { kind: 'identity', identity: { subject: 'subject-1', email: 'admin@example.com' } },
  revalidate: async () => null
}))
vi.mock('#lib/script/authorization/resolution.server.js', () => ({ resolvePrincipal: async () => ({ known: true, warnings: [] }) }))
vi.mock('#lib/script/auth/session.server.js', () => ({
  startSession: async () => ({ familyId: 'family-1', token: 'refresh-token-1', expiresAt: Date.now() + 86_400_000 }),
  refreshSession: async () => ({ outcome: 'rejected', reason: 'identity-gone' }),
  revokeSession: async () => undefined
}))
vi.mock('#lib/script/auth/limits.server.js', () => ({
  checkLimits: async () => 'allowed',
  recordFailure: async () => undefined,
  clearFailures: async () => undefined
}))

const { logout } = await import('#lib/script/auth/auth.server.js')
const { submitSignIn } = await import('#lib/script/auth/signIn.server.js')

const fieldsOf = (email: string, password: string): FormData => {
  const data = new FormData()
  data.set('field.email', email)
  data.set('field.password', password)
  return data
}

async function login (email: string, password: string, cookies: Cookies, address: string): Promise<void> {
  const { outcome } = await submitSignIn({ provider: 'array', option: 'password', data: fieldsOf(email, password) }, cookies, address)
  if (outcome !== 'signed-in') throw new Error(outcome)
}

function cookieJar (): Cookies {
  const jar = new Map<string, string>()
  return { get: (name: string) => jar.get(name), set: (name: string, value: string) => { jar.set(name, value) }, delete: (name: string) => { jar.delete(name) } } as unknown as Cookies
}

async function verifiedEntry (record: LogRecord): Promise<Parsed> {
  const resolved = await testKeyResolution.resolveVerificationKey((record.payload as { keyId: string }).keyId)
  if (!resolved.ok) throw new Error(resolved.reason)
  const result = verify<Parsed>(record.payload, 'genoacms.activityEntry.v1', resolved.key)
  if (!result.valid) throw new Error(result.reason)
  return result.payload
}

describe('sessions', () => {
  beforeEach(() => {
    logged.records = []
    logged.held = undefined
    logged.signIn = 'signed-in'
  })

  it('ACTIVITY.RECORD-3: sign-in and sign-out record succeeded entries', async () => {
    const cookies = cookieJar()
    const actor = { kind: 'person' as const, subject: `array:${IDENTITY.subject}`, email: IDENTITY.email, address: ADDRESS } // ACTIVITY.RECORD-6

    await login(IDENTITY.email, 'password', cookies, ADDRESS)
    await logout(cookies, actor)
    await logout(cookieJar(), undefined)

    expect(await Promise.all(logged.records.map(verifiedEntry))).toEqual([
      { at: expect.any(Number), actor, action: 'session.sign-in', target: { provider: 'array' }, outcome: 'succeeded' },
      { at: expect.any(Number), actor, action: 'session.sign-out', target: {}, outcome: 'succeeded' }
    ])
  })

  it('ACTIVITY.RECORD-3: a failed sign-in writes no entry', async () => {
    logged.signIn = 'failed'

    await expect(login(IDENTITY.email, 'wrong', cookieJar(), ADDRESS)).rejects.toThrow()

    expect(logged.records).toEqual([])
  })

  it('ACTIVITY.RECORD-3: sign-in and sign-out wait for their entries', async () => {
    let release!: () => void
    logged.held = new Promise<void>(resolve => { release = resolve })
    const cookies = cookieJar()
    let settled = false

    const signingIn = login(IDENTITY.email, 'password', cookies, ADDRESS).then(() => { settled = true })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(settled).toBe(false)
    release()
    await signingIn

    logged.held = new Promise<void>(resolve => { release = resolve })
    settled = false
    const signingOut = logout(cookies, { kind: 'person', subject: IDENTITY.subject, email: IDENTITY.email, address: ADDRESS }).then(() => { settled = true })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(settled).toBe(false)
    release()
    await signingOut
  })

  it('ACTIVITY.RECORD-3, ACTIVITY.RECORD-6: the sign-in route records the client\'s address', async () => {
    const { actions } = await import('../../../routes/login/+page.server')
    const url = new URL('http://localhost/login?/submit&provider=array&option=password')
    const request = new Request(url, { method: 'POST', body: fieldsOf(IDENTITY.email, 'password') })

    await actions.submit({ request, url, locals: {}, cookies: cookieJar(), getClientAddress: () => ADDRESS } as never).catch(() => undefined)

    expect((await verifiedEntry(logged.records[0])).actor.address).toBe(ADDRESS)
  })
})
