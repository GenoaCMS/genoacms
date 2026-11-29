import { describe, it, expect, vi } from 'vitest'
import type { Cookies } from '@sveltejs/kit'
import type { LogRecord } from '@genoacms/contracts/logging'
import { verify } from '#lib/script/signing/envelope.js'
import { testKeyResolution } from '#lib/script/testing/signingKeys.js'
import type { Parsed } from '#lib/script/testing/requests.js'

const COOKIE_NAME = 'session'
const IDENTITY = { subject: 'subject-1', email: 'admin@example.com' }
const ADDRESS = '203.0.113.7'

const logged = vi.hoisted(() => ({ records: [] as LogRecord[] }))

vi.mock('#lib/script/host.server.js', () => ({
  host: {
    get cookieName () { return COOKIE_NAME },
    authenticationProviderKeys: ['array'],
    logging: async () => ({ write: async (record: LogRecord) => { logged.records.push(record) } })
  }
}))
vi.mock('#lib/script/signing/rootKey.server.js', () => ({ getSessionKey: async () => new Uint8Array(32).fill(7) }))
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', () => ({
  accessPolicy: async () => ({ accessTokenMinutes: 15, refreshTokenDays: 14, grantCacheSeconds: 30 })
}))
vi.mock('#lib/script/auth/providers.server.js', () => ({
  signIn: async () => ({ outcome: 'signed-in', provider: 'array', identity: { subject: 'subject-1', email: 'admin@example.com' } }),
  revalidate: async () => null
}))
vi.mock('#lib/script/authorization/resolution.server.js', () => ({ resolvePrincipal: async () => ({ known: true, warnings: [] }) }))
vi.mock('#lib/script/auth/session.server.js', () => ({
  startSession: async () => ({ familyId: 'family-1', token: 'refresh-token-1', expiresAt: Date.now() + 86_400_000 }),
  refreshSession: async () => ({ outcome: 'rejected', reason: 'identity-gone' }),
  revokeSession: async () => undefined
}))

const { login, logout } = await import('#lib/script/auth/auth.server.js')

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
  it('ACT-3: sign-in and sign-out record succeeded entries', async () => {
    const cookies = cookieJar()
    const actor = { kind: 'person', subject: IDENTITY.subject, email: IDENTITY.email, address: ADDRESS }

    await login(IDENTITY.email, 'password', cookies, ADDRESS)
    await logout(cookies, { kind: 'person', subject: IDENTITY.subject, email: IDENTITY.email, address: ADDRESS })
    await logout(cookieJar(), undefined)

    expect(await Promise.all(logged.records.map(verifiedEntry))).toEqual([
      { at: expect.any(Number), actor, action: 'session.sign-in', target: { provider: 'array' }, outcome: 'succeeded' },
      { at: expect.any(Number), actor, action: 'session.sign-out', target: {}, outcome: 'succeeded' }
    ])
  })
})
