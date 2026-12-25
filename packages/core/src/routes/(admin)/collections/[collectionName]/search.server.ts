import { error } from '@sveltejs/kit'
import type { Condition, QueryParams, SearchTerm } from '@genoacms/contracts/database'
import { checkValues } from '@genoacms/contracts/database/query'
import type { SearchableField } from '#lib/script/database/searchable.js'
import { filledIn, type SearchValue, type SearchValues } from './search.js'

type RefusalCode = 'unsearchable-field' | 'invalid-search'
type Query = Pick<QueryParams, 'where' | 'search'>
type FieldsByName = ReadonlyMap<string, SearchableField>

/** A search that the listing refuses before any document is read (COLLECTIONS.LIST-7, COLLECTIONS.LIST-9). */
class SearchRefusal extends Error {
  constructor (readonly code: RefusalCode, readonly field?: string) {
    super(field === undefined ? code : `${code}: ${field}`)
    this.name = 'SearchRefusal'
  }
}

interface ListingSearch {
  values: SearchValues
  query: Query
}

const isSearchValue = (entry: unknown): entry is SearchValue => {
  const candidate = entry as Partial<Record<keyof SearchValue, unknown>> | null | undefined
  return typeof candidate?.field === 'string' && typeof candidate.value === 'string'
}

// COLLECTIONS.LIST-9
function searchValuesFrom (values: unknown): SearchValues {
  if (values === undefined) return []
  const entries: unknown[] | undefined = Array.isArray(values) ? Array.from(values) : undefined
  if (entries === undefined || !entries.every(isSearchValue)) throw new SearchRefusal('invalid-search')
  return entries
}

// COLLECTIONS.LIST-7
function requireSearchable (values: SearchValues, fields: FieldsByName, key: string): void {
  const unsearchable = values.find(({ field }) => field !== key && !fields.has(field))
  if (unsearchable !== undefined) throw new SearchRefusal('unsearchable-field', unsearchable.field)
}

// COLLECTIONS.LIST-7, CONTRACT.DATABASE-2
function isHoldable (value: unknown): boolean {
  try {
    checkValues({ value })
    return true
  } catch {
    return false
  }
}

function holdable<T> (value: T, field: string): T {
  if (!isHoldable(value)) throw new SearchRefusal('invalid-search', field)
  return value
}

function offeredOption ({ field, value }: SearchValue, options: SearchableField['options']): unknown {
  const option = options.find(candidate => String(candidate) === value)
  if (option === undefined) throw new SearchRefusal('invalid-search', field)
  return option
}

function equalValueOf (searched: SearchValue, field: SearchableField | undefined): unknown {
  if (field?.kind === 'choice') return offeredOption(searched, field.options)
  return field?.kind === 'number' ? Number(searched.value) : searched.value
}

const conditionOf = (searched: SearchValue, field: SearchableField | undefined): Condition => ({
  field: searched.field,
  operator: '==',
  value: holdable(equalValueOf(searched, field), searched.field) as Condition['value']
})

const termOf = ({ field, value }: SearchValue): SearchTerm => ({ field, text: holdable(value, field) })

function queryOf (values: SearchValues, fields: FieldsByName): Query {
  const isText = ({ field }: SearchValue): boolean => fields.get(field)?.kind === 'text'
  const search = values.filter(isText).map(termOf)
  const where = values.filter(value => !isText(value)).map(value => conditionOf(value, fields.get(value.field)))
  return { ...(where.length === 0 ? {} : { where }), ...(search.length === 0 ? {} : { search }) }
}

// COLLECTIONS.LIST-7, COLLECTIONS.LIST-9
function readSearch (values: unknown, fields: SearchableField[], key: string): ListingSearch {
  const searched = filledIn(searchValuesFrom(values), fields)
  const byName = new Map(fields.map(field => [field.name, field]))
  requireSearchable(searched, byName, key)
  return { values: searched, query: queryOf(searched, byName) }
}

/** `readSearch`, with a refusal answered as HTTP 400 (COLLECTIONS.LIST-7, COLLECTIONS.LIST-9). */
function readRequestedSearch (values: unknown, fields: SearchableField[], key: string): ListingSearch {
  try {
    return readSearch(values, fields, key)
  } catch (caught) {
    if (caught instanceof SearchRefusal) error(400, caught.message)
    throw caught
  }
}

export { SearchRefusal, readSearch, readRequestedSearch }
export type { ListingSearch }
