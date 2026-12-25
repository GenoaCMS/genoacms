import { describe, it, expect } from 'vitest'
import { error } from '@sveltejs/kit'
import { shownMessageOf } from './shownMessage'

function httpError (): unknown {
  try {
    error(503, 'Try again in a moment.')
  } catch (thrown) {
    return thrown
  }
}

describe('what a user is told about a failed call', () => {
  it('ACCESS.CHECK-2: the message of an HTTP error, not its JSON', () => {
    expect(shownMessageOf(httpError())).toBe('Try again in a moment.')
  })

  it('ACCESS.CHECK-2: the message of any other error, and the text of anything else', () => {
    expect(shownMessageOf(new Error('Failed to fetch'))).toBe('Failed to fetch')
    expect(shownMessageOf('gone')).toBe('gone')
  })
})
