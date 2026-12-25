import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Grant } from '#lib/script/authorization/grants.js'

type Page = { documents: unknown[], next?: string }

const service = vi.hoisted(() => ({
  getUserCollectionReference: vi.fn(),
  getUserCollection: vi.fn(),
  getUserSearchableFields: vi.fn()
}))
const activity = vi.hoisted(() => ({ recordDenial: vi.fn() }))
const request = vi.hoisted(() => ({ locals: {} as Record<string, unknown> }))

vi.mock('$app/server', () => ({
  query: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'query' } }),
  getRequestEvent: () => request
}))
vi.mock('#lib/script/database/user.server.js', () => service)
vi.mock('#lib/script/activity/record.server.js', () => activity)

const { createAuthContext } = await import('#lib/script/authorization/context.js')
const { PermissionDeniedError } = await import('#lib/script/authorization/enforce.js')

const articles = { name: 'articles', primaryKey: { key: 'id', schema: { type: 'string' } }, schema: { type: 'object' } }

const nextPage = async (argument: { collectionName: string, pageToken: string, search?: unknown }): Promise<Page> => {
  const path = './listing.remote'
  const remote = await import(/* @vite-ignore */ path)
  return await remote.nextPage(argument)
}

beforeEach(() => {
  vi.clearAllMocks()
  request.locals = { auth: createAuthContext('subject-1', [{ permission: '*', resource: '*' } as Grant]) }
  service.getUserCollectionReference.mockResolvedValue(articles)
  service.getUserSearchableFields.mockResolvedValue([])
})

describe('the nextPage query', () => {
  it('COLLECTIONS.LIST-9, COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2: nextPage reads with limit 50 and pageToken through getUserCollection', async () => {
    const documents = [{ reference: { collection: articles, id: 'second' }, data: { title: 'Second' } }]
    service.getUserCollection.mockResolvedValue({ documents, next: 't3' })

    const page = await nextPage({ collectionName: 'articles', pageToken: 't2' })

    expect(service.getUserCollectionReference).toHaveBeenCalledWith(request.locals.auth, 'articles')
    expect(service.getUserCollection).toHaveBeenCalledTimes(1)
    expect(service.getUserCollection).toHaveBeenCalledWith(request.locals.auth, articles, { limit: 50, pageToken: 't2' })
    expect(page).toEqual({ documents, next: 't3' })
  })

  it('COLLECTIONS.LIST-9, COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2: nextPage answers the documents the service projected, and no next on the last page', async () => {
    const masked = [{ reference: { collection: articles, id: 'second' }, data: { title: 'Second' } }]
    service.getUserCollection.mockResolvedValue({ documents: masked })

    const page = await nextPage({ collectionName: 'articles', pageToken: 't3' })

    expect(page.documents).toEqual(masked)
    expect(page.next).toBeUndefined()
  })

  it('COLLECTIONS.LIST-9, COLLECTIONS.DOCUMENT-1, ACTIVITY.RECORD-4: nextPage records permission denial and answers 403 permission-denied', async () => {
    const denial = new PermissionDeniedError('subject-1', 'db:collection:read', 'articles')
    service.getUserCollectionReference.mockRejectedValue(denial)

    await expect(nextPage({ collectionName: 'articles', pageToken: 't2' }))
      .rejects.toMatchObject({ status: 403, body: { message: 'permission-denied' } })

    expect(activity.recordDenial).toHaveBeenCalledTimes(1)
    expect(activity.recordDenial).toHaveBeenCalledWith(request.locals.auth, denial)
    expect(service.getUserCollection).not.toHaveBeenCalled()
  })

  it('COLLECTIONS.LIST-9, COLLECTIONS.DOCUMENT-1, ACTIVITY.RECORD-4: a denial raised by reading the page is recorded and answered 403 too', async () => {
    const denial = new PermissionDeniedError('subject-1', 'db:collection:read', 'articles')
    service.getUserCollection.mockRejectedValue(denial)

    await expect(nextPage({ collectionName: 'articles', pageToken: 't2' }))
      .rejects.toMatchObject({ status: 403, body: { message: 'permission-denied' } })

    expect(activity.recordDenial).toHaveBeenCalledWith(request.locals.auth, denial)
  })
})

describe('the nextPage query during a search', () => {
  const nameField = { name: 'name', kind: 'text', options: [], textSearch: { match: 'prefix', ignoresCase: false } }

  beforeEach(() => {
    service.getUserSearchableFields.mockResolvedValue([nameField])
    service.getUserCollection.mockResolvedValue({ documents: [] })
  })

  it('COLLECTIONS.LIST-7, COLLECTIONS.LIST-9: nextPage continues the same search', async () => {
    await nextPage({ collectionName: 'articles', pageToken: 't2', search: [{ field: 'name', value: 'Ada' }] })

    expect(service.getUserSearchableFields).toHaveBeenCalledWith(request.locals.auth, articles)
    expect(service.getUserCollection).toHaveBeenCalledWith(request.locals.auth, articles, { search: [{ field: 'name', text: 'Ada' }], limit: 50, pageToken: 't2' })
  })

  it('COLLECTIONS.LIST-7, COLLECTIONS.LIST-9: nextPage refuses a search the address would refuse', async () => {
    await expect(nextPage({ collectionName: 'articles', pageToken: 't2', search: [{ field: 'secret', value: 'x' }] }))
      .rejects.toMatchObject({ status: 400, body: { message: 'unsearchable-field: secret' } })

    expect(service.getUserCollection).not.toHaveBeenCalled()
  })

  it('COLLECTIONS.LIST-7, COLLECTIONS.LIST-9: nextPage reads the document id under the name of the key field', async () => {
    const slugged = { ...articles, primaryKey: { key: 'slug', schema: { type: 'string' } } }
    service.getUserCollectionReference.mockResolvedValue(slugged)

    await nextPage({ collectionName: 'articles', pageToken: 't2', search: [{ field: 'slug', value: 'd1' }] })

    expect(service.getUserCollection).toHaveBeenCalledWith(request.locals.auth, slugged, { where: [{ field: 'slug', operator: '==', value: 'd1' }], limit: 50, pageToken: 't2' })
  })

  it('COLLECTIONS.LIST-9: nextPage refuses a malformed search', async () => {
    await expect(nextPage({ collectionName: 'articles', pageToken: 't2', search: null }))
      .rejects.toMatchObject({ status: 400, body: { message: 'invalid-search' } })

    expect(service.getUserCollection).not.toHaveBeenCalled()
  })
})
