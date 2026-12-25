import type { TextSearch } from '@genoacms/contracts/database'
import type { SearchableField } from '#lib/script/database/searchable.js'

interface SearchValue {
  field: string
  value: string
}
type SearchValues = SearchValue[]
type Entered = string | number | null

interface SearchInput {
  field: string
  label: string
  kind: 'text' | 'number' | 'value'
  textSearch?: TextSearch
}

interface SearchLayout {
  lead: SearchInput
  choices: SearchableField[]
  more: SearchInput[]
}

const PARAMETER_PREFIX = 'search.'

const MATCH_WORDING: Record<TextSearch['match'], string> = {
  prefix: 'starts with',
  contains: 'contains',
  words: 'has the words'
}

const HINTED: Record<TextSearch['match'], string> = {
  prefix: 'starts with this text',
  contains: 'contains this text',
  words: 'has all these words'
}

const REQUIRED: Record<TextSearch['match'], string> = {
  prefix: 'start with',
  contains: 'contain',
  words: 'have the words'
}

// COLLECTIONS.LIST-7
function searchValuesOf (address: URLSearchParams): SearchValues {
  const values = new Map<string, string>()
  for (const [name, value] of address) {
    if (!name.startsWith(PARAMETER_PREFIX)) continue
    const field = name.slice(PARAMETER_PREFIX.length)
    if (!values.has(field)) values.set(field, value)
  }
  return [...values].map(([field, value]) => ({ field, value }))
}

// COLLECTIONS.LIST-7
function filledIn (values: SearchValues, fields: SearchableField[]): SearchValues {
  const choices = new Set(fields.filter(field => field.kind === 'choice').map(field => field.name))
  return values
    .map(({ field, value }) => ({ field, value: choices.has(field) ? value : value.trim() }))
    .filter(({ value }) => value !== '')
}

const searchParameterNames = (address: URLSearchParams): string[] =>
  [...address.keys()].filter(name => name.startsWith(PARAMETER_PREFIX))

// COLLECTIONS.LIST-7
function addressWith (url: URL, values: SearchValues): string {
  const address = new URLSearchParams(url.searchParams)
  for (const name of searchParameterNames(address)) address.delete(name)
  for (const { field, value } of values) address.append(`${PARAMETER_PREFIX}${field}`, value)
  const query = address.toString()
  return query === '' ? url.pathname : `${url.pathname}?${query}`
}

const matchesCase = ({ textSearch }: SearchableField): boolean => textSearch?.ignoresCase === false

const matchedName = ({ name, textSearch }: SearchableField): string =>
  `${name} ${textSearch === undefined ? 'is' : MATCH_WORDING[textSearch.match]}`

// COLLECTIONS.LIST-7
const labelOf = (field: SearchableField): string =>
  `${matchedName(field)}${matchesCase(field) ? ', case-sensitive' : ''}`

// COLLECTIONS.LIST-7
const placeholderOf = (field: SearchableField): string => `${matchedName(field)}…`

// COLLECTIONS.LIST-7
function hintOf (field: SearchableField): string {
  if (field.textSearch === undefined) return ''
  const found = `Finds a ${field.name} that ${HINTED[field.textSearch.match]}.`
  return `${found}${matchesCase(field) ? ' Capital letters matter.' : ''} Press Enter to search.`
}

// COLLECTIONS.LIST-7
function requirementOf (field: SearchableField, text: string): string {
  if (field.textSearch === undefined) return ''
  const required = `${field.name} has to ${REQUIRED[field.textSearch.match]} “${text}”`
  return `${required}${matchesCase(field) ? ', with the same capital letters' : ''}.`
}

const inputOf = (field: SearchableField): SearchInput => ({
  field: field.name,
  label: labelOf(field),
  kind: field.kind === 'choice' ? 'value' : field.kind,
  ...(field.textSearch === undefined ? {} : { textSearch: field.textSearch })
})

// COLLECTIONS.LIST-7
function layoutOf (fields: SearchableField[], idField: string): SearchLayout {
  const documentId: SearchInput = { field: idField, label: 'Document id', kind: 'value' }
  const choices = fields.filter(field => field.kind === 'choice')
  const first = fields.find(field => field.kind === 'text')
  const others = fields.filter(field => field.kind !== 'choice' && field !== first).map(inputOf)
  return first === undefined
    ? { lead: documentId, choices, more: others }
    : { lead: inputOf(first), choices, more: [...others, documentId] }
}

export { searchValuesOf, filledIn, addressWith, labelOf, placeholderOf, hintOf, requirementOf, layoutOf }
export type { Entered, SearchValue, SearchValues, SearchInput, SearchLayout }
