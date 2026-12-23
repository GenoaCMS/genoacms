import type { SignInFailure } from '#lib/script/auth/providers.server.js'

// AUTHN-5
const MESSAGES: Record<SignInFailure, string> = {
  'invalid-credentials': 'These sign-in details were not accepted',
  'too-many-attempts': 'Too many attempts. Try again later',
  'sign-in-unavailable': 'Sign-in is unavailable right now. Try again later',
  'unsupported-step': 'This account needs a sign-in step that GenoaCMS does not support. Ask an administrator',
  'sign-in-expired': 'The sign-in expired. Start again'
}

// AUTHN-15
const OTHER_WAYS = 'If your account belongs to another way to sign in, choose it below'

export { MESSAGES, OTHER_WAYS }
