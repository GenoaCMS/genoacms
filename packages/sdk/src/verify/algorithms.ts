import { slh_dsa_sha2_128s as slhDsaSha2128s } from '@noble/post-quantum/slh-dsa.js'
import { ml_dsa65 as mlDsa65 } from '@noble/post-quantum/ml-dsa.js'

// SIGNING.ENVELOPE-1, SIGNING.ENVELOPE-3, SIGNING.ENVELOPE-6, SDK.D-22

interface VerificationAlgorithm {
  readonly name: string
  readonly verify: (signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array) => boolean
}

// SIGNING.ENVELOPE-5
const guarded = (
  name: string,
  scheme: { verify: (sig: Uint8Array, msg: Uint8Array, key: Uint8Array) => boolean }
): VerificationAlgorithm => ({
  name,
  verify: (signature, message, publicKey) => {
    try {
      return scheme.verify(signature, message, publicKey)
    } catch {
      return false
    }
  }
})

const ALGORITHMS: Record<string, VerificationAlgorithm> = {
  'SLH-DSA-SHA2-128s': guarded('SLH-DSA-SHA2-128s', slhDsaSha2128s),
  'ML-DSA-65': guarded('ML-DSA-65', mlDsa65)
}

/** The algorithm the root anchor uses. Fixed, because the anchor cannot rotate cheaply. */
const ROOT_ALGORITHM = 'SLH-DSA-SHA2-128s'

const isAlgorithmName = (value: unknown): value is string =>
  typeof value === 'string' && Object.hasOwn(ALGORITHMS, value)

/** The named algorithm, or `undefined` — which the caller must treat as unverifiable. */
const getAlgorithm = (name: string): VerificationAlgorithm | undefined => ALGORITHMS[name]

export { ALGORITHMS, ROOT_ALGORITHM, isAlgorithmName, getAlgorithm }
export type { VerificationAlgorithm }
