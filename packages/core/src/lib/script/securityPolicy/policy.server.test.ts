import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { ROOT_SEED_SECRET, testRoot, testRootSeed, rootSigned } from '#lib/script/testing/keyManifests.js'
import { getAlgorithm, ROOT_ALGORITHM } from '#lib/script/signing/algorithms.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import { sign, toBase64, verify, type DocumentType } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'

vi.setConfig({ testTimeout: 60_000 })

const recorded = vi.hoisted(() => ({
  log: [] as string[],
  failRead: undefined as undefined | Error,
  stanza: {} as Record<string, unknown>
}))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return {
    host: new Proxy(host, {
      get: (target, key) => key === 'security' ? { ...target.security, ...recorded.stanza } : Reflect.get(target, key)
    })
  }
})

vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  type Reference = Parameters<typeof memoryProviders.getObject>[0]
  return {
    ...memoryProviders,
    getObject: async (reference: Reference) => {
      if (recorded.failRead !== undefined) throw recorded.failRead
      return await memoryProviders.getObject(reference)
    },
    uploadObject: async (reference: Reference, data: unknown, options: unknown) => {
      await memoryProviders.uploadObject(reference, data as never, options as never)
      recorded.log.push(`write ${reference.name}`)
    }
  }
})
vi.mock('#lib/script/secrets/providers.server.js', async () => {
  const { memorySecretsProviders } = await import('#lib/script/testing/memorySecrets.js')
  return {
    ...memorySecretsProviders,
    setSecret: async (key: string, value: string) => {
      recorded.log.push(`secret ${key}=${value}`)
      return await memorySecretsProviders.setSecret(key, value)
    }
  }
})

const policyServer = async () => await import('./policy.server')

const POLICY_PATH = '.genoacms/security/policy.json'
const POLICY_V2 = 'genoacms.securityPolicy.v2'
const MARK = 'GENOACMS_SECURITY_POLICY_SEQUENCE'

const CONFIGURED = {
  subordinateKeyRotationDays: 90,
  accessTokenMinutes: 15,
  grantCacheSeconds: 30,
  refreshTokenDays: 14,
  maxFuel: 1_000_000,
  maxDepth: 100,
  maxAllocation: 10_000_000,
  signInFailuresPerPair: 5,
  signInFailuresPerAddress: 50,
  signInWindowMinutes: 15,
  fetchOrigins: [] as string[],
  webhookOrigins: [] as string[]
}

const STRICTEST = {
  accessTokenMinutes: 1,
  refreshTokenDays: 1,
  grantCacheSeconds: 0,
  signInFailuresPerPair: 5,
  signInFailuresPerAddress: 50,
  signInWindowMinutes: 15
}

const rootAlgorithm = getAlgorithm(ROOT_ALGORITHM)
const otherRoot = rootAlgorithm.generateKeypair(new Uint8Array(rootAlgorithm.lengths.seed).fill(9))

const policyText = (payload: Record<string, unknown>, type = POLICY_V2): string =>
  JSON.stringify(rootSigned(type, payload as unknown as JsonValue))

const policyAt = (sequence: number, over: Record<string, unknown> = {}): string =>
  policyText({ ...CONFIGURED, ...over, sequence })

const signedByOtherRoot = (): string =>
  JSON.stringify(sign(POLICY_V2 as DocumentType, { ...CONFIGURED, sequence: 1 } as unknown as JsonValue, {
    alg: ROOT_ALGORITHM, keyId: deriveKeyId(otherRoot.publicKey), secretKey: otherRoot.secretKey
  }))

const writes = (): string[] => recorded.log.filter(event => event.startsWith('write ') || event.startsWith(`secret ${MARK}=`))

const storedPayload = (): Record<string, unknown> => memory.json(POLICY_PATH).payload

const resetInstance = (): void => {
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  recorded.log.length = 0
  recorded.failRead = undefined
  recorded.stanza = {}
}

beforeEach(() => {
  vi.resetModules()
  resetInstance()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('creating the policy', () => {
  it('SIGNING.POLICY-1: an absent policy is created from the configuration with sequence 1', async () => {
    const { readStoredPolicy } = await policyServer()

    const stored = await readStoredPolicy()

    expect(stored).toMatchObject({ state: 'trusted', policy: { ...CONFIGURED, sequence: 1 } })
    expect(memory.json(POLICY_PATH).type).toBe(POLICY_V2)
    expect(verify(memory.json(POLICY_PATH), POLICY_V2 as DocumentType, { alg: ROOT_ALGORITHM, publicKey: testRoot.publicKey }))
      .toEqual({ valid: true, payload: { ...CONFIGURED, webhookOrigins: [], sequence: 1 } })
    expect(memorySecrets.get(MARK)).toBe('1')
  })

  it('SIGNING.POLICY-1, SIGNING.POLICY-3: a deleted policy is damaged, not recreated, once a mark exists', async () => {
    memorySecrets.set(MARK, '3')
    const { readStoredPolicy } = await policyServer()

    expect(await readStoredPolicy())
      .toMatchObject({ state: 'damaged', reason: 'policy-absent: nothing is stored, but the mark is 3' })
    expect(memory.has(POLICY_PATH)).toBe(false)
    expect(writes()).toEqual([])
    expect(memorySecrets.get(MARK)).toBe('3')
  })

  it('SIGNING.POLICY-1, SIGNING.F-8: a failed read propagates and creates nothing', async () => {
    const failure = new Error('storage unreachable')
    recorded.failRead = failure
    const { readStoredPolicy } = await policyServer()

    await expect(readStoredPolicy()).rejects.toBe(failure)
    expect(memory.has(POLICY_PATH)).toBe(false)
    expect(writes()).toEqual([])
  })
})

describe('the webhook origins', () => {
  it('SIGNING.POLICY-1: a stored policy without webhookOrigins takes the stanza\'s', async () => {
    const { webhookOrigins: _origins, ...UNLISTED } = { ...CONFIGURED, webhookOrigins: [] as string[] }
    memory.set(POLICY_PATH, policyText({ ...UNLISTED, sequence: 1 }))
    recorded.stanza = { webhookOrigins: ['https://hooks.test'] }
    const { governingPolicy } = await policyServer()

    const seeded = await governingPolicy()
    recorded.stanza = {}
    const unseeded = await governingPolicy()

    expect(seeded).toMatchObject({ ok: true, policy: { webhookOrigins: ['https://hooks.test'] } })
    expect(unseeded).toMatchObject({ ok: true, policy: { webhookOrigins: [] } })
  })
})

describe('the sequence and its mark', () => {
  it('SIGNING.POLICY-2: each write raises the sequence by one and records the mark after the policy', async () => {
    memory.set(POLICY_PATH, policyAt(4))
    memorySecrets.set(MARK, '4')
    const { readStoredPolicy, writePolicy } = await policyServer()
    const stored = await readStoredPolicy()
    expect(stored.state).toBe('trusted')
    recorded.log.length = 0

    const written = await writePolicy({ ...CONFIGURED, maxDepth: 50 }, stored)

    expect(written).toEqual({ ...CONFIGURED, maxDepth: 50, sequence: 5 })
    expect(storedPayload()).toEqual({ ...CONFIGURED, maxDepth: 50, sequence: 5 })
    expect(writes()).toEqual([`write ${POLICY_PATH}`, `secret ${MARK}=5`])
    expect(memorySecrets.get(MARK)).toBe('5')
  })

  it('SIGNING.POLICY-2: a write after a rollback continues above the mark', async () => {
    memory.set(POLICY_PATH, policyAt(3))
    memorySecrets.set(MARK, '5')
    const { readStoredPolicy, writePolicy } = await policyServer()
    const stored = await readStoredPolicy()

    const written = await writePolicy(CONFIGURED, stored)

    expect(written.sequence).toBe(6)
    expect(storedPayload().sequence).toBe(6)
    expect(memorySecrets.get(MARK)).toBe('6')
  })

  it('SIGNING.POLICY-2, SIGNING.POLICY-3, SIGNING.F-3: a policy below the mark is damaged', async () => {
    const older = policyAt(3, { accessTokenMinutes: 1_440 })
    memory.set(POLICY_PATH, policyAt(4))
    memorySecrets.set(MARK, '4')
    memory.set(POLICY_PATH, older)
    const { readStoredPolicy } = await policyServer()

    expect(await readStoredPolicy())
      .toMatchObject({ state: 'damaged', reason: 'policy-rollback: sequence 3 is below the highest seen (4)' })
    expect(memory.text(POLICY_PATH)).toBe(older)
    expect(memorySecrets.get(MARK)).toBe('4')
  })

  it('SIGNING.POLICY-2, SIGNING.POLICY-3: writePolicy repairs a malformed mark above the verified stored sequence so an older policy cannot replay', async () => {
    memory.set(POLICY_PATH, policyAt(5))
    memorySecrets.set(MARK, 'bad')
    const { readStoredPolicy, writePolicy } = await policyServer()
    const stored = await readStoredPolicy()
    expect(stored).toMatchObject({ state: 'damaged', verifiedSequence: 5 })

    const written = await writePolicy({ ...CONFIGURED, maxDepth: 50 }, stored)

    expect(written).toEqual({ ...CONFIGURED, maxDepth: 50, sequence: 6 })
    expect(storedPayload().sequence).toBe(6)
    expect(memorySecrets.get(MARK)).toBe('6')
    memory.set(POLICY_PATH, policyAt(4))
    expect(await readStoredPolicy())
      .toMatchObject({ state: 'damaged', reason: 'policy-rollback: sequence 4 is below the highest seen (6)' })
  })

  it('SIGNING.POLICY-2, SIGNING.POLICY-3: a damaged policy that did not verify carries no verified sequence, and a malformed mark restarts above 0', async () => {
    memory.set(POLICY_PATH, 'not json {')
    memorySecrets.set(MARK, 'bad')
    const { readStoredPolicy, writePolicy } = await policyServer()
    const stored = await readStoredPolicy()

    const written = await writePolicy(CONFIGURED, stored)

    expect(stored).not.toHaveProperty('verifiedSequence')
    expect(written.sequence).toBe(1)
    expect(memorySecrets.get(MARK)).toBe('1')
  })

  it('SIGNING.POLICY-2: a policy above the mark raises it', async () => {
    memorySecrets.set(MARK, '2')
    memory.set(POLICY_PATH, policyAt(3))
    const { readStoredPolicy } = await policyServer()

    expect(await readStoredPolicy()).toMatchObject({ state: 'trusted', policy: { ...CONFIGURED, sequence: 3 } })
    expect(memorySecrets.get(MARK)).toBe('3')
  })
})

describe('a damaged policy', () => {
  it('SIGNING.POLICY-3, SIGNING.F-4: each kind of damage is reported, and the document is left in place', async () => {
    const kinds: Array<{ text: string, mark?: string, reason: unknown }> = [
      { text: 'not json {', reason: 'not JSON' },
      { text: signedByOtherRoot(), reason: expect.stringMatching(/^signature: /) },
      {
        text: policyText(CONFIGURED, 'genoacms.securityPolicy.v1'),
        reason: 'policy-needs-migration: the stored policy is genoacms.securityPolicy.v1, which this version of core does not read'
      },
      { text: policyAt(1, { maxDepth: 1 }), reason: 'policy.maxDepth must be between 8 and 10000' },
      { text: policyAt(1), mark: 'x', reason: `policy-sequence/unreadable: ${MARK} is 'x'` }
    ]

    for (const kind of kinds) {
      vi.resetModules()
      resetInstance()
      memory.set(POLICY_PATH, kind.text)
      if (kind.mark !== undefined) memorySecrets.set(MARK, kind.mark)
      const { readStoredPolicy } = await policyServer()

      expect(await readStoredPolicy()).toMatchObject({ state: 'damaged', reason: kind.reason })
      expect(memory.text(POLICY_PATH)).toBe(kind.text)
      expect(writes()).toEqual([])
    }
  })

  it('SIGNING.POLICY-3, SIGNING.F-4: a damaged policy gives the strictest access values', async () => {
    memory.set(POLICY_PATH, 'not json {')
    const { accessPolicy } = await policyServer()

    expect(await accessPolicy()).toEqual(STRICTEST)
  })

  it('ACCESS.DECLARATION-3, SIGNING.POLICY-3: unreachable storage gives the strictest access values with a warning, and creates nothing', async () => {
    recorded.failRead = new Error('storage unreachable')
    const { accessPolicy } = await policyServer()

    expect(await accessPolicy()).toEqual(STRICTEST)
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('storage unreachable'))
    expect(memory.has(POLICY_PATH)).toBe(false)
    expect(writes()).toEqual([])
  })

  it('SIGNING.POLICY-3: a policy that cannot be read still governs nothing, and the failure propagates', async () => {
    recorded.failRead = new Error('storage unreachable')
    const { governingPolicy } = await policyServer()

    await expect(governingPolicy()).rejects.toThrow('storage unreachable')
  })

  it('SIGNING.POLICY-3: a damaged policy governs nothing else', async () => {
    memory.set(POLICY_PATH, 'not json {')
    const { governingPolicy } = await policyServer()

    expect(await governingPolicy()).toEqual({ ok: false, reason: 'not JSON' })
  })

  it('SIGNING.POLICY-3: accessPolicy propagates a configuration fault instead of falling back to the strictest access', async () => {
    recorded.failRead = new Error('security-policy/invalid-default: policy.maxDepth must be between 8 and 10000')
    const { accessPolicy } = await policyServer()

    await expect(accessPolicy()).rejects.toThrow('security-policy/invalid-default')
  })
})

describe('the cached access policy', () => {
  const GRANT_CACHE_SECONDS = 30

  it('ACCESS.RESOLUTION-4: is reused for 60,000 ms and read again after, so a shortened window takes effect', async () => {
    memory.set(POLICY_PATH, policyAt(1, { grantCacheSeconds: 300 }))
    const { cachedAccessPolicy } = await policyServer()

    expect((await cachedAccessPolicy(0)).grantCacheSeconds).toBe(300)
    memory.set(POLICY_PATH, policyAt(2, { grantCacheSeconds: GRANT_CACHE_SECONDS }))
    expect((await cachedAccessPolicy(59_999)).grantCacheSeconds).toBe(300)
    expect((await cachedAccessPolicy(60_000)).grantCacheSeconds).toBe(GRANT_CACHE_SECONDS)
  })

  it('ACCESS.RESOLUTION-4: is read again at once after this process invalidates it', async () => {
    memory.set(POLICY_PATH, policyAt(1, { grantCacheSeconds: 300 }))
    const { cachedAccessPolicy, invalidateAccessPolicyCache } = await policyServer()
    await cachedAccessPolicy(0)

    memory.set(POLICY_PATH, policyAt(2, { grantCacheSeconds: GRANT_CACHE_SECONDS }))
    invalidateAccessPolicyCache()

    expect((await cachedAccessPolicy(1)).grantCacheSeconds).toBe(GRANT_CACHE_SECONDS)
  })

  it('ACCESS.RESOLUTION-4, SIGNING.POLICY-3: gives the strictest window while the policy is damaged', async () => {
    memory.set(POLICY_PATH, 'not json {')
    const { cachedAccessPolicy } = await policyServer()

    expect((await cachedAccessPolicy(0)).grantCacheSeconds).toBe(0)
  })
})

describe('the sign-in limits', () => {
  const STANZA = { signInFailuresPerPair: 7, signInFailuresPerAddress: 70, signInWindowMinutes: 30 }
  const DEFAULTS = { signInFailuresPerPair: 5, signInFailuresPerAddress: 50, signInWindowMinutes: 15 }
  const {
    signInFailuresPerPair: _pair, signInFailuresPerAddress: _address, signInWindowMinutes: _window, ...EARLIER
  } = CONFIGURED

  it('CONTRACT.SIGNIN-11, SIGNING.POLICY-1: the stanza seeds them into the policy created at first start', async () => {
    recorded.stanza = STANZA
    const { readStoredPolicy } = await policyServer()

    expect(await readStoredPolicy()).toMatchObject({ state: 'trusted', policy: { ...STANZA, sequence: 1 } })
    expect(storedPayload()).toMatchObject(STANZA)
  })

  it.each([['the stanza', STANZA, STANZA], ['the defaults', {}, DEFAULTS]])(
    'CONTRACT.SIGNIN-11, SIGNING.POLICY-1: a stored policy without them is trusted, takes them from %s, and is not rewritten', async (_source, stanza, limits) => {
      recorded.stanza = stanza
      const text = policyText({ ...EARLIER, sequence: 1 })
      memory.set(POLICY_PATH, text)
      const { readStoredPolicy, accessPolicy, governingPolicy } = await policyServer()

      expect(await readStoredPolicy()).toMatchObject({ state: 'trusted', policy: { ...EARLIER, ...limits, sequence: 1 } })
      expect(await accessPolicy()).toMatchObject(limits)
      expect(await governingPolicy()).toEqual({ ok: true, policy: { ...EARLIER, ...limits, webhookOrigins: [] } })
      expect(memory.text(POLICY_PATH)).toBe(text)
    })

  it('CONTRACT.SIGNIN-11: what a stored policy holds wins over the stanza', async () => {
    recorded.stanza = STANZA
    memory.set(POLICY_PATH, policyAt(1, { signInFailuresPerPair: 9 }))
    const { accessPolicy } = await policyServer()

    expect(await accessPolicy()).toMatchObject({ ...DEFAULTS, signInFailuresPerPair: 9 })
  })

  it('CONTRACT.SIGNIN-11, SIGNING.POLICY-1: a stored policy omitting only one sign-in limit completes that field from the stanza', async () => {
    recorded.stanza = STANZA
    const partial = { ...EARLIER, signInFailuresPerPair: 3, signInFailuresPerAddress: 20, sequence: 1 }
    memory.set(POLICY_PATH, policyText(partial))
    const { readStoredPolicy } = await policyServer()

    expect(await readStoredPolicy()).toMatchObject({
      state: 'trusted',
      policy: { signInFailuresPerPair: 3, signInFailuresPerAddress: 20, signInWindowMinutes: STANZA.signInWindowMinutes }
    })
  })

  it('CONTRACT.SIGNIN-11, SIGNING.POLICY-3: a stored value out of range damages the policy, and the defaults apply, not the stanza', async () => {
    recorded.stanza = STANZA
    memory.set(POLICY_PATH, policyAt(1, { signInFailuresPerPair: 101 }))
    const { readStoredPolicy, accessPolicy } = await policyServer()

    expect(await readStoredPolicy())
      .toMatchObject({ state: 'damaged', reason: 'policy.signInFailuresPerPair must be between 1 and 100' })
    expect(await accessPolicy()).toEqual(STRICTEST)
  })

  it('CONTRACT.SIGNIN-11: a stanza value out of range is refused', async () => {
    recorded.stanza = { signInFailuresPerPair: 0 }
    const { readStoredPolicy } = await policyServer()

    await expect(readStoredPolicy()).rejects.toThrow('security-policy/invalid-default: policy.signInFailuresPerPair must be between 1 and 100')
    expect(memory.has(POLICY_PATH)).toBe(false)
  })

  it('CONTRACT.SIGNIN-11: a stored policy that holds them does not read a stanza that became invalid', async () => {
    recorded.stanza = { maxDepth: 1 }
    memory.set(POLICY_PATH, policyAt(1))
    const { readStoredPolicy } = await policyServer()

    expect(await readStoredPolicy()).toMatchObject({ state: 'trusted' })
  })
})
