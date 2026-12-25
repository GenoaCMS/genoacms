import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SignJWT } from 'jose'
import type { Cookies } from '@sveltejs/kit'

const { objects, asked } = vi.hoisted(() => ({ objects: new Map<string, string>(), asked: [] as string[] }))

vi.mock('#lib/script/storage/storage.server.js', async () => {
  const { ObjectNotFoundError } = await import('@genoacms/contracts/storage')
  const reach = (name: string): void => {
    asked.push(name)
    if (!objects.has(name)) throw new ObjectNotFoundError({ bucket: 'test-bucket', name })
  }
  return {
    defaultBucketId: 'test-bucket',
    getObject: async ({ name }: { name: string }) => { reach(name); return { data: objects.get(name) } },
    uploadObject: async ({ name }: { name: string }, data: string) => { asked.push(name); objects.set(name, data) },
    deleteInternalObject: async (name: string) => { reach(name); objects.delete(name) }
  }
})

const SESSION_KEY = new Uint8Array(32).fill(7)

vi.mock('#lib/script/signing/rootKey.server.js', () => ({ getSessionKey: async () => SESSION_KEY }))

const { host: { cookieName } } = await import('#lib/script/host.server.js')
const { authenticateRequest, logout } = await import('./auth.server')
const { loadFamily, refreshSession, revokeSession } = await import('./session.server')
const { packSessionCookie, unpackSessionCookie } = await import('./sessionCookie')

const SESSION_ID = '8f14e45f-ceea-467a-9b1e-7a12c0e7a1d4'
const STORED = [
  '.genoacms/security/roles.json',
  '.genoacms/security/sessions/nested/other.json',
  `.genoacms/security/sessions/${SESSION_ID}.json`,
  'content/anything.json'
]

const FOREIGN = [
  { name: 'climbs to the roles', id: '../roles' },
  { name: 'climbs to the content', id: '../../../content/anything' },
  { name: 'climbs from a real one', id: `${SESSION_ID}/../../roles` },
  { name: 'goes down a folder', id: 'nested/other' },
  { name: 'follows a line break', id: `../roles\n${SESSION_ID}` },
  { name: 'is followed by a line break', id: `${SESSION_ID}\n` },
  { name: 'is in capitals', id: SESSION_ID.toUpperCase() },
  { name: 'is a word', id: 'family' },
  { name: 'is too short', id: 'deadbeef' },
  { name: 'is too long', id: `${SESSION_ID}a` },
  { name: 'has no hyphens', id: SESSION_ID.replaceAll('-', '') },
  { name: 'has its hyphens elsewhere', id: '8f14e45fc-eea-467a-9b1e-7a12c0e7a1d4' }
]

const signedAccessToken = async (): Promise<string> =>
  await new SignJWT({ email: 'ada@example.com', provider: 'array' })
    .setProtectedHeader({ alg: 'HS256' }).setSubject('ada').setIssuedAt().setExpirationTime('15m').sign(SESSION_KEY)

function cookiesWith (familyId: string, accessToken = 'expired'): { cookies: Cookies, jar: Map<string, string> } {
  const jar = new Map([[cookieName, packSessionCookie({ accessToken, refreshToken: 'refresh', familyId })]])
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => { jar.set(name, value) },
    delete: (name: string) => { jar.delete(name) }
  }
  return { cookies: cookies as unknown as Cookies, jar }
}

beforeEach(() => {
  objects.clear()
  for (const name of STORED) objects.set(name, '{}')
  asked.length = 0
})

describe('a session identifier core did not make', () => {
  it.each(FOREIGN)('CONTRACT.SIGNIN-19: signing out with one that $name touches no object and clears the cookie', async ({ id }) => {
    const { cookies, jar } = cookiesWith(id)

    await logout(cookies, undefined)

    expect(asked).toEqual([])
    expect([...objects.keys()]).toEqual(STORED)
    expect(jar.size).toBe(0)
  })

  it.each(FOREIGN)('CONTRACT.SIGNIN-19: a request with one that $name is anonymous and touches no object', async ({ id }) => {
    expect(await authenticateRequest(cookiesWith(id).cookies)).toBeUndefined()

    expect(asked).toEqual([])
    expect([...objects.keys()]).toEqual(STORED)
  })

  it.each(FOREIGN)('CONTRACT.SIGNIN-19: a request with a valid access token and one that $name is signed in', async ({ id }) => {
    const { cookies, jar } = cookiesWith(id, await signedAccessToken())
    const presented = new Map(jar)

    expect((await authenticateRequest(cookies))?.sub).toBe('ada')

    expect(asked).toEqual([])
    expect(jar).toEqual(presented)
  })

  it.each([
    { name: 'a list', value: [SESSION_ID] },
    { name: 'a number', value: 8 },
    { name: 'an object', value: { id: SESSION_ID } },
    { name: 'null', value: null }
  ])('CONTRACT.SIGNIN-19: the cookie keeps its access token without one that is $name', ({ value }) => {
    const packed = Buffer.from(JSON.stringify({ a: 'access', r: 'refresh', f: value })).toString('base64url')

    expect(unpackSessionCookie(packed)).toEqual({ accessToken: 'access' })
  })

  it.each(FOREIGN)('CONTRACT.SIGNIN-19: the cookie keeps its access token without one that $name', ({ id }) => {
    const packed = packSessionCookie({ accessToken: 'access', refreshToken: 'refresh', familyId: id })

    expect(unpackSessionCookie(packed)).toEqual({ accessToken: 'access' })
  })

  it.each(FOREIGN)('CONTRACT.SIGNIN-19: to the session store, one that $name names no session, and it touches no object', async ({ id }) => {
    expect(await loadFamily(id)).toBeUndefined()
    expect(await refreshSession(id, 'refresh', async () => null)).toEqual({ outcome: 'rejected', reason: 'unknown-session' })
    await revokeSession(id)

    expect(asked).toEqual([])
    expect([...objects.keys()]).toEqual(STORED)
  })
})

it('CONTRACT.SIGNIN-19: signing out with one core made deletes that session and nothing else', async () => {
  await logout(cookiesWith(SESSION_ID).cookies, undefined)

  expect([...objects.keys()]).toEqual(STORED.filter(name => !name.includes(SESSION_ID)))
})
