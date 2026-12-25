import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import { randomBytes } from 'node:crypto'
import {
  softwarePasskey, userHandleOf, USER_PRESENT, USER_VERIFIED,
  type Algorithm, type AskedAnswer, type ChangedAnswer, type SoftwarePasskey
} from '#lib/script/testing/softwarePasskey.js'
import type { AuthenticationResponseJSON } from '@genoacms/contracts/authentication'

const ORIGIN = 'https://cms.example.com:8443'
const DOMAIN = 'cms.example.com'

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return {
    host: new Proxy(host, {
      get: (target, key) => key === 'passkeys' ? { origin: 'https://cms.example.com:8443' } : Reflect.get(target, key)
    })
  }
})

const modulePath = './assertion.server'
const assertionModule = async () => await import(/* @vite-ignore */ modulePath)

const passkeys: Record<Algorithm, SoftwarePasskey> = {
  ES256: softwarePasskey('ES256'),
  EdDSA: softwarePasskey('EdDSA'),
  RS256: softwarePasskey('RS256')
}

const stranger = softwarePasskey()

const OWNERS: Record<Algorithm, string> = { ES256: 'ada', EdDSA: 'ada', RS256: 'grace' }

const stored = ({ id, publicKey }: SoftwarePasskey) => ({ id, publicKey, name: 'Laptop', addedAt: 1_000 })

const DOCUMENT = {
  sequence: 1,
  endedAt: 0,
  people: {
    ada: { passkeys: [stored(passkeys.ES256), stored(passkeys.EdDSA)] },
    grace: { passkeys: [stored(passkeys.RS256)] }
  }
}

const CHALLENGE = randomBytes(32).toString('base64url')

const asked = (subject = 'ada'): AskedAnswer => ({ challenge: CHALLENGE, rpId: DOMAIN, origin: ORIGIN, subject })

const adasAnswer = (changed: ChangedAnswer = {}): AuthenticationResponseJSON => passkeys.ES256.answer(asked(), changed)

async function answering (credential: unknown): Promise<unknown> {
  const { answeringPerson } = await assertionModule()
  return await answeringPerson(DOCUMENT, credential, CHALLENGE)
}

const ADA = { subject: 'ada', passkey: stored(passkeys.ES256) }

function withChangedByte (answer: AuthenticationResponseJSON): AuthenticationResponseJSON {
  const data = Buffer.from(answer.response.authenticatorData, 'base64url')
  data[data.length - 1] ^= 1
  return { ...answer, response: { ...answer.response, authenticatorData: data.toString('base64url') } }
}

const clientData = (changed: Record<string, unknown>) => () => adasAnswer({ clientData: changed })

const BROKEN: Array<{ name: string, answer: () => AuthenticationResponseJSON }> = [
  { name: 'an id that is not in the document', answer: () => stranger.answer(asked()) },
  { name: 'the handle of the other person', answer: () => adasAnswer({ userHandle: userHandleOf('grace') }) },
  { name: 'no handle', answer: () => adasAnswer({ userHandle: null }) },
  { name: 'the type webauthn.create', answer: clientData({ type: 'webauthn.create' }) },
  { name: 'another challenge', answer: clientData({ challenge: randomBytes(32).toString('base64url') }) },
  { name: 'the origin with another port', answer: clientData({ origin: 'https://cms.example.com' }) },
  { name: 'the origin with another scheme', answer: clientData({ origin: 'http://cms.example.com:8443' }) },
  { name: 'a subdomain of the origin', answer: clientData({ origin: 'https://evil.cms.example.com:8443' }) },
  { name: 'a foreign frame', answer: clientData({ crossOrigin: true }) },
  { name: 'the hash of another domain', answer: () => adasAnswer({ hashedDomain: 'other.example.com' }) },
  { name: 'no flag for presence', answer: () => adasAnswer({ flags: USER_VERIFIED }) },
  { name: 'no flag for a checked user', answer: () => adasAnswer({ flags: USER_PRESENT }) },
  { name: 'the signature of another key', answer: () => adasAnswer({ signedBy: stranger }) },
  { name: 'a byte of the authenticator data changed after signing', answer: () => withChangedByte(adasAnswer()) }
]

const kindOf = (value: unknown): string => {
  if (value === null) return 'null'
  return Array.isArray(value) ? 'array' : typeof value
}

const MEMBERS: string[][] = [
  ['id'], ['rawId'], ['type'], ['response'],
  ['response', 'authenticatorData'], ['response', 'clientDataJSON'], ['response', 'signature'], ['response', 'userHandle']
]

function memberAt (holder: unknown, path: string[]): unknown {
  return path.reduce((value, name) => (value as Record<string, unknown>)[name], holder)
}

function replaced (holder: object, [name, ...rest]: string[], value: unknown): object {
  const own = (holder as Record<string, unknown>)[name]
  return { ...holder, [name]: rest.length === 0 ? value : replaced(own as object, rest, value) }
}

const oneMemberOfAnotherType = (right: AuthenticationResponseJSON) =>
  fc.constantFrom(...MEMBERS).chain(path => fc.jsonValue()
    .filter(value => kindOf(value) !== kindOf(memberAt(right, path)))
    .map(value => replaced(right, path, value)))

describe('the answer of a passkey', () => {
  it.each(Object.keys(passkeys).map(algorithm => ({ algorithm: algorithm as Algorithm })))(
    'PASSKEYS.KEY-5: the answer of a stored passkey names its person: $algorithm',
    async ({ algorithm }) => {
      const subject = OWNERS[algorithm]
      const passkey = passkeys[algorithm]

      expect(await answering(passkey.answer(asked(subject)))).toEqual({ subject, passkey: stored(passkey) })
    })

  it.each(BROKEN)('PASSKEYS.KEY-5: an answer that breaks one condition names nobody: $name', async ({ answer }) => {
    expect(await answering(adasAnswer())).toEqual(ADA)

    expect(await answering(answer())).toBeUndefined()
  })

  it('PASSKEYS.KEY-5: the signature counter is not checked', async () => {
    for (const counter of [0, 7, 3]) {
      expect(await answering(adasAnswer({ counter })), `counter ${counter}`).toEqual(ADA)
    }
  })

  it('PASSKEYS.KEY-5: whatever the credential holds, it is refused without an error', async () => {
    const right = adasAnswer()
    expect(await answering(right)).toEqual(ADA)
    const anyCredential = fc.oneof(fc.jsonValue(), oneMemberOfAnotherType(right))

    await fc.assert(fc.asyncProperty(anyCredential, async credential => {
      expect(await answering(credential)).toBeUndefined()
    }), { numRuns: 500 })
  })
})
