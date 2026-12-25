import { describe, it, expect } from 'vitest'
import { isRejection } from './authentication/index.js'

const contractModule = './authentication/index.js'
const propertyTestingLibrary = 'fast-check'

const contract = async () => await import(/* @vite-ignore */ contractModule)
const propertyTesting = async () => (await import(/* @vite-ignore */ propertyTestingLibrary)).default

const INVALID_REASONS = ['bogus', 'Credentials', 'credentials ', '', 'toString', undefined, null, 1, true, ['credentials'], new String('disabled')]
const NOT_REJECTIONS = [undefined, null, 'credentials', 1, true, Symbol('credentials'), {}, [], { subject: 's', email: 'e' }]
const REASONS = ['credentials', 'disabled', 'unsupported-step', 'expired']
const FIELD_TYPES = ['email', 'username', 'password', 'code', 'text']

const field = (name, type, label = name) => ({ name, label, type })
const formStep = (...fields) => ({ kind: 'form', fields })
const option = (id, step, label = id) => ({ id, label, step })
const challenge = (...options) => ({ options, state: 'state-1' })
const oneField = (changes) => challenge(option('code', formStep({ ...field('code', 'code'), ...changes })))
const oneOption = (changes) => challenge({ ...option('code', formStep(field('code', 'code'))), ...changes })

const VALID_CHALLENGES = {
  'a form of each field type': challenge(...FIELD_TYPES.map(type => option(type, formStep(field(type, type))))),
  'a form without fields': challenge(option('resend', formStep())),
  'several options': challenge(
    option('code', formStep(field('code', 'code'))),
    option('backup', formStep(field('code', 'text'))),
    option('resend', formStep())
  ),
  'an empty state': { options: [option('code', formStep(field('code', 'code')))], state: '' }
}

const BROKEN_CHALLENGES = {
  'no options': { state: 'state-1' },
  'an empty list of options': challenge(),
  'no state': { options: oneOption({}).options },
  'a state that is no string': { ...oneOption({}), state: 1 },
  'an empty id': oneOption({ id: '' }),
  'a repeated id': challenge(option('code', formStep()), option('code', formStep())),
  'an empty name': oneField({ name: '' }),
  'a repeated name': challenge(option('code', formStep(field('code', 'code'), field('code', 'text')))),
  'an empty label of an option': oneOption({ label: '' }),
  'an empty label of a field': oneField({ label: '' }),
  'an unknown kind': oneOption({ step: { kind: 'redirect', fields: [] } }),
  'an unknown type': oneField({ type: 'tel' }),
  'an email beside a username': challenge(option('who', formStep(field('email', 'email'), field('username', 'username')))),
  'two usernames': challenge(option('who', formStep(field('first', 'username'), field('second', 'username')))),
  'null': null,
  'a list': [],
  'a function': Object.assign(() => {}, oneOption({})),
  'two emails': challenge(option('who', formStep(field('first', 'email'), field('second', 'email'))))
}

const PASSWORD_OPTION = {
  id: 'password',
  label: 'Email and password',
  step: {
    kind: 'form',
    fields: [
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'password', label: 'Password', type: 'password' }
    ]
  }
}

function anythingLikeAChallenge (fc) {
  const anything = fc.anything({ withBigInt: true, withNullPrototype: true, withMap: true, withSet: true })
  const fieldLike = fc.record({ name: anything, label: anything, type: fc.oneof(fc.constantFrom(...FIELD_TYPES), anything) }, { requiredKeys: [] })
  const stepLike = fc.record({ kind: fc.oneof(fc.constant('form'), anything), fields: fc.oneof(fc.array(fc.oneof(fieldLike, anything)), anything) }, { requiredKeys: [] })
  const optionLike = fc.record({ id: anything, label: anything, step: fc.oneof(stepLike, anything) }, { requiredKeys: [] })
  const challengeLike = fc.record({ state: fc.oneof(fc.string(), anything), options: fc.oneof(fc.array(fc.oneof(optionLike, anything)), anything) }, { requiredKeys: [] })
  return fc.oneof(anything, challengeLike)
}

const passkeyStep = (request) => ({ kind: 'webauthn', request })
const passkeyOption = (step) => option('passkey', step, 'Use a passkey')

const REQUEST = { challenge: 'Y2hhbGxlbmdl', rpId: 'cms.example.com' }

const PASSKEY_CHALLENGES = {
  'alone': challenge(passkeyOption(passkeyStep(REQUEST))),
  'beside a form': challenge(passkeyOption(passkeyStep(REQUEST)), option('code', formStep(field('code', 'code')))),
  'after a form': challenge(option('code', formStep(field('code', 'code'))), passkeyOption(passkeyStep({ challenge: 'Y2hhbGxlbmdl' })))
}

const REQUESTS_WITHOUT_A_CHALLENGE = {
  'no request': { kind: 'webauthn' },
  'fields in place of a request': { kind: 'webauthn', fields: [] },
  'a null request': passkeyStep(null),
  'a request that is text': passkeyStep('Y2hhbGxlbmdl'),
  'no challenge': passkeyStep({ rpId: 'cms.example.com' }),
  'an empty challenge': passkeyStep({ challenge: '' }),
  'a challenge that is a number': passkeyStep({ challenge: 1 })
}

async function passwordSignInOver (answer) {
  const calls = []
  const { passwordSignIn } = await contract()
  const signIn = passwordSignIn(async (...args) => {
    calls.push(args)
    return answer
  })
  return { ...signIn, calls }
}

describe('the authentication contract', () => {
  it('CONTRACT.SIGNIN-2: isRejection accepts the four reasons, and retry beside credentials only', () => {
    for (const rejected of REASONS) {
      expect(isRejection({ rejected }), rejected).toBe(true)
      expect(isRejection({ rejected, retry: undefined }), `${rejected}, retry undefined`).toBe(true)
      expect(isRejection({ rejected, retry: true }), `${rejected}, retry true`).toBe(rejected === 'credentials')
      for (const retry of [false, 1, 'true', null, {}]) {
        expect(isRejection({ rejected, retry }), `${rejected}, retry ${JSON.stringify(retry)}`).toBe(false)
      }
    }
    for (const rejected of [...INVALID_REASONS, 'second-factor-required']) {
      expect(isRejection({ rejected }), String(rejected)).toBe(false)
    }
    for (const result of NOT_REJECTIONS) {
      expect(isRejection(result), String(result)).toBe(false)
    }
    expect(isRejection(Object.assign(() => {}, { rejected: 'credentials' }))).toBe(false)
  })

  it('CONTRACT.SIGNIN-2: isChallenge accepts a challenge that follows every rule', async () => {
    const { isChallenge } = await contract()

    for (const [name, value] of Object.entries(VALID_CHALLENGES)) {
      expect(isChallenge(value), name).toBe(true)
    }
  })

  it('CONTRACT.SIGNIN-2: isChallenge refuses each broken rule', async () => {
    const { isChallenge } = await contract()

    expect(isChallenge(oneOption({}))).toBe(true)
    for (const [name, value] of Object.entries(BROKEN_CHALLENGES)) {
      expect(isChallenge(value), name).toBe(false)
    }
  })

  it('CONTRACT.SIGNIN-2: isChallenge never throws', async () => {
    const { isChallenge } = await contract()
    const fc = await propertyTesting()

    fc.assert(fc.property(anythingLikeAChallenge(fc), value => {
      expect(typeof isChallenge(value)).toBe('boolean')
    }), { numRuns: 1000 })
  })

  it('CONTRACT.SIGNIN-18: isChallenge accepts a webauthn step, alone and beside a form', async () => {
    const { isChallenge } = await contract()

    for (const [name, value] of Object.entries(PASSKEY_CHALLENGES)) {
      expect(isChallenge(value), name).toBe(true)
    }
  })

  it('CONTRACT.SIGNIN-18: isChallenge refuses a webauthn step without a request that has a challenge', async () => {
    const { isChallenge } = await contract()

    expect(isChallenge(PASSKEY_CHALLENGES.alone)).toBe(true)
    for (const [name, step] of Object.entries(REQUESTS_WITHOUT_A_CHALLENGE)) {
      expect(isChallenge(challenge(passkeyOption(step))), name).toBe(false)
      expect(isChallenge(challenge(option('code', formStep()), passkeyOption(step))), `${name}, beside a form`).toBe(false)
    }
  })

  it('CONTRACT.SIGNIN-14: passwordSignIn offers an email and a password', async () => {
    const { isChallenge } = await contract()

    const { signIn } = await passwordSignInOver({ rejected: 'credentials' })

    expect(signIn).toStrictEqual([PASSWORD_OPTION])
    expect(isChallenge({ options: signIn, state: '' })).toBe(true)
  })

  it('CONTRACT.SIGNIN-14: respond hands the values to authenticate unchanged and answers what it answers', async () => {
    const fc = await propertyTesting()
    const answers = [
      { subject: 's-ada', email: 'ada@example.com' },
      challenge(option('code', formStep(field('code', 'code')))),
      { rejected: 'credentials' }
    ]

    await fc.assert(fc.asyncProperty(fc.string(), fc.string(), async (email, password) => {
      for (const answer of answers) {
        const { respond, calls } = await passwordSignInOver(answer)

        expect(await respond({ option: 'password', values: { email, password } })).toBe(answer)
        expect(calls).toStrictEqual([[email, password]])
      }
    }))
  })

  it('CONTRACT.SIGNIN-14: any other option throws', async () => {
    const { respond, calls } = await passwordSignInOver({ rejected: 'credentials' })

    await expect(respond({ option: 'code', values: { code: '123456' } })).rejects.toThrow(/^authentication\/unknown-option: code$/)
    expect(calls).toStrictEqual([])
  })
})
