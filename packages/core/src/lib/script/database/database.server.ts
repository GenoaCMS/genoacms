import { building } from '$app/env'
import type { Adapter, CollectionReference, TextSearch } from '@genoacms/contracts/database'
import type { DocumentType } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { readSignedDocument } from '#lib/script/signing/signedDocument.server.js'
import { isNotFound } from '@genoacms/contracts/storage'
import { callingService } from '../failingService.server'
import { defaultBucketId, fullyQualifiedNameToFilename, getObjectJSON, listWholeDirectory } from '../storage/storage.server'
import { getCollections, getDatabaseNames, adapterForCollection, adapterForDatabase } from './providers.server'
import { requireSearchableFields } from './searchable'

const COLLECTION_DEFINITION_DOCUMENT: DocumentType = 'genoacms.collectionDefinition.v1'

const collectionsDirectoryOf = (database: string): string => `.genoacms/databases/${database}/collections/`
const definitionPath = (database: string, name: string): string => `${collectionsDirectoryOf(database)}${name}`

const configuredCollections = getCollections()
// COLLECTIONS.CATALOG-4
if (building) configuredCollections.forEach(requireSearchableFields)
const isConfigured = (name: string): boolean => configuredCollections.some(collection => collection.name === name)

// COLLECTIONS.CATALOG-1, COLLECTIONS.D-12
async function listDynamicCollections (): Promise<Map<string, string>> {
  const listings = await Promise.all(getDatabaseNames().map(async database => ({
    database,
    contents: await listWholeDirectory({ name: collectionsDirectoryOf(database), bucket: defaultBucketId })
  })))
  const dynamic = new Map<string, string>()
  for (const { database, contents } of listings) {
    for (const file of contents.files) {
      const name = fullyQualifiedNameToFilename(file.name)
      if (!isConfigured(name) && !dynamic.has(name)) dynamic.set(name, database)
    }
  }
  return dynamic
}
// COLLECTIONS.CATALOG-1
const dynamicCollections = building ? new Map<string, string>() : await listDynamicCollections()

function getCollectionReferences (): string[] {
  return [...configuredCollections.map(collection => collection.name), ...dynamicCollections.keys()]
}

// COLLECTIONS.CATALOG-2, COLLECTIONS.CATALOG-4
async function getCollectionReference (name: string): Promise<CollectionReference> {
  const reference = await resolveDefinition(name)
  requireSearchableFields(reference)
  return reference
}

// COLLECTIONS.CATALOG-2
async function resolveDefinition (name: string): Promise<CollectionReference> {
  const configured = configuredCollections.find(collection => collection.name === name)
  if (configured !== undefined) return configured
  const database = dynamicCollections.get(name)
  if (database === undefined) throw new Error('collection/not-found')
  return await readDefinition(database, name)
}

// COLLECTIONS.CATALOG-2, COLLECTIONS.D-13
async function readDefinition (database: string, name: string): Promise<CollectionReference> {
  const candidate: unknown = await getObjectJSON({ name: definitionPath(database, name), bucket: defaultBucketId })
    .catch((error: unknown) => { throw isNotFound(error) || error instanceof SyntaxError ? new Error('collection/not-found') : error })
  const verified = await readSignedDocument(candidate, COLLECTION_DEFINITION_DOCUMENT)
  if (!verified.ok) throw unverifiable(name, verified.reason)
  return definitionOf(verified.payload, database, name)
}

const PAYLOAD_FIELDS = ['database', 'definition']

// COLLECTIONS.CATALOG-7, COLLECTIONS.F-22
function definitionOf (payload: JsonValue, database: string, name: string): CollectionReference {
  if (!isJsonObject(payload) || !hasExactly(payload, PAYLOAD_FIELDS)) throw unverifiable(name, 'not a definition payload')
  if (payload.database !== database) throw unverifiable(name, `not signed for the database ${database}`)
  const definition = payload.definition
  if (!isJsonObject(definition) || definition.name !== name) throw unverifiable(name, `not signed for the name ${name}`)
  return definition as unknown as CollectionReference
}

const unverifiable = (name: string, reason: string): Error =>
  new Error(`collection/unverifiable: the definition of '${name}' did not verify (${reason})`)

const isJsonObject = (value: unknown): value is Record<string, JsonValue> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const hasExactly = (object: Record<string, JsonValue>, fields: string[]): boolean =>
  Object.keys(object).length === fields.length && fields.every(field => Object.hasOwn(object, field))

// COLLECTIONS.CATALOG-6
async function adapterOf (collection: string): Promise<Adapter> {
  const database = dynamicCollections.get(collection)
  return database === undefined ? await adapterForCollection(collection) : await adapterForDatabase(database)
}

// AGENT.ENDPOINT-4, AGENT.D-10
async function inDatabase<T> (collection: string, call: (adapter: Adapter) => Promise<T>): Promise<T> {
  const adapter = await callingService('configuration', async () => await adapterOf(collection))
  return await callingService('database', async () => await call(adapter))
}

// CONTRACT.DATABASE-13
const getTextSearch = async (reference: CollectionReference, field: string): Promise<TextSearch> =>
  await inDatabase(reference.name, async adapter => adapter.textSearch(reference, field))

const createDocument: Adapter['createDocument'] = async (reference, document) =>
  await inDatabase(reference.name, async adapter => await adapter.createDocument(reference, document))

const getCollection: Adapter['getCollection'] = async (reference, queryParams) =>
  await inDatabase(reference.name, async adapter => await adapter.getCollection(reference, queryParams))

const getDocument: Adapter['getDocument'] = async (reference) =>
  await inDatabase(reference.collection.name, async adapter => await adapter.getDocument(reference))

const updateDocument: Adapter['updateDocument'] = async (reference, document) =>
  await inDatabase(reference.collection.name, async adapter => await adapter.updateDocument(reference, document))

const deleteDocument: Adapter['deleteDocument'] = async (reference) =>
  await inDatabase(reference.collection.name, async adapter => await adapter.deleteDocument(reference))

export {
  getCollectionReferences,
  getCollectionReference,
  getTextSearch,
  createDocument,
  getCollection,
  getDocument,
  updateDocument,
  deleteDocument
}
