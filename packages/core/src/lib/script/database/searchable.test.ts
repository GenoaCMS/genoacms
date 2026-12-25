import { describe, it, expect } from 'vitest'
import type { CollectionReference, JsonSchema } from '@genoacms/contracts/database'
import { storageResource, nullableStorageResource, reference } from '@genoacms/contracts/schemas'

type Properties = Record<string, JsonSchema>

const searchableModule = async () => {
  const path = './searchable'
  return await import(/* @vite-ignore */ path)
}

const collectionOf = (properties: Properties, uiSchema: Record<string, object>, key = 'id'): CollectionReference =>
  ({ name: 'articles', primaryKey: { key, schema: { type: 'string' } }, schema: { type: 'object', properties }, uiSchema }) as CollectionReference

const marked = (...names: string[]): Record<string, object> => Object.fromEntries(names.map(name => [name, { searchable: true }]))

const SEARCHABLE: Array<[JsonSchema, { name: string, kind: string, options: unknown[] }]> = [
  [{ type: 'string' }, { name: 'title', kind: 'text', options: [] }],
  [{ type: 'string', format: 'text' }, { name: 'summary', kind: 'text', options: [] }],
  [{ type: 'string', format: 'markdown' }, { name: 'body', kind: 'text', options: [] }],
  [{ type: ['string', 'null'] }, { name: 'subtitle', kind: 'text', options: [] }],
  [{ type: 'string', format: 'uuid' }, { name: 'externalId', kind: 'value', options: [] }],
  [{ type: 'string', enum: ['draft', 'live'] }, { name: 'status', kind: 'choice', options: ['draft', 'live'] }],
  [{ type: 'number' }, { name: 'price', kind: 'number', options: [] }],
  [{ type: 'integer' }, { name: 'count', kind: 'number', options: [] }],
  [{ type: 'boolean' }, { name: 'published', kind: 'choice', options: [true, false] }]
]

const UNSEARCHABLE: Properties = {
  tags: { type: 'array', items: { type: 'string' } },
  meta: { type: 'object', properties: { note: { type: 'string' } } },
  cover: nullableStorageResource as JsonSchema,
  gallery: { type: 'array', items: storageResource as JsonSchema },
  author: reference({ collection: 'authors' }) as JsonSchema,
  contributors: { type: 'array', items: reference({ collection: 'authors' }) as JsonSchema },
  fixed: { const: 'article' },
  anything: {}
}

const everyField: Properties = {
  ...UNSEARCHABLE,
  ...Object.fromEntries(SEARCHABLE.map(([schema, { name }]) => [name, schema]))
}

describe('searchable fields', () => {
  it('COLLECTIONS.CATALOG-4: each kind of a marked field says how it is searched', async () => {
    const { searchableFieldsOf, requireSearchableFields } = await searchableModule()

    for (const [, listed] of SEARCHABLE) {
      expect(searchableFieldsOf(collectionOf(everyField, marked(listed.name))), listed.name).toEqual([listed])
    }
    const everyMark = collectionOf(everyField, marked(...SEARCHABLE.map(([, { name }]) => name).reverse()))
    expect(searchableFieldsOf(everyMark)).toEqual(SEARCHABLE.map(([, listed]) => listed))
    expect(() => requireSearchableFields(everyMark)).not.toThrow()

    const unmarked = collectionOf(everyField, { title: { searchable: false }, body: { showPreview: false } })
    expect(searchableFieldsOf(unmarked)).toEqual([])
    expect(() => requireSearchableFields(unmarked)).not.toThrow()
  })

  it('COLLECTIONS.CATALOG-4, COLLECTIONS.LIST-7: an enum offers each text once', async () => {
    const { searchableFieldsOf } = await searchableModule()
    const optionsOf = (options: unknown[]): unknown[] =>
      searchableFieldsOf(collectionOf({ status: { enum: options } }, marked('status')))[0].options

    expect(optionsOf(['1', 1, '', null, 'a'])).toEqual(['1', 'a'])
    expect(optionsOf([2, '2', true, 'true', { a: 1 }, ['x']])).toEqual([2, true])
  })

  it('COLLECTIONS.CATALOG-4: a field that cannot be searched is refused', async () => {
    const { requireSearchableFields } = await searchableModule()
    const title: JsonSchema = { type: 'string' }
    const refusal = (field: string): Error => new Error(`collection/unsearchable-field: articles.${field}`)

    for (const [name, schema] of Object.entries(UNSEARCHABLE)) {
      expect(() => requireSearchableFields(collectionOf({ title, [name]: schema }, marked('title', name))), name).toThrow(refusal(name))
    }
    expect(() => requireSearchableFields(collectionOf({ title }, marked('title', 'nothing')))).toThrow(refusal('nothing'))

    const two = collectionOf({ title, tags: UNSEARCHABLE.tags, meta: UNSEARCHABLE.meta }, marked('title', 'tags', 'meta'))
    expect(() => requireSearchableFields(two)).toThrow(refusal('tags'))
    const markedInReverse = collectionOf({ title, tags: UNSEARCHABLE.tags, meta: UNSEARCHABLE.meta }, marked('meta', 'tags'))
    expect(() => requireSearchableFields(markedInReverse)).toThrow(refusal('meta'))
  })

  it('COLLECTIONS.CATALOG-4: marking the key field changes nothing', async () => {
    const { searchableFieldsOf, requireSearchableFields } = await searchableModule()
    const title: JsonSchema = { type: 'string' }
    const references = [
      collectionOf({ id: { type: 'string', format: 'uuid' }, title }, marked('id', 'title')),
      collectionOf({ title }, marked('id', 'title')),
      collectionOf({ slug: UNSEARCHABLE.tags, title }, marked('slug', 'title'), 'slug')
    ]

    for (const collection of references) {
      expect(() => requireSearchableFields(collection)).not.toThrow()
      expect(searchableFieldsOf(collection)).toEqual([{ name: 'title', kind: 'text', options: [] }])
    }
  })
})
