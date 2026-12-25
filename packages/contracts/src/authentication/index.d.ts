import type { Adapter } from './adapter.d.ts'
import type {
  AuthenticationResponseJSON,
  Challenge,
  Field,
  FormStep,
  Identity,
  Option,
  PublicKeyCredentialRequestOptionsJSON,
  Rejection,
  RejectionReason,
  Step,
  Submission,
  WebAuthnStep
} from './types.d.ts'

/** True for a Rejection that follows CONTRACT.SIGNIN-2, false otherwise. */
declare function isRejection (result: unknown): result is Rejection

/** True for a Challenge that follows CONTRACT.SIGNIN-2, false otherwise. */
declare function isChallenge (result: unknown): result is Challenge

/** The first screen and the answering of an adapter that takes an email and a password (CONTRACT.SIGNIN-14). */
declare function passwordSignIn (
  authenticate: (email: string, password: string) => Promise<Identity | Challenge | Rejection>
): Pick<Adapter, 'signIn' | 'respond'>

export { isRejection, isChallenge, passwordSignIn }
export type {
  Adapter,
  Identity,
  Field,
  FormStep,
  WebAuthnStep,
  Step,
  Option,
  Challenge,
  Rejection,
  RejectionReason,
  Submission,
  PublicKeyCredentialRequestOptionsJSON,
  AuthenticationResponseJSON
}
