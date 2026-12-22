/**
 * A JSON Schema object. The contract carries schemas and never validates them, so it names the
 * keywords code reads and admits every other.
 */
interface JsonSchema {
  type?: string | string[]
  properties?: Record<string, JsonSchema>
  [keyword: string]: unknown
}

interface CollectionReference {
  name: string
  primaryKey: {
    key: string,
    schema: JsonSchema
  },
  schema: JsonSchema
  uiSchema?: CollectionUiSchema
}
/** How the CMS shows each field and whether it can be searched, keyed by field name. Adapters ignore it. */
type CollectionUiSchema = Record<string, { showPreview?: boolean, searchable?: boolean }>
interface DocumentReference<C extends CollectionReference> {
  collection: C
  id: string
}
type Comparable = string | number | boolean | null
interface Condition {
  field: string
  operator: '==' | '!=' | '<' | '<=' | '>' | '>='
  value: Comparable
}
/** A text that `field` is searched for, matched as the adapter's `textSearch` declares. */
interface SearchTerm {
  field: string
  text: string
}
/** How an adapter matches a search term on a field. */
interface TextSearch {
  match: 'prefix' | 'contains' | 'words'
  ignoresCase: boolean
}
interface QueryParams {
  where?: Condition[]
  search?: SearchTerm[]
  limit?: number
  pageToken?: string
}
type Document<C extends CollectionReference = CollectionReference> = Record<keyof C['schema'], C['schema'][keyof C['schema']]>
interface DocumentSnapshot<C extends CollectionReference> {
  reference: DocumentReference<C>
  data: Document<C>
}
interface UpdateSnapshot<C extends CollectionReference> extends Omit<DocumentSnapshot<C>, 'data'> {
  data: Partial<Document<C>>
}
interface CollectionPage<C extends CollectionReference> {
  documents: Array<DocumentSnapshot<C>>
  next?: string
}

export type {
  JsonSchema,
  CollectionReference,
  CollectionUiSchema,
  DocumentReference,
  Comparable,
  Condition,
  SearchTerm,
  TextSearch,
  QueryParams,
  Document,
  DocumentSnapshot,
  UpdateSnapshot,
  CollectionPage
}
