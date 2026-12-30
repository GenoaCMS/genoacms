import { PermissionDeniedError, requirePermission } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { WILDCARD } from '#lib/script/authorization/grants.js'
import { getCollectionReference, getDocument } from '#lib/script/database/database.server.js'
import { collectionFields } from '#lib/script/database/fields.js'
import { asSchemaObject } from '#lib/script/schema.js'
import type { DocumentReferenceValue } from '#lib/script/components/componentHeader/attribute/types.js'
import type { CollectionReference } from '@genoacms/contracts/database'
import { fieldKindOf, type FieldKind } from '#lib/script/database/fieldKind.js'
import { CompositionEditError, type AddedReference } from './edits'
import type { ComponentNode } from './entry/types'

interface DocumentField {
  name: string
  kind: FieldKind
  value: unknown
}

/** A reference with what reading its document answered. */
type ReferencedDocument = DocumentReferenceValue & (
  | { state: 'found', fields: DocumentField[] }
  | { state: 'absent' }
  | { state: 'no-collection' }
  | { state: 'failed', message: string }
)

// COMPONENTS.COMPOSITION-15, COMPONENTS.COMPOSITION-17
interface DocumentAccess {
  collection: (name: string) => Promise<CollectionReference>
  document: (reference: Parameters<typeof getDocument>[0]) => Promise<{ data: object } | undefined>
}

const isCollectionNotFound = (error: unknown): boolean =>
  error instanceof Error && error.message === 'collection/not-found'

// COMPONENTS.COMPOSITION-14
function requireCollectionRead (ctx: AuthContext, collection: string): void {
  if (collection === WILDCARD) throw new PermissionDeniedError(ctx.subject, 'db:collection:read', WILDCARD)
  requirePermission(ctx, 'db:collection:read', collection)
}

function firstIntoEachCollection (added: AddedReference[]): AddedReference[] {
  const first = new Map<string, AddedReference>()
  for (const reference of added) {
    if (!first.has(reference.collection)) first.set(reference.collection, reference)
  }
  return [...first.values()]
}

async function requireCollection ({ attributeUid, collection }: AddedReference): Promise<void> {
  try {
    await getCollectionReference(collection)
  } catch (error) {
    if (!isCollectionNotFound(error)) throw error
    throw new CompositionEditError('compositions/invalid-value', `compositions/invalid-value: ${attributeUid}: no collection ${collection}`)
  }
}

// COMPONENTS.COMPOSITION-14
async function requireReadableNewReferences (ctx: AuthContext, added: AddedReference[]): Promise<void> {
  const references = firstIntoEachCollection(added)
  for (const { collection } of references) requireCollectionRead(ctx, collection)
  for (const reference of references) await requireCollection(reference)
}

// COMPONENTS.COMPOSITION-17
function documentFields (reference: CollectionReference, data: Record<string, unknown>): DocumentField[] {
  const properties = reference.schema.properties ?? {}
  return collectionFields(reference)
    .filter(name => Object.hasOwn(data, name))
    .map(name => ({ name, kind: fieldKindOf(asSchemaObject(properties[name]) ?? {}), value: data[name] }))
}

function failedRead (reference: DocumentReferenceValue, error: unknown): ReferencedDocument {
  if (isCollectionNotFound(error)) return { ...reference, state: 'no-collection' }
  return { ...reference, state: 'failed', message: error instanceof Error ? error.message : String(error) }
}

async function readThrough (access: DocumentAccess, reference: DocumentReferenceValue): Promise<ReferencedDocument> {
  const collection = await access.collection(reference.collection)
  const snapshot = await access.document({ collection, id: reference.id })
  if (snapshot === undefined) return { ...reference, state: 'absent' }
  return { ...reference, state: 'found', fields: documentFields(collection, snapshot.data as Record<string, unknown>) }
}

/** COMPONENTS.COMPOSITION-15, COMPONENTS.COMPOSITION-17: a failure to read is an answer; a permission denial is thrown. */
async function referencedDocument (access: DocumentAccess, { collection, id }: DocumentReferenceValue): Promise<ReferencedDocument> {
  const reference = { collection, id }
  try {
    return await readThrough(access, reference)
  } catch (error) {
    if (error instanceof PermissionDeniedError) throw error
    return failedRead(reference, error)
  }
}

const isReference = (entry: unknown): entry is DocumentReferenceValue => {
  if (typeof entry !== 'object' || entry === null) return false
  const { collection, id } = entry as Record<string, unknown>
  return typeof collection === 'string' && typeof id === 'string'
}

// COMPONENTS.COMPOSITION-15
const storedReferences = (value: unknown): DocumentReferenceValue[] =>
  Array.isArray(value) ? value.filter(isReference) : []

const referencesOf = (node: ComponentNode): DocumentReferenceValue[] =>
  Object.values(node.data)
    .filter(data => data.type === 'documentReference')
    .flatMap(data => storedReferences(data.value))

// COMPONENTS.COMPOSITION-15, COMPONENTS.D-25
async function readReferencedDocuments (node: ComponentNode): Promise<ReferencedDocument[]> {
  const unrestricted: DocumentAccess = { collection: getCollectionReference, document: getDocument }
  return await Promise.all(referencesOf(node).map(async reference => await referencedDocument(unrestricted, reference)))
}

export { requireCollectionRead, requireReadableNewReferences, documentFields, referencedDocument, readReferencedDocuments }
export type { DocumentField, ReferencedDocument }
