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

/** One input of a form. A `code` is a one-time code made of digits (AUTHN-2). */
interface Field {
  readonly name: string
  readonly label: string
  readonly type: 'email' | 'username' | 'password' | 'code' | 'text'
}

/** A form of one sign-in step. Without fields it is one button (AUTHN-2). */
interface FormStep {
  readonly kind: 'form'
  readonly fields: readonly Field[]
}

/** What the user does in one step (AUTHN-2). */
type Step = FormStep

/** One way to complete a step (AUTHN-2). */
interface Option<S extends Step = Step> {
  readonly id: string
  readonly label: string
  readonly step: S
}

/** The next step of a sign-in: the user completes one of its options (AUTHN-2). */
interface Challenge {
  readonly options: readonly Option[]
  readonly state: string
}

/**
 * Why a provider refused a sign-in (AUTHN-2).
 *
 * `credentials` covers an unknown account, a wrong password and a wrong code alike, and is the reason
 * whenever the provider cannot tell. `disabled` and `unsupported-step` are reported only once the user
 * has proved who they are. `expired` means the sign-in has to start again.
 */
type RejectionReason = 'credentials' | 'disabled' | 'unsupported-step' | 'expired'

/** A refused sign-in. `retry` says that the same challenge can be answered again (AUTHN-2). */
interface Rejection {
  readonly rejected: RejectionReason
  readonly retry?: true
}

/** What the user submitted for one option: one string for each field of its form (AUTHN-2). */
interface Submission {
  readonly option: string
  readonly values: Readonly<Record<string, string>>
  readonly state?: string
}

export type {
  Identity,
  Field,
  FormStep,
  Step,
  Option,
  Challenge,
  RejectionReason,
  Rejection,
  Submission
}
