import { createHmac } from 'node:crypto'
import { getAlgorithm, SUBORDINATE_ALGORITHM } from '#lib/script/signing/algorithms.js'
import type { SigningKey } from '#lib/script/signing/envelope.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import { getPasskeyAddKey, getPasskeyDocumentSeed } from '#lib/script/signing/rootKey.server.js'

// PASSKEYS.KEY-1, PASSKEYS.KEY-12

type PasskeyKey = SigningKey & { publicKey: Uint8Array }

let cached: PasskeyKey | undefined

/** The key pair of a seed derived for the passkey document. */
function passkeyKeyOf (documentSeed: Uint8Array): PasskeyKey {
  const { publicKey, secretKey } = getAlgorithm(SUBORDINATE_ALGORITHM).generateKeypair(documentSeed)
  return { alg: SUBORDINATE_ALGORITHM, keyId: deriveKeyId(publicKey), publicKey, secretKey }
}

/** PASSKEYS.KEY-1. Computed at the first use and kept for the life of the process. */
async function getPasskeyKey (): Promise<PasskeyKey> {
  cached ??= passkeyKeyOf(await getPasskeyDocumentSeed())
  return cached
}

/** PASSKEYS.KEY-12 */
async function addChallengeOf (sessionId: string): Promise<string> {
  return createHmac('sha256', await getPasskeyAddKey()).update(sessionId, 'utf8').digest('base64url')
}

export { passkeyKeyOf, getPasskeyKey, addChallengeOf }
