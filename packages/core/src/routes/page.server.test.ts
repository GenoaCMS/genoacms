import { describe, it, expect, vi, beforeEach } from 'vitest'
import { isRedirect } from '@sveltejs/kit'

const logout = vi.hoisted(() => vi.fn())
vi.mock('#lib/script/auth/auth.server.js', () => ({ logout }))

const { actions } = await import('./+page.server')

const ADDRESS = '203.0.113.7'
const USER = { sub: 'u1', provider: 'array', email: 'ada@example.com' }
const PERSON = { kind: 'person', subject: 'array:u1', email: 'ada@example.com', address: ADDRESS }

async function signOut (locals: App.Locals): Promise<unknown> {
  const cookies = {}
  const thrown = await actions.logout({ cookies, locals, getClientAddress: () => ADDRESS } as never).catch((error: unknown) => error)
  expect(isRedirect(thrown) && [thrown.status, thrown.location]).toEqual([303, '/'])
  expect(logout).toHaveBeenCalledExactlyOnceWith(cookies, expect.toSatisfy(() => true))
  return logout.mock.calls[0][1]
}

beforeEach(() => { logout.mockReset() })

describe('signing out', () => {
  it('ACTIVITY.RECORD-3: is recorded for the person of the session, whether their permissions can be read or not', async () => {
    expect(await signOut({ user: USER, authUnavailable: true })).toEqual(PERSON)
    logout.mockReset()
    expect(await signOut({ user: USER, auth: { subject: 'array:u1', grants: [], fromDeclarationsOnly: false } })).toEqual(PERSON)
  })

  it('ACTIVITY.RECORD-3: is not recorded without a session', async () => {
    expect(await signOut({})).toBeUndefined()
  })
})
