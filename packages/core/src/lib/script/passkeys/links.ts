import { createHash } from 'node:crypto'
import type { PasskeyDocument } from './document'

// PASSKEYS.KEY-7, PASSKEYS.KEY-8

const LINK_LIFETIME_MS = 86_400_000
const TOKEN = /^[A-Za-z0-9_-]{43}$/
const CHALLENGE_PREFIX = 'genoacms.passkeySetup.v1:'

/** 43 characters of base64url: what 32 bytes give. */
const isToken = (value: unknown): value is string => typeof value === 'string' && TOKEN.test(value)

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8')

const tokenHashOf = (token: string): string => sha256(token).digest('hex')

/** PASSKEYS.KEY-8: base64url of the SHA-256 of `genoacms.passkeySetup.v1:<token>`. */
const setupChallengeOf = (token: string): string => sha256(`${CHALLENGE_PREFIX}${token}`).digest('base64url')

/** The subject whose link it is and has not expired at `now`. */
function holderOfLink (document: PasskeyDocument, tokenHash: string, now: number): string | undefined {
  const holder = Object.entries(document.people)
    .find(([, { link }]) => link !== undefined && link.tokenHash === tokenHash && link.expiresAt > now)
  return holder?.[0]
}

export { LINK_LIFETIME_MS, isToken, tokenHashOf, setupChallengeOf, holderOfLink }
