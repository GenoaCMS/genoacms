import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Grant } from '#lib/script/authorization/grants.js'
import { createAuthContext } from '#lib/script/authorization/context.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memoryDatabase } from '#lib/script/testing/memoryDatabase.js'
import type { Parsed } from '#lib/script/testing/requests.js'
import { pickedDocument as remotePickedDocument } from './documents.remote'

const request = vi.hoisted(() => ({ locals: {} as Record<string, unknown> }))

vi.mock('$app/server', () => ({
  query: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'query' } }),
  getRequestEvent: () => request
}))
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/database/providers.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/database/providers.server.js')>(),
  ...(await import('#lib/script/testing/memoryDatabase.js')).memoryDatabaseProviders
}))

const pickedDocument = remotePickedDocument as unknown as (reference: { collection: string, id: string }) => Promise<Parsed>

const authorsNamesOnly = createAuthContext('subject-1', [
  { permission: 'db:collection:read', resource: { scope: 'collection', id: 'authors' }, fields: ['name'] } as Grant
])

async function outcomeOf (run: () => Promise<unknown>): Promise<Parsed> {
  try {
    return { returned: await run() }
  } catch (error) {
    return { thrown: error }
  }
}

beforeEach(() => {
  memory.clear()
  memoryDatabase.clear()
  request.locals = { auth: authorsNamesOnly }
})

afterEach(() => { vi.restoreAllMocks() })

describe('a picked document', () => {
  it('COMPONENTS.COMPOSITION-17, COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2: a picked document is read as the user', async () => {
    memoryDatabase.set('authors', 'a1', { name: 'Ada', role: 'editor' })

    const picked = await pickedDocument({ collection: 'authors', id: 'a1' })
    const unreadable = await outcomeOf(async () => await pickedDocument({ collection: 'articles', id: 'b1' }))
    const everyCollection = await outcomeOf(async () => await pickedDocument({ collection: '*', id: 'c1' }))

    expect(picked).toEqual({ collection: 'authors', id: 'a1', state: 'found', fields: [{ name: 'name', kind: 'string', value: 'Ada' }] })
    expect(unreadable.thrown).toBeInstanceOf(PermissionDeniedError)
    expect(unreadable.thrown).toMatchObject({ resource: 'articles' })
    expect(everyCollection.thrown).toBeInstanceOf(PermissionDeniedError)
    expect(everyCollection.thrown).toMatchObject({ resource: '*' })
  })

  it('COMPONENTS.COMPOSITION-17: a malformed reference is refused with 400', async () => {
    const malformed = [null, {}, { collection: '', id: 'a1' }, { collection: 'authors', id: 1 }, { collection: 'authors', id: '' }]

    const refusals = await Promise.all(malformed.map(async argument => await outcomeOf(async () => await pickedDocument(argument as never))))

    for (const refusal of refusals) expect(refusal.thrown).toMatchObject({ status: 400, body: { message: 'compositions/invalid-reference' } })
  })

  it('COMPONENTS.COMPOSITION-17: a picked document answers absent, no collection, or the failure', async () => {
    request.locals = {
      auth: createAuthContext('subject-1', [
        { permission: 'db:collection:read', resource: { scope: 'collection', id: 'authors' } } as Grant,
        { permission: 'db:collection:read', resource: { scope: 'collection', id: 'gone' } } as Grant
      ])
    }

    const absent = await pickedDocument({ collection: 'authors', id: 'missing' })
    const noCollection = await pickedDocument({ collection: 'gone', id: 'x' })
    vi.spyOn(memoryDatabase, 'getDocument').mockRejectedValueOnce(new Error('boom'))
    const failed = await pickedDocument({ collection: 'authors', id: 'a1' })

    expect(absent).toEqual({ collection: 'authors', id: 'missing', state: 'absent' })
    expect(noCollection).toEqual({ collection: 'gone', id: 'x', state: 'no-collection' })
    expect(failed).toEqual({ collection: 'authors', id: 'a1', state: 'failed', message: 'boom' })
  })
})
