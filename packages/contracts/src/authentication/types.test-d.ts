import { describe, it, expectTypeOf } from 'vitest'
import { isChallenge, isRejection } from '@genoacms/contracts/authentication'
import type {
  Adapter,
  AuthenticationResponseJSON,
  Challenge,
  FormStep,
  Identity,
  PublicKeyCredentialRequestOptionsJSON,
  Rejection,
  RejectionReason,
  Step,
  Submission,
  WebAuthnStep
} from '@genoacms/contracts/authentication'

interface DeclaredField {
  readonly name: string
  readonly label: string
  readonly type: 'email' | 'username' | 'password' | 'code' | 'text'
}
interface DeclaredFormStep { readonly kind: 'form', readonly fields: readonly DeclaredField[] }
interface DeclaredWebAuthnStep { readonly kind: 'webauthn', readonly request: PublicKeyCredentialRequestOptionsJSON }
type DeclaredStep = DeclaredFormStep | DeclaredWebAuthnStep
interface DeclaredOption<S extends DeclaredStep = DeclaredStep> { readonly id: string, readonly label: string, readonly step: S }
interface DeclaredChallenge { readonly options: readonly DeclaredOption[], readonly state: string }
type DeclaredReason = 'credentials' | 'disabled' | 'unsupported-step' | 'expired'
interface DeclaredRejection { readonly rejected: DeclaredReason, readonly retry?: true }
interface DeclaredSubmission {
  readonly option: string
  readonly values: Readonly<Record<string, string>>
  readonly state?: string
  readonly credential?: AuthenticationResponseJSON
}
interface DeclaredAdapter {
  readonly signIn: readonly DeclaredOption<DeclaredFormStep>[]
  respond: (submission: DeclaredSubmission) => Promise<Identity | DeclaredChallenge | DeclaredRejection>
  getIdentity: (subject: string) => Promise<Identity | null>
}

type RequiredMembers<T> = { [K in keyof T]-?: object extends Pick<T, K> ? never : K }[keyof T]

describe('Identity', () => {
  it('CONTRACT.SIGNIN-1: is { subject: string, email: string }', () => {
    expectTypeOf<Identity>().toEqualTypeOf<{ subject: string, email: string }>()
  })
})

const rejected = async () => ({ rejected: 'credentials' as const })
const unknown = async () => null

describe('Adapter', () => {
  it('CONTRACT.SIGNIN-2: an adapter declares its first screen and answers an Identity, a Challenge or a Rejection', () => {
    expectTypeOf<Adapter>().toEqualTypeOf<DeclaredAdapter>()
    expectTypeOf<Challenge>().toEqualTypeOf<DeclaredChallenge>()
    expectTypeOf<Rejection>().toEqualTypeOf<DeclaredRejection>()
    expectTypeOf<RejectionReason>().toEqualTypeOf<DeclaredReason>()
    expectTypeOf<Submission>().toEqualTypeOf<DeclaredSubmission>()
    expectTypeOf<Adapter.respond>().toEqualTypeOf<Adapter['respond']>()
    expectTypeOf(isRejection).guards.toEqualTypeOf<Rejection>()
    expectTypeOf(isRejection).parameters.toEqualTypeOf<[result: unknown]>()
    expectTypeOf(isChallenge).guards.toEqualTypeOf<Challenge>()
    expectTypeOf(isChallenge).parameters.toEqualTypeOf<[result: unknown]>()
    // @ts-expect-error every adapter declares its first screen
    const withoutFirstScreen: Adapter = { respond: rejected, getIdentity: unknown }
    // @ts-expect-error a rejection is a Rejection, not null
    const nullRejecting: Adapter = { signIn: [], respond: unknown, getIdentity: unknown }
    expectTypeOf([withoutFirstScreen, nullRejecting]).items.toEqualTypeOf<Adapter>()
  })

  it('CONTRACT.SIGNIN-4: every adapter implements getIdentity, which answers an Identity or null', () => {
    expectTypeOf<Adapter['getIdentity']>().toEqualTypeOf<(subject: string) => Promise<Identity | null>>()
    expectTypeOf<Adapter.getIdentity>().toEqualTypeOf<Adapter['getIdentity']>()
    const complete: Adapter = { signIn: [], respond: rejected, getIdentity: unknown }
    // @ts-expect-error every adapter implements getIdentity
    const withoutLookup: Adapter = { signIn: [], respond: rejected }
    expectTypeOf([complete, withoutLookup]).items.toEqualTypeOf<Adapter>()
  })
})

describe('The webauthn step', () => {
  it('CONTRACT.SIGNIN-18: a challenge may offer a webauthn step, a first screen may not, and a submission may carry a credential', () => {
    expectTypeOf<WebAuthnStep>().toEqualTypeOf<DeclaredWebAuthnStep>()
    expectTypeOf<FormStep>().toEqualTypeOf<DeclaredFormStep>()
    expectTypeOf<Step>().toEqualTypeOf<DeclaredStep>()
    expectTypeOf<Submission['credential']>().toEqualTypeOf<AuthenticationResponseJSON | undefined>()

    expectTypeOf<RequiredMembers<PublicKeyCredentialRequestOptionsJSON>>().toEqualTypeOf<'challenge'>()
    expectTypeOf<PublicKeyCredentialRequestOptionsJSON['challenge']>().toEqualTypeOf<string>()
    expectTypeOf<PublicKeyCredentialRequestOptionsJSON['rpId']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<PublicKeyCredentialRequestOptionsJSON['timeout']>().toEqualTypeOf<number | undefined>()
    expectTypeOf<RequiredMembers<AuthenticationResponseJSON>>().toEqualTypeOf<'id' | 'rawId' | 'response' | 'clientExtensionResults' | 'type'>()
    expectTypeOf<RequiredMembers<AuthenticationResponseJSON['response']>>().toEqualTypeOf<'clientDataJSON' | 'authenticatorData' | 'signature'>()
    expectTypeOf<AuthenticationResponseJSON['response']['signature']>().toEqualTypeOf<string>()

    const passkey = { id: 'passkey', label: 'Use a passkey', step: { kind: 'webauthn' as const, request: { challenge: 'Y2hhbGxlbmdl' } } }
    const challenged: Challenge = { options: [passkey], state: 'state-1' }
    // @ts-expect-error a first screen offers forms only
    const passkeyFirst: Adapter = { signIn: [passkey], respond: rejected, getIdentity: unknown }
    expectTypeOf(challenged).toEqualTypeOf<Challenge>()
    expectTypeOf(passkeyFirst).toEqualTypeOf<Adapter>()
  })
})
