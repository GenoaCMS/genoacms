import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, rootSigned, passkeySigned, testPasskeyKey } from '#lib/script/testing/keyManifests.js'
import { getAlgorithm, ROOT_ALGORITHM } from '#lib/script/signing/algorithms.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import { sign, toBase64, verify, type DocumentType } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'

vi.setConfig({ testTimeout: 60_000 })

const faults = vi.hoisted(() => ({
  refuseSecretWrite: undefined as undefined | Error,
  beforeUpload: undefined as undefined | (() => void),
  providers: undefined as unknown as typeof memoryProviders
}))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const replaced: Record<PropertyKey, unknown> = {
    passkeys: { origin: 'https://cms.example.com' },
    authorization: { roles: {}, assignments: {} }
  }
  return {
    host: new Proxy(host, {
      get: (target, key) => Object.hasOwn(replaced, key) ? replaced[key] : Reflect.get(target, key)
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { spyableProviders, memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  faults.providers = memoryProviders
  return spyableProviders
})
vi.mock('#lib/script/secrets/providers.server.js', async () => {
  const { memorySecretsProviders } = await import('#lib/script/testing/memorySecrets.js')
  return {
    ...memorySecretsProviders,
    setSecret: async (key: string, value: string) => {
      const refusal = faults.refuseSecretWrite
      faults.refuseSecretWrite = undefined
      if (refusal !== undefined) throw refusal
      return await memorySecretsProviders.setSecret(key, value)
    }
  }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const storeModulePath = './store.server'
const providerModulePath = './provider.server'
const storeModule = async () => await import(/* @vite-ignore */ storeModulePath)
const providerModule = async () => await import(/* @vite-ignore */ providerModulePath)

const PATH = '.genoacms/security/passkeys.json'
const TYPE = 'genoacms.passkeys.v1'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'
const ENDS_AHEAD_MS = 10_000

const passkey = { id: 'YWRhLWtleQ', publicKey: 'cHVibGljLWtleQ', name: 'Laptop', addedAt: 1_000 }
const PEOPLE = { ada: { passkeys: [passkey] } }

const documentAt = (sequence: number) => ({ sequence, endedAt: 0, people: PEOPLE })

const signedText = (sequence: number): string =>
  JSON.stringify(passkeySigned(documentAt(sequence) as unknown as JsonValue))

const signedByRoot = (sequence: number): string =>
  JSON.stringify(rootSigned(TYPE, documentAt(sequence) as unknown as JsonValue))

const rootAlgorithm = getAlgorithm(ROOT_ALGORITHM)
const otherRoot = rootAlgorithm.generateKeypair(new Uint8Array(rootAlgorithm.lengths.seed).fill(9))

const signedByOtherRoot = (sequence: number): string =>
  JSON.stringify(sign(TYPE as DocumentType, documentAt(sequence) as unknown as JsonValue, {
    alg: ROOT_ALGORITHM, keyId: deriveKeyId(otherRoot.publicKey), secretKey: otherRoot.secretKey
  }))

function arrange (stored: string | undefined, mark: string): void {
  if (stored !== undefined) memory.set(PATH, stored)
  memorySecrets.set(MARK, mark)
}

const storedPayload = () => memory.json(PATH).payload

async function resetPasskeys (): Promise<void> {
  const store = await storeModule()
  await store.resetPasskeys()
}

beforeEach(async () => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  faults.refuseSecretWrite = undefined
  captureConsole()
})

afterEach(() => { vi.restoreAllMocks() })

describe('a reset', () => {
  const STORED: Array<{ name: string, stored?: () => string, mark: string, sequence: number }> = [
    { name: 'a sound document', stored: () => signedText(9), mark: '4', sequence: 10 },
    { name: 'a damaged one', stored: () => 'not json {', mark: '4', sequence: 5 },
    { name: 'one below the mark', stored: () => signedText(3), mark: '7', sequence: 8 },
    { name: 'one that is missing', mark: '2', sequence: 3 },
    { name: 'one signed by the root', stored: () => signedByRoot(9), mark: '3', sequence: 4 },
    { name: 'one signed by another root', stored: () => signedByOtherRoot(9), mark: '4', sequence: 5 },
    { name: 'a mark of another form', stored: () => signedText(6), mark: 'x', sequence: 7 }
  ]

  it.each(STORED)('PASSKEYS.KEY-14: a reset replaces whatever is stored by a document with nobody: $name', async ({ stored, mark, sequence }) => {
    arrange(stored?.(), mark)
    const before = Date.now()

    await resetPasskeys()

    const after = Date.now()
    const verified = verify(memory.json(PATH), TYPE as DocumentType, { alg: testPasskeyKey.alg, publicKey: testPasskeyKey.publicKey })
    expect(verified.valid).toBe(true)
    const payload = storedPayload()
    expect(payload).toEqual({ sequence, endedAt: expect.any(Number), people: {} })
    expect(payload.endedAt).toBeGreaterThanOrEqual(before + ENDS_AHEAD_MS)
    expect(payload.endedAt).toBeLessThanOrEqual(after + ENDS_AHEAD_MS)
    expect(memorySecrets.get(MARK)).toBe(String(sequence))
    const { readPasskeys } = await storeModule()
    await expect(readPasskeys()).resolves.toEqual(payload)
  })

  it('PASSKEYS.KEY-14: a reset fails when the mark cannot be written, and running it again repairs it', async () => {
    arrange(signedText(4), '4')
    faults.refuseSecretWrite = new Error('secrets unreachable')

    await expect(resetPasskeys()).rejects.toThrow('secrets unreachable')
    await expect(resetPasskeys()).resolves.toBeUndefined()

    expect(storedPayload()).toEqual({ sequence: 6, endedAt: expect.any(Number), people: {} })
    expect(memorySecrets.get(MARK)).toBe('6')
    const { readPasskeys } = await storeModule()
    await expect(readPasskeys()).resolves.toEqual(storedPayload())
  })

  it('PASSKEYS.KEY-14, PASSKEYS.KEY-6: a reset ends the sessions that were signed in with a passkey', async () => {
    arrange(signedText(1), '1')
    const { writeUsersManifest } = await import('#lib/script/authorization/manifests.server.js')
    await writeUsersManifest([{ subject: 'passkey:ada', email: 'ada@example.com', roles: [] }])
    const { renewedIdentity } = await providerModule()
    const identity = { subject: 'ada', email: 'ada@example.com' }
    const beganAt = Date.now()
    expect(await renewedIdentity('ada', beganAt)).toEqual(identity)

    await resetPasskeys()

    expect(await renewedIdentity('ada', beganAt)).toBeNull()
    const { changePasskeys } = await storeModule()
    const { endedAt } = storedPayload()
    await changePasskeys((document: object) => ({ ...document, people: PEOPLE }))
    expect(await renewedIdentity('ada', beganAt)).toBeNull()
    expect(await renewedIdentity('ada', endedAt + 1)).toEqual(identity)
  })

  /** Another change lands just before each of the first `attempts` writes; the count of writes is returned. */
  function changedDuringAttempts (attempts: number): () => number {
    const real = faults.providers.uploadObject
    let writes = 0
    vi.spyOn(faults.providers, 'uploadObject').mockImplementation(async (reference, data, options) => {
      if (reference.name === PATH && ++writes <= attempts) arrange(signedText(6 + writes), String(6 + writes))
      return await real(reference, data, options)
    })
    return () => writes
  }

  it('PASSKEYS.KEY-14, PASSKEYS.KEY-2: a reset that loses to a change is tried again', async () => {
    arrange(signedText(4), '4')
    changedDuringAttempts(2)

    await expect(resetPasskeys()).resolves.toBeUndefined()

    expect(storedPayload()).toEqual({ sequence: 9, endedAt: expect.any(Number), people: {} })
    expect(memorySecrets.get(MARK)).toBe('9')
  })

  it('PASSKEYS.KEY-14, PASSKEYS.KEY-2: a reset that loses three times fails', async () => {
    arrange(signedText(4), '4')
    const writes = changedDuringAttempts(Infinity)

    await expect(resetPasskeys()).rejects.toThrow('passkeys/busy')

    expect(writes()).toBe(3)
    expect(storedPayload()).toEqual(documentAt(9))
  })
})
