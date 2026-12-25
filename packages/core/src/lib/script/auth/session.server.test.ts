import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { StorageAccessDeniedError } from '@genoacms/contracts/storage'

/**
 * The session store against a storage stub that actually enforces preconditions.
 *
 * The rules layer is tested without storage in `session.test.ts`; what is left here is everything
 * that only exists once records are written — that a stored record is signed and holds no usable
 * token, that reuse removes the family rather than merely reporting it, and that two requests
 * rotating at once produce a continued session rather than a revoked one.
 *
 * The stub honors `ifAbsent` and `ifVersion` because the lost-write race is the case worth having:
 * a stub that accepted every write would make the race untestable and the test reassuring.
 */

interface StoredObject { data: string, version: string }

const objects = new Map<string, StoredObject>()
const secrets = new Map<string, string>()
let versionCounter = 0

class PreconditionFailed extends Error {
  code = 'precondition-failed'
}

function put (name: string, data: string, options?: { ifAbsent?: boolean, ifVersion?: string }): void {
  const existing = objects.get(name)
  if (options?.ifAbsent === true && existing !== undefined) {
    throw new PreconditionFailed(`exists: ${name}`)
  }
  if (options?.ifVersion !== undefined && existing?.version !== options.ifVersion) {
    throw new PreconditionFailed(`version mismatch: ${name}`)
  }
  objects.set(name, { data, version: `v${++versionCounter}` })
}

vi.mock('#lib/script/secrets/providers.server.js', () => ({
  getSecret: async (key: string) => secrets.get(key),
  setSecret: async (key: string, value: string) => { secrets.set(key, value); return true },
  deleteSecret: async (key: string) => secrets.delete(key),
  setSecretIfAbsent: async (key: string, value: string) => {
    if (secrets.has(key)) return false
    secrets.set(key, value)
    return true
  },
  getOrClaimSecret: async (key: string, generate: () => string) => {
    const existing = secrets.get(key)
    if (existing !== undefined) return { value: existing, claimed: false }
    const value = generate()
    secrets.set(key, value)
    return { value, claimed: true }
  }
}))

vi.mock('#lib/script/storage/storage.server.js', async () => {
  const { ObjectNotFoundError } = await import('@genoacms/contracts/storage')
  const notFound = (name: string): never => { throw new ObjectNotFoundError({ bucket: 'test-bucket', name }) }
  return {
    defaultBucketId: 'test-bucket',
    getObject: async ({ name }: { name: string }) => {
      const stored = objects.get(name)
      if (stored === undefined) notFound(name)
      return { data: stored?.data, version: stored?.version }
    },
    uploadObject: async (
      { name }: { name: string },
      data: string,
      options?: { ifAbsent?: boolean, ifVersion?: string }
    ) => { put(name, data, options) },
    deleteInternalObject: async (path: string) => {
      if (!objects.delete(path)) notFound(path)
    },
    getInternalObjectStringVersioned: async (path: string) => {
      const stored = objects.get(path)
      if (stored === undefined) notFound(path)
      return { text: stored?.data, version: stored?.version }
    },
    uploadInternalObjectJSON: async (path: string, data: unknown) => {
      put(path, JSON.stringify(data))
    }
  }
})

/** The providers the real host answers with, for the renewal that runs end to end (CONTRACT.SIGNIN-7). */
const chainProviders: Record<string, { getIdentity: (subject: string) => Promise<{ subject: string, email: string } | null> }> = {}
const chainCalls: string[][] = []

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return {
    host: new Proxy(host, {
      get (target, property, receiver) {
        if (property === 'authenticationProviderKeys') return Object.keys(chainProviders)
        if (property === 'authentication') {
          return async (key: string) => ({
            authenticate: async () => ({ rejected: 'credentials' }),
            getIdentity: async (subject: string) => { chainCalls.push([key, subject]); return await chainProviders[key].getIdentity(subject) }
          })
        }
        return Reflect.get(target, property, receiver)
      }
    })
  }
})

vi.mock('#lib/script/utils.server.js', () => ({
  streamToString: async (data: string) => data
}))

const SUBJECT = 'subject-1'
const EMAIL = 'admin@example.com'
const PROVIDER = 'array'
const IDENTITY = { subject: SUBJECT, email: EMAIL }
const stillKnown = async (family: { subject: string, email: string }) => ({ subject: family.subject, email: family.email })

type SessionModule = typeof import('./session.server')

let sessions: SessionModule

/**
 * Bootstrapping mints a root key, which is an SLH-DSA keygen and costs roughly a second. Done once:
 * every case here shares the same signing key, and none of them cares which key it is.
 */
beforeAll(async () => {
  objects.clear()
  secrets.clear()
  const { ensureInstanceInitialized } = await import('#lib/script/bootstrap.server.js')
  await ensureInstanceInitialized()
  sessions = await import('./session.server')
}, 60_000)

/** Removes session records between cases while leaving the keys and registry bootstrap produced. */
beforeEach(() => {
  for (const name of [...objects.keys()]) {
    if (name.startsWith(sessions.sessionsDirectory)) objects.delete(name)
  }
})

afterEach(() => {
  vi.restoreAllMocks()
})

const storedRecord = (familyId: string): Record<string, unknown> => {
  const stored = objects.get(`${sessions.sessionsDirectory}/${familyId}.json`)
  expect(stored).toBeDefined()
  return JSON.parse(stored?.data as string)
}

describe('starting a session', () => {
  it('stores a signed envelope of the session document type', async () => {
    const { familyId } = await sessions.startSession(IDENTITY, PROVIDER)
    const envelope = storedRecord(familyId)

    expect(envelope.type).toBe('genoacms.session.v1')
    expect(typeof envelope.signature).toBe('string')
    expect(typeof envelope.keyId).toBe('string')
  })

  it('records the subject and email, and no token', async () => {
    const { familyId, token } = await sessions.startSession(IDENTITY, PROVIDER)
    const raw = objects.get(`${sessions.sessionsDirectory}/${familyId}.json`)?.data as string

    expect(storedRecord(familyId).payload).toMatchObject({ subject: SUBJECT, email: EMAIL })
    // The token exists only in the client's cookie. Reading the bucket must not yield a session.
    expect(raw).not.toContain(token)
  })

  it('reports the family expiry, so the cookie can outlive the browser session', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const { expiresAt } = storedRecord(started.familyId).payload as { expiresAt: number }

    // Without this the refresh cookie would last until the browser closed, and the configured
    // family lifetime would describe something no client could reach.
    expect(started.expiresAt).toBe(expiresAt)
    expect(started.expiresAt).toBeGreaterThan(Date.now())
  })

  it('gives each session its own family', async () => {
    const first = await sessions.startSession(IDENTITY, PROVIDER)
    const second = await sessions.startSession(IDENTITY, PROVIDER)

    expect(first.familyId).not.toBe(second.familyId)
    expect(first.token).not.toBe(second.token)
  })
})

describe('refreshing', () => {
  it('exchanges the current token for a successor', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const result = await sessions.refreshSession(started.familyId, started.token, stillKnown)

    expect(result).toMatchObject({ outcome: 'refreshed', subject: SUBJECT, email: EMAIL })
    if (result.outcome !== 'refreshed') throw new Error('unreachable')
    expect(result.token).not.toBe(started.token)
    // The family does not live longer for being used; renewal carries the original expiry.
    expect(result.expiresAt).toBe(started.expiresAt)
  })

  it('advances the generation and keeps the record signed', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    expect((storedRecord(started.familyId).payload as { generation: number }).generation).toBe(1)

    await sessions.refreshSession(started.familyId, started.token, stillKnown)

    const envelope = storedRecord(started.familyId)
    expect((envelope.payload as { generation: number }).generation).toBe(2)
    expect(typeof envelope.signature).toBe('string')
  })

  it('accepts the successor on the next refresh', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const first = await sessions.refreshSession(started.familyId, started.token, stillKnown)
    if (first.outcome !== 'refreshed') throw new Error('unreachable')

    expect((await sessions.refreshSession(started.familyId, first.token, stillKnown)).outcome).toBe('refreshed')
  })

  it('rejects an unknown family', async () => {
    expect(await sessions.refreshSession('no-such-family', 'whatever', stillKnown))
      .toMatchObject({ outcome: 'rejected', reason: 'unknown-session' })
  })

  it('rejects a token that never belonged to the family', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const other = await sessions.startSession(IDENTITY, PROVIDER)

    expect((await sessions.refreshSession(started.familyId, other.token, stillKnown)).outcome).toBe('rejected')
  })
})

describe('reuse', () => {
  /**
   * The grace window is measured against the wall clock, so a superseded token is accepted for ten
   * real seconds. Moving the clock is what separates "the client's own second request" from a
   * replay — without it this case would assert the concurrent path and be named for the other one.
   */
  const afterGraceWindow = (): void => {
    const later = Date.now() + 60_000
    vi.spyOn(Date, 'now').mockReturnValue(later)
  }

  it('revokes the family when a superseded token comes back later', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    await sessions.refreshSession(started.familyId, started.token, stillKnown)

    afterGraceWindow()
    const result = await sessions.refreshSession(started.familyId, started.token, stillKnown)

    expect(result).toMatchObject({ outcome: 'rejected', reason: 'token-reused' })
  })

  it('ends the session for the legitimate holder too', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const rotated = await sessions.refreshSession(started.familyId, started.token, stillKnown)
    if (rotated.outcome !== 'refreshed') throw new Error('unreachable')

    afterGraceWindow()
    await sessions.refreshSession(started.familyId, started.token, stillKnown)

    // The whole point: the thief and the user cannot be told apart, so neither keeps the session.
    expect(await sessions.loadFamily(started.familyId)).toBeUndefined()
    expect((await sessions.refreshSession(started.familyId, rotated.token, stillKnown)).outcome).toBe('rejected')
  })

  it('accepts the immediately superseded token inside the window', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    await sessions.refreshSession(started.familyId, started.token, stillKnown)

    // A page's second request, still carrying the cookie the first one replaced.
    const result = await sessions.refreshSession(started.familyId, started.token, stillKnown)

    expect(result).toMatchObject({ outcome: 'concurrent', subject: SUBJECT, email: EMAIL })
    expect(await sessions.loadFamily(started.familyId)).toBeDefined()
    // The cookie is rewritten on this path too, so the expiry has to come back with it.
    if (result.outcome !== 'concurrent') throw new Error('unreachable')
    expect(result.expiresAt).toBe(started.expiresAt)
  })

  it('does not rotate again on a concurrent presentation', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    await sessions.refreshSession(started.familyId, started.token, stillKnown)
    await sessions.refreshSession(started.familyId, started.token, stillKnown)

    expect((storedRecord(started.familyId).payload as { generation: number }).generation).toBe(2)
  })
})

describe('a lost write race', () => {
  it('continues the session rather than revoking it', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)

    // Both requests read the same version; the second one's conditional write finds it superseded.
    const storage = await import('#lib/script/storage/storage.server.js')
    const upload = vi.spyOn(storage, 'uploadObject')
    upload.mockImplementationOnce(async () => { throw new PreconditionFailed('lost the race') })

    const result = await sessions.refreshSession(started.familyId, started.token, stillKnown)

    expect(result).toMatchObject({ outcome: 'concurrent', subject: SUBJECT })
    // Nothing was written, so the token the winner issued remains the current one.
    expect((storedRecord(started.familyId).payload as { generation: number }).generation).toBe(1)
  })
})

describe('an expired family', () => {
  it('is rejected and removed', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const { expiresAt } = storedRecord(started.familyId).payload as { expiresAt: number }
    vi.spyOn(Date, 'now').mockReturnValue(expiresAt + 1)

    expect(await sessions.refreshSession(started.familyId, started.token, stillKnown))
      .toMatchObject({ outcome: 'rejected', reason: 'expired' })
    expect(objects.has(`${sessions.sessionsDirectory}/${started.familyId}.json`)).toBe(false)
  })
})

describe('a tampered record', () => {
  it('is treated as no session at all', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const path = `${sessions.sessionsDirectory}/${started.familyId}.json`
    const envelope = JSON.parse(objects.get(path)?.data as string)

    // Someone with write access to the bucket promotes themselves. The signature no longer matches.
    envelope.payload.subject = 'attacker'
    objects.set(path, { data: JSON.stringify(envelope), version: 'tampered' })

    expect(await sessions.loadFamily(started.familyId)).toBeUndefined()
    expect((await sessions.refreshSession(started.familyId, started.token, stillKnown)).outcome).toBe('rejected')
  })

  it('is not accepted merely because it parses', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const path = `${sessions.sessionsDirectory}/${started.familyId}.json`

    // An unsigned record of the right shape — the shortcut an attacker would reach for first.
    objects.set(path, {
      data: JSON.stringify({
        familyId: started.familyId,
        subject: 'attacker',
        email: EMAIL,
        currentHash: 'whatever',
        generation: 1,
        createdAt: 0,
        expiresAt: Date.now() + 60_000
      }),
      version: 'unsigned'
    })

    expect(await sessions.loadFamily(started.familyId)).toBeUndefined()
  })
})

describe('revoking', () => {
  it('removes the family and refuses later refreshes', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)

    await sessions.revokeSession(started.familyId)

    expect(objects.has(`${sessions.sessionsDirectory}/${started.familyId}.json`)).toBe(false)
    expect((await sessions.refreshSession(started.familyId, started.token, stillKnown)).outcome).toBe('rejected')
  })

  it('treats an already-absent family as success', async () => {
    // Signing out twice, or signing out of a session that expired, must not fail.
    await expect(sessions.revokeSession('no-such-family')).resolves.toBeUndefined()
  })
})

describe('the provider and revalidation', () => {
  it('CONTRACT.SIGNIN-6: records the provider in the family', async () => {
    const { familyId } = await sessions.startSession(IDENTITY, 'b')

    expect((storedRecord(familyId).payload as { provider: string }).provider).toBe('b')
  })

  it('CONTRACT.SIGNIN-6: the provider survives a rotation', async () => {
    const started = await sessions.startSession(IDENTITY, 'b')
    const first = await sessions.refreshSession(started.familyId, started.token, stillKnown)
    if (first.outcome !== 'refreshed') throw new Error('unreachable')

    expect((storedRecord(started.familyId).payload as { provider: string }).provider).toBe('b')
    const providers: Array<string | undefined> = []
    await sessions.refreshSession(started.familyId, first.token, async family => {
      providers.push(family.provider)
      return IDENTITY
    })
    expect(providers).toEqual(['b'])
  })

  it('CONTRACT.SIGNIN-6, ACCESS.RESOLUTION-3: a family written without a provider cannot mint a token carrying one, so it ends and the user signs in again', async () => {
    const olderId = '3b241101-e2bb-4255-8caf-4136c566a962'
    const { sign } = await import('#lib/script/signing/envelope.js')
    const { getCurrentSigningKey } = await import('#lib/script/signing/keyResolution.server.js')
    const { newFamily } = await import('./session')
    const { provider: _dropped, ...older } = newFamily(olderId, SUBJECT, EMAIL, 'unused', 'token-older', Date.now(), 14)
    const envelope = sign(sessions.SESSION_DOCUMENT, older, await getCurrentSigningKey())
    objects.set(`${sessions.sessionsDirectory}/${olderId}.json`, { data: JSON.stringify(envelope), version: 'v-older' })
    const revalidated: unknown[] = []

    const result = await sessions.refreshSession(olderId, 'token-older', async family => {
      revalidated.push(family)
      return IDENTITY
    })

    expect(result).toEqual({ outcome: 'rejected', reason: 'provider-unknown' })
    expect(revalidated).toEqual([])
    expect(await sessions.loadFamily(olderId)).toBeUndefined()
  })

  it('CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-7: a refresh returns the family\'s provider', async () => {
    const started = await sessions.startSession(IDENTITY, 'b')

    expect(await sessions.refreshSession(started.familyId, started.token, stillKnown)).toMatchObject({ outcome: 'refreshed', provider: 'b' })
  })

  it('CONTRACT.SIGNIN-7: a gone identity ends the session', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)

    expect(await sessions.refreshSession(started.familyId, started.token, async () => null))
      .toEqual({ outcome: 'rejected', reason: 'identity-gone' })
    expect(await sessions.loadFamily(started.familyId)).toBeUndefined()
    expect((await sessions.refreshSession(started.familyId, started.token, stillKnown)).outcome).toBe('rejected')
  })

  it('CONTRACT.SIGNIN-7: a gone identity whose family cannot be removed fails the refresh', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const storage = await import('#lib/script/storage/storage.server.js')
    vi.spyOn(storage, 'deleteInternalObject').mockImplementationOnce(async () => { throw new Error('storage/unavailable') })

    await expect(sessions.refreshSession(started.familyId, started.token, async () => null)).rejects.toThrow('storage/unavailable')
    expect(await sessions.loadFamily(started.familyId)).toBeDefined()
    expect(await sessions.refreshSession(started.familyId, started.token, async () => null))
      .toEqual({ outcome: 'rejected', reason: 'identity-gone' })
  })

  it('CONTRACT.SIGNIN-7: every rotation is revalidated', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const subjects: string[] = []
    let token = started.token

    for (let rotation = 0; rotation < 8; rotation++) {
      const result = await sessions.refreshSession(started.familyId, token, async family => { subjects.push(family.subject); return IDENTITY })
      if (result.outcome !== 'refreshed') throw new Error('unreachable')
      token = result.token
    }

    expect(subjects).toEqual(Array(8).fill(SUBJECT))
  })

  it('CONTRACT.SIGNIN-7: a lost race carries the email revalidation returned', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const storage = await import('#lib/script/storage/storage.server.js')
    vi.spyOn(storage, 'uploadObject').mockImplementationOnce(async () => { throw new PreconditionFailed('lost the race') })

    const result = await sessions.refreshSession(started.familyId, started.token, async () => ({ subject: SUBJECT, email: 'ada@new.example.com' }))

    expect(result).toMatchObject({ outcome: 'concurrent', email: 'ada@new.example.com' })
  })

  it('CONTRACT.SIGNIN-7: a renewal asks the recorded provider about the family\'s subject', async () => {
    for (const key of Object.keys(chainProviders)) Reflect.deleteProperty(chainProviders, key)
    chainCalls.length = 0
    chainProviders.a = { getIdentity: async subject => ({ subject, email: 'ada@a.example.com' }) }
    chainProviders.b = { getIdentity: async subject => ({ subject, email: ' Ada@B.Example.com ' }) }
    const started = await sessions.startSession(IDENTITY, 'b')
    const { SignJWT } = await import('jose')
    const { getSessionKey } = await import('#lib/script/signing/rootKey.server.js')
    const { packSessionCookie } = await import('./sessionCookie')
    const { host: { cookieName } } = await import('#lib/script/host.server.js')
    const { authenticateRequest } = await import('./auth.server')
    const expired = await new SignJWT({ email: EMAIL }).setProtectedHeader({ alg: 'HS256' }).setSubject(SUBJECT).setExpirationTime('-1s').sign(await getSessionKey())
    const jar = new Map([[cookieName, packSessionCookie({ accessToken: expired, refreshToken: started.token, familyId: started.familyId })]])
    const cookies = { get: (name: string) => jar.get(name), set: (name: string, value: string) => { jar.set(name, value) }, delete: (name: string) => { jar.delete(name) } }

    const payload = await authenticateRequest(cookies as unknown as import('@sveltejs/kit').Cookies)

    expect(chainCalls).toEqual([['b', SUBJECT]])
    expect(payload?.email).toBe(' Ada@B.Example.com ')
  })

  it('CONTRACT.SIGNIN-7: an unavailable provider keeps the session as it was', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const before = objects.get(`${sessions.sessionsDirectory}/${started.familyId}.json`)

    await expect(sessions.refreshSession(started.familyId, started.token, async () => { throw new Error('session/revalidation-failed: array: down') }))
      .rejects.toThrow('session/revalidation-failed')
    expect(objects.get(`${sessions.sessionsDirectory}/${started.familyId}.json`)).toEqual(before)
    expect((await sessions.refreshSession(started.familyId, started.token, stillKnown)).outcome).toBe('refreshed')
  })

  const OUTAGES = [
    { name: 'the read fails', message: 'storage/unavailable', object: async () => { throw new Error('storage/unavailable') } },
    { name: 'the storage denies access', message: 'storage/access-denied', object: async () => { throw new StorageAccessDeniedError({ bucket: 'test-bucket', name: 'x' }) } },
    { name: 'the connection breaks while reading', message: 'storage/unavailable', object: async () => ({ data: Promise.reject(new Error('storage/unavailable')), version: 'v1' }) }
  ]

  async function failNextRead (object: () => Promise<unknown>): Promise<void> {
    const storage = await import('#lib/script/storage/storage.server.js')
    vi.spyOn(storage, 'getObject').mockImplementationOnce(object as never)
  }

  it.each(OUTAGES)('CONTRACT.SIGNIN-7: a session that cannot be read fails the refresh and stays as it was: $name', async ({ object, message }) => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const before = objects.get(`${sessions.sessionsDirectory}/${started.familyId}.json`)
    const revalidate = vi.fn(stillKnown)
    await failNextRead(object)

    await expect(sessions.refreshSession(started.familyId, started.token, revalidate)).rejects.toThrow(message)

    expect(revalidate).not.toHaveBeenCalled()
    expect(objects.get(`${sessions.sessionsDirectory}/${started.familyId}.json`)).toEqual(before)
    expect((await sessions.refreshSession(started.familyId, started.token, stillKnown)).outcome).toBe('refreshed')
  })

  it('CONTRACT.SIGNIN-7: a session whose signing key cannot be read fails the refresh and stays as it was', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const documents = await import('#lib/script/signing/signedDocument.server.js')
    vi.spyOn(documents, 'readSignedDocument').mockImplementationOnce(async () => { throw new Error('registry/unreachable') })

    await expect(sessions.refreshSession(started.familyId, started.token, stillKnown)).rejects.toThrow('registry/unreachable')

    expect((await sessions.refreshSession(started.familyId, started.token, stillKnown)).outcome).toBe('refreshed')
  })

  it.each([
    { name: 'absent', stored: undefined },
    { name: 'no JSON', stored: '{"familyId":' },
    { name: 'not signed', stored: '{"familyId":"x"}' }
  ])('CONTRACT.SIGNIN-7: a session that is $name is no session', async ({ stored }) => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const path = `${sessions.sessionsDirectory}/${started.familyId}.json`
    if (stored === undefined) objects.delete(path)
    else objects.set(path, { data: stored, version: 'v1' })

    expect(await sessions.refreshSession(started.familyId, started.token, stillKnown)).toEqual({ outcome: 'rejected', reason: 'unknown-session' })
  })

  it('CONTRACT.SIGNIN-7: a signed session that is not a whole one is no session', async () => {
    const { sign } = await import('#lib/script/signing/envelope.js')
    const { getCurrentSigningKey } = await import('#lib/script/signing/keyResolution.server.js')
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    const envelope = sign(sessions.SESSION_DOCUMENT, { familyId: started.familyId }, await getCurrentSigningKey())
    objects.set(`${sessions.sessionsDirectory}/${started.familyId}.json`, { data: JSON.stringify(envelope), version: 'v1' })

    expect(await sessions.refreshSession(started.familyId, started.token, stillKnown)).toEqual({ outcome: 'rejected', reason: 'unknown-session' })
  })

  it('CONTRACT.SIGNIN-7: a request during a storage outage fails and keeps the cookie, and the next one is signed in', async () => {
    for (const key of Object.keys(chainProviders)) Reflect.deleteProperty(chainProviders, key)
    chainProviders.b = { getIdentity: async subject => ({ subject, email: EMAIL }) }
    const started = await sessions.startSession(IDENTITY, 'b')
    const { packSessionCookie } = await import('./sessionCookie')
    const { host: { cookieName } } = await import('#lib/script/host.server.js')
    const { authenticateRequest } = await import('./auth.server')
    const cookie = packSessionCookie({ accessToken: 'expired', refreshToken: started.token, familyId: started.familyId })
    const jar = new Map([[cookieName, cookie]])
    const cookies = { get: (name: string) => jar.get(name), set: (name: string, value: string) => { jar.set(name, value) }, delete: (name: string) => { jar.delete(name) } } as unknown as import('@sveltejs/kit').Cookies
    await failNextRead(OUTAGES[0].object)

    await expect(authenticateRequest(cookies)).rejects.toThrow('storage/unavailable')

    expect([...jar.entries()]).toEqual([[cookieName, cookie]])
    expect((await authenticateRequest(cookies))?.sub).toBe(SUBJECT)
  })

  it('CONTRACT.SIGNIN-7: the renewed session carries the current email', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)

    const result = await sessions.refreshSession(started.familyId, started.token, async () => ({ subject: SUBJECT, email: 'ada@new.example.com' }))

    expect(result).toMatchObject({ outcome: 'refreshed', email: 'ada@new.example.com' })
    expect((storedRecord(started.familyId).payload as { email: string }).email).toBe('ada@new.example.com')
  })

  it('CONTRACT.SIGNIN-7: a concurrent presentation calls no provider', async () => {
    const started = await sessions.startSession(IDENTITY, PROVIDER)
    await sessions.refreshSession(started.familyId, started.token, stillKnown)
    const revalidate = vi.fn(stillKnown)

    const result = await sessions.refreshSession(started.familyId, started.token, revalidate)

    expect(result.outcome).toBe('concurrent')
    expect(revalidate).not.toHaveBeenCalled()
  })
})

describe('the cases CONTRACT.S-6 found untested', () => {
  it('CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-7: the family keeps its provider across rotations, also when the email changes', async () => {
    const started = await sessions.startSession(IDENTITY, 'b')
    const providers: Array<string | undefined> = []
    let token = started.token

    for (let rotation = 0; rotation < 8; rotation++) {
      const result = await sessions.refreshSession(started.familyId, token, async family => {
        providers.push(family.provider)
        return { subject: family.subject, email: `ada+${rotation}@example.com` }
      })
      if (result.outcome !== 'refreshed') throw new Error('unreachable')
      expect((storedRecord(started.familyId).payload as { provider: string }).provider).toBe('b')
      token = result.token
    }

    expect(providers).toEqual(Array(8).fill('b'))
  })

  it('CONTRACT.SIGNIN-7: the grace window carries the family\'s email unchanged', async () => {
    const email = ' Ada@Example.com '
    const started = await sessions.startSession({ subject: SUBJECT, email }, PROVIDER)
    await sessions.refreshSession(started.familyId, started.token, stillKnown)

    const result = await sessions.refreshSession(started.familyId, started.token, stillKnown)

    expect(result).toMatchObject({ outcome: 'concurrent', email })
  })
})

describe('a damaged security policy', () => {
  it('SIGNING.POLICY-3: a session started while the policy is damaged lasts one day', async () => {
    const policyPath = '.genoacms/security/policy.json'
    const healthy = objects.get(policyPath)
    const day = 24 * 60 * 60 * 1_000
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    put(policyPath, 'not json {')
    try {
      const before = Date.now()
      const started = await sessions.startSession(IDENTITY, PROVIDER)

      expect(started.expiresAt).toBeGreaterThanOrEqual(before + day)
      expect(started.expiresAt).toBeLessThanOrEqual(Date.now() + day)
    } finally {
      if (healthy === undefined) objects.delete(policyPath)
      else objects.set(policyPath, healthy)
    }
  })
})

describe('the cases CONTRACT.S-4 found untested', () => {
  /** A subject and emails that any trimming, case folding, whitespace collapsing or Unicode normalization would change. */
  const subject = '  S-Ａdá  '
  const email = '  Ａda  Lóve\t@Example.COM '
  const renewed = '  Ｂob  Rénee\t@New.Example.COM '
  const answeringRenewed = async (): Promise<{ subject: string, email: string }> => ({ subject, email: renewed })

  it('CONTRACT.SIGNIN-7: a renewed email is returned and stored as given', async () => {
    const started = await sessions.startSession({ subject, email }, PROVIDER)

    const result = await sessions.refreshSession(started.familyId, started.token, answeringRenewed)

    expect(result).toMatchObject({ outcome: 'refreshed', subject, email: renewed })
    expect(storedRecord(started.familyId).payload).toMatchObject({ subject, email: renewed })
  })

  it('CONTRACT.SIGNIN-7: a lost race and the grace window carry the email and subject as given', async () => {
    const started = await sessions.startSession({ subject, email }, PROVIDER)
    const storage = await import('#lib/script/storage/storage.server.js')
    vi.spyOn(storage, 'uploadObject').mockImplementationOnce(async () => { throw new PreconditionFailed('lost the race') })

    expect(await sessions.refreshSession(started.familyId, started.token, answeringRenewed))
      .toMatchObject({ outcome: 'concurrent', subject, email: renewed })

    await sessions.refreshSession(started.familyId, started.token, async () => ({ subject, email }))
    expect(await sessions.refreshSession(started.familyId, started.token, stillKnown))
      .toMatchObject({ outcome: 'concurrent', subject, email })
  })

  it('CONTRACT.SIGNIN-7: a renewal asks about the family\'s subject untrimmed, and renews with the email as returned', async () => {
    for (const key of Object.keys(chainProviders)) Reflect.deleteProperty(chainProviders, key)
    chainCalls.length = 0
    chainProviders.a = { getIdentity: async asked => ({ subject: asked, email: renewed }) }
    const started = await sessions.startSession({ subject, email }, 'a')
    const { SignJWT } = await import('jose')
    const { getSessionKey } = await import('#lib/script/signing/rootKey.server.js')
    const { packSessionCookie } = await import('./sessionCookie')
    const { host: { cookieName } } = await import('#lib/script/host.server.js')
    const { authenticateRequest } = await import('./auth.server')
    const expired = await new SignJWT({ email }).setProtectedHeader({ alg: 'HS256' }).setSubject(subject).setExpirationTime('-1s').sign(await getSessionKey())
    const jar = new Map([[cookieName, packSessionCookie({ accessToken: expired, refreshToken: started.token, familyId: started.familyId })]])
    const cookies = { get: (name: string) => jar.get(name), set: (name: string, value: string) => { jar.set(name, value) }, delete: (name: string) => { jar.delete(name) } }

    const payload = await authenticateRequest(cookies as unknown as import('@sveltejs/kit').Cookies)

    expect(chainCalls).toStrictEqual([['a', subject]])
    expect(payload).toMatchObject({ sub: subject, email: renewed })
  })
})
