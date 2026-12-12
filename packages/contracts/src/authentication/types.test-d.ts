import { describe, it, expectTypeOf } from 'vitest'
import { isRejection } from '@genoacms/contracts/authentication'
import type { Adapter, Identity, Rejection, RejectionReason } from '@genoacms/contracts/authentication'

describe('Identity', () => {
  it('AUTHN-1: is { subject: string, email: string }', () => {
    expectTypeOf<Identity>().toEqualTypeOf<{ subject: string, email: string }>()
  })
})

const rejected = async () => ({ rejected: 'credentials' as const })
const unknown = async () => null

describe('Adapter', () => {
  it('AUTHN-2: authenticate answers an Identity or a Rejection with one of three reasons', () => {
    expectTypeOf<RejectionReason>().toEqualTypeOf<'credentials' | 'disabled' | 'second-factor-required'>()
    expectTypeOf<Rejection>().toEqualTypeOf<{ readonly rejected: RejectionReason }>()
    expectTypeOf<Adapter['authenticate']>().toEqualTypeOf<(email: string, password: string) => Promise<Identity | Rejection>>()
    expectTypeOf<Adapter.authenticate>().toEqualTypeOf<Adapter['authenticate']>()
    expectTypeOf(isRejection).guards.toEqualTypeOf<Rejection>()
    expectTypeOf(isRejection).parameters.toEqualTypeOf<[result: unknown]>()
    // @ts-expect-error a rejection is a Rejection, not null
    const nullRejecting: Adapter = { authenticate: unknown, getIdentity: unknown }
    expectTypeOf(nullRejecting).toEqualTypeOf<Adapter>()
  })

  it('AUTHN-4: every adapter implements getIdentity, which answers an Identity or null', () => {
    expectTypeOf<Adapter['getIdentity']>().toEqualTypeOf<(subject: string) => Promise<Identity | null>>()
    expectTypeOf<Adapter.getIdentity>().toEqualTypeOf<Adapter['getIdentity']>()
    const complete: Adapter = { authenticate: rejected, getIdentity: unknown }
    // @ts-expect-error every adapter implements getIdentity
    const withoutLookup: Adapter = { authenticate: rejected }
    expectTypeOf([complete, withoutLookup]).items.toEqualTypeOf<Adapter>()
  })
})
