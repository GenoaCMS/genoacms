import type { Field, FormStep, Option, Step, Submission } from '@genoacms/contracts/authentication'
import { normalizeEmail } from './email'

// AUTHN-5, AUTHN-8, AUTHN-17

const FIELD_PREFIX = 'field.'
const IDENTIFYING_TYPES: ReadonlySet<Field['type']> = new Set(['email', 'username'])
// AUTHN-5
const WHITE_SPACE = /\p{White_Space}/gu

/** A field of the adapter is posted as `field.<name>`, so its name never meets one of core's own. */
const postedName = (field: Field): string => `${FIELD_PREFIX}${field.name}`

const identifies = (field: Field): boolean => IDENTIFYING_TYPES.has(field.type)

// AUTHN-5
function typedValue (field: Field, form: FormData): string | undefined {
  const value = form.get(postedName(field))
  if (typeof value !== 'string') return undefined
  return field.type === 'code' ? value.replace(WHITE_SPACE, '') : value
}

/** `undefined` when a field is missing or is a file. A `code` loses every `\p{White_Space}`. */
function submissionOf (option: Option, form: FormData, state?: string): Submission | undefined {
  const entries = option.step.fields.map(field => [field.name, typedValue(field, form)])
  if (entries.some(([, value]) => value === undefined)) return undefined
  const values = Object.fromEntries(entries) as Submission['values']
  return { option: option.id, values, ...(state === undefined ? {} : { state }) }
}

/** The normalized identifier (AUTHN-8, IDS-1), or `null` when no field says who signs in. */
function identifierIn (step: Step, values: Submission['values']): string | null {
  const field = step.fields.find(identifies)
  return field === undefined ? null : normalizeEmail(values[field.name])
}

const asksForPassword = (step: Step): boolean => step.fields.some(field => field.type === 'password')

/** The values of `email` and `username` fields, by field name (AUTHN-17). */
function keptValues (step: FormStep, values: Submission['values']): Record<string, string> {
  return Object.fromEntries(step.fields.filter(identifies).map(field => [field.name, values[field.name]]))
}

export { postedName, identifies, submissionOf, identifierIn, asksForPassword, keptValues }
