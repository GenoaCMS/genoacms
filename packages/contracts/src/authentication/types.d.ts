/**
 * A successfully authenticated principal.
 *
 * `subject` is the only value that may participate in an authorization decision;
 * `email` is presentation metadata. Email addresses are mutable and reassignable,
 * so binding permissions to them would let a recycled address inherit the
 * permissions of its previous holder.
 */
interface Identity {
  subject: string
  email: string
}

/** One input of a form. A `code` is a one-time code made of digits (CONTRACT.SIGNIN-2). */
interface Field {
  readonly name: string
  readonly label: string
  readonly type: 'email' | 'username' | 'password' | 'code' | 'text'
}

/** A form of one sign-in step. Without fields it is one button (CONTRACT.SIGNIN-2). */
interface FormStep {
  readonly kind: 'form'
  readonly fields: readonly Field[]
}

/** W3C Web Authentication Level 3. Binary values are base64url text. */
interface PublicKeyCredentialDescriptorJSON {
  id: string
  type: string
  transports?: string[]
}

/** W3C Web Authentication Level 3: what a passkey is asked for. */
interface PublicKeyCredentialRequestOptionsJSON {
  challenge: string
  timeout?: number
  rpId?: string
  allowCredentials?: PublicKeyCredentialDescriptorJSON[]
  userVerification?: string
  hints?: string[]
  extensions?: Record<string, unknown>
}

/** W3C Web Authentication Level 3: the signature of a passkey and what it signs. */
interface AuthenticatorAssertionResponseJSON {
  clientDataJSON: string
  authenticatorData: string
  signature: string
  userHandle?: string
}

/** W3C Web Authentication Level 3: the browser's answer to a request for a passkey. */
interface AuthenticationResponseJSON {
  id: string
  rawId: string
  response: AuthenticatorAssertionResponseJSON
  authenticatorAttachment?: string
  clientExtensionResults: Record<string, unknown>
  type: string
}

/** The use of a passkey (CONTRACT.SIGNIN-18). A first screen cannot offer it. */
interface WebAuthnStep {
  readonly kind: 'webauthn'
  readonly request: PublicKeyCredentialRequestOptionsJSON
}

/** What the user does in one step (CONTRACT.SIGNIN-2). */
type Step = FormStep | WebAuthnStep

/** One way to complete a step (CONTRACT.SIGNIN-2). */
interface Option<S extends Step = Step> {
  readonly id: string
  readonly label: string
  readonly step: S
}

/** The next step of a sign-in: the user completes one of its options (CONTRACT.SIGNIN-2). */
interface Challenge {
  readonly options: readonly Option[]
  readonly state: string
}

/**
 * Why a provider refused a sign-in (CONTRACT.SIGNIN-2).
 *
 * `credentials` covers an unknown account, a wrong password and a wrong code alike, and is the reason
 * whenever the provider cannot tell. `disabled` and `unsupported-step` are reported only once the user
 * has proved who they are. `expired` means the sign-in has to start again.
 */
type RejectionReason = 'credentials' | 'disabled' | 'unsupported-step' | 'expired'

/** A refused sign-in. `retry` says that the same challenge can be answered again (CONTRACT.SIGNIN-2). */
interface Rejection {
  readonly rejected: RejectionReason
  readonly retry?: true
}

/**
 * What the user submitted for one option (CONTRACT.SIGNIN-2): one string for each field of its form, or for a
 * `webauthn` step the credential, which GenoaCMS does not check (CONTRACT.SIGNIN-18).
 */
interface Submission {
  readonly option: string
  readonly values: Readonly<Record<string, string>>
  readonly state?: string
  readonly credential?: AuthenticationResponseJSON
}

export type {
  Identity,
  Field,
  FormStep,
  PublicKeyCredentialRequestOptionsJSON,
  AuthenticationResponseJSON,
  WebAuthnStep,
  Step,
  Option,
  Challenge,
  RejectionReason,
  Rejection,
  Submission
}
