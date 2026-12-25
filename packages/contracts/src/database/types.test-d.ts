import { describe, it, expectTypeOf } from 'vitest'
import type { CollectionReference } from '@genoacms/contracts/database'

const primaryKey = { key: 'id', schema: { type: 'string' } }
const schema = { type: 'object', properties: { body: { type: 'string' } } }

describe('CollectionReference', () => {
  it('CONTRACT.DATABASE-1: a reference may carry a uiSchema keyed by field', () => {
    const reference: CollectionReference = { name: 'posts', primaryKey, schema, uiSchema: { body: { showPreview: false } } }
    expectTypeOf(reference).toExtend<CollectionReference>()
  })

  it('CONTRACT.DATABASE-1: a reference without uiSchema is still a reference', () => {
    const reference: CollectionReference = { name: 'posts', primaryKey, schema }
    expectTypeOf(reference).toExtend<CollectionReference>()
  })

  it('CONTRACT.DATABASE-1: showPreview is a boolean', () => {
    // @ts-expect-error showPreview is a boolean
    const reference: CollectionReference = { name: 'posts', primaryKey, schema, uiSchema: { body: { showPreview: 'no' } } }
    expectTypeOf(reference).toExtend<CollectionReference>()
  })

  it('CONTRACT.DATABASE-1: searchable is a boolean', () => {
    const searchable: CollectionReference = { name: 'posts', primaryKey, schema, uiSchema: { body: { searchable: true } } }
    // @ts-expect-error searchable is a boolean
    const reference: CollectionReference = { name: 'posts', primaryKey, schema, uiSchema: { body: { searchable: 'yes' } } }
    expectTypeOf(searchable).toExtend<CollectionReference>()
    expectTypeOf(reference).toExtend<CollectionReference>()
  })
})
