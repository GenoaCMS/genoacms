import { isChallenge } from '@genoacms/contracts/authentication'
import type { Challenge, Field, FormStep, Option, Step, WebAuthnStep } from '@genoacms/contracts/authentication'
import { SIGN_IN_DIRECTORY, sha256Hex } from './limits'

// CONTRACT.SIGNIN-16

const PENDING_MINUTES = 10
// CONTRACT.SIGNIN-16
const TOKEN = /^[A-Za-z0-9_-]{43}$/

interface PendingSignIn {
  /** The provider's key. */
  provider: string
  /** CONTRACT.SIGNIN-8. `null` when no step so far named the user. */
  identifier: string | null
  /** Whether the account counter applies (CONTRACT.SIGNIN-8). */
  passwordAccepted: boolean
  challenge: Challenge
  /** Milliseconds since the epoch. */
  expiresAt: number
}

const isPendingToken = (value: string | undefined): value is string => value !== undefined && TOKEN.test(value)

const pendingHash = (token: string): string => sha256Hex(token)

const pendingPath = (hash: string): string => `${SIGN_IN_DIRECTORY}/pending-${hash}.json`

function isPayload (candidate: unknown): candidate is PendingSignIn {
  if (typeof candidate !== 'object' || candidate === null) return false
  const { provider, identifier, passwordAccepted, challenge, expiresAt } = candidate as Record<string, unknown>
  return typeof provider === 'string' &&
    (identifier === null || typeof identifier === 'string') &&
    typeof passwordAccepted === 'boolean' &&
    isChallenge(challenge) &&
    Number.isFinite(expiresAt)
}

/** `undefined` when it breaks CONTRACT.SIGNIN-16 or expired at `now`. */
function parsePending (payload: unknown, now: number): PendingSignIn | undefined {
  return isPayload(payload) && payload.expiresAt > now ? payload : undefined
}

const namedField = ({ name, label, type }: Field): Field => ({ name, label, type })

const namedFormStep = ({ kind, fields }: FormStep): FormStep => ({ kind, fields: fields.map(namedField) })

// CONTRACT.SIGNIN-18
const namedWebAuthnStep = ({ kind, request }: WebAuthnStep): WebAuthnStep => ({ kind, request })

const namedStep = (step: Step): Step => step.kind === 'form' ? namedFormStep(step) : namedWebAuthnStep(step)

const namedOption = ({ id, label, step }: Option): Option => ({ id, label, step: namedStep(step) })

/** The challenge with the members CONTRACT.SIGNIN-2 names, and no others. */
function namedMembersOf ({ options, state }: Challenge): Challenge {
  return { options: options.map(namedOption), state }
}

export { PENDING_MINUTES, isPendingToken, pendingHash, pendingPath, parsePending, namedOption, namedMembersOf }
export type { PendingSignIn }
