const OPERATORS = ['==', '!=', '<', '<=', '>', '>=']
const UNKNOWN_PAGE_TOKEN = 'database/invalid-query: unknown page token'

/**
 * @param {string} reason
 * @returns {never}
 */
const refuseQuery = (reason) => {
  throw new Error(`database/invalid-query: ${reason}`)
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
const isComparable = (value) =>
  value === null ||
  typeof value === 'string' ||
  typeof value === 'boolean' ||
  (typeof value === 'number' && Number.isFinite(value))

/**
 * @param {unknown} condition
 * @param {number} index
 */
const checkCondition = (condition, index) => {
  const candidate = /** @type {{ field?: unknown, operator?: unknown, value?: unknown } | null} */ (condition)
  if (typeof candidate !== 'object' || candidate === null) refuseQuery(`where[${index}] is not a condition`)
  if (typeof candidate?.field !== 'string') refuseQuery(`where[${index}].field is not a string`)
  if (!OPERATORS.includes(/** @type {string} */ (candidate?.operator))) refuseQuery(`where[${index}].operator is not one of ${OPERATORS.join(' ')}`)
  if (!isComparable(candidate?.value)) refuseQuery(`where[${index}].value is not a string, a finite number, a boolean or null`)
}

/**
 * @param {string} text
 * @returns {boolean}
 */
const isHoldableString = (text) => text.isWellFormed() && !text.includes('\u0000')

/**
 * @param {unknown} term
 * @param {number} index
 * @param {string | undefined} key
 */
const checkTerm = (term, index, key) => {
  const candidate = /** @type {{ field?: unknown, text?: unknown } | null} */ (term)
  if (typeof candidate !== 'object' || typeof candidate?.field !== 'string' || typeof candidate.text !== 'string') refuseQuery(`search[${index}] is not a search term`)
  const { field, text } = /** @type {import('./types.d.ts').SearchTerm} */ (candidate)
  if (text === '' || !isHoldableString(text)) refuseQuery(`search[${index}].text is not a searchable text`)
  if (field === key) refuseQuery(`search[${index}].field is the key`)
}

const PARAMETER_NAMES = ['where', 'search', 'limit', 'pageToken']
const LIMIT_MAXIMUM = 1000
const SMALLEST_MAGNITUDE = 1e-130
const LARGEST_MAGNITUDE = 1e126

/**
 * @param {unknown} value
 * @returns {boolean}
 */
const isPlainObject = (value) => {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * @param {unknown[]} array
 * @returns {boolean}
 */
const isDense = (array) => Object.keys(array).length === array.length

/**
 * @param {unknown} list
 * @param {string} name
 * @param {(item: unknown, index: number) => void} checkItem
 */
const checkList = (list, name, checkItem) => {
  if (list === undefined) return
  if (!Array.isArray(list) || !isDense(list)) refuseQuery(`${name} is not a dense array`)
  const items = /** @type {unknown[]} */ (list)
  items.forEach(checkItem)
}

/**
 * CONTRACT.DATABASE-8: throws Error('database/invalid-query: <reason>') unless params match the types.
 *
 * @param {import('./types.d.ts').QueryParams | undefined} params
 * @param {string} [key] the key field, which no search term may name
 */
function checkQuery (params, key) {
  if (params === undefined) return
  if (!isPlainObject(params)) refuseQuery('the parameters are not an object')
  const unknown = Object.keys(params).find(name => !PARAMETER_NAMES.includes(name))
  if (unknown !== undefined) refuseQuery(`unknown parameter ${unknown}`)
  const { where, search, limit, pageToken } = params
  checkList(where, 'where', checkCondition)
  checkList(search, 'search', (term, index) => checkTerm(term, index, key))
  if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1 && limit <= LIMIT_MAXIMUM)) refuseQuery(`limit is not an integer from 1 to ${LIMIT_MAXIMUM}`)
  if (pageToken !== undefined && typeof pageToken !== 'string') refuseQuery('pageToken is not a string')
}

/**
 * @param {number} number
 * @returns {boolean}
 */
const isHoldableNumber = (number) =>
  Number.isFinite(number) &&
  (number === 0 || (Math.abs(number) >= SMALLEST_MAGNITUDE && Math.abs(number) <= LARGEST_MAGNITUDE))

/**
 * @param {unknown} value
 * @returns {boolean}
 */
const isHoldableScalar = (value) =>
  value === null ||
  typeof value === 'boolean' ||
  (typeof value === 'string' && isHoldableString(value)) ||
  (typeof value === 'number' && isHoldableNumber(value))

/**
 * @param {string} path
 * @returns {never}
 */
const refuseValue = (path) => {
  throw new Error(`database/unsupported-value: ${path}`)
}

/**
 * @param {unknown[]} array
 * @param {string} path
 * @param {object[]} ancestors
 */
const checkItems = (array, path, ancestors) => {
  if (!isDense(array)) refuseValue(path)
  array.forEach((item, index) => {
    if (Array.isArray(item)) refuseValue(`${path}.${index}`)
    checkValue(item, `${path}.${index}`, ancestors)
  })
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {object[]} ancestors
 */
function checkValue (value, path, ancestors) {
  if (isHoldableScalar(value)) return
  if (typeof value !== 'object' || value === null || ancestors.includes(value)) refuseValue(path)
  if (Array.isArray(value)) return checkItems(value, path, [...ancestors, value])
  if (!isPlainObject(value)) refuseValue(path)
  checkFields(/** @type {Record<string, unknown>} */ (value), `${path}.`, [...ancestors, value])
}

/**
 * @param {Record<string, unknown>} fields
 * @param {string} prefix
 * @param {object[]} ancestors
 */
function checkFields (fields, prefix, ancestors) {
  for (const [name, value] of Object.entries(fields)) {
    if (value !== undefined) checkValue(value, `${prefix}${name}`, ancestors)
  }
}

/**
 * CONTRACT.DATABASE-2: throws Error('database/unsupported-value: <path>') for the first value that is not
 * held by every store.
 *
 * @param {Record<string, unknown>} data
 */
function checkValues (data) {
  checkFields(data, '', [data])
}

/**
 * @param {string | number | boolean} left
 * @param {string | number | boolean} right
 * @returns {number}
 */
const compare = (left, right) => {
  if (typeof left === 'string') return Buffer.compare(Buffer.from(left), Buffer.from(/** @type {string} */ (right)))
  return Number(left) - Number(right)
}

/**
 * @param {import('./types.d.ts').Condition['operator']} operator
 * @param {number} order
 * @returns {boolean}
 */
const holdsFor = (operator, order) => {
  switch (operator) {
    case '==': return order === 0
    case '!=': return order !== 0
    case '<': return order < 0
    case '<=': return order <= 0
    case '>': return order > 0
    default: return order >= 0
  }
}

/**
 * @param {Record<string, unknown>} data
 * @param {import('./types.d.ts').Condition} condition
 * @returns {boolean}
 */
const matchesCondition = (data, { field, operator, value }) => {
  const stored = Object.hasOwn(data, field) ? data[field] : undefined
  if (stored === undefined || typeof stored !== typeof value) return false
  if (value === null) return stored === null && operator === '=='
  if (stored === null) return false
  return holdsFor(operator, compare(/** @type {string} */ (stored), /** @type {string} */ (value)))
}

/**
 * CONTRACT.DATABASE-9: whether data (with its key field) matches every condition. For adapters that filter in
 * process.
 *
 * @param {Record<string, unknown>} data
 * @param {import('./types.d.ts').Condition[]} conditions
 * @returns {boolean}
 */
function matches (data, conditions) {
  return conditions.every(condition => matchesCondition(data, condition))
}

const WORD_SEPARATORS = /[^\p{L}\p{N}\p{M}]+/u

/**
 * @param {string} text
 * @returns {string[]}
 */
const wordsOf = (text) => text.split(WORD_SEPARATORS).filter(word => word !== '')

/**
 * @param {string} stored
 * @param {string} text
 * @returns {boolean}
 */
const holdsWords = (stored, text) => {
  const sought = wordsOf(text)
  const held = wordsOf(stored)
  return sought.length > 0 && sought.every(word => held.includes(word))
}

/** @type {Record<import('./types.d.ts').TextSearch['match'], (stored: string, text: string) => boolean>} */
const TEXT_MATCHES = {
  prefix: (stored, text) => stored.startsWith(text),
  contains: (stored, text) => stored.includes(text),
  words: holdsWords
}

/**
 * @param {string} text
 * @returns {string}
 */
const foldedAsciiCase = (text) => text.replace(/[A-Z]/g, letter => letter.toLowerCase())

/**
 * @param {string} stored
 * @param {string} text
 * @param {import('./types.d.ts').TextSearch} textSearch
 * @returns {boolean}
 */
const matchesText = (stored, text, { match, ignoresCase }) =>
  ignoresCase ? TEXT_MATCHES[match](foldedAsciiCase(stored), foldedAsciiCase(text)) : TEXT_MATCHES[match](stored, text)

/**
 * @param {Record<string, unknown>} data
 * @param {import('./types.d.ts').SearchTerm} term
 * @param {(field: string) => import('./types.d.ts').TextSearch} textSearch
 * @returns {boolean}
 */
const matchesTerm = (data, { field, text }, textSearch) => {
  const stored = Object.hasOwn(data, field) ? data[field] : undefined
  return typeof stored === 'string' && matchesText(stored, text, textSearch(field))
}

/**
 * CONTRACT.DATABASE-13: whether data matches every search term as textSearch says. For adapters that filter in
 * process.
 *
 * @param {Record<string, unknown>} data
 * @param {import('./types.d.ts').SearchTerm[]} search
 * @param {(field: string) => import('./types.d.ts').TextSearch} textSearch
 * @returns {boolean}
 */
function matchesSearch (data, search, textSearch) {
  return search.every(term => matchesTerm(data, term, textSearch))
}

const LAST_CHARACTER = '\u{10FFFF}'
const LAST_BEFORE_SURROGATES = 0xD7FF
const FIRST_AFTER_SURROGATES = 0xE000

/**
 * @param {string} character
 * @returns {string}
 */
const nextCharacter = (character) => {
  const codePoint = /** @type {number} */ (character.codePointAt(0))
  return String.fromCodePoint(codePoint === LAST_BEFORE_SURROGATES ? FIRST_AFTER_SURROGATES : codePoint + 1)
}

/**
 * @param {string} text
 * @returns {string | undefined}
 */
const boundOfPrefix = (text) => {
  const characters = [...text]
  while (characters.at(-1) === LAST_CHARACTER) characters.pop()
  const last = characters.pop()
  return last === undefined ? undefined : characters.join('') + nextCharacter(last)
}

/**
 * CONTRACT.DATABASE-13: the conditions a prefix term means: `>= text`, and `<` the string after every string
 * that starts with it.
 *
 * @param {import('./types.d.ts').SearchTerm} term
 * @returns {import('./types.d.ts').Condition[]}
 */
function prefixConditions ({ field, text }) {
  /** @type {import('./types.d.ts').Condition} */
  const atLeast = { field, operator: '>=', value: text }
  const bound = boundOfPrefix(text)
  return bound === undefined ? [atLeast] : [atLeast, { field, operator: '<', value: bound }]
}

/**
 * CONTRACT.DATABASE-10: an opaque page token, base64url of the JSON of a value.
 *
 * @param {unknown} value
 * @returns {string}
 */
function encodeToken (value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

/**
 * CONTRACT.DATABASE-8: throws Error('database/invalid-query: unknown page token') for what encodeToken did not
 * issue.
 *
 * @param {unknown} token
 * @returns {any}
 */
function decodeToken (token) {
  if (typeof token !== 'string' || token === '') throw new Error(UNKNOWN_PAGE_TOKEN)
  try {
    const value = JSON.parse(Buffer.from(token, 'base64url').toString())
    if (encodeToken(value) !== token) throw new Error(UNKNOWN_PAGE_TOKEN)
    return value
  } catch {
    throw new Error(UNKNOWN_PAGE_TOKEN)
  }
}

export {
  checkQuery,
  checkValues,
  matches,
  matchesSearch,
  prefixConditions,
  encodeToken,
  decodeToken
}
