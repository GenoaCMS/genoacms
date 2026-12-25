import { describe, it, expect } from 'vitest'
import * as attributes from './attributes.js'

const RESERVED = [
  'key', 'ref', 'is', 'passthrough', 'constructor', 'hasOwnProperty', 'isPrototypeOf',
  'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf'
]

describe('prop names', () => {
  it('COMPONENTS.CATALOG-15: propNameIssue accepts ASCII identifiers and rejects empty strings', () => {
    for (const name of ['a', 'title', 'ctaLink', 'item_1', 'Key', 'Passthrough', 'children']) {
      expect(attributes.propNameIssue(name), name).toBeUndefined()
    }
    expect(attributes.propNameIssue('')).toBe('missing')
  })

  it('COMPONENTS.CATALOG-15: propNameIssue rejects invalid syntax and all 11 reserved names', () => {
    for (const name of ['1a', '_a', 'a-b', 'a b', 'název', '__proto__']) {
      expect(attributes.propNameIssue(name), name).toBe('invalid')
    }
    expect(RESERVED).toHaveLength(11)
    for (const name of RESERVED) {
      expect(attributes.propNameIssue(name), name).toBe('reserved')
    }
  })
})
