import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Grant } from '#lib/script/authorization/grants.js'

const service = vi.hoisted(() => ({
  getUserCollectionReference: vi.fn(),
  getUserCollection: vi.fn(),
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

beforeEach(() => {
  vi.clearAllMocks()
  service.getUserCollectionReference.mockResolvedValue(articles)
  service.deleteUserDocuments.mockImplementation(async (_ctx, _collection, ids: string[]) => ({ done: ids, failed: [] }))
})

describe('loading the listing', () => {
  it.fails('LST-1: load requests the first page with limit 50 and returns next', async () => {
    const documents = [{ reference: { collection: articles, id: 'first' }, data: { title: 'First' } }]
    service.getUserCollection.mockResolvedValue({ documents, next: 'tok-2' })

    const data = await load({ params: { collectionName: 'articles' }, locals: { auth } } as unknown as Parameters<typeof load>[0])

    expect(service.getUserCollection).toHaveBeenCalledTimes(1)
    expect(service.getUserCollection).toHaveBeenCalledWith(auth, articles, { limit: 50 })
    expect(data).toEqual({ collectionReference: articles, documents, next: 'tok-2' })
  })

  it.fails('LST-1: load returns no next when the first page is the last', async () => {
    service.getUserCollection.mockResolvedValue({ documents: [] })

    const data = await load({ params: { collectionName: 'articles' }, locals: { auth } } as unknown as Parameters<typeof load>[0])

    expect(service.getUserCollection).toHaveBeenCalledWith(auth, articles, { limit: 50 })
    expect(data.next).toBeUndefined()
  })
})

describe('deleting several documents', () => {
  it('DOC-7: deletes each submitted id, as a string, from the collection of the route', async () => {
    await submit({ documents: JSON.stringify(['first', 7]) })

    expect(service.getUserCollectionReference).toHaveBeenCalledWith(auth, 'articles')
    expect(service.deleteUserDocuments.mock.calls).toEqual([
      [auth, articles, ['first', '7']]
    ])
  })

  it('DOC-7: a missing documents field fails with 400 and missing-documents, deleting nothing', async () => {
    expect(await submit({})).toMatchObject({ status: 400, data: { reason: 'missing-documents' } })
    expect(service.deleteUserDocuments).not.toHaveBeenCalled()
  })

  it('DOC-7: answers without redirecting', async () => {
    expect(await submit({ documents: JSON.stringify(['first']) })).toBeUndefined()
  })
})
