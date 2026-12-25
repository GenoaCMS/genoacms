import type { AuthenticationResponseJSON, Field, FormStep, Option, Step, Submission } from '@genoacms/contracts/authentication'
import { normalizeEmail } from './email'
import { parsedJSON } from '#lib/script/utils.js'

// CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-17, CONTRACT.SIGNIN-18

const FIELD_PREFIX = 'field.'
// CONTRACT.SIGNIN-18
const CREDENTIAL_MEMBER = 'credential'
const IDENTIFYING_TYPES: ReadonlySet<Field['type']> = new Set(['email', 'username'])
// CONTRACT.SIGNIN-5
const WHITE_SPACE = /\p{White_Space}/gu

/** A field of the adapter is posted as `field.<name>`, so its name never meets one of core's own. */
const postedName = (field: Field): string => `${FIELD_PREFIX}${field.name}`

const identifies = (field: Field): boolean => IDENTIFYING_TYPES.has(field.type)

// CONTRACT.SIGNIN-5
function typedValue (field: Field, form: FormData): string | undefined {
  const value = form.get(postedName(field))
  if (typeof value !== 'string') return undefined
  return field.type === 'code' ? value.replace(WHITE_SPACE, '') : value
}

type Entered = Pick<Submission, 'values' | 'credential'>

// CONTRACT.SIGNIN-5
function formEntered (step: FormStep, form: FormData): Entered | undefined {
  const entries = step.fields.map(field => [field.name, typedValue(field, form)])
  if (entries.some(([, value]) => value === undefined)) return undefined
  return { values: Object.fromEntries(entries) as Submission['values'] }
}

const isJsonObject = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value)

// CONTRACT.SIGNIN-18
function passkeyEntered (form: FormData): Entered | undefined {
  const posted = form.get(CREDENTIAL_MEMBER)
  const credential = typeof posted === 'string' ? parsedJSON(posted) : undefined
  if (!isJsonObject(credential)) return undefined
  return { values: {}, credential: credential as AuthenticationResponseJSON }
}

const enteredIn = (step: Step, form: FormData): Entered | undefined =>
  step.kind === 'form' ? formEntered(step, form) : passkeyEntered(form)

/**
 * `undefined` when a field or the credential is missing, a field is a file, or the credential is no
 * JSON object. A `code` loses every `\p{White_Space}`.
 */
function submissionOf (option: Option, form: FormData, state?: string): Submission | undefined {
  const entered = enteredIn(option.step, form)
  if (entered === undefined) return undefined
  return { option: option.id, ...entered, ...(state === undefined ? {} : { state }) }
}

const fieldsOf = (step: Step): readonly Field[] => step.kind === 'form' ? step.fields : []

/** The normalized identifier (CONTRACT.SIGNIN-8, IDENTITY.STORE-1), or `null` when no field says who signs in. */
function identifierIn (step: Step, values: Submission['values']): string | null {
  const field = fieldsOf(step).find(identifies)
  return field === undefined ? null : normalizeEmail(values[field.name])
}

const asksForPassword = (step: Step): boolean => fieldsOf(step).some(field => field.type === 'password')

/** The values of `email` and `username` fields, by field name (CONTRACT.SIGNIN-17). */
function keptValues (step: Step, values: Submission['values']): Record<string, string> {
  return Object.fromEntries(fieldsOf(step).filter(identifies).map(field => [field.name, values[field.name]]))
}

export { CREDENTIAL_MEMBER, postedName, identifies, submissionOf, identifierIn, asksForPassword, keptValues }
