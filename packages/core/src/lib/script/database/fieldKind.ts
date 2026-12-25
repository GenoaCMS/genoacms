import { asSchemaObject, type SchemaObject } from '#lib/script/schema.js'
import type { InputValue } from '#lib/components/editors/types.js'

type FieldKind =
  | 'reference'
  | 'uuid'
  | 'text'
  | 'markdown'
  | 'enum'
  | 'string'
  | 'number'
  | 'boolean'
  | 'references'
  | 'files'
  | 'file'
  | 'list'
  | 'object'
  | 'const'
  | 'unsupported'

const LABELLABLE_KINDS: ReadonlySet<FieldKind> = new Set(['uuid', 'text', 'string', 'number', 'boolean'])
const COMPACT_KINDS: ReadonlySet<FieldKind> = new Set(['uuid', 'enum', 'string', 'number', 'boolean', 'reference', 'file'])

const NULL_TYPE = 'null'

// COLLECTIONS.EDITOR-4
function nonNullType (schema: SchemaObject): string | undefined {
  if (!Array.isArray(schema.type)) return schema.type
  const types = schema.type.filter((type) => type !== NULL_TYPE)
  return types.length === 1 ? types[0] : undefined
}

// COLLECTIONS.EDITOR-4, COLLECTIONS.EDITOR-7
const isIntegerSchema = (schema: SchemaObject): boolean => nonNullType(schema) === 'integer'

// COLLECTIONS.CATALOG-5, COLLECTIONS.EDITOR-6
const referenceTarget = (schema: SchemaObject | undefined): string | undefined => {
  const target = (schema as Record<string, unknown> | undefined)?.['x-reference']
  return typeof target === 'string' ? target : undefined
}

// COLLECTIONS.EDITOR-4
function fieldKindOf (schema: SchemaObject): FieldKind {
  const items = asSchemaObject(schema.items)
  const type = nonNullType(schema)
  if (schema.title === 'reference') return 'reference'
  if (type === 'string' && schema.format === 'uuid') return 'uuid'
  if (type === 'string' && schema.format === 'text') return 'text'
  if (type === 'string' && schema.format === 'markdown') return 'markdown'
  if (Array.isArray(schema.enum)) return 'enum'
  if (type === 'string') return 'string'
  if (type === 'number' || type === 'integer') return 'number'
  if (type === 'boolean') return 'boolean'
  if (type === 'array' && items?.title === 'reference') return 'references'
  if (type === 'array' && items?.title === 'storageResource') return 'files'
  if (schema.title === 'storageResource') return 'file'
  if (type === 'array') return 'list'
  if (type === 'object') return 'object'
  if (schema.const !== undefined) return 'const'
  return 'unsupported'
}

const isLabellable = (kind: FieldKind): boolean => LABELLABLE_KINDS.has(kind)

const isCompact = (kind: FieldKind): boolean => COMPACT_KINDS.has(kind)

const isHidden = (kind: FieldKind): boolean => kind === 'const' || kind === 'unsupported'

const countOf = (value: InputValue): number => Array.isArray(value) ? value.length : 0

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`

function limitedCount (count: number, maxItems: number | undefined, noun: string): string {
  if (!maxItems) return plural(count, noun)
  return `${count} of ${plural(maxItems, noun)}`
}

function fieldHint (kind: FieldKind, schema: SchemaObject, value: InputValue): string {
  const items = asSchemaObject(schema.items)
  switch (kind) {
    case 'reference': return `→ ${referenceTarget(schema) ?? 'document'}`
    case 'references': return `${limitedCount(countOf(value), schema.maxItems, 'document')} · ${referenceTarget(items) ?? ''}`
    case 'files': return limitedCount(countOf(value), schema.maxItems, 'file')
    case 'file': return 'file'
    case 'list': return limitedCount(countOf(value), schema.maxItems, 'item')
    case 'uuid': return 'UUID'
    case 'text': return 'long text'
    case 'markdown': return 'markdown'
    case 'enum': return 'choice'
    case 'number': return 'number'
    default: return ''
  }
}

export {
  fieldKindOf,
  isIntegerSchema,
  referenceTarget,
  fieldHint,
  isLabellable,
  isCompact,
  isHidden
}
export type { FieldKind }
