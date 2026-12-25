import { describe, it, expect } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import fc from 'fast-check'
import { packSessionCookie, unpackSessionCookie } from './sessionCookie'

const modulePath = './pendingSignIn'
const pendingModule = async () => await import(/* @vite-ignore */ modulePath)

const field = { name: 'code', label: 'Code', type: 'code' }
const step = { kind: 'form', fields: [field] }
const option = { id: 'code', label: 'Code from the app', step }
const challenge = { options: [option], state: 'state-1' }
const pending = { provider: 'array', identifier: 'ada@example.com', passwordAccepted: true, challenge, expiresAt: 2_000 }

const without = (member: string) => Object.fromEntries(Object.entries(pending).filter(([name]) => name !== member))
const withMember = (member: string, value: unknown) => ({ ...pending, [member]: value })

const MISTYPED: Record<string, unknown[]> = {
  provider: [1, null, ['array']],
  identifier: [1, false, ['ada@example.com']],
  passwordAccepted: ['true', 1, null],
  challenge: [null, 'code', [], {}],
  expiresAt: ['2000', null, {}, NaN, Infinity]
}
const INVALID_CHALLENGES = [
  { options: [], state: 'state-1' },
  { options: [option] },
  { options: [option, option], state: 'state-1' },
  { options: [{ ...option, label: '' }], state: 'state-1' },
  { options: [{ ...option, step: { kind: 'form', fields: [{ ...field, type: 'tel' }] } }], state: 'state-1' }
]
const NOT_PAYLOADS = [undefined, null, 1, 'pending', [], [pending]]

const broken = (): Array<[string, unknown]> => [
  ...Object.keys(pending).map((member): [string, unknown] => [`no ${member}`, without(member)]),
  ...Object.entries(MISTYPED).flatMap(([member, values]) => values.map((value): [string, unknown] => [`${member} ${JSON.stringify(value)}`, withMember(member, value)])),
  ...INVALID_CHALLENGES.map((value): [string, unknown] => [`challenge ${JSON.stringify(value)}`, withMember('challenge', value)]),
  ...NOT_PAYLOADS.map((value): [string, unknown] => [`payload ${JSON.stringify(value)}`, value])
]

const anyToken = fc.uint8Array({ minLength: 32, maxLength: 32 }).map(bytes => Buffer.from(bytes).toString('base64url'))

describe('the payload of a pending sign-in', () => {
  it('CONTRACT.SIGNIN-16: a payload that follows the statement is read back', async () => {
    const { parsePending } = await pendingModule()

    expect(parsePending(structuredClone(pending), 1_000)).toEqual(pending)
    expect(parsePending(structuredClone(withMember('identifier', null)), 1_000)).toEqual(withMember('identifier', null))
  })

  it('CONTRACT.SIGNIN-16: a payload that breaks the statement is none', async () => {
    const { parsePending } = await pendingModule()

    expect(parsePending(structuredClone(pending), 1_000)).toBeDefined()
    for (const [name, payload] of broken()) {
      expect(parsePending(payload, 1_000), name).toBeUndefined()
    }
  })

  it('CONTRACT.SIGNIN-16: it is expired from the millisecond of its expiry on', async () => {
    const { parsePending } = await pendingModule()
    const expiring = withMember('expiresAt', 1_000)

    expect(parsePending(expiring, 999)).toEqual(expiring)
    expect(parsePending(expiring, 1_000)).toBeUndefined()
  })
})

describe('the object and the token of a pending sign-in', () => {
  it('CONTRACT.SIGNIN-16: the object is named by the hash of the token', async () => {
    const { pendingHash, pendingPath } = await pendingModule()
    const token = 'dGhlLXRva2VuLW9mLWEtcGVuZGluZy1zaWduLWluLTE'

    expect(pendingPath(pendingHash(token)))
      .toBe(`.genoacms/security/sign-in/pending-${createHash('sha256').update(token, 'utf8').digest('hex')}.json`)
  })

  it('CONTRACT.SIGNIN-16: a challenge is kept with its named members only', async () => {
    const { namedMembersOf } = await pendingModule()
    const extended = {
      ...challenge,
      secret: 'challenge',
      options: [{ ...option, secret: 'option', step: { ...step, secret: 'step', fields: [{ ...field, secret: 'field' }] } }]
    }

    expect(namedMembersOf(extended)).toStrictEqual(challenge)
  })

  it('CONTRACT.SIGNIN-18: a webauthn step is kept with its whole request and no other member', async () => {
    const { namedMembersOf } = await pendingModule()
    const request = {
      challenge: 'Y2hhbGxlbmdl',
      rpId: 'cms.example.com',
      allowCredentials: [{ type: 'public-key', id: 'Y3JlZGVudGlhbA', transports: ['internal'] }],
      extensions: { unknown: { deeper: true } }
    }
    const passkey = { id: 'passkey', label: 'Use a passkey', step: { kind: 'webauthn', request } }
    const extended = {
      state: 'state-1',
      secret: 'challenge',
      options: [{ ...passkey, secret: 'option', step: { ...passkey.step, secret: 'step', fields: [field] } }]
    }

    expect(namedMembersOf(structuredClone(extended))).toStrictEqual({ options: [passkey], state: 'state-1' })
  })

  it('CONTRACT.SIGNIN-16: a session cookie is no token, and a token is no session cookie', async () => {
    const { isPendingToken } = await pendingModule()
    const session = packSessionCookie({ accessToken: 'header.payload.signature', refreshToken: randomBytes(32).toString('base64url'), familyId: 'family-1' })

    expect(isPendingToken(session)).toBe(false)
    expect(isPendingToken(undefined)).toBe(false)
    fc.assert(fc.property(anyToken, token => {
      expect(isPendingToken(token)).toBe(true)
      expect(unpackSessionCookie(token)).toBeUndefined()
    }))
  })
})
