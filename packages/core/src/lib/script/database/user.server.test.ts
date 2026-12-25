import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Grant } from '#lib/script/authorization/grants.js'
import type { Permission } from '#lib/script/authorization/permissions.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { DocumentNotFoundError as StoredDocumentNotFoundError } from '@genoacms/contracts/database'
import { reference } from '@genoacms/contracts/schemas'
import { collections } from '../../../../genoa.config/collections'

/**
 * Enforcement in the user-facing database layer.
 *
 * Permissions here are **collection-scoped**, which is the property most worth pinning: a grant on
 * `articles` must not reach `users`, and the resource has to be derived correctly from two different
 * reference shapes — a collection reference carries its own name, a document reference carries its
 * collection's.
 *
 * The primary service is stubbed and records what reached it, so "denied" means the operation never
 * ran rather than that an error surfaced somewhere.
 */

type Data = Record<string, unknown>

const calls: string[] = []
const written: Data[] = []
let storedDocument: Data | undefined = {}
let storedCollection: Data[] = []
let updateFailure: Error | undefined

vi.mock('./database.server', () => ({
  getCollectionReferences: () => ['articles', 'users', 'products'],
  getCollectionReference: async (name: string) => {
    calls.push(`getCollectionReference:${name}`)
    return { name, schema: {} }
  },
  getCollection: async (reference: { name: string }) => {
    calls.push(`getCollection:${reference.name}`)
    return { documents: storedCollection.map((data, index) => ({ reference: { collection: reference, id: String(index) }, data })) }
  },
  getTextSearch: async (reference: { name: string }, field: string) => {
    calls.push(`getTextSearch:${reference.name}.${field}`)
    return { match: 'contains', ignoresCase: true }
  },
  getDocument: async (reference: { collection: { name: string }, id: string }) => {
    calls.push(`getDocument:${reference.collection.name}/${reference.id}`)
    return storedDocument === undefined ? undefined : { reference, data: storedDocument }
  },
  createDocument: async (reference: { name: string }, document: Data) => {
    calls.push(`createDocument:${reference.name}`)
    written.push(document)
    return {}
  },
  updateDocument: async (reference: { collection: { name: string }, id: string }, document: Data) => {
    calls.push(`updateDocument:${reference.collection.name}/${reference.id}`)
    if (updateFailure !== undefined) throw updateFailure
    written.push(document)
  },
  deleteDocument: async (reference: { collection: { name: string }, id: string }) => {
    calls.push(`deleteDocument:${reference.collection.name}/${reference.id}`)
  }
}))

const compiled = vi.hoisted(() => ({ calls: [] as unknown[] }))
vi.mock('@exodus/schemasafe', async (importOriginal) => {
  const original = await importOriginal<typeof import('@exodus/schemasafe')>()
  return {
    ...original,
    validator: (...parameters: Parameters<typeof original.validator>) => {
      compiled.calls.push(parameters[0])
      return original.validator(...parameters)
    }
  }
})

const { createAuthContext } = await import('#lib/script/authorization/context.js')
const { WILDCARD } = await import('#lib/script/authorization/grants.js')
const { PermissionDeniedError } = await import('#lib/script/authorization/enforce.js')
const database = await import('./user.server')

const collectionGrant = (permission: Permission, id: string): Grant =>
  ({ permission, resource: { scope: 'collection', id } } as Grant)

const contextWith = (grants: Grant[]): AuthContext => createAuthContext('subject-1', grants)

const reader = () => contextWith([collectionGrant('db:collection:read', 'articles')])
const writer = () => contextWith([collectionGrant('db:collection:write', 'articles')])
const deleter = () => contextWith([collectionGrant('db:collection:delete', 'articles')])
const nobody = () => contextWith([])

const articles = { name: 'articles', schema: {} } as never
const articleDocument = { collection: articles, id: 'doc-1' } as never

const fieldGrant = (permission: Permission, fields: string[]): Grant =>
  ({ ...collectionGrant(permission, 'articles'), fields } as Grant)

beforeEach(() => {
  calls.length = 0
  written.length = 0
  storedDocument = {}
  storedCollection = []
  updateFailure = undefined
})

const expectDenied = async (operation: () => unknown): Promise<void> => {
  await expect(Promise.resolve().then(operation)).rejects.toBeInstanceOf(PermissionDeniedError)
  expect(calls).toEqual([])
}

describe('reading', () => {
  it('COLLECTIONS.DOCUMENT-1: is denied without the read permission', async () => {
    await expectDenied(() => database.getUserCollection(nobody(), articles))
    await expectDenied(() => database.getUserDocument(nobody(), articleDocument))
    await expectDenied(() => database.getUserCollectionReference(nobody(), 'articles'))
  })

  it('COLLECTIONS.DOCUMENT-1: is allowed with it', async () => {
    await database.getUserCollection(reader(), articles)
    await database.getUserDocument(reader(), articleDocument)
    expect(calls).toEqual(['getCollection:articles', 'getDocument:articles/doc-1'])
  })

  it('COLLECTIONS.DOCUMENT-1: does not carry from one collection to another', async () => {
    // The grant names `articles`. Reading `users` with it would make the scope decorative.
    await expectDenied(() => database.getUserCollection(reader(), { name: 'users' } as never))
    await expectDenied(() =>
      database.getUserDocument(reader(), { collection: { name: 'users' }, id: 'doc-1' } as never))
  })

  it('COLLECTIONS.DOCUMENT-1: resolves the collection from a document reference, not only a collection one', async () => {
    // The two shapes carry the name in different places; reading the wrong one would check the
    // wrong resource, or nothing at all.
    await expectDenied(() =>
      database.getUserDocument(contextWith([collectionGrant('db:collection:read', 'doc-1')]), articleDocument))
  })
})

describe('writing', () => {
  it('COLLECTIONS.DOCUMENT-1: is denied to a reader', async () => {
    await expectDenied(() => database.createUserDocument(reader(), articles, {}))
    await expectDenied(() => database.updateUserDocument(reader(), articleDocument, {}))
  })

  it('COLLECTIONS.DOCUMENT-1: is allowed with the write permission', async () => {
    await database.createUserDocument(writer(), articles, {})
    await database.updateUserDocument(writer(), articleDocument, {})
    expect(calls).toEqual(['createDocument:articles', 'getDocument:articles/doc-1', 'updateDocument:articles/doc-1'])
  })

  it('COLLECTIONS.DOCUMENT-1: does not imply reading', async () => {
    await expectDenied(() => database.getUserCollection(writer(), articles))
  })
})

describe('deleting', () => {
  it('COLLECTIONS.DOCUMENT-1: is denied to a writer', async () => {
    // Otherwise write access would silently include destruction.
    await expectDenied(() => database.deleteUserDocument(writer(), articleDocument))
  })

  it('COLLECTIONS.DOCUMENT-1: is allowed with the delete permission', async () => {
    await database.deleteUserDocument(deleter(), articleDocument)
    expect(calls).toEqual(['deleteDocument:articles/doc-1'])
  })
})

describe('getUserCollectionReferences', () => {
  it('COLLECTIONS.CATALOG-3: returns only collections the principal holds a grant on', () => {
    const context = contextWith([
      collectionGrant('db:collection:read', 'articles'),
      collectionGrant('db:collection:read', 'products')
    ])

    expect(database.getUserCollectionReferences(context)).toEqual(['articles', 'products'])
  })

  it('COLLECTIONS.CATALOG-3: returns nothing to a principal with no grants', () => {
    expect(database.getUserCollectionReferences(nobody())).toEqual([])
  })

  it('COLLECTIONS.CATALOG-3: shows a collection the principal may write but not read', () => {
    // Matches the bucket catalog: a principal who may write a collection must still see where
    // their writes go. Every operation on it is demanded separately when it is attempted.
    expect(database.getUserCollectionReferences(writer())).toEqual(['articles'])
  })

  it('COLLECTIONS.CATALOG-3: returns every collection to a wildcard grant', () => {
    const superAdmin = contextWith([{ permission: WILDCARD, resource: WILDCARD }])
    expect(database.getUserCollectionReferences(superAdmin)).toEqual(['articles', 'users', 'products'])
  })
})

describe('reading restricted fields', () => {
  const stored = { title: 'Hello', price: 10, draft: true }

  it('COLLECTIONS.DOCUMENT-2: a reader restricted to fields gets only those fields of a document', async () => {
    storedDocument = stored
    const snapshot = await database.getUserDocument(contextWith([fieldGrant('db:collection:read', ['title'])]), articleDocument)
    expect(snapshot?.data).toEqual({ title: 'Hello' })
  })

  it('COLLECTIONS.DOCUMENT-2: a reader restricted to fields gets only those fields of every document of a collection', async () => {
    storedCollection = [stored, { title: 'Other', price: 3 }]
    const { documents } = await database.getUserCollection(contextWith([fieldGrant('db:collection:read', ['title'])]), articles)
    expect(documents.map(snapshot => snapshot.data)).toEqual([{ title: 'Hello' }, { title: 'Other' }])
  })

  it('COLLECTIONS.DOCUMENT-2: a grant naming no fields, or the wildcard, reads every field', async () => {
    storedDocument = stored
    expect((await database.getUserDocument(reader(), articleDocument))?.data).toEqual(stored)
    const wildcard = contextWith([{ ...collectionGrant('db:collection:read', 'articles'), fields: WILDCARD } as Grant])
    expect((await database.getUserDocument(wildcard, articleDocument))?.data).toEqual(stored)
  })

  it('COLLECTIONS.DOCUMENT-2: the fields named by several read grants add up', async () => {
    storedDocument = stored
    const context = contextWith([fieldGrant('db:collection:read', ['title']), fieldGrant('db:collection:read', ['price'])])
    expect((await database.getUserDocument(context, articleDocument))?.data).toEqual({ title: 'Hello', price: 10 })
  })

  it('COLLECTIONS.DOCUMENT-2: a named field the document does not have stays absent', async () => {
    storedDocument = { title: 'Hello' }
    const context = contextWith([fieldGrant('db:collection:read', ['title', 'price'])])
    expect((await database.getUserDocument(context, articleDocument))?.data).toStrictEqual({ title: 'Hello' })
  })

  it('COLLECTIONS.DOCUMENT-2: write grants do not widen what is read', async () => {
    storedDocument = stored
    const context = contextWith([fieldGrant('db:collection:read', ['title']), collectionGrant('db:collection:write', 'articles')])
    expect((await database.getUserDocument(context, articleDocument))?.data).toEqual({ title: 'Hello' })
  })
})

describe('searching restricted fields', () => {
  const primaryKey = { key: 'id', schema: { type: 'string' } }
  const keyed = { name: 'articles', primaryKey, schema: {} } as never
  const nameReader = () => contextWith([fieldGrant('db:collection:read', ['name'])])

  const marked = {
    name: 'articles',
    primaryKey,
    schema: {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        name: { type: 'string' },
        markdown: { type: 'string', format: 'markdown' },
        isA: { type: 'boolean' }
      }
    },
    uiSchema: { isA: { searchable: true }, markdown: { searchable: true }, name: { searchable: true } }
  }

  const searchableFields = async (ctx: AuthContext): Promise<Array<{ textSearch?: unknown }>> =>
    await (database as unknown as { getUserSearchableFields: (ctx: AuthContext, reference: unknown) => Promise<Array<{ textSearch?: unknown }>> })
      .getUserSearchableFields(ctx, marked)

  it('COLLECTIONS.DOCUMENT-9: a condition or a search term on an unreadable field is refused', async () => {
    const where = [{ field: 'isA', operator: '==', value: true }]
    const search = [{ field: 'name', text: 'a' }, { field: 'markdown', text: 'a' }]
    const reading = async (params: object) => await database.getUserCollection(nameReader(), keyed, params as never)

    await expect(reading({ where })).rejects.toThrow(new Error('documents/unreadable-field: isA'))
    await expect(reading({ search })).rejects.toThrow(new Error('documents/unreadable-field: markdown'))
    await expect(reading({ search, where })).rejects.toThrow(new Error('documents/unreadable-field: isA'))
    expect(calls).toEqual([])
  })

  it('COLLECTIONS.LIST-7, COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2: the searchable fields are the readable ones, with how their text is matched', async () => {
    const fields = await searchableFields(contextWith([fieldGrant('db:collection:read', ['name', 'isA'])]))

    expect(fields).toEqual([
      { name: 'name', kind: 'text', options: [], textSearch: { match: 'contains', ignoresCase: true } },
      { name: 'isA', kind: 'choice', options: [true, false] }
    ])
    expect(fields[1].textSearch).toBeUndefined()

    calls.length = 0
    await expectDenied(async () => await searchableFields(nobody()))
  })

  it('COLLECTIONS.DOCUMENT-9, CONTRACT.DATABASE-8: a malformed query is refused before its fields are read', async () => {
    const malformed = [{ search: null }, { search: [null] }, { where: 'x' }, { where: [null] }]

    for (const ctx of [reader(), nameReader()]) {
      for (const params of malformed) {
        await expect(database.getUserCollection(ctx, keyed, params as never), JSON.stringify(params))
          .rejects.toThrow(/^database\/invalid-query: /)
      }
    }
    expect(calls).toEqual([])
  })

  it('COLLECTIONS.DOCUMENT-9, COLLECTIONS.F-37: the key field is always allowed', async () => {
    storedCollection = [{ name: 'a', isA: true }]
    const slugged = { name: 'articles', primaryKey: { ...primaryKey, key: 'slug' }, schema: {} } as never

    for (const [collection, field] of [[keyed, 'id'], [slugged, 'slug']] as const) {
      const where = [{ field, operator: '==', value: '0' }]
      const { documents } = await database.getUserCollection(nameReader(), collection, { where } as never)
      expect(documents.map(snapshot => snapshot.data)).toEqual([{ name: 'a' }])
    }
    expect(calls).toEqual(['getCollection:articles', 'getCollection:articles'])
  })
})

describe('updating restricted fields', () => {
  it('COLLECTIONS.DOCUMENT-3: an unrestricted update reads the stored document, then stores the submission as given', async () => {
    await database.updateUserDocument(writer(), articleDocument, { title: 'New' })
    expect(written).toEqual([{ title: 'New' }])
    expect(calls).toEqual(['getDocument:articles/doc-1', 'updateDocument:articles/doc-1'])
  })

  it('COLLECTIONS.DOCUMENT-3: a restricted update keeps the stored value of every field it may not write', async () => {
    storedDocument = { title: 'Old', price: 10 }
    const context = contextWith([fieldGrant('db:collection:write', ['title'])])
    await database.updateUserDocument(context, articleDocument, { title: 'New', price: 0 })
    expect(written).toEqual([{ title: 'New' }])
  })

  it('COLLECTIONS.DOCUMENT-3: a writable field the submission lacks keeps its stored value', async () => {
    storedDocument = { title: 'Old', price: 10 }
    const context = contextWith([fieldGrant('db:collection:write', ['title', 'price'])])
    await database.updateUserDocument(context, articleDocument, { title: 'New' })
    expect(written).toEqual([{ title: 'New' }])
  })

  it('COLLECTIONS.DOCUMENT-3: with nothing stored, a restricted update fails as not found and stores nothing', async () => {
    storedDocument = undefined
    const context = contextWith([fieldGrant('db:collection:write', ['title'])])
    await expect(database.updateUserDocument(context, articleDocument, { title: 'New', price: 0 })).rejects.toThrow('documents/not-found: articles/doc-1')
    expect(written).toEqual([])
  })
})

describe('creating with restricted fields', () => {
  it('COLLECTIONS.DOCUMENT-4: creation drops the fields the writer may not write', async () => {
    const context = contextWith([fieldGrant('db:collection:write', ['title'])])
    await database.createUserDocument(context, articles, { title: 'New', price: 0 })
    expect(written).toStrictEqual([{ title: 'New' }])
  })

  it('COLLECTIONS.DOCUMENT-4: an unrestricted creation stores the whole submission', async () => {
    await database.createUserDocument(writer(), articles, { title: 'New', price: 0 })
    expect(written).toEqual([{ title: 'New', price: 0 }])
  })
})

describe('validating what is stored', () => {
  const testCollection = collections.find(collection => collection.name === 'test') as never
  const testDocument = { collection: testCollection, id: 'x' } as never
  const testGrant = (permission: Permission, fields?: string[]): Grant =>
    ({ permission, resource: { scope: 'collection', id: 'test' }, ...(fields === undefined ? {} : { fields }) } as Grant)
  const testWriter = (fields?: string[]) => contextWith([testGrant('db:collection:write', fields), testGrant('db:collection:read')])

  it('COLLECTIONS.DOCUMENT-8: a creation the schema refuses is not written', async () => {
    await expect(database.createUserDocument(testWriter(), testCollection, { name: 5 }))
      .rejects.toThrow(/^documents\/invalid: \/name type/)
    expect(calls).not.toContain('createDocument:test')
  })

  it('COLLECTIONS.DOCUMENT-8: an update is validated with the stored fields it keeps', async () => {
    storedDocument = { name: 'a', isA: 'yes' }
    await expect(database.updateUserDocument(testWriter(), testDocument, { name: 'b' }))
      .rejects.toThrow('documents/invalid: /isA type')
    expect(calls).not.toContain('updateDocument:test/x')
  })

  it('COLLECTIONS.DOCUMENT-8: a restricted writer\'s update is validated as stored, without the fields it may not write', async () => {
    storedDocument = { name: 'a', isA: true }
    await database.updateUserDocument(testWriter(['name']), testDocument, { name: 'b', isA: 'yes' })
    expect(written).toEqual([{ name: 'b' }])
  })

  it('COLLECTIONS.DOCUMENT-8: the permission is checked before validation', async () => {
    await expect(database.createUserDocument(nobody(), testCollection, { id: 'not-a-uuid' })).rejects.toBeInstanceOf(PermissionDeniedError)
    expect(calls).toEqual([])
  })

  it('COLLECTIONS.DOCUMENT-3: an update of a missing document fails as not found and writes nothing', async () => {
    storedDocument = undefined
    await expect(database.updateUserDocument(testWriter(), testDocument, { name: 'b' })).rejects.toThrow('documents/not-found: test/x')
    expect(calls).not.toContain('updateDocument:test/x')
  })
})

describe('amendments of the audit (RFC-0041)', () => {
  const testCollection = collections.find(collection => collection.name === 'test') as never
  const testDocument = { collection: testCollection, id: 'x' } as never
  const testGrant = (permission: Permission, fields?: string[]): Grant =>
    ({ permission, resource: { scope: 'collection', id: 'test' }, ...(fields === undefined ? {} : { fields }) } as Grant)
  const testWriter = (fields?: string[]) => contextWith([testGrant('db:collection:write', fields)])
  const withSchema = (schema: Data) => ({ ...(testCollection as Data), schema }) as never

  it('COLLECTIONS.DOCUMENT-8, COLLECTIONS.F-30, COLLECTIONS.F-31: the key is neither required nor validated, on create and update', async () => {
    const keyed = withSchema({
      type: 'object',
      required: ['id', 'name'],
      properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' } }
    })
    storedDocument = { id: 'x', name: 'a' }
    await database.updateUserDocument(testWriter(), { collection: keyed, id: 'x' } as never, { name: 'b' })
    await database.createUserDocument(testWriter(), keyed, { id: 'bad', name: 'n' })
    expect(calls).toContain('updateDocument:test/x')
    expect(calls).toContain('createDocument:test')
  })

  it('COLLECTIONS.DOCUMENT-8, COLLECTIONS.F-32: errors under hidden fields are not described', async () => {
    const hidden = withSchema({
      type: 'object',
      properties: { name: { type: 'string' }, isA: { oneOf: [{ type: 'string' }, { type: 'number' }] } }
    })
    const context = contextWith([testGrant('db:collection:write'), testGrant('db:collection:read', ['name'])])
    const failure = await database.createUserDocument(context, hidden, { name: 5, isA: true }).catch((error: Error) => error)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toMatch(/^documents\/invalid: /)
    expect((failure as Error).message).toContain('hidden fields')
    expect((failure as Error).message).toContain('/name type')
    expect((failure as Error).message).not.toContain('/isA')
    expect(calls).not.toContain('createDocument:test')
  })

  it('COLLECTIONS.DOCUMENT-8, COLLECTIONS.F-33: a restricted creation is validated as stored', async () => {
    const required = withSchema({
      type: 'object',
      required: ['name', 'isA'],
      properties: { name: { type: 'string' }, isA: { type: 'boolean' } }
    })
    const context = contextWith([testGrant('db:collection:write', ['name']), testGrant('db:collection:read', ['name'])])
    await expect(database.createUserDocument(context, required, { name: 'a', isA: true })).rejects.toMatchObject({ message: 'documents/invalid: / required' })
    expect(calls).not.toContain('createDocument:test')
    expect(written).toEqual([])
  })

  it('COLLECTIONS.DOCUMENT-3, COLLECTIONS.F-35: a restricted update writes only the writable fields', async () => {
    storedDocument = { id: 'x', name: 'a', isA: true }
    await database.updateUserDocument(testWriter(['name']), testDocument, { name: 'b', isA: false })
    expect(written).toEqual([{ name: 'b' }])
  })

  it('COLLECTIONS.DOCUMENT-3, COLLECTIONS.F-34: a document gone before the write is not found', async () => {
    storedDocument = { id: 'x', name: 'a' }
    updateFailure = new StoredDocumentNotFoundError({ collection: testCollection, id: 'x' } as never)
    await expect(database.updateUserDocument(testWriter(), testDocument, { name: 'b' })).rejects.toMatchObject({ message: 'documents/not-found: test/x' })
  })
})

describe('the formats of validation', () => {
  const formatted = {
    name: 'formatted',
    primaryKey: { key: 'id', schema: { type: 'string' } },
    schema: {
      type: 'object',
      properties: {
        author: { type: 'string', format: 'reference' },
        body: { type: 'string', format: 'markdown' },
        summary: { type: 'string', format: 'text' }
      }
    }
  } as never
  const accepted = async (document: Data): Promise<boolean> =>
    await database.createUserDocument(contextWith([collectionGrant('db:collection:write', 'formatted')]), formatted, document).then(() => true, () => false)

  it('COLLECTIONS.DOCUMENT-8: reference, markdown and text accept any string', async () => {
    expect(await accepted({ author: '', body: '# any', summary: 'x'.repeat(10_000) })).toBe(true)
  })

  it('COLLECTIONS.DOCUMENT-8: storageResource is not a registered format, its fields are validated as objects (COLLECTIONS.CATALOG-5)', async () => {
    const { formats } = await import('./validators')
    expect(Object.keys(formats).sort()).toEqual(['markdown', 'reference', 'text'])
  })
})

describe('the validator cache and x-reference', () => {
  const typo = { type: 'object', properties: { title: { type: 'string', maxLen: 5 } } }

  it('COLLECTIONS.DOCUMENT-8, COLLECTIONS.CATALOG-5: validateDocument accepts schemas with x-reference, caches by original schema, and still rejects unknown typo keywords', async () => {
    const { validateDocument } = await import('./validation')
    const schema = { type: 'object', properties: { author: reference({ collection: 'authors' }) } } as never
    const compilationsBefore = compiled.calls.length

    validateDocument(schema, { author: 'ada' }, WILDCARD)
    validateDocument(schema, { author: 'bob' }, WILDCARD)

    expect(compiled.calls.length - compilationsBefore).toBe(1)
    expect(compiled.calls.at(-1)).not.toHaveProperty('properties.author.x-reference')
    expect((schema as Data).properties).toHaveProperty('author.x-reference', 'authors')
    expect(() => validateDocument(typo as never, { title: 'x' }, WILDCARD)).toThrow(/maxLen/)
  })

  it('COLLECTIONS.DOCUMENT-8: stripping x-reference preserves properties, dependentRequired, and enum/const/default values named x-reference', async () => {
    const { validateDocument } = await import('./validation')
    const schema = {
      type: 'object',
      properties: {
        'x-reference': { type: 'string' },
        b: { type: 'string' },
        fixed: { type: 'object', const: { 'x-reference': 'kept' } }
      },
      dependentRequired: { 'x-reference': ['b'] }
    } as never

    expect(() => validateDocument(schema, { 'x-reference': 'a' }, WILDCARD)).toThrow(/documents\/invalid/)
    expect(() => validateDocument(schema, { 'x-reference': 'a', b: 'ok', fixed: {} }, WILDCARD)).toThrow(/documents\/invalid/)
    expect(() => validateDocument(schema, { 'x-reference': 'a', b: 'ok', fixed: { 'x-reference': 'kept' } }, WILDCARD)).not.toThrow()
  })
})
