const REJECTION_REASONS = new Set(['credentials', 'disabled', 'unsupported-step', 'expired'])
const FIELD_TYPES = new Set(['email', 'username', 'password', 'code', 'text'])
const IDENTIFYING_TYPES = new Set(['email', 'username'])

const isObject = (value) => typeof value === 'object' && value !== null

const isName = (value) => typeof value === 'string' && value.length > 0

const areUnique = (values) => new Set(values).size === values.length

/** A list whose every position, holes included, holds an item. */
const isListOf = (value, isItem) => Array.isArray(value) && Array.from(value).every(isItem)

const isField = (value) => isObject(value) && isName(value.name) && isName(value.label) && FIELD_TYPES.has(value.type)

const namesOneUserAtMost = (fields) => fields.filter(field => IDENTIFYING_TYPES.has(field.type)).length <= 1

const areFields = (value) => isListOf(value, isField) && areUnique(value.map(field => field.name)) && namesOneUserAtMost(value)

const isFormStep = (value) => isObject(value) && value.kind === 'form' && areFields(value.fields)

// CONTRACT.SIGNIN-18
const isWebAuthnStep = (value) => isObject(value) && value.kind === 'webauthn' && isObject(value.request) && isName(value.request.challenge)

const isStep = (value) => isFormStep(value) || isWebAuthnStep(value)

const isOption = (value) => isObject(value) && isName(value.id) && isName(value.label) && isStep(value.step)

const areOptions = (value) => isListOf(value, isOption) && value.length > 0 && areUnique(value.map(option => option.id))

/**
 * True for a Rejection that follows CONTRACT.SIGNIN-2, false otherwise.
 *
 * @param {unknown} result
 * @returns {result is import('./types.d.ts').Rejection}
 */
function isRejection (result) {
  if (!isObject(result)) return false
  const { rejected, retry } = /** @type {{ rejected?: unknown, retry?: unknown }} */ (result)
  return REJECTION_REASONS.has(rejected) && (retry === undefined || (retry === true && rejected === 'credentials'))
}

/**
 * True for a Challenge that follows CONTRACT.SIGNIN-2, false otherwise.
 *
 * @param {unknown} result
 * @returns {result is import('./types.d.ts').Challenge}
 */
function isChallenge (result) {
  if (!isObject(result)) return false
  const { state, options } = /** @type {{ state?: unknown, options?: unknown }} */ (result)
  return typeof state === 'string' && areOptions(options)
}

const frozenField = (name, label, type) => Object.freeze({ name, label, type })

// CONTRACT.SIGNIN-14
const PASSWORD_SIGN_IN = Object.freeze([Object.freeze({
  id: 'password',
  label: 'Email and password',
  step: Object.freeze({
    kind: 'form',
    fields: Object.freeze([frozenField('email', 'Email', 'email'), frozenField('password', 'Password', 'password')])
  })
})])

/**
 * The first screen and the answering of an adapter that takes an email and a password (CONTRACT.SIGNIN-14).
 *
 * @param {(email: string, password: string) => Promise<import('./types.d.ts').Identity | import('./types.d.ts').Challenge | import('./types.d.ts').Rejection>} authenticate
 * @returns {Pick<import('./adapter.d.ts').Adapter, 'signIn' | 'respond'>}
 */
function passwordSignIn (authenticate) {
  return {
    signIn: PASSWORD_SIGN_IN,
    async respond ({ option, values }) {
      if (option !== 'password') throw new Error(`authentication/unknown-option: ${option}`)
      return await authenticate(values.email, values.password)
    }
  }
}

export { isRejection, isChallenge, passwordSignIn }
