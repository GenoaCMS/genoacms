import { randomBytes } from 'node:crypto'
import { host } from '#lib/script/host.server.js'
import { passkeyKeyOf } from '#lib/script/passkeys/key.server.js'
import { resetPasskeysUnder } from '#lib/script/passkeys/store.server.js'
import { setSecret } from '#lib/script/secrets/providers.server.js'
import { uploadInternalObjectJSON } from '#lib/script/storage/storage.server.js'
import { messageOf } from '#lib/script/utils.js'
import { getAlgorithm, ROOT_ALGORITHM } from './algorithms'
import { deriveKeyId } from './keyId'
import { sign, toBase64, type SigningKey } from './envelope'
import { ROOT_SEED_SECRET, POLICY_SEQUENCE_SECRET } from './secretNames'
import { derivePasskeyDocumentSeed } from './derivedKeys'
import { createSubordinateKey } from './subordinateKey.server'
import { registryPath, MANIFEST_DOCUMENT, publishKeyFile, registeredKeyOf } from './registry.server'
import { toPayload, type KeyManifest } from './registry'
import { readHighWaterMark, recordPublished } from './registrySequence.server'
import { policyPath, defaultPolicy, signedPolicy, unreadableMark } from '#lib/script/securityPolicy/policy.server.js'
import { readMark, recordMark } from './sequenceMark.server'

/**
 * Replacing the root trust anchor.
 *
 * This strands **every deployed consumer** until it is rebuilt with the new public key, so it is a
 * command an operator runs — not something reachable from the CMS. The operation that can break
 * every consumer belongs with whoever can also redeploy them.
 */

const algorithm = getAlgorithm(ROOT_ALGORITHM)

interface RootRotationResult {
  keyId: string
  /** base64, 32 bytes — what every consumer SDK must embed. */
  publicKey: string
  /** The single key the new registry contains. */
  subordinateKeyId: string
  sequence: number
  /** What became of the passkey document (PASSKEYS.KEY-15). */
  passkeys: 'none' | 'reset' | 'failed'
}

// PASSKEYS.KEY-15
async function resetPasskeyDocument (rootSeed: Uint8Array): Promise<RootRotationResult['passkeys']> {
  if (host.passkeys === undefined) return 'none'
  try {
    await resetPasskeysUnder(passkeyKeyOf(derivePasskeyDocumentSeed(rootSeed)))
    return 'reset'
  } catch (error) {
    console.error(`[genoacms:passkeys] the passkeys could not be reset: ${messageOf(error)}`)
    return 'failed'
  }
}

/**
 * Rotates the root, rebuilding the registry around one fresh subordinate key.
 *
 * **Existing subordinate keys are discarded.** A compromised root could have signed a registry
 * naming keys the adversary controls, and once the anchor that vouched for them is untrusted
 * nothing distinguishes those from the legitimate ones. Manifests signed by them consequently stop
 * verifying and are quarantined and replaced — the cost of a root compromise, not a side effect to
 * be smoothed over.
 */
async function rotateRootKey (): Promise<RootRotationResult> {
  const seed = new Uint8Array(randomBytes(algorithm.lengths.seed))
  const keypair = algorithm.generateKeypair(seed)
  const keyId = deriveKeyId(keypair.publicKey)

  // Overwrites rather than claims: the point is to replace an anchor that already exists.
  await setSecret(ROOT_SEED_SECRET, toBase64(seed))

  const signingKey: SigningKey = { alg: ROOT_ALGORITHM, keyId, secretKey: keypair.secretKey }
  const subordinate = await createSubordinateKey()

  // The old registry can no longer be verified, so nothing in it may be believed — including its
  // sequence. The high-water mark is the only trustworthy record of how far it had advanced, and
  // continuing from it preserves rollback detection across the rotation.
  const sequence = await readHighWaterMark() + 1

  const registry: KeyManifest = { sequence, current: subordinate.keyId, keys: [registeredKeyOf(subordinate, Date.now())] }

  // Unconditional: this replaces a document that exists and can no longer be verified, and the
  // procedure is a single operator running a single command.
  // SIGNING.REGISTRY-5
  await publishKeyFile(subordinate)
  await uploadInternalObjectJSON(registryPath, sign(MANIFEST_DOCUMENT, toPayload(registry), signingKey), {})
  await recordPublished(sequence)

  // SIGNING.POLICY-4
  const policySequence = await readMark(POLICY_SEQUENCE_SECRET, unreadableMark) + 1
  await uploadInternalObjectJSON(policyPath, await signedPolicy({ ...defaultPolicy(), sequence: policySequence }, signingKey), {})
  await recordMark(POLICY_SEQUENCE_SECRET, policySequence, unreadableMark)

  const passkeys = await resetPasskeyDocument(seed) // SIGNING.POLICY-4, PASSKEYS.KEY-15

  return {
    keyId,
    publicKey: toBase64(keypair.publicKey),
    subordinateKeyId: subordinate.keyId,
    sequence,
    passkeys
  }
}

export {
  rotateRootKey
}

export type {
  RootRotationResult
}
