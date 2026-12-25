import type { ActionResult } from '$app/forms'
import type { SetupRefusal } from '#lib/script/passkeys/setup.server.js'
import type { CreatedAnswer } from '#lib/script/auth/webauthn.js'

type SetupProblem = SetupRefusal | Exclude<CreatedAnswer['outcome'], 'answered'>

// PASSKEYS.KEY-8, PASSKEYS.KEY-9
const SETUP_MESSAGES: Record<SetupProblem, string> = {
  'invalid-link': 'This link is no longer valid. Ask for a new one',
  unavailable: 'Passkeys are unavailable right now. Try again later',
  unsupported: 'This browser cannot set up a passkey. Use another browser',
  'already-there': 'This device already has a passkey for this account. Sign in with it',
  'not-created': 'No passkey was created. Press the button to try again',
  'invalid-name': 'Give the device a name of 1 to 64 characters',
  'not-accepted': 'This passkey was not accepted. Press the button to try again'
}

// PASSKEYS.KEY-8
const NEEDS_JAVASCRIPT = 'Setting up a passkey needs JavaScript'

/** The reason core gave for a form that did not succeed. */
const reasonOf = (result: ActionResult): unknown =>
  (result.type === 'failure' ? result.data?.reason : undefined) ?? 'unavailable'

export { SETUP_MESSAGES, NEEDS_JAVASCRIPT, reasonOf }
export type { SetupProblem }
