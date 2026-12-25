import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { testKeyResolution, signingKey } from '#lib/script/testing/signingKeys.js'
import { peekUnverifiedHeader, sign, verify, type DocumentType } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import type { Parsed } from '#lib/script/testing/requests.js'

type Operation = 'read' | 'write' | 'delete'

const storage = vi.hoisted(() => ({ fails: (_operation: string, _name: string): boolean => false }))
const registry = vi.hoisted(() => ({ revoked: false }))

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
vi.mock('#lib/script/signing/keyResolution.server.js', async () => {
  const { testKeyResolution } = await import('#lib/script/testing/signingKeys.js')
  return {
    ...testKeyResolution,
    resolveVerificationKey: async (keyId: string) => registry.revoked
      ? { ok: false, reason: `key-unresolvable: ${keyId} is revoked` }
      : await testKeyResolution.resolveVerificationKey(keyId)
  }
})

const modulePath = './pendingSignIn.server'
const pendingServer = async () => await import(/* @vite-ignore */ modulePath)

const PENDING_TYPE: string = 'genoacms.pendingSignIn.v1'
const PENDING_PREFIX = '.genoacms/security/sign-in/pending-'

const pendingSignIn = (provider = 'array') => ({
  provider,
  identifier: 'ada@example.com',
  passwordAccepted: true,
  challenge: { options: [{ id: 'code', label: 'Code', step: { kind: 'form', fields: [{ name: 'code', label: 'Code', type: 'code' }] } }], state: 'state-1' },
  expiresAt: Date.now() + 600_000
})

const pendingNames = (): string[] => memory.names().filter(name => name.startsWith(PENDING_PREFIX))
const hashOf = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex')

async function kept (): Promise<{ token: string, name: string, envelope: Parsed }> {
  const { keepPending } = await pendingServer()
  memory.clear()
  const token: string = await keepPending(pendingSignIn())
  const [name] = pendingNames()
  return { token, name, envelope: memory.json(name) }
}

async function verifiedPayload (envelope: unknown): Promise<unknown> {
  const header = peekUnverifiedHeader(envelope)
  if (header === undefined) throw new Error('not a signed envelope')
  const resolution = await testKeyResolution.resolveVerificationKey(header.keyId)
  if (!resolution.ok) throw new Error(resolution.reason)
  const result = verify(envelope, PENDING_TYPE as DocumentType, resolution.key)
  if (!result.valid) throw new Error(result.reason)
  return result.payload
}

const signedAsSession = (payload: JsonValue) => sign('genoacms.session.v1', payload, signingKey)

const signedAsPending = (payload: JsonValue) => sign(PENDING_TYPE as DocumentType, payload, signingKey)

const TAMPERING: Record<string, (envelope: Parsed) => string> = {
  'a signed payload without its state': ({ payload }) => JSON.stringify(signedAsPending({ ...payload, challenge: { options: payload.challenge.options } })),
  'a signed payload that has expired': ({ payload }) => JSON.stringify(signedAsPending({ ...payload, expiresAt: Date.now() - 1 })),
  'a changed payload': envelope => JSON.stringify({ ...envelope, payload: { ...envelope.payload, identifier: 'mallory@example.com' } }),
  'a signature of another document type': envelope => JSON.stringify(signedAsSession(envelope.payload)),
  'a signature of another type under this one': envelope => JSON.stringify({ ...signedAsSession(envelope.payload), type: PENDING_TYPE }),
  'text that is no JSON': () => 'not json {'
}

function capturedLines (): string[] {
  const lines: string[] = []
  for (const channel of Object.keys(console) as Array<keyof Console>) {
    if (typeof console[channel] !== 'function') continue
    vi.spyOn(console, channel as 'log').mockImplementation((...parts: unknown[]) => { lines.push(parts.map(String).join(' ')) })
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => { lines.push(String(chunk)); return true })
  }
  return lines
}

beforeEach(() => {
  memory.clear()
  storage.fails = () => false
  registry.revoked = false
})

afterEach(() => { vi.restoreAllMocks() })

describe('keeping a pending sign-in', () => {
  it('CONTRACT.SIGNIN-16: a pending sign-in is kept signed, and its token is not in it', async () => {
    const { keepPending, readPending } = await pendingServer()
    const pending = pendingSignIn()

    const token: string = await keepPending(pending)

    expect(await readPending(token)).toEqual(pending)
    expect(pendingNames()).toEqual([`${PENDING_PREFIX}${hashOf(token)}.json`])
    const [name] = pendingNames()
    expect(memory.json(name)).toMatchObject({ type: PENDING_TYPE })
    expect(await verifiedPayload(memory.json(name))).toEqual(pending)
    expect(memory.text(name)).not.toContain(token)
  })

  it('CONTRACT.SIGNIN-16: each pending sign-in has its own token of 32 bytes', async () => {
    const { keepPending } = await pendingServer()

    const tokens: string[] = [await keepPending(pendingSignIn()), await keepPending(pendingSignIn())]

    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    }
    expect(tokens[0]).not.toBe(tokens[1])
    expect(pendingNames()).toHaveLength(2)
  })
})

describe('reading a pending sign-in', () => {
  it('CONTRACT.SIGNIN-16: an object that cannot be trusted is none', async () => {
    const { readPending } = await pendingServer()

    for (const [name, tamper] of Object.entries(TAMPERING)) {
      const object = await kept()
      expect(await readPending(object.token), name).toBeDefined()
      memory.set(object.name, tamper(object.envelope))

      expect(await readPending(object.token), name).toBeUndefined()
    }

    const object = await kept()
    registry.revoked = true
    expect(await readPending(object.token), 'a revoked key').toBeUndefined()
  })

  it('CONTRACT.SIGNIN-16: a missing one, and one of an unknown provider, are none', async () => {
    const { keepPending, readPending } = await pendingServer()

    expect(await readPending(randomBytes(32).toString('base64url'))).toBeUndefined()
    const token: string = await keepPending(pendingSignIn('gone'))

    expect(await readPending(token)).toBeUndefined()
  })

  it('CONTRACT.SIGNIN-16: a storage that cannot be read is no expiry', async () => {
    const { readPending } = await pendingServer()
    const object = await kept()
    storage.fails = (operation, name) => operation === 'read' && name === object.name

    await expect(readPending(object.token)).rejects.toThrow()
  })
})

describe('dropping a pending sign-in', () => {
  it('CONTRACT.SIGNIN-16: dropping one that is gone is silent', async () => {
    const { dropPending } = await pendingServer()
    const lines = capturedLines()

    await expect(dropPending(randomBytes(32).toString('base64url'))).resolves.toBeUndefined()
    vi.restoreAllMocks()

    expect(lines).toEqual([])
  })

  it('CONTRACT.SIGNIN-16: a failed deletion is logged without the token', async () => {
    const { dropPending } = await pendingServer()
    const object = await kept()
    storage.fails = operation => operation === 'delete'
    const lines = capturedLines()

    await expect(dropPending(object.token)).resolves.toBeUndefined()
    vi.restoreAllMocks()

    expect(lines).toHaveLength(1)
    expect(lines[0]).not.toContain(object.token)
    expect(memory.has(object.name)).toBe(true)
  })
})
