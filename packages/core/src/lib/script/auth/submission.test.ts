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

describe('the submitted form', () => {
  it.fails('AUTHN-5: a submission holds the form\'s fields and nothing else', async () => {
    const { submissionOf } = await submissionModule()
    const form = posted({ 'field.email': 'ada@example.com', 'field.password': 'lovelace', 'field.role': 'Administrator', pending: 'ab12' })

    const submission = submissionOf(PASSWORD_FORM, form)

    expect(submission).toEqual({ option: 'password', values: { email: 'ada@example.com', password: 'lovelace' } })
    expect(Object.keys(submission.values).sort()).toEqual(['email', 'password'])
    expect('state' in submission).toBe(false)
  })

  it.fails('AUTHN-5: a code loses its whitespace, and every other value is passed as typed', async () => {
    const { submissionOf } = await submissionModule()

    const submission = submissionOf(EVERY_TYPE_FORM, postedFields(everyTypeValues(SPACED)))

    expect(submission.values).toEqual({ ...everyTypeValues(SPACED), 'my-code': '123456' })
  })

  it.fails('AUTHN-5: a missing field makes no submission', async () => {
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

  it.fails('AUTHN-8: the identifier is the normalized email or username', async () => {
    const { identifierIn } = await submissionModule()
    const step = formStep(field('secret', 'password'), field('handle', 'username'))

    expect(identifierIn(step, { secret: 'Lovelace', handle: ' Ada@Example.COM ' })).toBe('ada@example.com')
  })

  it.fails('AUTHN-8: a form that names nobody has no identifier', async () => {
    const { identifierIn } = await submissionModule()

    expect(identifierIn(formStep(field('code', 'code')), { code: '123456' })).toBeNull()
    expect(identifierIn(formStep(), {})).toBeNull()
  })

  it.fails('AUTHN-17: only an email and a username are kept', async () => {
    const { keptValues } = await submissionModule()

    expect(keptValues(EVERY_TYPE_FORM.step, everyTypeValues('Typed'))).toEqual({ 'my-email': 'Typed', 'my-username': 'Typed' })
  })
})
