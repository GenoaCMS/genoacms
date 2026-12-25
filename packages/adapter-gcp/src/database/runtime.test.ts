import { describe, it, expect, vi, beforeEach } from 'vitest'
import runtime from './runtime.js'

const constructed: unknown[] = []
const doc = { id: 'g1', get: vi.fn(), set: vi.fn(async () => {}), update: vi.fn(async () => {}), delete: vi.fn(async () => {}) }
const collection: Record<string, any> = { add: vi.fn(), get: vi.fn(), doc: vi.fn(() => doc), set: vi.fn() }
for (const chained of ['where', 'orderBy', 'limit', 'startAfter']) collection[chained] = vi.fn(() => collection)
const collectionCalls: string[] = []
vi.mock('@google-cloud/firestore', () => {
  class FieldPath {
    names: string[]
    constructor (...names: string[]) { this.names = names }
    static documentId (): FieldPath { return new FieldPath('__name__') }
  }
  return {
    FieldPath,
    Firestore: vi.fn(function (this: any, options: unknown) {
      constructed.push(options)
      this.collection = (name: string) => { collectionCalls.push(name); return collection }
    })
  }
})

beforeEach(() => { collectionCalls.length = 0; vi.clearAllMocks() })

const fieldName = (field: unknown): string => typeof field === 'string' ? field : (field as { names: string[] }).names.join('.')
const emptyResult = { docs: [], size: 0, empty: true, forEach: () => {} }

const pages = { name: 'pages', primaryKey: { key: 'id', schema: { type: 'string' } } } as any
const create = async () => await runtime.create({ projectId: 'p' }, { name: 'db', resources: [] })

describe('the Firestore runtime', () => {
  it("GCP.SHARED-4, GCP.DATABASE-2: defaults the database id to '(default)' and adds credentials only when given", async () => {
    constructed.length = 0
    await runtime.create({ projectId: 'p' }, { name: 'db', resources: [] })
    await runtime.create({ projectId: 'p', databaseId: 'other', credentials: { client_email: 'e' } as any }, { name: 'db', resources: [] })
    expect(constructed).toEqual([
      { projectId: 'p', databaseId: '(default)' },
      { projectId: 'p', databaseId: 'other', credentials: { client_email: 'e' } }
    ])
  })

  it('GCP.DATABASE-3: addresses the collection by its name, unchanged', async () => {
    const database = await create()
    collection.get.mockResolvedValueOnce({ forEach: () => {} })
    doc.get.mockResolvedValueOnce({ exists: false })
    await database.createDocument(pages, {} as any)
    await database.getCollection(pages)
    await database.getDocument({ collection: pages, id: 'x' })
    await database.updateDocument({ collection: pages, id: 'x' }, { n: 1 } as any)
    await database.deleteDocument({ collection: pages, id: 'x' })
    expect(collectionCalls).toEqual(['pages', 'pages', 'pages', 'pages', 'pages'])
  })

  it('CONTRACT.DATABASE-3, CONTRACT.DATABASE-4, GCP.DATABASE-4: creates with a generated id that is the key field, in one write', async () => {
    const database = await create()
    const data = { title: 't', id: 'chosen' } as any
    const snapshot = await database.createDocument(pages, data)
    expect(doc.set).toHaveBeenCalledTimes(1)
    expect(doc.set).toHaveBeenCalledWith({ title: 't', id: 'g1' })
    expect(snapshot).toEqual({ reference: { collection: pages, id: 'g1' }, data: { title: 't', id: 'g1' } })
  })

  it('CONTRACT.DATABASE-3, GCP.DATABASE-5: reads a whole collection as a page of snapshots with the key field', async () => {
    const database = await create()
    const documents = [{ id: 'a', data: () => ({ n: 1 }) }, { id: 'b', data: () => ({ n: 2 }) }]
    collection.get.mockResolvedValueOnce({ forEach: (visit: (d: unknown) => void) => { documents.forEach(visit) } })
    expect(await database.getCollection(pages)).toEqual({
      documents: [
        { reference: { collection: pages, id: 'a' }, data: { n: 1, id: 'a' } },
        { reference: { collection: pages, id: 'b' }, data: { n: 2, id: 'b' } }
      ]
    })
  })

  it('CONTRACT.DATABASE-3, GCP.DATABASE-6: reads a document with its key field, or undefined when it does not exist', async () => {
    const database = await create()
    doc.get.mockResolvedValueOnce({ exists: true, data: () => ({ n: 1 }) })
    expect(await database.getDocument({ collection: pages, id: 'a' })).toEqual({ reference: { collection: pages, id: 'a' }, data: { n: 1, id: 'a' } })
    expect(collection.doc).toHaveBeenLastCalledWith('a')
    doc.get.mockResolvedValueOnce({ exists: false })
    expect(await database.getDocument({ collection: pages, id: 'z' })).toBeUndefined()
  })

  it('CONTRACT.DATABASE-6, GCP.DATABASE-7: updates each field as a field path and deletes with delete', async () => {
    const database = await create()
    const reference = { collection: pages, id: 'a' }
    const data = { n: 2 } as any
    expect(await database.updateDocument(reference, data)).toEqual({ reference, data })
    expect(doc.update).toHaveBeenCalledTimes(1)
    expect(doc.update.mock.calls[0].map(argument => typeof argument === 'object' ? fieldName(argument) : argument)).toEqual(['n', 2])
    await database.deleteDocument(reference)
    expect(doc.delete).toHaveBeenCalled()
    doc.update.mockRejectedValueOnce(new Error('network down'))
    await expect(database.updateDocument(reference, data)).rejects.toThrow('network down')
  })

  it('CONTRACT.DATABASE-9, GCP.DATABASE-5: conditions become where clauses ordered by their inequality fields then the ID', async () => {
    const database = await create()
    collection.get.mockResolvedValueOnce(emptyResult)
    await database.getCollection(pages, {
      where: [{ field: 'b', operator: '<', value: 2 }, { field: 'a', operator: '==', value: 'x' }],
      limit: 3
    })
    const wheres = collection.where.mock.calls.map(([field, operator, value]: unknown[]) => [fieldName(field), operator, value])
    expect(wheres).toHaveLength(2)
    expect(wheres).toContainEqual(['b', '<', 2])
    expect(wheres).toContainEqual(['a', '==', 'x'])
    expect(collection.orderBy.mock.calls.map(([field]: unknown[]) => fieldName(field))).toEqual(['b', '__name__'])
    expect(collection.limit).toHaveBeenCalledWith(3)
  })

  it('CONTRACT.DATABASE-11, GCP.DATABASE-5: a missing index becomes UnsupportedQueryError', async () => {
    const database = await create()
    const message = '9 FAILED_PRECONDITION: The query requires an index. You can create it here: https://console.firebase.google.com/index'
    collection.get.mockRejectedValueOnce(Object.assign(new Error(message), { code: 9 }))
    const failure = await database.getCollection(pages, { where: [{ field: 'a', operator: '==', value: 'x' }, { field: 'b', operator: '<', value: 2 }] }).catch((error: Error) => error)
    expect(failure).toMatchObject({ name: 'UnsupportedQueryError' })
    expect((failure as Error).message.startsWith('database/unsupported-query: ')).toBe(true)
    expect((failure as Error).message.endsWith(message)).toBe(true)
  })

  it('CONTRACT.DATABASE-6, GCP.DATABASE-7: a missing document becomes DocumentNotFoundError', async () => {
    const database = await create()
    doc.update.mockRejectedValueOnce(Object.assign(new Error('5 NOT_FOUND: No document to update'), { code: 5 }))
    const failure = await database.updateDocument({ collection: pages, id: 'x' }, { n: 1 } as any).catch((error: Error) => error)
    expect(failure).toMatchObject({ name: 'DocumentNotFoundError', message: 'database/not-found: pages/x' })
  })

  it('CONTRACT.DATABASE-9, CONTRACT.F-60: a key condition on an ID Firestore cannot hold compares as a string', async () => {
    const database = await create()
    expect(await database.getCollection(pages, { where: [{ field: 'id', operator: '==', value: 'a/b' }] })).toEqual({ documents: [] })
    expect(collection.get).not.toHaveBeenCalled()

    const documents = ['a', 'b', 'c'].map(id => ({ id, data: () => ({ n: 1 }) }))
    collection.get.mockResolvedValueOnce({ forEach: (visit: (d: unknown) => void) => { documents.forEach(visit) } })
    const page = await database.getCollection(pages, { where: [{ field: 'id', operator: '<', value: 'b/c' }] })
    expect(page.documents.map(snapshot => snapshot.reference.id)).toEqual(['a', 'b'])
    expect(collection.where.mock.calls.map(([field]: unknown[]) => fieldName(field))).not.toContain('__name__')
  })

  it('CONTRACT.DATABASE-7, CONTRACT.F-60: deleting an ID Firestore cannot hold sends no request', async () => {
    const database = await create()
    for (const id of ['', 'a/b', '.', '..', '__x__']) await database.deleteDocument({ collection: pages, id })
    expect(doc.delete).not.toHaveBeenCalled()
    await database.deleteDocument({ collection: pages, id: 'a' })
    expect(doc.delete).toHaveBeenCalledTimes(1)
  })

  const clauses = (): unknown[][] => collection.where.mock.calls.map(([field, operator, value]: unknown[]) => [fieldName(field), operator, value])
  const orderedBy = (): string[] => collection.orderBy.mock.calls.map(([field]: unknown[]) => fieldName(field))
  const holding = (documents: Array<[string, Record<string, unknown>]>) =>
    ({ forEach: (visit: (d: unknown) => void) => { documents.forEach(([id, data]) => { visit({ id, data: () => data }) }) } })
  const searching = async (answer: unknown) => {
    const database = await create()
    collection.get.mockReset()
    collection.get.mockResolvedValueOnce(answer)
    return database as any
  }

  it('CONTRACT.DATABASE-13, GCP.DATABASE-5: a search term is a range on its field', async () => {
    const database = await searching(emptyResult)
    await database.getCollection(pages, { search: [{ field: 'title', text: 'Hel' }] })
    expect(clauses()).toHaveLength(2)
    expect(clauses()).toContainEqual(['title', '>=', 'Hel'])
    expect(clauses()).toContainEqual(['title', '<', 'Hem'])
    expect(orderedBy()).toEqual(['title', '__name__'])
  })

  it('CONTRACT.DATABASE-13, GCP.DATABASE-5: a search resumes after the last title and ID', async () => {
    const search = [{ field: 'title', text: 'Hel' }]
    const database = await searching(holding([['a', { title: 'Hello' }], ['b', { title: 'Help' }]]))
    const first = await database.getCollection(pages, { search, limit: 2 })
    expect(first.documents.map((snapshot: { reference: { id: string } }) => snapshot.reference.id)).toEqual(['a', 'b'])
    expect(first.next).toBeTypeOf('string')
    expect(collection.startAfter).not.toHaveBeenCalled()

    collection.get.mockResolvedValueOnce(emptyResult)
    await database.getCollection(pages, { search, limit: 2, pageToken: first.next })
    expect(collection.startAfter).toHaveBeenLastCalledWith('Help', 'b')
  })

  it('CONTRACT.DATABASE-9, GCP.DATABASE-5, GCP.F-47: a condition on an equal key is sent alone', async () => {
    const where = [{ field: 'id', operator: '==', value: 'a' }, { field: 'count', operator: '>=', value: 2 }]
    const database = await searching(holding([['a', { count: 1 }]]))
    expect(await database.getCollection(pages, { where })).toEqual({ documents: [] })
    expect(clauses()).toEqual([['__name__', '==', 'a']])
    expect(orderedBy()).not.toContain('count')

    collection.where.mockClear()
    collection.orderBy.mockClear()
    collection.get.mockResolvedValueOnce(holding([['a', { count: 2 }]]))
    const page = await database.getCollection(pages, { where })
    expect(page.documents.map((snapshot: { reference: { id: string } }) => snapshot.reference.id)).toEqual(['a'])
    expect(clauses()).toEqual([['__name__', '==', 'a']])
    expect(orderedBy()).not.toContain('count')
  })

  it('CONTRACT.DATABASE-13, GCP.DATABASE-5, GCP.F-47: a search term beside an equal key is applied in process', async () => {
    const search = [{ field: 'title', text: 'Hel' }]
    const queried = async (id: string, title: string): Promise<string[]> => {
      collection.where.mockClear()
      const database = await searching(holding([[id, { title }]]))
      const page = await database.getCollection(pages, { where: [{ field: 'id', operator: '==', value: id }], search })
      expect(clauses()).toEqual([['__name__', '==', id]])
      return page.documents.map((snapshot: { reference: { id: string } }) => snapshot.reference.id)
    }

    expect(await queried('a', 'Hello')).toEqual(['a'])
    expect(await queried('b', 'Other')).toEqual([])
  })

  it('CONTRACT.DATABASE-8, GCP.DATABASE-5: a term on the key field is refused', async () => {
    const database = await create() as any
    await expect(database.getCollection(pages, { search: [{ field: 'id', text: 'a' }] }))
      .rejects.toThrow(new Error('database/invalid-query: search[0].field is the key'))
    expect(collection.get).not.toHaveBeenCalled()
    expect(doc.get).not.toHaveBeenCalled()
  })

  it('CONTRACT.DATABASE-13, GCP.DATABASE-5: textSearch declares a case-sensitive prefix', async () => {
    const database = await create() as any
    for (const field of ['title', 'body']) expect(database.textSearch(pages, field)).toEqual({ match: 'prefix', ignoresCase: false })
    expect(collection.get).not.toHaveBeenCalled()
    expect(doc.get).not.toHaveBeenCalled()
  })
})
