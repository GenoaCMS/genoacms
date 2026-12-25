import { hasAnyPermissionOn, requirePermission } from '#lib/script/authorization/enforce.js'
import {
  permittedFields,
  projectDocument,
  mergeDocument,
  writableDocument
} from '#lib/script/authorization/fields.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { recordChange, recordSelection } from '#lib/script/activity/record.server.js'
import { allAtOnce, type SelectionOutcome } from '#lib/script/activity/selections.js'
import { WILDCARD } from '#lib/script/authorization/grants.js'
import {
  getCollectionReferences,
  getCollectionReference,
  getCollection,
  getTextSearch,
  getDocument,
  createDocument,
  updateDocument,
  deleteDocument
} from './database.server'
import { searchableFieldsOf, type SearchableField } from './searchable'
import { isDocumentNotFound } from '@genoacms/contracts/database'
import { checkQuery } from '@genoacms/contracts/database/query'
import { DocumentNotFoundError } from './errors'
import { validateDocument } from './validation'

/**
 * Database operations performed **by a user**.
 *
 * `database.server` is the primary service and stays unprivileged, matching the storage split: the
 * CMS lists collection definitions from `.genoacms/databases/<database>/collections/` at module
 * scope, before any request exists and so before any principal does.
 *
 * Every export here takes an `AuthContext` first and checks a permission before delegating, so
 * omitting the context is a *type error* and the check lives with the operation rather than
 * at the route. Each function is its primary counterpart with `User` in the name, so the two layers
 * are imported side by side without aliasing.
 *
 * Permissions are **collection-scoped**, so the resource is the collection name:
 * - `db:collection:read` — listing collections, reading a collection or a document
 * - `db:collection:write` — creating and updating documents
 * - `db:collection:delete` — deleting documents
 *
 * A `read` or `write` grant may additionally name **which fields** of the collection it covers, and
 * that restriction is applied here:
 *
 * - **Reads project after fetching.** Not every adapter supports server-side field selection, so
 *   unreadable fields are stripped in this layer, uniformly, before a document leaves it.
 * - **Writes merge against the stored record**, never replace it. A principal who cannot write a
 *   field must not be able to erase it by submitting a record without it — the omission is the
 *   absence of permission, not an instruction to clear the value.
 *
 * A principal whose grants name no fields is unrestricted, so masking changes nothing for anyone who
 * was not restricted in the first place. The rules themselves live in `authorization/fields`, pure
 * and tested without a database.
 */

type CollectionRef = Parameters<typeof getCollection>[0]
type DocumentRef = Parameters<typeof getDocument>[0]

const requireRead = (ctx: AuthContext, collection: string): void =>
  requirePermission(ctx, 'db:collection:read', collection)
const requireWrite = (ctx: AuthContext, collection: string): void =>
  requirePermission(ctx, 'db:collection:write', collection)
const requireDelete = (ctx: AuthContext, collection: string): void =>
  requirePermission(ctx, 'db:collection:delete', collection)

/**
 * The collections this principal holds some grant on, not every collection configured.
 *
 * Filters rather than denies, for the same reason the bucket list does: navigation should offer
 * only what the user could actually act on, rather than names that lead to a denial. Filtered on
 * **any** collection-scoped grant, matching the bucket catalog — a principal who may write a
 * collection but not read it must still see where their writes go.
 */
const getUserCollectionReferences = (ctx: AuthContext): string[] =>
  getCollectionReferences().filter(name => hasAnyPermissionOn(ctx, 'collection', name))

const getUserCollectionReference = async (ctx: AuthContext, name: string) => {
  requireRead(ctx, name)
  return await getCollectionReference(name)
}

/** The fields this principal may read, or write, on one collection. */
const readable = (ctx: AuthContext, collection: string) =>
  permittedFields(ctx, 'db:collection:read', collection)
const writable = (ctx: AuthContext, collection: string) =>
  permittedFields(ctx, 'db:collection:write', collection)

const isReadableField = (ctx: AuthContext, collection: string, field: string): boolean => {
  const fields = readable(ctx, collection)
  return fields === WILDCARD || fields.includes(field)
}

const queriedFields = (queryParams: Parameters<typeof getCollection>[1]): string[] =>
  [...queryParams?.where ?? [], ...queryParams?.search ?? []].map(({ field }) => field)

// COLLECTIONS.DOCUMENT-9
const requireReadableQuery = (
  ctx: AuthContext,
  reference: CollectionRef,
  queryParams: Parameters<typeof getCollection>[1]
): void => {
  const key = reference.primaryKey?.key
  const unreadable = queriedFields(queryParams).find(field => field !== key && !isReadableField(ctx, reference.name, field))
  if (unreadable !== undefined) throw new Error('documents/unreadable-field: ' + unreadable)
}

const withTextSearch = async (reference: CollectionRef, field: SearchableField): Promise<SearchableField> =>
  field.kind === 'text' ? { ...field, textSearch: await getTextSearch(reference, field.name) } : field

// COLLECTIONS.LIST-7, COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2
const getUserSearchableFields = async (ctx: AuthContext, reference: CollectionRef): Promise<SearchableField[]> => {
  requireRead(ctx, reference.name)
  const fields = searchableFieldsOf(reference).filter(({ name }) => isReadableField(ctx, reference.name, name))
  return await Promise.all(fields.map(async field => await withTextSearch(reference, field)))
}

const getUserCollection = async (
  ctx: AuthContext,
  reference: CollectionRef,
  queryParams?: Parameters<typeof getCollection>[1]
) => {
  requireRead(ctx, reference.name)
  checkQuery(queryParams, reference.primaryKey?.key)
  requireReadableQuery(ctx, reference, queryParams)

  const page = await getCollection(reference, queryParams)
  const fields = readable(ctx, reference.name)
  return {
    ...page,
    documents: page.documents.map(snapshot => ({
      ...snapshot,
      data: projectDocument(snapshot.data, fields)
    }))
  }
}

const getUserDocument = async (ctx: AuthContext, reference: DocumentRef) => {
  requireRead(ctx, reference.collection.name)

  const snapshot = await getDocument(reference)
  if (snapshot === undefined) return snapshot

  return { ...snapshot, data: projectDocument(snapshot.data, readable(ctx, reference.collection.name)) }
}

const withoutRequiredKey = (reference: CollectionRef) => {
  const schema = reference.schema as { required?: string[] }
  if (schema.required === undefined) return reference.schema
  return { ...schema, required: schema.required.filter(key => key !== reference.primaryKey.key) } as typeof reference.schema
}

const withoutKey = (reference: CollectionRef, data: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(data).filter(([field]) => field !== reference.primaryKey?.key))

const validateStored = (ctx: AuthContext, reference: CollectionRef, stored: Record<string, unknown>): void =>
  validateDocument(withoutRequiredKey(reference), withoutKey(reference, stored), readable(ctx, reference.name))

const create = async (
  ctx: AuthContext,
  reference: CollectionRef,
  document: Parameters<typeof createDocument>[1]
) => {
  requireWrite(ctx, reference.name)

  // Nothing is stored yet, so a field the principal may not write is not theirs to set.
  const permitted = writableDocument(document, writable(ctx, reference.name))
  validateStored(ctx, reference, permitted)
  return await createDocument(reference, permitted as typeof document)
}

const storedAfterUpdate = (
  stored: Record<string, unknown>,
  document: Record<string, unknown>,
  fields: ReturnType<typeof writable>
) => fields === WILDCARD ? { ...stored, ...document } : mergeDocument(stored, document, fields)

const writeUpdate = async (reference: DocumentRef, document: Parameters<typeof updateDocument>[1]) => {
  try {
    return await updateDocument(reference, document)
  } catch (error) {
    if (isDocumentNotFound(error)) throw new DocumentNotFoundError(reference.collection.name, reference.id)
    throw error
  }
}

const update = async (
  ctx: AuthContext,
  reference: DocumentRef,
  document: Parameters<typeof updateDocument>[1]
) => {
  requireWrite(ctx, reference.collection.name)

  // The stored record is read here and never returned: the values of unwritable fields are
  // preserved, not disclosed.
  const current = await getDocument(reference)
  if (current === undefined) throw new DocumentNotFoundError(reference.collection.name, reference.id)

  const fields = writable(ctx, reference.collection.name)
  validateStored(ctx, reference.collection, storedAfterUpdate(current.data, document, fields))

  return await writeUpdate(reference, writableDocument(document, fields) as typeof document)
}

const remove = async (ctx: AuthContext, reference: DocumentRef) => {
  requireDelete(ctx, reference.collection.name)
  return await deleteDocument(reference)
}

const createUserDocument = async (
  ctx: AuthContext,
  reference: CollectionRef,
  document: Parameters<typeof createDocument>[1]
) => await recordChange(ctx, 'document.create', created => ({ collection: reference.name, document: created.reference.id }), { collection: reference.name }, async () =>
  await create(ctx, reference, document))

const updateUserDocument = async (
  ctx: AuthContext,
  reference: DocumentRef,
  document: Parameters<typeof updateDocument>[1]
) => {
  const target = { collection: reference.collection.name, document: reference.id }
  return await recordChange(ctx, 'document.update', target, target, async () => await update(ctx, reference, document))
}

const deleteUserDocument = async (ctx: AuthContext, reference: DocumentRef) => {
  const target = { collection: reference.collection.name, documents: [reference.id] }
  return await recordChange(ctx, 'document.delete', target, target, async () => await remove(ctx, reference))
}

/** Deletes the documents all at once and records the selection (ACTIVITY.RECORD-2). */
const deleteUserDocuments = async (ctx: AuthContext, collection: DocumentRef['collection'], ids: string[]): Promise<SelectionOutcome<string>> => {
  const outcome = await allAtOnce(ids, async id => await remove(ctx, { collection, id }))
  await recordSelection(ctx, 'document.delete', documents => ({ collection: collection.name, documents }), outcome)
  return outcome
}

export {
  getUserCollectionReferences,
  getUserCollectionReference,
  getUserSearchableFields,
  getUserCollection,
  getUserDocument,
  createUserDocument,
  updateUserDocument,
  deleteUserDocument,
  deleteUserDocuments
}
