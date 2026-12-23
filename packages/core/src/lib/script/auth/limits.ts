import { createHash } from 'node:crypto'
import { normalizeEmail } from './email'

/**
 * The arithmetic of the sign-in limits (contracts/authentication.md AUTHN-8, AUTHN-10), free of
 * storage and of the clock.
 */

/** A counter object's content: milliseconds since the epoch, oldest first (AUTHN-10). */
interface Failures {
  failures: number[]
}

const SIGN_IN_DIRECTORY = '.genoacms/security/sign-in'
const MINUTE_MS = 60_000

const sha256Hex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')

// AUTHN-10
const pairKey = (email: string, address: string): string => `pair-${sha256Hex(`${normalizeEmail(email)}\n${address}`)}`

// AUTHN-10
const accountKey = (provider: string, identifier: string): string => `account-${sha256Hex(`${provider}\n${normalizeEmail(identifier)}`)}`

// AUTHN-10
const addressKey = (address: string): string => `address-${sha256Hex(address)}`

const counterPath = (key: string): string => `${SIGN_IN_DIRECTORY}/${key}.json`

const isFailures = (raw: unknown): raw is Failures => {
  if (typeof raw !== 'object' || raw === null) return false
  const { failures } = raw as Partial<Failures>
  return Array.isArray(failures) && failures.every(entry => Number.isFinite(entry))
}

// AUTHN-8, CD7
const parseFailures = (raw: unknown): Failures => ({ failures: isFailures(raw) ? [...raw.failures] : [] })

/** The failures within the half-open window `(now − windowMinutes, now]` (AUTHN-8). */
const recent = ({ failures }: Failures, now: number, windowMinutes: number): number[] => {
  const cutoff = now - windowMinutes * MINUTE_MS
  return failures.filter(time => time > cutoff && time <= now)
}

// AUTHN-10
const withFailure = (f: Failures, now: number, windowMinutes: number, limit: number): Failures =>
  ({ failures: [...recent(f, now, windowMinutes), now].slice(-limit) })

// AUTHN-8
const isExceeded = (f: Failures, now: number, windowMinutes: number, limit: number): boolean =>
  recent(f, now, windowMinutes).length >= limit

export { SIGN_IN_DIRECTORY, sha256Hex, normalizeEmail, pairKey, accountKey, addressKey, counterPath, parseFailures, recent, withFailure, isExceeded }
export type { Failures }
