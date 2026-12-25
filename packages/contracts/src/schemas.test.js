import { describe, it, expect } from 'vitest'
import { storageResource, nullableStorageResource, reference } from './schemas.js'

const storageResourceShape = {
  type: 'object',
  title: 'storageResource',
  properties: { bucket: { type: 'string' }, name: { type: 'string' } }
}

describe('schema helpers', () => {
  it('COLLECTIONS.CATALOG-5: storageResource is an object of bucket and name titled storageResource', () => {
    expect(storageResource).toStrictEqual(storageResourceShape)
  })

  it('COLLECTIONS.CATALOG-5: nullableStorageResource is storageResource or null, titled storageResource', () => {
    expect(nullableStorageResource).toStrictEqual({
      title: 'storageResource',
      oneOf: [storageResourceShape, { type: 'null' }]
    })
  })

  it('COLLECTIONS.CATALOG-5: reference is a string titled reference, its collection in x-reference', () => {
    expect(reference({ collection: 'authors' })).toStrictEqual({
      type: 'string',
      title: 'reference',
      'x-reference': 'authors'
    })
  })

  it('COLLECTIONS.CATALOG-5: reference emits x-reference and leaves description unset', () => {
    const schema = reference({ collection: 'authors' })
    expect(schema['x-reference']).toBe('authors')
    expect(schema).not.toHaveProperty('description')
  })

  it('COLLECTIONS.CATALOG-5: reference carries the given type and format', () => {
    expect(reference({ type: 'number', format: 'int', collection: 'authors' })).toStrictEqual({
      type: 'number',
      title: 'reference',
      'x-reference': 'authors',
      format: 'int'
    })
  })
})
