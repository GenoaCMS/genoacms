import { describe, it, expect } from 'vitest'

const modulePath = './submission'
const submissionModule = async () => await import(/* @vite-ignore */ modulePath)

const field = (name: string, type: string) => ({ name, label: name, type })
const formStep = (...fields: Array<ReturnType<typeof field>>) => ({ kind: 'form', fields })
const option = (id: string, ...fields: Array<ReturnType<typeof field>>) => ({ id, label: id, step: formStep(...fields) })

const PASSWORD_FORM = option('password', field('email', 'email'), field('password', 'password'))
const EVERY_TYPE = ['email', 'username', 'password', 'code', 'text']
const EVERY_TYPE_FORM = option('every', ...EVERY_TYPE.map(type => field(`my-${type}`, type)))
const SPACED = '\u00a0 12\t34 \u00a056 \t'

function posted (entries: Record<string, string | File>): FormData {
  const form = new FormData()
  for (const [name, value] of Object.entries(entries)) form.set(name, value)
  return form
}

const postedFields = (values: Record<string, string>): FormData =>
  posted(Object.fromEntries(Object.entries(values).map(([name, value]) => [`field.${name}`, value])))

const everyTypeValues = (value: string): Record<string, string> => Object.fromEntries(EVERY_TYPE.map(type => [`my-${type}`, value]))

const PASSKEY_STEP = { kind: 'webauthn', request: { challenge: 'Y2hhbGxlbmdl' } }
const PASSKEY = { id: 'passkey', label: 'Use a passkey', step: PASSKEY_STEP }
const CREDENTIAL = {
  id: 'Y3JlZGVudGlhbA',
  rawId: 'Y3JlZGVudGlhbA',
  type: 'public-key',
  response: { clientDataJSON: 'e30', authenticatorData: 'ZGF0YQ', signature: 'c2lnbmF0dXJl', userHandle: null, unknownInside: [1, ' 2 3 ', { deeper: true }] },
  clientExtensionResults: {},
  unknown: 'kept \u00a0 as it is'
}

describe('the submitted form', () => {
  it('CONTRACT.SIGNIN-5: a submission holds the form\'s fields and nothing else', async () => {
    const { submissionOf } = await submissionModule()
    const form = posted({ 'field.email': 'ada@example.com', 'field.password': 'lovelace', 'field.role': 'Administrator', pending: 'ab12' })

    const submission = submissionOf(PASSWORD_FORM, form)

    expect(submission).toEqual({ option: 'password', values: { email: 'ada@example.com', password: 'lovelace' } })
    expect(Object.keys(submission.values).sort()).toEqual(['email', 'password'])
    expect('state' in submission).toBe(false)
  })

  it('CONTRACT.SIGNIN-5: a code loses its whitespace, and every other value is passed as typed', async () => {
    const { submissionOf } = await submissionModule()

    const submission = submissionOf(EVERY_TYPE_FORM, postedFields(everyTypeValues(SPACED)))

    expect(submission.values).toEqual({ ...everyTypeValues(SPACED), 'my-code': '123456' })
  })

  it('CONTRACT.SIGNIN-5: a missing field makes no submission', async () => {
    const { submissionOf } = await submissionModule()
    const file = new File(['lovelace'], 'password.txt')
    const incomplete = {
      'no email': posted({ 'field.password': 'lovelace' }),
      'no password': posted({ 'field.email': 'ada@example.com' }),
      'a password without the prefix': posted({ 'field.email': 'ada@example.com', password: 'lovelace' }),
      'a file for the email': posted({ 'field.email': file, 'field.password': 'lovelace' }),
      'a file for the password': posted({ 'field.email': 'ada@example.com', 'field.password': file })
    }

    for (const [name, form] of Object.entries(incomplete)) {
      expect(submissionOf(PASSWORD_FORM, form), name).toBeUndefined()
    }
  })

  it('CONTRACT.SIGNIN-8: the identifier is the normalized email or username', async () => {
    const { identifierIn } = await submissionModule()
    const step = formStep(field('secret', 'password'), field('handle', 'username'))

    expect(identifierIn(step, { secret: 'Lovelace', handle: ' Ada@Example.COM ' })).toBe('ada@example.com')
  })

  it('CONTRACT.SIGNIN-8: a form that names nobody has no identifier', async () => {
    const { identifierIn } = await submissionModule()

    expect(identifierIn(formStep(field('code', 'code')), { code: '123456' })).toBeNull()
    expect(identifierIn(formStep(), {})).toBeNull()
  })

  it('CONTRACT.SIGNIN-17: only an email and a username are kept', async () => {
    const { keptValues } = await submissionModule()

    expect(keptValues(EVERY_TYPE_FORM.step, everyTypeValues('Typed'))).toEqual({ 'my-email': 'Typed', 'my-username': 'Typed' })
  })
})

describe('the submitted credential', () => {
  it('CONTRACT.SIGNIN-18: a credential is passed on as it came, without values', async () => {
    const { submissionOf } = await submissionModule()
    const form = posted({ credential: JSON.stringify(CREDENTIAL), 'field.email': 'ada@example.com', pending: 'ab12' })

    const submission = submissionOf(PASSKEY, form, 'state-1')

    expect(submission).toStrictEqual({ option: 'passkey', values: {}, state: 'state-1', credential: CREDENTIAL })
  })

  it('CONTRACT.SIGNIN-18: a credential that is missing or no JSON object makes no submission', async () => {
    const { submissionOf } = await submissionModule()
    const json = JSON.stringify(CREDENTIAL)
    const without = {
      none: posted({ pending: 'ab12' }),
      'one posted as a field': posted({ 'field.credential': json }),
      'a file': posted({ credential: new File([json], 'credential.json') }),
      'an empty text': posted({ credential: '' }),
      'broken JSON': posted({ credential: json.slice(0, -1) }),
      null: posted({ credential: 'null' }),
      'a list': posted({ credential: `[${json}]` }),
      'a text': posted({ credential: JSON.stringify(json) }),
      'a number': posted({ credential: '1' })
    }

    for (const [name, form] of Object.entries(without)) {
      expect(submissionOf(PASSKEY, form, 'state-1'), name).toBeUndefined()
    }
  })

  it('CONTRACT.SIGNIN-18, CONTRACT.SIGNIN-5: the submission of a form carries no credential', async () => {
    const { submissionOf } = await submissionModule()
    const form = posted({ 'field.email': 'ada@example.com', 'field.password': 'lovelace', credential: JSON.stringify(CREDENTIAL) })

    const submission = submissionOf(PASSWORD_FORM, form, 'state-1')

    expect(submission).toStrictEqual({ option: 'password', values: { email: 'ada@example.com', password: 'lovelace' }, state: 'state-1' })
    expect('credential' in submission).toBe(false)
  })

  it('CONTRACT.SIGNIN-18: a webauthn step names nobody, asks for no password and keeps nothing', async () => {
    const { identifierIn, asksForPassword, keptValues } = await submissionModule()

    expect(identifierIn(PASSKEY_STEP, {})).toBeNull()
    expect(asksForPassword(PASSKEY_STEP)).toBe(false)
    expect(keptValues(PASSKEY_STEP, {})).toStrictEqual({})
  })
})
