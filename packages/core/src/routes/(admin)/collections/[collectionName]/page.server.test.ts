import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Grant } from '#lib/script/authorization/grants.js'
import { UnsupportedQueryError } from '@genoacms/contracts/database'

const service = vi.hoisted(() => ({
  getUserCollectionReference: vi.fn(),
  getUserCollection: vi.fn(),
  getUserSearchableFields: vi.fn(),
  deleteUserDocuments: vi.fn()
}))

vi.mock('#lib/script/database/user.server.js', () => service)

const { createAuthContext } = await import('#lib/script/authorization/context.js')
const { actions, load } = await import('./+page.server')

const articles = { name: 'articles', primaryKey: { key: 'id', schema: { type: 'string' } }, schema: { type: 'object' } }
const auth = createAuthContext('subject-1', [{ permission: '*', resource: '*' } as Grant])

function submit (fields: Record<string, string>): Promise<unknown> {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  const event = {
    params: { collectionName: 'articles' },
    request: new Request('http://localhost/collections/articles?/delete', { method: 'POST', body }),
    locals: { auth }
  }
  return (actions.delete as (event: unknown) => Promise<unknown>)(event)
}

const loadEvent = (search = ''): Parameters<typeof load>[0] => ({
  params: { collectionName: 'articles' },
  locals: { auth },
  url: new URL(`http://localhost/collections/articles${search}`)
}) as unknown as Parameters<typeof load>[0]

beforeEach(() => {
  vi.clearAllMocks()
  service.getUserCollectionReference.mockResolvedValue(articles)
  service.getUserSearchableFields.mockResolvedValue([])
  service.deleteUserDocuments.mockImplementation(async (_ctx, _collection, ids: string[]) => ({ done: ids, failed: [] }))
})

describe('loading the listing', () => {
  it('COLLECTIONS.LIST-1: load requests the first page with limit 50 and returns next', async () => {
    const documents = [{ reference: { collection: articles, id: 'first' }, data: { title: 'First' } }]
    service.getUserCollection.mockResolvedValue({ documents, next: 'tok-2' })

    const data = await load(loadEvent())

    expect(service.getUserCollection).toHaveBeenCalledTimes(1)
    expect(service.getUserCollection).toHaveBeenCalledWith(auth, articles, { limit: 50 })
    expect(data).toEqual({ collectionReference: articles, searchable: [], search: [], documents, next: 'tok-2' })
  })

  it('COLLECTIONS.LIST-1: load returns no next when the first page is the last', async () => {
    service.getUserCollection.mockResolvedValue({ documents: [] })

    const data = await load(loadEvent())

    expect(service.getUserCollection).toHaveBeenCalledWith(auth, articles, { limit: 50 })
    expect(data.next).toBeUndefined()
  })
})

interface Searched {
  documents: unknown[]
  searchable: unknown[]
  search: unknown[]
  missingIndex: { errorId: string }
}

describe('searching the listing', () => {
  const nameField = { name: 'name', kind: 'text', options: [], textSearch: { match: 'prefix', ignoresCase: false } }
  const open = async (search: string): Promise<Searched> => await load(loadEvent(search)) as unknown as Searched

  beforeEach(() => {
    service.getUserSearchableFields.mockResolvedValue([nameField])
    service.getUserCollection.mockResolvedValue({ documents: [] })
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('COLLECTIONS.LIST-1, COLLECTIONS.LIST-7: load searches with the address', async () => {
    const documents = [{ reference: { collection: articles, id: 'first' }, data: { name: 'Ada' } }]
    service.getUserCollection.mockResolvedValue({ documents, next: 'tok-2' })

    const data = await open('?search.name=Ada')

    expect(service.getUserSearchableFields).toHaveBeenCalledWith(auth, articles)
    expect(service.getUserCollection).toHaveBeenCalledWith(auth, articles, { search: [{ field: 'name', text: 'Ada' }], limit: 50 })
    expect(data).toMatchObject({ searchable: [nameField], search: [{ field: 'name', value: 'Ada' }], documents, next: 'tok-2' })
  })

  it('COLLECTIONS.LIST-7: an unreadable, an unmarked and an unknown field answer alike', async () => {
    service.getUserCollectionReference.mockResolvedValue({ ...articles, uiSchema: { name: { searchable: true }, markdown: { searchable: true } } })

    for (const field of ['markdown', 'body', 'nothing']) {
      await expect(open(`?search.name=a&search.${field}=x`))
        .rejects.toMatchObject({ status: 400, body: { message: `unsearchable-field: ${field}` } })
    }
    expect(service.getUserCollection).not.toHaveBeenCalled()
  })

  it('COLLECTIONS.LIST-7: a value its field cannot hold answers 400', async () => {
    service.getUserSearchableFields.mockResolvedValue([{ name: 'count', kind: 'number', options: [] }])

    await expect(open('?search.count=x')).rejects.toMatchObject({ status: 400, body: { message: 'invalid-search: count' } })
    expect(service.getUserCollection).not.toHaveBeenCalled()
  })

  it('COLLECTIONS.LIST-7: a missing index is reported with a reference only', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    service.getUserCollection.mockRejectedValue(new UnsupportedQueryError('SECRET-REASON'))

    const data = await open('?search.name=Ada')

    expect(data).toMatchObject({ documents: [], searchable: [nameField], search: [{ field: 'name', value: 'Ada' }] })
    expect(data.missingIndex.errorId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(JSON.stringify(data)).not.toContain('SECRET-REASON')
    const log = logged.mock.calls.flat().map(String).join('\n')
    expect(log).toContain(`[genoacms:error] [${data.missingIndex.errorId}]`)
    expect(log).toContain('SECRET-REASON')
  })

  it('COLLECTIONS.LIST-7: the document id is searched under the name of the key field', async () => {
    const slugged = { ...articles, primaryKey: { key: 'slug', schema: { type: 'string' } } }
    service.getUserCollectionReference.mockResolvedValue(slugged)

    await open('?search.slug=d1')

    expect(service.getUserCollection).toHaveBeenCalledWith(auth, slugged, { where: [{ field: 'slug', operator: '==', value: 'd1' }], limit: 50 })
  })

  it('COLLECTIONS.LIST-7: any other failure propagates', async () => {
    const failure = new Error('the store is down')
    service.getUserCollection.mockRejectedValue(failure)
    await expect(open('?search.name=Ada')).rejects.toBe(failure)

    const unsupported = new UnsupportedQueryError('a listing without a search')
    service.getUserCollection.mockRejectedValue(unsupported)
    await expect(open('')).rejects.toBe(unsupported)
  })
})

describe('deleting several documents', () => {
  it('COLLECTIONS.DOCUMENT-7: deletes each submitted id, as a string, from the collection of the route', async () => {
    await submit({ documents: JSON.stringify(['first', 7]) })

    expect(service.getUserCollectionReference).toHaveBeenCalledWith(auth, 'articles')
    expect(service.deleteUserDocuments.mock.calls).toEqual([
      [auth, articles, ['first', '7']]
    ])
  })

  it('COLLECTIONS.DOCUMENT-7: a missing documents field fails with 400 and missing-documents, deleting nothing', async () => {
    expect(await submit({})).toMatchObject({ status: 400, data: { reason: 'missing-documents' } })
    expect(service.deleteUserDocuments).not.toHaveBeenCalled()
  })

  it('COLLECTIONS.DOCUMENT-7: answers without redirecting', async () => {
    expect(await submit({ documents: JSON.stringify(['first']) })).toBeUndefined()
  })
})
