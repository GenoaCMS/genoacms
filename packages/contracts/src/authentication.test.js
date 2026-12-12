import { describe, it, expect } from 'vitest'
import { isRejection } from './authentication/index.js'

describe('the authentication contract', () => {
  it('AUTHN-2: isRejection accepts only the three RejectionReason values', () => {
    for (const rejected of ['credentials', 'disabled', 'second-factor-required']) {
      expect(isRejection({ rejected }), rejected).toBe(true)
    }
    const invalid = ['bogus', 'Credentials', 'credentials ', '', 'toString', undefined, null, 1, true, ['credentials'], new String('disabled')]
    for (const rejected of invalid) {
      expect(isRejection({ rejected }), String(rejected)).toBe(false)
    }
    for (const result of [undefined, null, 'credentials', 1, true, Symbol('credentials'), {}, [], { subject: 's', email: 'e' }]) {
      expect(isRejection(result), String(result)).toBe(false)
    }
    expect(isRejection(Object.assign(() => {}, { rejected: 'credentials' }))).toBe(false)
  })
})
