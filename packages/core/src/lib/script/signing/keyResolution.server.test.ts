import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets, memorySecretsProviders } from '#lib/script/testing/memorySecrets.js'
import {
  MANIFEST_PATH,
  REGISTRY_SEQUENCE_SECRET,
  ROOT_SEED_SECRET,
  keyFilePathOf,
  subordinateSeedSecret,
  testRootSeed,
  rootSigned
} from '#lib/script/testing/keyManifests.js'
import { POLICY_PATH, testPolicy, storeTestPolicy } from '#lib/script/testing/securityPolicies.js'
import { principal } from '#lib/script/testing/requests.js'
import { DAY_MS } from '#lib/script/securityPolicy/policy.js'
import { toBase64 } from './envelope'
import type { JsonValue } from './canonical'

vi.setConfig({ testTimeout: 120_000 })

vi.mock('#lib/script/storage/providers.server.js', () => memoryProviders)
vi.mock('#lib/script/secrets/providers.server.js', () => memorySecretsProviders)

const START = Date.UTC(2026, 10, 28, 12, 0, 0)
const JUST_BEFORE_STALE = START + 59_999
const STALE = START + 60_000

const registry = async () => await import('./registry.server')
const keyResolution = async () => await import('./keyResolution.server')
const securityPolicyService = async () => await import('#lib/script/securityPolicy/user.server.js')

const bootstrapRegistry = async () => (await (await registry()).loadOrBootstrapRegistry()).registry

/** Re-signs the stored manifest with its current key's `createdAt` set to `createdAt`. */
const setCurrentKeyCreatedAt = (createdAt: number): void => {
  const { payload } = memory.json(MANIFEST_PATH) as { payload: { current: string, keys: Array<{ keyId: string, createdAt: number }> } }
  const keys = payload.keys.map(entry => entry.keyId === payload.current ? { ...entry, createdAt } : entry)
  memory.set(MANIFEST_PATH, JSON.stringify(rootSigned('genoacms.keyRegistry.v2', { ...payload, keys } as unknown as JsonValue)))
}

/** Re-signs the stored manifest with its current key created long before any interval. */
const ageCurrentKey = (): void => { setCurrentKeyCreatedAt(1_000) }

const storedCurrentKeyId = (): string => (memory.json(MANIFEST_PATH) as { payload: { current: string } }).payload.current

const seedReads = (keyId: string): number => memorySecrets.reads(subordinateSeedSecret(keyId))

const failReadsOf = (path: string, message: string): void => {
  const read = memoryProviders.getObject
  vi.spyOn(memoryProviders, 'getObject').mockImplementation(async (reference) => {
    if (reference.name === path) throw new Error(message)
    return await read(reference)
  })
}

const failWritesOf = (path: string, message: string): void => {
  const write = memoryProviders.uploadObject
  vi.spyOn(memoryProviders, 'uploadObject').mockImplementation(async (reference, data, options) => {
    if (reference.name === path) throw new Error(message)
    await write(reference, data, options)
  })
}

const failDeletesOf = (path: string, message: string): void => {
  const remove = memoryProviders.deleteObject
  vi.spyOn(memoryProviders, 'deleteObject').mockImplementation(async (reference) => {
    if (reference.name === path) throw new Error(message)
    await remove(reference)
  })
}

const failSecretWriteOnceOf = (key: string, message: string): void => {
  const write = memorySecretsProviders.setSecret
  let failed = false
  vi.spyOn(memorySecretsProviders, 'setSecret').mockImplementation(async (name, value) => {
    if (name === key && !failed) {
      failed = true
      throw new Error(message)
    }
    return await write(name, value)
  })
}

const storedSequence = (): number => (memory.json(MANIFEST_PATH) as { payload: { sequence: number } }).payload.sequence

/** Answers the next read of `path` with what is stored now, once released. */
const answerNextReadLate = (path: string): { begun: Promise<void>, release: () => void } => {
  const read = memoryProviders.getObject
  let begin = (): void => {}
  let release = (): void => {}
  const begun = new Promise<void>(resolve => { begin = resolve })
  const released = new Promise<void>(resolve => { release = resolve })
  let answered = false
  vi.spyOn(memoryProviders, 'getObject').mockImplementation(async (reference) => {
    if (reference.name !== path || answered) return await read(reference)
    answered = true
    const answer = await read(reference)
    begin()
    await released
    return answer
  })
  return { begun, release }
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('rotation when due', () => {
  it('SIGNING.POLICY-3: the current key does not rotate when due while the policy is damaged', async () => {
    const { registry: bootstrapped } = await (await registry()).loadOrBootstrapRegistry()
    ageCurrentKey()
    memory.set(POLICY_PATH, 'not json {')
    const manifest = memory.text(MANIFEST_PATH)
    const secrets = [...memorySecrets.values.keys()].sort()
    vi.resetModules()

    const key = await (await keyResolution()).getCurrentSigningKey()

    expect(key.keyId).toBe(bootstrapped.current)
    expect(memory.text(MANIFEST_PATH)).toBe(manifest)
    expect([...memorySecrets.values.keys()].sort()).toEqual(secrets)
    expect(memory.text(POLICY_PATH)).toBe('not json {')
  })
})

describe('signing state', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(START)
    storeTestPolicy()
  })

  it('SIGNING.REGISTRY-7: signings within 60 s read the policy and the seed once', async () => {
    const bootstrapped = await bootstrapRegistry()
    const signing = await keyResolution()
    const manifestReads = memory.reads(MANIFEST_PATH)

    const keys = []
    for (const at of [START, START + 30_000, JUST_BEFORE_STALE]) {
      vi.setSystemTime(at)
      keys.push(await signing.getCurrentSigningKey())
    }

    expect(keys.map(key => key.keyId)).toEqual(Array(3).fill(bootstrapped.current))
    expect(memory.reads(MANIFEST_PATH)).toBe(manifestReads + 1)
    expect(memory.reads(POLICY_PATH)).toBe(1)
    expect(seedReads(bootstrapped.current)).toBe(1)
  })

  it('SIGNING.REGISTRY-7: concurrent first signings read once', async () => {
    await bootstrapRegistry()
    vi.resetModules()
    const signing = await keyResolution()
    const manifestReads = memory.reads(MANIFEST_PATH)

    const keys = await Promise.all(Array.from({ length: 5 }, async () => await signing.getCurrentSigningKey()))

    const keyId = keys[0].keyId
    expect(keys.map(key => key.keyId)).toEqual(Array(5).fill(keyId))
    expect(memory.reads(MANIFEST_PATH)).toBe(manifestReads + 1)
    expect(memory.reads(POLICY_PATH)).toBe(1)
    expect(seedReads(keyId)).toBe(1)
  })

  it('SIGNING.REGISTRY-7: after 60 s the manifest and the policy are read again', async () => {
    const signing = await keyResolution()
    const first = await signing.getCurrentSigningKey()
    const manifestReads = memory.reads(MANIFEST_PATH)

    vi.setSystemTime(STALE)
    const second = await signing.getCurrentSigningKey()

    expect(second.keyId).toBe(first.keyId)
    expect(memory.reads(MANIFEST_PATH)).toBe(manifestReads + 1)
    expect(memory.reads(POLICY_PATH)).toBe(2)
    expect(seedReads(first.keyId)).toBe(1)
  })

  it('SIGNING.REGISTRY-7: a change to the stored manifest is seen after 60 s', async () => {
    const signing = await keyResolution()
    const first = await signing.getCurrentSigningKey()
    ageCurrentKey()
    const aged = memory.text(MANIFEST_PATH)

    vi.setSystemTime(JUST_BEFORE_STALE)
    const beforeStale = await signing.getCurrentSigningKey()
    vi.setSystemTime(STALE)
    const afterStale = await signing.getCurrentSigningKey()

    expect(beforeStale.keyId).toBe(first.keyId)
    expect(afterStale.keyId).not.toBe(first.keyId)
    expect(storedCurrentKeyId()).toBe(afterStale.keyId)
    expect(memory.text(MANIFEST_PATH)).not.toBe(aged)
  })

  it('SIGNING.REGISTRY-7, SIGNING.F-10: a key revoked by another instance is replaced within 60 s', async () => {
    const signing = await keyResolution()
    const first = await signing.getCurrentSigningKey()
    vi.resetModules()
    const otherInstance = await keyResolution()
    const revoked = await otherInstance.revokeSubordinateKey(first.keyId)

    vi.setSystemTime(JUST_BEFORE_STALE)
    const beforeStale = await signing.getCurrentSigningKey()
    vi.setSystemTime(STALE)
    const afterStale = await signing.getCurrentSigningKey()

    expect(beforeStale.keyId).toBe(first.keyId)
    expect(afterStale.keyId).toBe(revoked.current)
  })

  it('SIGNING.REGISTRY-7: rotating in this process is used at the next signing', async () => {
    const signing = await keyResolution()
    const first = await signing.getCurrentSigningKey()

    const rotated = await signing.rotateSubordinateKey()
    vi.setSystemTime(START + 1)
    const next = await signing.getCurrentSigningKey()

    expect(next.keyId).toBe(rotated.current)
    expect(next.keyId).not.toBe(first.keyId)
  })

  it('SIGNING.REGISTRY-7: a refresh begun before this process\'s own write does not hide it', async () => {
    await bootstrapRegistry()
    vi.resetModules()
    const signing = await keyResolution()
    const policyRead = memory.holdNextRead(POLICY_PATH)

    const firstSigning = signing.getCurrentSigningKey()
    await policyRead.begun
    const rotated = await signing.rotateSubordinateKey()
    policyRead.release()
    await firstSigning
    vi.setSystemTime(START + 1)
    const second = await signing.getCurrentSigningKey()

    expect(second.keyId).toBe(rotated.current)
    expect(memory.reads(POLICY_PATH)).toBe(2)
  })

  it('SIGNING.REGISTRY-7: a manifest read begun before this process\'s own write does not hide it', async () => {
    await bootstrapRegistry()
    vi.resetModules()
    const signing = await keyResolution()
    const manifestRead = answerNextReadLate(MANIFEST_PATH)
    const policyReads = memory.reads(POLICY_PATH)

    const firstSigning = signing.getCurrentSigningKey()
    await manifestRead.begun
    const rotated = await signing.rotateSubordinateKey()
    const secondSigning = signing.getCurrentSigningKey()
    manifestRead.release()
    const first = await firstSigning
    const second = await secondSigning

    expect(first.keyId).toBe(rotated.current)
    expect(second.keyId).toBe(rotated.current)
    expect(memory.reads(POLICY_PATH)).toBe(policyReads + 1)
  })

  it('SIGNING.REGISTRY-7, SIGNING.POLICY-2: writing the policy is used at the next signing', async () => {
    const bootstrapped = await bootstrapRegistry()
    setCurrentKeyCreatedAt(START - 2 * DAY_MS)
    vi.resetModules()
    const signing = await keyResolution()
    const { updateUserSecurityPolicy } = await securityPolicyService()
    const first = await signing.getCurrentSigningKey()

    const written = await updateUserSecurityPolicy(
      principal(['config:security:manage']),
      { ...testPolicy, subordinateKeyRotationDays: 1 },
      memory.versionOf(POLICY_PATH)
    )
    vi.setSystemTime(START + 1)
    const next = await signing.getCurrentSigningKey()

    expect(first.keyId).toBe(bootstrapped.current)
    expect(written.ok).toBe(true)
    expect(next.keyId).not.toBe(first.keyId)
  })

  it('SIGNING.REGISTRY-7: a failed rotation still signs and warns', async () => {
    const bootstrapped = await bootstrapRegistry()
    ageCurrentKey()
    vi.resetModules()
    failWritesOf(MANIFEST_PATH, 'storage down')

    const key = await (await keyResolution()).getCurrentSigningKey()

    expect(key.keyId).toBe(bootstrapped.current)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(
      `[genoacms:signing] key ${bootstrapped.current} is past its rotation interval but rotating failed; ` +
      'continuing with it. Cause: storage down'
    )
  })

  it('SIGNING.REGISTRY-7: a policy that cannot be read rotates nothing', async () => {
    const bootstrapped = await bootstrapRegistry()
    ageCurrentKey()
    const manifest = memory.text(MANIFEST_PATH)
    vi.resetModules()
    failReadsOf(POLICY_PATH, 'storage unreachable')

    const key = await (await keyResolution()).getCurrentSigningKey()

    expect(key.keyId).toBe(bootstrapped.current)
    expect(memory.text(MANIFEST_PATH)).toBe(manifest)
  })

  it('SIGNING.REGISTRY-7: a missing seed fails, and is read again at the next signing', async () => {
    const bootstrapped = await bootstrapRegistry()
    const seedName = subordinateSeedSecret(bootstrapped.current)
    const seed = memorySecrets.get(seedName) as string
    memorySecrets.delete(seedName)
    const signing = await keyResolution()

    const missing = signing.getCurrentSigningKey()
    await expect(missing).rejects.toThrow(
      `signing/current-key-unavailable: the registry names ${bootstrapped.current} as current but its seed is not in the secret store`
    )
    memorySecrets.set(seedName, seed)
    vi.setSystemTime(START + 1)
    const restored = await signing.getCurrentSigningKey()

    expect(restored.keyId).toBe(bootstrapped.current)
    expect(seedReads(bootstrapped.current)).toBe(2)
  })

  it('SIGNING.REGISTRY-7: revoking this process\'s current key is used at the next signing', async () => {
    const signing = await keyResolution()
    const first = await signing.getCurrentSigningKey()

    const revoked = await signing.revokeSubordinateKey(first.keyId)
    vi.setSystemTime(START + 1)
    const next = await signing.getCurrentSigningKey()

    expect(next.keyId).toBe(revoked.current)
    expect(next.keyId).not.toBe(first.keyId)
    expect((await signing.resolveVerificationKey(first.keyId)).ok).toBe(false)
    expect(memory.reads(POLICY_PATH)).toBe(2)
  })

  it('SIGNING.REGISTRY-7, SIGNING.F-12: a revocation that fails after writing the manifest is used at the next signing', async () => {
    const signing = await keyResolution()
    const first = await signing.getCurrentSigningKey()
    failDeletesOf(keyFilePathOf(first.keyId), 'storage down')

    await expect(signing.revokeSubordinateKey(first.keyId)).rejects.toThrow('storage down')
    vi.setSystemTime(START + 1)
    const next = await signing.getCurrentSigningKey()

    expect(next.keyId).toBe(storedCurrentKeyId())
    expect(next.keyId).not.toBe(first.keyId)
    expect((await signing.resolveVerificationKey(first.keyId)).ok).toBe(false)
  })

  it('SIGNING.REGISTRY-7, SIGNING.F-12: a rotation that fails after writing the manifest is used at the next signing', async () => {
    const signing = await keyResolution()
    const first = await signing.getCurrentSigningKey()
    failSecretWriteOnceOf(REGISTRY_SEQUENCE_SECRET, 'secrets down')

    await expect(signing.rotateSubordinateKey()).rejects.toThrow('secrets down')
    vi.setSystemTime(START + 1)
    const next = await signing.getCurrentSigningKey()

    expect(storedCurrentKeyId()).not.toBe(first.keyId)
    expect(next.keyId).toBe(storedCurrentKeyId())
  })

  it('SIGNING.REGISTRY-7: a key rotated when due is rotated once', async () => {
    const bootstrapped = await bootstrapRegistry()
    ageCurrentKey()
    const sequence = storedSequence()
    vi.resetModules()
    const signing = await keyResolution()

    const first = await signing.getCurrentSigningKey()
    vi.setSystemTime(START + 1)
    const second = await signing.getCurrentSigningKey()

    expect(first.keyId).not.toBe(bootstrapped.current)
    expect(second.keyId).toBe(first.keyId)
    expect(storedSequence()).toBe(sequence + 1)
  })

  it('SIGNING.REGISTRY-7, SIGNING.POLICY-2: a policy written while a refresh is in flight is used by that signing', async () => {
    const bootstrapped = await bootstrapRegistry()
    setCurrentKeyCreatedAt(START - 2 * DAY_MS)
    vi.resetModules()
    const signing = await keyResolution()
    const { updateUserSecurityPolicy } = await securityPolicyService()
    const policyRead = memory.holdNextRead(POLICY_PATH)

    const pending = signing.getCurrentSigningKey()
    await policyRead.begun
    const written = await updateUserSecurityPolicy(
      principal(['config:security:manage']),
      { ...testPolicy, subordinateKeyRotationDays: 1 },
      memory.versionOf(POLICY_PATH)
    )
    policyRead.release()
    const key = await pending

    expect(written.ok).toBe(true)
    expect(key.keyId).not.toBe(bootstrapped.current)
  })

  it('SIGNING.REGISTRY-7: concurrent signings after this process\'s own write read once', async () => {
    await bootstrapRegistry()
    vi.resetModules()
    const signing = await keyResolution()
    const policyReads = memory.reads(POLICY_PATH)
    const firstRead = memory.holdNextRead(POLICY_PATH)

    const a = signing.getCurrentSigningKey()
    await firstRead.begun
    await signing.rotateSubordinateKey()
    const secondRead = memory.holdNextRead(POLICY_PATH)
    const b = signing.getCurrentSigningKey()
    await secondRead.begun
    firstRead.release()
    const c = signing.getCurrentSigningKey()
    secondRead.release()
    const keys = await Promise.all([a, b, c])

    expect(keys[2].keyId).toBe(keys[1].keyId)
    expect(memory.reads(POLICY_PATH)).toBe(policyReads + 2)
  })

  it('SIGNING.REGISTRY-7: a manifest that cannot be used fails the signing, and is read again at the next', async () => {
    const bootstrapped = await bootstrapRegistry()
    const manifest = memory.text(MANIFEST_PATH) as string
    vi.resetModules()
    const signing = await keyResolution()
    memory.set(MANIFEST_PATH, 'not json')

    await expect(signing.getCurrentSigningKey()).rejects.toThrow('registry/unusable: registry-not-json')
    memory.set(MANIFEST_PATH, manifest)
    vi.setSystemTime(START + 1)
    const key = await signing.getCurrentSigningKey()

    expect(key.keyId).toBe(bootstrapped.current)
  })

  it('SIGNING.REGISTRY-3, SIGNING.REGISTRY-7: the manifest this process reads right after its own rotation names the new key', async () => {
    const signing = await keyResolution()
    await signing.getCurrentSigningKey()

    const rotated = await signing.rotateSubordinateKey()

    expect((await signing.getRegistry()).current).toBe(rotated.current)
  })
})
