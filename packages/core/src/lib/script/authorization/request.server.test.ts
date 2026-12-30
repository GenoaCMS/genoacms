import { describe, it, expect } from 'vitest'
import { isHttpError } from '@sveltejs/kit'
import { principal } from '#lib/script/testing/requests.js'
import { requireAuthContext } from './request.server'

const UNREADABLE = 'Your permissions cannot be read right now. Try again in a moment.'

function statusAndMessageOf (run: () => unknown): unknown {
  try {
    return run()
  } catch (thrown) {
    return isHttpError(thrown) ? { status: thrown.status, message: thrown.body.message } : thrown
  }
}

describe('the principal of a request', () => {
  it('ACCESS.CHECK-2: a request without a known principal is answered 401', () => {
    expect(statusAndMessageOf(() => requireAuthContext({}))).toEqual({ status: 401, message: 'unauthenticated' })
    expect(statusAndMessageOf(() => requireAuthContext({ user: { sub: 'u1' } }))).toEqual({ status: 401, message: 'unauthenticated' })
  })

  it('ACCESS.CHECK-2: a request whose permissions cannot be read is answered 503', () => {
    const locals = { user: { sub: 'u1' }, authUnavailable: true } as App.Locals

    expect(statusAndMessageOf(() => requireAuthContext(locals))).toEqual({ status: 503, message: UNREADABLE })
  })

  it('ACCESS.CHECK-2: a known principal is handed on', () => {
    const auth = principal(['compositions:read'])

    expect(requireAuthContext({ auth })).toBe(auth)
  })
})
