import type { Cookies } from '@sveltejs/kit'
import type { Challenge, FormStep, Identity, Option, Step, Submission } from '@genoacms/contracts/authentication'
import { resolvePrincipal } from '../authorization/resolution.server'
import type { Resolution } from '../authorization/resolution'
import { formatHumanPrincipal } from '../authorization/principals'
import { recordActivity } from '#lib/script/activity/record.server.js'
import type { Actor } from '#lib/script/activity/entry.js'
import { openSession } from './auth.server'
import { providerKeys } from './configuredProviders.server'
import { clearCookie, readCookie, writeCookie } from './cookie.server'
import { checkLimits, recordFailure, clearFailures, type Attempt } from './limits.server'
import { firstScreenOf, respond, type Answer, type SignInFailure } from './providers.server'
import { keepPending, readPending, dropPending } from './pendingSignIn.server'
import { PENDING_MINUTES, isPendingToken, pendingHash, namedMembersOf, type PendingSignIn } from './pendingSignIn'
import { submissionOf, identifierIn, asksForPassword, keptValues } from './submission'
import { logProviderFailure } from './authLog'
import { messageOf } from '#lib/script/utils.js'

// CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-16

type SignInOutcome =
  | { outcome: 'signed-in' }
  /** A new step, or the one that is pending now. */
  | { outcome: 'next-step' }
  | { outcome: 'failed', failure: SignInFailure, kept: Record<string, string> }

interface PostedForm { provider: string | null, option: string | null, data: FormData }

interface OfferedSubmission {
  attempt: Attempt
  step: Step
  submission: Submission
  expiresAt: number
  pending?: string
}

interface FirstScreenChoice { provider: string, option: Option<FormStep> }

const MINUTE_MS = 60_000
// CONTRACT.SIGNIN-16
const FAILURES_KEEPING_THE_STEP: ReadonlySet<SignInFailure> = new Set(['too-many-attempts', 'sign-in-unavailable'])

const unsubmitted = (failure: SignInFailure): SignInOutcome => ({ outcome: 'failed', failure, kept: {} })

async function endPending (token: string, cookies: Cookies): Promise<void> {
  clearCookie(cookies)
  await dropPending(token)
}

// CONTRACT.SIGNIN-16
async function endSignInUnderWay (cookies: Cookies): Promise<void> {
  const held = readCookie(cookies)
  clearCookie(cookies)
  if (isPendingToken(held)) await dropPending(held)
}

// CONTRACT.SIGNIN-8
async function limitFailure (attempt: Attempt): Promise<SignInFailure | undefined> {
  try {
    const verdict = await checkLimits(attempt)
    return verdict === 'allowed' ? undefined : verdict
  } catch (error) {
    console.error(`[genoacms:auth] could not read the sign-in failures: ${messageOf(error)}`)
    return 'sign-in-unavailable'
  }
}

// CONTRACT.SIGNIN-16
const endsSignIn = (failure: SignInFailure, retry: boolean): boolean =>
  !retry && !FAILURES_KEEPING_THE_STEP.has(failure)

async function failStep (offered: OfferedSubmission, failure: SignInFailure, retry: boolean, cookies: Cookies): Promise<SignInOutcome> {
  if (failure === 'invalid-credentials') await recordFailure(offered.attempt) // CONTRACT.SIGNIN-9
  if (offered.pending !== undefined && endsSignIn(failure, retry)) await endPending(offered.pending, cookies)
  return { outcome: 'failed', failure, kept: keptValues(offered.step, offered.submission.values) }
}

// ACTIVITY.RECORD-3, CONTRACT.SIGNIN-9
async function completeSignIn (identity: Identity, principal: string, { attempt, pending }: OfferedSubmission): Promise<void> {
  if (pending !== undefined) await dropPending(pending)
  await clearFailures(attempt)
  const actor: Actor = { kind: 'person', subject: principal, email: identity.email, address: attempt.address }
  await recordActivity(actor, 'session.sign-in', { provider: attempt.provider }, 'succeeded')
}

// CONTRACT.SIGNIN-5, ACCESS.DECLARATION-3
function admissionFailure ({ known, context }: Resolution): SignInFailure | undefined {
  if (known) return undefined
  return context.fromDeclarationsOnly ? 'sign-in-unavailable' : 'invalid-credentials'
}

// CONTRACT.SIGNIN-5
function incompleteSignIn (error: unknown): SignInFailure {
  console.error(`[genoacms:auth] the sign-in could not be completed: ${messageOf(error)}`)
  return 'sign-in-unavailable'
}

async function principalFailure (principal: string): Promise<SignInFailure | undefined> {
  try {
    return admissionFailure(await resolvePrincipal(principal))
  } catch (error) {
    return incompleteSignIn(error)
  }
}

async function failureToOpenSession (identity: Identity, provider: string, cookies: Cookies): Promise<SignInFailure | undefined> {
  try {
    await openSession(cookies, identity, provider)
    return undefined
  } catch (error) {
    return incompleteSignIn(error)
  }
}

/**
 * Valid credentials are not admission: the provider-scoped principal must also be known to the
 * authorization data. A known user holding no roles may sign in and will simply be denied every
 * operation.
 */
async function admit (identity: Identity, offered: OfferedSubmission, cookies: Cookies): Promise<SignInOutcome> {
  const principal = formatHumanPrincipal(offered.attempt.provider, identity.subject)
  const failure = await principalFailure(principal) ?? await failureToOpenSession(identity, offered.attempt.provider, cookies)
  if (failure !== undefined) return await failStep(offered, failure, false, cookies)
  await completeSignIn(identity, principal, offered)
  return { outcome: 'signed-in' }
}

// CONTRACT.SIGNIN-16
function nextPending (challenge: Challenge, { attempt, step, expiresAt }: OfferedSubmission): PendingSignIn {
  return {
    provider: attempt.provider,
    identifier: attempt.identifier,
    passwordAccepted: attempt.passwordAccepted || asksForPassword(step),
    challenge: namedMembersOf(challenge),
    expiresAt
  }
}

async function keptStep (challenge: Challenge, offered: OfferedSubmission): Promise<string | undefined> {
  try {
    return await keepPending(nextPending(challenge, offered))
  } catch (error) {
    logProviderFailure(offered.attempt.provider, error)
    return undefined
  }
}

async function offerNextStep (challenge: Challenge, offered: OfferedSubmission, cookies: Cookies): Promise<SignInOutcome> {
  const token = await keptStep(challenge, offered)
  if (token === undefined) return await failStep(offered, 'sign-in-unavailable', false, cookies)
  writeCookie(cookies, token, offered.expiresAt)
  if (offered.pending !== undefined) await dropPending(offered.pending)
  return { outcome: 'next-step' }
}

async function actOn (answer: Answer, offered: OfferedSubmission, cookies: Cookies): Promise<SignInOutcome> {
  if (answer.kind === 'identity') return await admit(answer.identity, offered, cookies)
  if (answer.kind === 'challenge') return await offerNextStep(answer.challenge, offered, cookies)
  return await failStep(offered, answer.failure, answer.retry, cookies)
}

async function submitOffered (offered: OfferedSubmission, cookies: Cookies): Promise<SignInOutcome> {
  const limit = await limitFailure(offered.attempt)
  if (limit !== undefined) return await failStep(offered, limit, false, cookies)
  const answer = await respond(offered.attempt.provider, offered.submission)
  return await actOn(answer, offered, cookies)
}

// CONTRACT.SIGNIN-5
async function firstScreenChoice ({ provider, option }: PostedForm): Promise<FirstScreenChoice | SignInFailure> {
  if (provider === null || !providerKeys().includes(provider)) return 'sign-in-expired'
  try {
    const chosen = (await firstScreenOf(provider))?.find(({ id }) => id === option)
    return chosen === undefined ? 'sign-in-expired' : { provider, option: chosen }
  } catch (error) {
    logProviderFailure(provider, error)
    return 'sign-in-unavailable'
  }
}

async function submitFirstScreen (form: PostedForm, cookies: Cookies, address: string): Promise<SignInOutcome> {
  await endSignInUnderWay(cookies) // CONTRACT.SIGNIN-16
  const expiresAt = Date.now() + PENDING_MINUTES * MINUTE_MS
  const choice = await firstScreenChoice(form)
  if (typeof choice === 'string') return unsubmitted(choice)
  const { provider, option: { step } } = choice
  const submission = submissionOf(choice.option, form.data)
  if (submission === undefined) return unsubmitted('sign-in-expired')
  const identifier = identifierIn(step, submission.values)
  const attempt = { provider, identifier, address, passwordAccepted: false }
  return await submitOffered({ attempt, step, submission, expiresAt }, cookies)
}

async function pendingOf (token: string): Promise<PendingSignIn | SignInFailure> {
  try {
    return await readPending(token) ?? 'sign-in-expired'
  } catch (error) {
    console.error(`[genoacms:auth] could not read the pending sign-in: ${messageOf(error)}`)
    return 'sign-in-unavailable'
  }
}

async function refuseLaterStep (failure: SignInFailure, token: string, cookies: Cookies): Promise<SignInOutcome> {
  if (failure === 'sign-in-expired') await endPending(token, cookies)
  return unsubmitted(failure)
}

// CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-8
function offeredLaterStep (form: PostedForm, pending: PendingSignIn, token: string, address: string): OfferedSubmission | undefined {
  const option = pending.challenge.options.find(({ id }) => id === form.option)
  if (option === undefined) return undefined
  const submission = submissionOf(option, form.data, pending.challenge.state)
  if (submission === undefined) return undefined
  const { provider, passwordAccepted, expiresAt } = pending
  const identifier = pending.identifier ?? identifierIn(option.step, submission.values)
  const attempt = { provider, identifier, address, passwordAccepted }
  return { attempt, step: option.step, submission, expiresAt, pending: token }
}

async function submitLaterStep (form: PostedForm, cookies: Cookies, address: string): Promise<SignInOutcome> {
  const token = readCookie(cookies)
  if (!isPendingToken(token)) return unsubmitted('sign-in-expired')
  const pending = await pendingOf(token)
  if (typeof pending === 'string') return await refuseLaterStep(pending, token, cookies)
  if (form.data.get('pending') !== pendingHash(token)) return { outcome: 'next-step' } // CONTRACT.SIGNIN-16
  const offered = offeredLaterStep(form, pending, token, address)
  if (offered === undefined) return await refuseLaterStep('sign-in-expired', token, cookies)
  return await submitOffered(offered, cookies)
}

/** A form with the member `pending` belongs to a later step, any other one to the first screen. */
async function submitSignIn (form: PostedForm, cookies: Cookies, address: string): Promise<SignInOutcome> {
  return form.data.has('pending')
    ? await submitLaterStep(form, cookies, address)
    : await submitFirstScreen(form, cookies, address)
}

/** Ends the sign-in under way, so that the first screen is shown again (CONTRACT.SIGNIN-16). */
async function startAgain (cookies: Cookies): Promise<void> {
  await endSignInUnderWay(cookies)
}

export { submitSignIn, startAgain }
