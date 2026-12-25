import { describe, it, expect } from 'vitest'
import { MAX_RECORD_BYTES, recordBytes } from './logging/index.js'

describe('the size of a record', () => {
  it('CONTRACT.LOGGING-2: recordBytes is the UTF-8 length of the record as JSON', () => {
    const record = { at: 1, severity: 'notice', category: 'é€', payload: { a: 'é' } }

    expect(recordBytes(record)).toBe(Buffer.byteLength(JSON.stringify(record)))
    expect(recordBytes(record)).toBeGreaterThan(JSON.stringify(record).length)
    expect(MAX_RECORD_BYTES).toBe(65_536)
  })
})
