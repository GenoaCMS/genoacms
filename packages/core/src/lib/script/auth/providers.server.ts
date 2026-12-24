import { isChallenge, isRejection } from '@genoacms/contracts/authentication'
import type { Adapter, Challenge, FormStep, Identity, Option, Rejection, RejectionReason, Submission } from '@genoacms/contracts/authentication'
import { isAgentSubject } from '#lib/script/agents/ceiling.js'
import { messageOf } from '#lib/script/utils.js'
import { PASSKEY_PROVIDER, providerKeys, providerOf } from './configuredProviders.server'
import { logProviderFailure, logRejection } from './authLog'

type SignInFailure = 'invalid-credentials' | 'too-many-attempts' | 'sign-in-unavailable' | 'unsupported-step' | 'sign-in-expired'

/** What one provider's answer means for the sign-in (AUTHN-5). */
type Answer =
  | { kind: 'identity', identity: Identity }
  | { kind: 'challenge', challenge: Challenge }
  | { kind: 'failed', failure: SignInFailure, retry: boolean }

const THROTTLED = 'authentication/throttled'
const INVALID_ANSWER = 'authentication/invalid-answer'

// AUTHN-5
const FAILURE_OF: Record<RejectionReason, SignInFailure> = {
  credentials: 'invalid-credentials',
  disabled: 'invalid-credentials',
  'unsupported-step': 'unsupported-step',
  expired: 'sign-in-expired'
}

const failed = (failure: SignInFailure, retry = false): Answer => ({ kind: 'failed', failure, retry })

function isIdentity (answer: unknown): answer is Identity {
  if (typeof answer !== 'object' || answer === null) return false
  const { subject, email } = answer as Record<string, unknown>
  return typeof subject === 'string' && subject.length > 0 && typeof email === 'string'
}

// AUTHN-5
const isExactlyOne = (answer: unknown): boolean =>
  [isIdentity, isChallenge, isRejection].filter(is => is(answer)).length === 1

// AGT-4
function identityAnswer (provider: string, identity: Identity): Answer {
  if (!isAgentSubject(identity.subject)) return { kind: 'identity', identity }
  console.error(`[genoacms:auth] provider ${provider} returned a subject with the reserved agent: prefix; the sign-in is refused`)
  return failed('invalid-credentials')
}

function rejectionAnswer (provider: string, { rejected, retry }: Rejection): Answer {
  logRejection(provider, rejected)
  return failed(FAILURE_OF[rejected], retry === true)
}

function answerOf (provider: string, result: unknown): Answer {
  if (!isExactlyOne(result)) throw new Error(INVALID_ANSWER)
  if (isIdentity(result)) return identityAnswer(provider, result)
  if (isChallenge(result)) return { kind: 'challenge', challenge: result }
  return rejectionAnswer(provider, result as Rejection)
}

function thrownAnswer (provider: string, error: unknown): Answer {
  logProviderFailure(provider, error)
  return failed(messageOf(error).startsWith(THROTTLED) ? 'too-many-attempts' : 'sign-in-unavailable')
}

// AUTHN-18
const offersFormsOnly = (signIn: readonly Option[]): boolean => signIn.every(({ step }) => step.kind === 'form')

const isFirstScreen = (signIn: readonly Option[]): boolean =>
  isChallenge({ options: signIn, state: '' }) && offersFormsOnly(signIn)

/** Rejects when the provider cannot be constructed. `undefined` when `signIn` breaks AUTHN-2 or AUTHN-18. */
async function firstScreenOf (provider: string): Promise<readonly Option<FormStep>[] | undefined> {
  const { signIn } = await providerOf(provider)
  return isFirstScreen(signIn) ? signIn : undefined
}

/**
 * Asks the one provider the user chose, once (AUTHN-5). Never rejects, and logs a rejection and a
 * failure.
 *
 * Authorization is not consulted here: the sign-in does that, so a known identity is still a failure
 * when the authorization data does not know its subject.
 */
async function respond (provider: string, submission: Submission): Promise<Answer> {
  try {
    const adapter: Adapter = await providerOf(provider)
    return answerOf(provider, await adapter.respond(submission))
  } catch (error) {
    return thrownAnswer(provider, error)
  }
}

// PKY-6
async function askedIdentity (key: string, subject: string, beganAt: number): Promise<unknown> {
  if (key !== PASSKEY_PROVIDER) return await (await providerOf(key)).getIdentity(subject)
  const { renewedIdentity } = await import('#lib/script/passkeys/provider.server.js')
  return await renewedIdentity(subject, beganAt)
}

async function lookUp (key: string, subject: string, beganAt: number): Promise<Identity | null> {
  try {
    const answer = await askedIdentity(key, subject, beganAt)
    if (isIdentity(answer) && isAgentSubject(answer.subject)) return null // AGT-4
    if (answer === null || isIdentity(answer)) return answer
    throw new Error(INVALID_ANSWER) // AUTHN-7
  } catch (error) {
    throw new Error(`session/revalidation-failed: ${key}: ${messageOf(error)}`)
  }
}

async function lookUpInOrder (subject: string, beganAt: number): Promise<Identity | null> {
  let firstFailure: unknown
  for (const key of providerKeys()) {
    try {
      const identity = await lookUp(key, subject, beganAt)
      if (identity !== null) return identity
    } catch (error) {
      firstFailure ??= error
    }
  }
  if (firstFailure !== undefined) throw firstFailure
  return null
}

/** Whether a session's subject may continue, and under which email (AUTHN-7). */
async function revalidate (subject: string, provider: string | undefined, beganAt = 0): Promise<Identity | null> {
  if (provider === undefined) return await lookUpInOrder(subject, beganAt)
  if (!providerKeys().includes(provider)) return null
  return await lookUp(provider, subject, beganAt)
}

export {
  firstScreenOf,
  respond,
  revalidate
}

export type {
  SignInFailure,
  Answer
}
