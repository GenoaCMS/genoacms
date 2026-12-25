import type { SignInFailure } from '#lib/script/auth/providers.server.js'
import type { PasskeyAnswer } from '#lib/script/auth/webauthn.js'

// CONTRACT.SIGNIN-5
const MESSAGES: Record<SignInFailure, string> = {
  'invalid-credentials': 'These sign-in details were not accepted',
  'too-many-attempts': 'Too many attempts. Try again later',
  'sign-in-unavailable': 'Sign-in is unavailable right now. Try again later',
  'unsupported-step': 'This account needs a sign-in step that GenoaCMS does not support. Ask an administrator',
  'sign-in-expired': 'The sign-in expired. Start again'
}

// CONTRACT.SIGNIN-15
const OTHER_WAYS = 'If your account belongs to another way to sign in, choose it below'

// CONTRACT.SIGNIN-18
const PASSKEY_MESSAGES: Record<Exclude<PasskeyAnswer['outcome'], 'answered'>, string> = {
  unsupported: 'This browser cannot use a passkey here. Try another browser, or another way to sign in',
  'not-used': 'No passkey was used. Press the button to try again'
}

// CONTRACT.SIGNIN-18
const NEEDS_JAVASCRIPT = 'This step needs JavaScript'

export { MESSAGES, OTHER_WAYS, PASSKEY_MESSAGES, NEEDS_JAVASCRIPT }
