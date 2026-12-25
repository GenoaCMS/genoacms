import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'

/**
 * Keys derived from the root seed, each for one purpose beside the root's own signing.
 *
 * Deriving rather than storing means there is one fewer secret for an operator to set, to set
 * weakly, or to leak. The seed already exists and is already handled as the most sensitive value in
 * the system; a derived key inherits that handling rather than adding to it.
 *
 * **The label is what makes this sound.** The same seed produces the root signing keypair, so the
 * HKDF `info` string binds each derivation to one purpose: outputs under different labels are
 * unrelated, and a future purpose is a new label rather than a collision. Changing a label changes
 * the key, so labels are versioned and never edited in place.
 */

const SESSION_TOKEN_LABEL = 'genoacms:session-token:v1'
const PASSKEY_DOCUMENT_LABEL = 'genoacms:passkey-document:v1'
const PASSKEY_ADD_LABEL = 'genoacms:passkey-add:v1'
const SESSION_KEY_BYTES = 32

/**
 * The HMAC key that signs session tokens.
 *
 * Symmetric on purpose: session tokens are issued and verified by the same server and by nobody
 * else, so asymmetric signing would buy nothing while costing a token too large for a cookie.
 */
function deriveSessionKey (rootSeed: Uint8Array): Uint8Array {
  return derivedKey(rootSeed, SESSION_TOKEN_LABEL)
}

/** The seed of the key pair that signs the passkey document. */
function derivePasskeyDocumentSeed (rootSeed: Uint8Array): Uint8Array {
  return derivedKey(rootSeed, PASSKEY_DOCUMENT_LABEL) // PASSKEYS.KEY-1
}

/** The HMAC key of the challenges a signed-in person adds a passkey with. */
function derivePasskeyAddKey (rootSeed: Uint8Array): Uint8Array {
  return derivedKey(rootSeed, PASSKEY_ADD_LABEL) // PASSKEYS.KEY-12
}

function derivedKey (rootSeed: Uint8Array, label: string): Uint8Array {
  return hkdf(sha256, rootSeed, undefined, new TextEncoder().encode(label), SESSION_KEY_BYTES)
}

export {
  SESSION_TOKEN_LABEL,
  SESSION_KEY_BYTES,
  deriveSessionKey,
  derivePasskeyDocumentSeed,
  derivePasskeyAddKey
}
