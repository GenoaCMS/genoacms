import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { messageOf } from '#lib/script/utils.js'
import { answer } from './answer.server'

// PASSKEYS.KEY-3

const REFUSALS = [
  'passkeys/sign-in-again',
  'passkeys/last-passkey',
  'passkeys/not-found',
  'passkeys/busy',
  'passkeys/declared',
  'passkeys/damaged',
  'passkeys/not-configured',
  'passkeys/unknown-person',
  'administration/locked-by-configuration'
]

const isRefusal = (reason: string): boolean =>
  REFUSALS.some(refusal => reason === refusal || reason.startsWith(`${refusal}: `))

const isHandedOn = (cause: unknown): boolean =>
  cause instanceof PermissionDeniedError || isRefusal(messageOf(cause))

function unavailable (cause: unknown): Error {
  console.error(`[genoacms:passkeys] the action failed: ${messageOf(cause)}`)
  return new Error('passkeys/unavailable')
}

async function refusingAsPasskeys<T> (run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (cause) {
    throw isHandedOn(cause) ? cause : unavailable(cause)
  }
}

/** PASSKEYS.KEY-3. As `answer`, for an action on passkeys: what is no refusal becomes `passkeys/unavailable`. */
const passkeyAnswer = async <T, S> (run: () => Promise<T>, success: (value: T) => S) =>
  await answer(async () => await refusingAsPasskeys(run), success)

export { passkeyAnswer }
