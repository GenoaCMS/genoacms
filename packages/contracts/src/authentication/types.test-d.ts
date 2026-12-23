import { describe, it, expectTypeOf } from 'vitest'
import { isChallenge, isRejection } from '@genoacms/contracts/authentication'
import type { Adapter, Challenge, Identity, Rejection, RejectionReason, Submission } from '@genoacms/contracts/authentication'

interface DeclaredField {
  readonly name: string
  readonly label: string
  readonly type: 'email' | 'username' | 'password' | 'code' | 'text'
}
interface DeclaredFormStep { readonly kind: 'form', readonly fields: readonly DeclaredField[] }
interface DeclaredOption { readonly id: string, readonly label: string, readonly step: DeclaredFormStep }
interface DeclaredChallenge { readonly options: readonly DeclaredOption[], readonly state: string }
type DeclaredReason = 'credentials' | 'disabled' | 'unsupported-step' | 'expired'
interface DeclaredRejection { readonly rejected: DeclaredReason, readonly retry?: true }
interface DeclaredSubmission {
  readonly option: string
  readonly values: Readonly<Record<string, string>>
  readonly state?: string
}
interface DeclaredAdapter {
  readonly signIn: readonly DeclaredOption[]
  respond: (submission: DeclaredSubmission) => Promise<Identity | DeclaredChallenge | DeclaredRejection>
  getIdentity: (subject: string) => Promise<Identity | null>
}

describe('Identity', () => {
  it('AUTHN-1: is { subject: string, email: string }', () => {
    expectTypeOf<Identity>().toEqualTypeOf<{ subject: string, email: string }>()
  })
})

const rejected = async () => ({ rejected: 'credentials' as const })
const unknown = async () => null

describe('Adapter', () => {
  it('AUTHN-2: an adapter declares its first screen and answers an Identity, a Challenge or a Rejection', () => {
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

  it('AUTHN-4: every adapter implements getIdentity, which answers an Identity or null', () => {
    expectTypeOf<Adapter['getIdentity']>().toEqualTypeOf<(subject: string) => Promise<Identity | null>>()
    expectTypeOf<Adapter.getIdentity>().toEqualTypeOf<Adapter['getIdentity']>()
    const complete: Adapter = { signIn: [], respond: rejected, getIdentity: unknown }
    // @ts-expect-error every adapter implements getIdentity
    const withoutLookup: Adapter = { signIn: [], respond: rejected }
    expectTypeOf([complete, withoutLookup]).items.toEqualTypeOf<Adapter>()
  })
})
