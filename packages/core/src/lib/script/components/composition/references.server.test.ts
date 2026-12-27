import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Grant } from '#lib/script/authorization/grants.js'
import { createAuthContext } from '#lib/script/authorization/context.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memoryDatabase } from '#lib/script/testing/memoryDatabase.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { principal, type Parsed } from '#lib/script/testing/requests.js'
import { CompositionEditError } from './edits'
import { requireReadableNewReferences, readReferencedDocuments as readNodeDocuments } from './references.server'

const database = vi.hoisted(() => ({
  resolved: [] as string[],
  read: [] as string[],
  resolutionFailures: new Map<string, Error>(),
  readFailures: new Map<string, Error>()
}))

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/database/providers.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/database/providers.server.js')>(),
  ...(await import('#lib/script/testing/memoryDatabase.js')).memoryDatabaseProviders
}))
vi.mock('#lib/script/database/database.server.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/script/database/database.server.js')>()
  return {
    ...actual,
    getCollectionReference: async (name: string) => {
      database.resolved.push(name)
      const failure = database.resolutionFailures.get(name)
      if (failure !== undefined) throw failure
      return await actual.getCollectionReference(name)
    },
    getDocument: async (reference: Parameters<typeof actual.getDocument>[0]) => {
      const key = `${reference.collection.name}/${reference.id}`
      database.read.push(key)
      const failure = database.readFailures.get(key)
      if (failure !== undefined) throw failure
      return await actual.getDocument(reference)
    }
  }
})

const readReferencedDocuments = readNodeDocuments as (node: Parsed) => ReturnType<typeof readNodeDocuments>

const reading = (...collections: string[]) => createAuthContext('subject-1', collections.map(id =>
  ({ permission: 'db:collection:read', resource: { scope: 'collection', id } }) as Grant))
const added = (attributeUid: string, collection: string, id: string) => ({ attributeUid, collection, id })
const reference = (collection: string, id: string) => ({ collection, id })
const referencing = header('refs', 'Refs', [attribute.documentReference('r1', 'authors'), attribute.documentReference('r2', 'more')])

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
  database.resolved = []
  database.read = []
  database.resolutionFailures.clear()
  database.readFailures.clear()
})

describe('requiring the new references to be readable', () => {
  it('COMPONENTS.COMPOSITION-14: every collection\'s read is checked before any collection is resolved', async () => {
    const outcome = await outcomeOf(async () => await requireReadableNewReferences(reading('gone'), [added('r1', 'gone', '1'), added('r1', 'secret', '2')]))

    expect(outcome.thrown).toBeInstanceOf(PermissionDeniedError)
    expect(outcome.thrown).toMatchObject({ permission: 'db:collection:read', resource: 'secret' })
    expect(database.resolved).toEqual([])
  })

  it('COMPONENTS.COMPOSITION-14: a collection that is not found is refused, any other failure propagates', async () => {
    const outage = new Error('storage-down')
    database.resolutionFailures.set('broken', outage)
    const ctx = reading('gone', 'broken')

    const missing = await outcomeOf(async () => await requireReadableNewReferences(ctx, [added('r1', 'gone', '1'), added('r2', 'gone', '2')]))
    const broken = await outcomeOf(async () => await requireReadableNewReferences(ctx, [added('r1', 'broken', '1')]))

    expect(missing.thrown).toBeInstanceOf(CompositionEditError)
    expect(missing.thrown).toMatchObject({ code: 'compositions/invalid-value', message: 'compositions/invalid-value: r1: no collection gone' })
    expect(broken.thrown).toBe(outage)
  })

  it('COMPONENTS.COMPOSITION-14: a reference into \'*\' is a permission denial', async () => {
    const outcome = await outcomeOf(async () => await requireReadableNewReferences(principal(['*']), [added('r1', '*', '1')]))

    expect(outcome.thrown).toBeInstanceOf(PermissionDeniedError)
    expect(outcome.thrown).toMatchObject({ permission: 'db:collection:read', resource: '*' })
    expect(String(outcome.thrown.message)).not.toContain('permission-check-wildcard-resource')
  })
})

describe('reading the referenced documents', () => {
  it('COMPONENTS.COMPOSITION-15: the documents of a node are read whole, without the user\'s permissions', async () => {
    memoryDatabase.set('test', 'd1', { name: 'first', isA: true, markdown: '# heading' })

    const read = await readReferencedDocuments(node('n1', referencing, { r1: [reference('test', 'd1')] }))

    expect(read).toEqual([{
      collection: 'test',
      id: 'd1',
      state: 'found',
      fields: [
        { name: 'id', kind: 'uuid', value: 'd1' },
        { name: 'name', kind: 'string', value: 'first' },
        { name: 'isA', kind: 'boolean', value: true },
        { name: 'markdown', kind: 'markdown', value: '# heading' }
      ]
    }])
  })

  it('COMPONENTS.COMPOSITION-15: each reference answers found, absent, no collection, or the failure', async () => {
    memoryDatabase.set('test', 'd1', { name: 'first' })
    memoryDatabase.set('authors', 'a1', { name: 'Ada' })
    database.readFailures.set('authors/a1', new Error('boom'))

    const read = await readReferencedDocuments(node('n1', referencing, {
      r1: [reference('test', 'd1'), reference('test', 'missing')],
      r2: [reference('nowhere', 'x'), reference('authors', 'a1')]
    }))

    expect(read).toMatchObject([
      { collection: 'test', id: 'd1', state: 'found' },
      { collection: 'test', id: 'missing', state: 'absent' },
      { collection: 'nowhere', id: 'x', state: 'no-collection' },
      { collection: 'authors', id: 'a1', state: 'failed', message: 'boom' }
    ])
    expect(read.map((each: Parsed) => each.state)).toEqual(['found', 'absent', 'no-collection', 'failed'])
  })

  it('COMPONENTS.COMPOSITION-15: only the stored references of the node are read', async () => {
    memoryDatabase.set('test', 'd1', { name: 'first' })
    memoryDatabase.set('test', 'd2', { name: 'second' })
    const composition = compositionEntry('home', 'n1', [
      node('n1', referencing, { r1: [reference('test', 'd1')] }),
      node('n2', referencing, { r1: [reference('test', 'd2')], r2: [reference('authors', 'a1')] })
    ])

    const read = await readReferencedDocuments(composition.contents.nodes.n1)

    expect(read.map((each: Parsed) => `${each.collection}/${each.id}`)).toEqual(['test/d1'])
    expect(database.read).toEqual(['test/d1'])
  })

  it('COMPONENTS.COMPOSITION-15: a damaged stored value references nothing', async () => {
    memoryDatabase.set('authors', '1', { name: 'Ada' })
    const damaged = header('damaged', 'Damaged', ['r1', 'r2', 'r3'].map(uid => attribute.documentReference(uid, 'authors')))

    const outcome = await outcomeOf(async () => await readReferencedDocuments(node('n1', damaged, {
      r1: null,
      r2: 'corrupted',
      r3: [null, 'x', { collection: 1, id: 'a' }, reference('authors', '1')]
    })))

    expect(outcome).not.toHaveProperty('thrown')
    expect(outcome.returned).toMatchObject([{ collection: 'authors', id: '1', state: 'found' }])
    expect(outcome.returned).toHaveLength(1)
    expect(database.read).toEqual(['authors/1'])
  })
})
