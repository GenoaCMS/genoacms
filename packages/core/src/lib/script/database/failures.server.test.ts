import { describe, it, expect, vi } from 'vitest'
import type { CollectionReference } from '@genoacms/contracts/database'
import { importModule } from '#lib/script/testing/requests.js'
import * as database from './database.server'

const { failures, adapterForCollection } = vi.hoisted(() => {
  const METHODS = ['createDocument', 'getCollection', 'getDocument', 'updateDocument', 'deleteDocument', 'textSearch']
  const failures = new Map(METHODS.map(method => [method, new Error(`${method} failed`)]))
  const failingAdapter = Object.fromEntries(METHODS.map(method => [method, () => { throw failures.get(method) }]))
  return { failures, adapterForCollection: vi.fn(async (): Promise<unknown> => failingAdapter) }
})

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/database/providers.server.js', () => ({
  getCollections: () => [],
  getDatabaseNames: () => [],
  adapterForCollection,
  adapterForDatabase: adapterForCollection
}))

const collection = { name: 'posts', primaryKey: { key: 'id', schema: { type: 'string' } }, schema: { type: 'object' } } as unknown as CollectionReference
const reference = { collection, id: 'a' }

const calls: Record<string, () => Promise<unknown>> = {
  createDocument: async () => await database.createDocument(collection, {}),
  getCollection: async () => await database.getCollection(collection),
  getDocument: async () => await database.getDocument(reference),
  updateDocument: async () => await database.updateDocument(reference, {}),
  deleteDocument: async () => await database.deleteDocument(reference),
  textSearch: async () => await database.getTextSearch(collection, 'title')
}

describe('the database calls', () => {
  it('AGENT.ENDPOINT-4: a failure of any database call is noted for the database', async () => {
    const { failingServiceOf } = await importModule('#lib/script/failingService.server.js')

    for (const [method, call] of Object.entries(calls)) {
      const failure = failures.get(method)
      await expect(call(), method).rejects.toBe(failure)
      expect(failingServiceOf(failure), method).toBe('database')
    }
  })

  it('AGENT.ENDPOINT-4: a database adapter that cannot be resolved is noted as configuration', async () => {
    const { failingServiceOf } = await importModule('#lib/script/failingService.server.js')
    const failure = new Error('the secret store refused')
    adapterForCollection.mockRejectedValueOnce(failure)

    await expect(database.getDocument(reference)).rejects.toBe(failure)

    expect(failingServiceOf(failure)).toBe('configuration')
  })
})
