import type { CollectionReference } from '@genoacms/contracts/database'
import type { InputValue, ObjectValue } from '#lib/components/editors/types.js'
import { asSchemaObject, type SchemaObject } from '#lib/script/schema.js'
import { fieldKindOf, type FieldKind } from '#lib/script/database/fieldKind.js'

const MINIMAL_SCALARS: Partial<Record<FieldKind, InputValue>> = {
  uuid: '',
  text: '',
  markdown: '',
  string: '',
  number: 0,
  boolean: false,
  list: [],
  references: [],
  files: []
}

const cloned = (value: InputValue): InputValue => value === undefined ? undefined : structuredClone(value)

const discriminatorOf = (schema: SchemaObject): string | undefined => schema.discriminator?.propertyName

const firstVariant = (schema: SchemaObject): SchemaObject | undefined => asSchemaObject(schema.oneOf?.[0])

const propertiesOf = (schema: SchemaObject): Array<[string, SchemaObject]> =>
  Object.entries(schema.properties ?? {}).flatMap(([name, property]) => {
    const propertySchema = asSchemaObject(property)
    return propertySchema === undefined ? [] : [[name, propertySchema] as [string, SchemaObject]]
  })

const withoutAbsent = (entries: Array<[string, InputValue]>): ObjectValue =>
  Object.fromEntries(entries.filter(([, value]) => value !== undefined)) as ObjectValue

// COLLECTIONS.EDITOR-5
function seededField (schema: SchemaObject): InputValue {
  if (schema.default !== undefined) return cloned(schema.default as InputValue)
  if (schema.const !== undefined) return cloned(schema.const as InputValue)
  if (fieldKindOf(schema) !== 'object') return undefined
  const object = seededObject(schema)
  return Object.keys(object).length === 0 ? undefined : object
}

// COLLECTIONS.EDITOR-5, COLLECTIONS.EDITOR-11
function seededObject (schema: SchemaObject): ObjectValue {
  const variant = discriminatorOf(schema) === undefined ? undefined : firstVariant(schema)
  const source = variant ?? schema
  return withoutAbsent(propertiesOf(source).map(([name, property]) => [name, seededField(property)]))
}

// COLLECTIONS.EDITOR-11
function seedItemValue (schema: SchemaObject): InputValue {
  if (schema.default !== undefined) return cloned(schema.default as InputValue)
  const kind = fieldKindOf(schema)
  if (kind === 'object') return seededObject(schema)
  return cloned(MINIMAL_SCALARS[kind])
}

// COLLECTIONS.EDITOR-5
function seedDocumentDefaults (schema: CollectionReference['schema']): ObjectValue {
  return seededObject(schema as SchemaObject)
}

// COLLECTIONS.EDITOR-5, COLLECTIONS.EDITOR-7, COLLECTIONS.EDITOR-8
function withField (record: ObjectValue, name: string, value: InputValue): ObjectValue {
  const next = { ...record }
  if (value === undefined) delete next[name]
  else next[name] = value
  return next
}

export { seedDocumentDefaults, seedItemValue, withField }
