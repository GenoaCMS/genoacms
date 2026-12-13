import { getAlgorithm, SUBORDINATE_ALGORITHM } from '#lib/script/signing/algorithms.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import type { SigningKey } from '#lib/script/signing/envelope.js'
import type { KeyResolution } from '#lib/script/signing/keyResolver.js'

const algorithm = getAlgorithm(SUBORDINATE_ALGORITHM)
const keypair = algorithm.generateKeypair(new Uint8Array(algorithm.lengths.seed).fill(7))
const keyId = deriveKeyId(keypair.publicKey)

const signingKey: SigningKey = { alg: SUBORDINATE_ALGORITHM, keyId, secretKey: keypair.secretKey }

/** The key resolution module with one real ML-DSA-65 subordinate key and no registry in storage. */
const testKeyResolution = {
  getCurrentSigningKey: async (): Promise<SigningKey> => signingKey,
  resolveVerificationKey: async (candidate: string): Promise<KeyResolution> =>
    candidate === keyId
      ? { ok: true, key: { alg: SUBORDINATE_ALGORITHM, publicKey: keypair.publicKey } }
      : { ok: false, reason: `key-unresolvable: ${candidate} is unknown or revoked` },
  getRegistry: async () => { throw new Error('the test key resolution has no registry') },
  rotateSubordinateKey: async () => { throw new Error('the test key resolution does not rotate') },
  revokeSubordinateKey: async () => { throw new Error('the test key resolution does not revoke') },
  markSigningStateStale: () => {}
}

/** The security policy every unit test of this directory reads. */
const testSecurityPolicy = {
  subordinateKeyRotationDays: 90,
  accessTokenMinutes: 15,
  grantCacheSeconds: 0,
  refreshTokenDays: 14,
  maxFuel: 1_000_000,
  maxDepth: 100,
  maxAllocation: 10_000_000,
  signInFailuresPerPair: 5,
  signInFailuresPerAddress: 50,
  signInWindowMinutes: 15,
  fetchOrigins: [],
  webhookOrigins: [] as string[]
}

/** The policy readers of `policy.server`, answering a trusted `testSecurityPolicy`. */
const testAccessPolicy = async () => {
  const {
    accessTokenMinutes, refreshTokenDays, grantCacheSeconds,
    signInFailuresPerPair, signInFailuresPerAddress, signInWindowMinutes
  } = testSecurityPolicy
  return {
    accessTokenMinutes,
    refreshTokenDays,
    grantCacheSeconds,
    signInFailuresPerPair,
    signInFailuresPerAddress,
    signInWindowMinutes
  }
}

const testPolicyReaders = {
  accessPolicy: testAccessPolicy,
  cachedAccessPolicy: testAccessPolicy,
  invalidateAccessPolicyCache: () => undefined,
  governingPolicy: async () => ({ ok: true as const, policy: testSecurityPolicy })
}

export { testKeyResolution, testSecurityPolicy, testPolicyReaders, signingKey }
