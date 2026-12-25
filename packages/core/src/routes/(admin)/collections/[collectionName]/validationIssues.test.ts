import { describe, it, expect } from 'vitest'
import { failureMessage } from './validationIssues'

describe('validation issue toast formatting', () => {
  it('COLLECTIONS.DOCUMENT-5, COLLECTIONS.EDITOR-2: formats validation errors joined with "; " after the headline', () => {
    expect(failureMessage('Invalid document data', 'Fallback', [
      { instancePath: '/title', keyword: 'required' },
      { instancePath: '/age', keyword: 'type' }
    ])).toBe('Invalid document data: /title required; /age type')
  })

  it('COLLECTIONS.DOCUMENT-5, COLLECTIONS.EDITOR-2: falls back to the headline or fallback text when errors are absent or empty', () => {
    expect(failureMessage('Invalid document data', 'Fallback', [])).toBe('Invalid document data')
    expect(failureMessage(undefined, 'Fallback', undefined)).toBe('Fallback')
  })
})
