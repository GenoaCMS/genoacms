import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  getAuthContext: vi.fn()
}))

vi.mock('$app/env', () => ({ building: true }))
vi.mock('#lib/script/auth/auth.server.js', () => ({
  authenticateRequest: mocks.authenticateRequest
}))
vi.mock('#lib/script/authorization/grants.server.js', () => ({
  getAuthContext: mocks.getAuthContext
}))
vi.mock('#lib/script/bootstrap.server.js', () => ({
  ensureInstanceInitialized: vi.fn()
}))

const { handle } = await import('./hooks.server')

beforeEach(() => {
  mocks.authenticateRequest.mockReset()
  mocks.getAuthContext.mockReset()
})

describe('hooks.server handle', () => {
  it('RES-3: passes the provider-scoped principal <provider>:<sub> to getAuthContext', async () => {
    mocks.authenticateRequest.mockResolvedValue({ sub: 'u1', provider: 'array', email: 'u1@example.com' })
    mocks.getAuthContext.mockResolvedValue({ subject: 'array:u1', grants: [] })

    const locals: Record<string, unknown> = {}
    const event = {
      url: new URL('https://cms.example/components/pages'),
      cookies: {},
      locals,
      getClientAddress: () => '127.0.0.1'
    }

    await handle({ event: event as never, resolve: async () => new Response('ok') })

    expect(mocks.getAuthContext).toHaveBeenCalledWith('array:u1')
    expect(locals.auth).toMatchObject({ subject: 'array:u1', email: 'u1@example.com', address: '127.0.0.1' })
  })
})
