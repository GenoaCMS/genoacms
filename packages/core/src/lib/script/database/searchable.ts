import type { CollectionReference, TextSearch } from '@genoacms/contracts/database'
import { asSchemaObject, type SchemaObject } from '#lib/script/schema.js'
import { fieldKindOf, type FieldKind } from './fieldKind.js'
import { collectionFields } from './fields.js'

type SearchKind = 'text' | 'choice' | 'number' | 'value'
type SearchOption = string | number | boolean

interface SearchableField {
  name: string
  kind: SearchKind
  options: SearchOption[]
  textSearch?: TextSearch
}

// COLLECTIONS.CATALOG-4
const SEARCH_KINDS: Partial<Record<FieldKind, SearchKind>> = {
  string: 'text',
  text: 'text',
  markdown: 'text',
  uuid: 'value',
  enum: 'choice',
  number: 'number',
  boolean: 'choice'
}

const BOOLEAN_OPTIONS: SearchOption[] = [true, false]

const isMarked = (reference: CollectionReference, name: string): boolean =>
  reference.uiSchema?.[name]?.searchable === true && name !== reference.primaryKey.key

const fieldSchemaOf = (reference: CollectionReference, name: string): SchemaObject =>
  asSchemaObject(reference.schema.properties?.[name]) ?? {}

function fieldKindIn (reference: CollectionReference, name: string): FieldKind {
  if (!collectionFields(reference).includes(name)) return 'unsupported'
  return fieldKindOf(fieldSchemaOf(reference, name))
}

const searchKindIn = (reference: CollectionReference, name: string): SearchKind | undefined =>
  SEARCH_KINDS[fieldKindIn(reference, name)]

const isOption = (option: unknown): option is SearchOption =>
  (typeof option === 'string' && option !== '') || typeof option === 'number' || typeof option === 'boolean'

// COLLECTIONS.LIST-7
function firstOfEachText (options: SearchOption[]): SearchOption[] {
  const byText = new Map<string, SearchOption>()
  for (const option of options) {
    if (!byText.has(String(option))) byText.set(String(option), option)
  }
  return [...byText.values()]
}

function optionsOf (schema: SchemaObject): SearchOption[] {
  if (fieldKindOf(schema) === 'boolean') return BOOLEAN_OPTIONS
  const declared: unknown[] = Array.isArray(schema.enum) ? schema.enum : []
  return firstOfEachText(declared.filter(isOption))
}

function searchableFieldOf (reference: CollectionReference, name: string): SearchableField[] {
  const kind = searchKindIn(reference, name)
  if (kind === undefined) return []
  const options = kind === 'choice' ? optionsOf(fieldSchemaOf(reference, name)) : []
  return [{ name, kind, options }]
}

/** Throws `collection/unsearchable-field: <collection>.<field>` for the first marked field that cannot be searched (COLLECTIONS.CATALOG-4). */
function requireSearchableFields (reference: CollectionReference): void {
  const unsearchable = Object.keys(reference.uiSchema ?? {})
    .filter(name => isMarked(reference, name))
    .find(name => searchKindIn(reference, name) === undefined)
  if (unsearchable !== undefined) throw new Error(`collection/unsearchable-field: ${reference.name}.${unsearchable}`)
}

/** The fields marked searchable, without the key field, in the schema's order (COLLECTIONS.CATALOG-4). */
function searchableFieldsOf (reference: CollectionReference): Array<Omit<SearchableField, 'textSearch'>> {
  return collectionFields(reference)
    .filter(name => isMarked(reference, name))
    .flatMap(name => searchableFieldOf(reference, name))
}

export { requireSearchableFields, searchableFieldsOf }
export type { SearchKind, SearchOption, SearchableField }
