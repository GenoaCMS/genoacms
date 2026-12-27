import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StorageAccessDeniedError } from '@genoacms/contracts/storage'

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

const { handle, handleError } = await import('./hooks.server')

beforeEach(() => {
  mocks.authenticateRequest.mockReset()
  mocks.getAuthContext.mockReset()
})

describe('hooks.server handle', () => {
  it('ACCESS.RESOLUTION-3: passes the provider-scoped principal <provider>:<sub> to getAuthContext', async () => {
    mocks.authenticateRequest.mockResolvedValue({ sub: 'u1', provider: 'array', email: 'u1@example.com' })
    mocks.getAuthContext.mockResolvedValue({ subject: 'array:u1', grants: [] })

    const locals: Record<string, unknown> = {}
    const event = {
      url: new URL('https://cms.example/components/compositions'),
      cookies: {},
      locals,
      getClientAddress: () => '127.0.0.1'
    }

    await handle({ event: event as never, resolve: async () => new Response('ok') })

    expect(mocks.getAuthContext).toHaveBeenCalledWith('array:u1')
    expect(locals.auth).toMatchObject({ subject: 'array:u1', email: 'u1@example.com', address: '127.0.0.1' })
  })
})

describe('a principal whose permissions cannot be read', () => {
  const locals = async (context: unknown): Promise<Record<string, unknown>> => {
    mocks.authenticateRequest.mockResolvedValue({ sub: 'u1', provider: 'array', email: 'u1@example.com' })
    mocks.getAuthContext.mockResolvedValue(context)
    const event = { url: new URL('https://cms.example/dashboard'), cookies: {}, locals: {} as Record<string, unknown>, getClientAddress: () => '127.0.0.1' }
    await handle({ event: event as never, resolve: async () => new Response('ok') })
    return event.locals
  }

  it('ACCESS.CHECK-2: is told apart from an unknown one', async () => {
    const user = { sub: 'u1', provider: 'array', email: 'u1@example.com' }

    expect(await locals('unavailable')).toEqual({ user, authUnavailable: true })
    expect(await locals(undefined)).toEqual({ user })
  })

  it('ACCESS.CHECK-2, ACCESS.DECLARATION-3: a declared person is attached while only the declarations are in effect', async () => {
    const attached = await locals({ subject: 'array:u1', grants: [], fromDeclarationsOnly: true })

    expect(attached.auth).toMatchObject({ subject: 'array:u1', fromDeclarationsOnly: true })
    expect(attached).not.toHaveProperty('authUnavailable')
  })
})

describe('hooks.server handleError', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  const STORAGE_REFUSED = 'The storage service refused access. Ask an administrator to check the storage permissions.'

  type Answer = { status?: number, message?: string, errorId?: string } | undefined
  const answerTo = async (caught: Record<string, unknown>): Promise<Answer> =>
    await handleError({ ...caught, event: { locals: {} } } as never) as Answer

  const log = vi.spyOn(console, 'error')
  beforeEach(() => { log.mockReset().mockImplementation(() => undefined) })

  const denial = (): Error => {
    const provider = new Error('sa-runtime@project.iam.gserviceaccount.com lacks storage.objects.list on secret-bucket')
    return new StorageAccessDeniedError({ bucket: 'secret-bucket', name: 'd/' }, { cause: provider })
  }

  it('SHELL.PAGE-2, STORAGE.BROWSER-16: handleError maps StorageAccessDeniedError (direct and wrapped) to 403 with correlation ID and logs provider details only on the server', async () => {
    const direct = denial()
    const wrapped = new Error('collection/unreadable', { cause: denial() })

    for (const error of [direct, wrapped]) {
      log.mockClear()

      const answer = await answerTo({ kind: 'unknown', error })

      expect(answer).toEqual({ status: 403, message: STORAGE_REFUSED, errorId: expect.stringMatching(UUID) })
      expect(JSON.stringify(answer)).not.toMatch(/secret-bucket|sa-runtime|storage\.objects/)
      const logged = log.mock.calls.map(call => String(call[0]))
      expect(logged[0]).toBe(`[genoacms:error] [${answer?.errorId}]`)
      expect(logged.join('\n')).toContain('storage/access-denied: secret-bucket/d/')
      expect(logged.join('\n')).toContain('sa-runtime@project.iam.gserviceaccount.com')
    }

    log.mockClear()
    const batch = new StorageAccessDeniedError(
      { bucket: 'secret-bucket', name: 'd/1' },
      { cause: { Key: 'd/1', Code: 'AccessDenied', Message: 'denied' } }
    )
    const answer = await answerTo({ kind: 'unknown', error: batch })
    expect(answer).toEqual({ status: 403, message: STORAGE_REFUSED, errorId: expect.stringMatching(UUID) })
    const logged = log.mock.calls.map(call => String(call[0])).join('\n')
    expect(logged).toContain('"Key":"d/1"')
    expect(logged).toContain('"Code":"AccessDenied"')
    expect(logged).not.toContain('[object Object]')
  })

  it('SHELL.PAGE-2: handleError returns 500 with correlation ID for unclassified errors, errorId for validation, and leaves app/framework errors untouched', async () => {
    const unknown = await answerTo({ kind: 'unknown', error: new Error('boom') })
    const validation = await answerTo({ kind: 'validation', error: { status: 400, message: 'Bad Request' }, issues: [] })

    expect(unknown).toEqual({ status: 500, message: 'An unexpected error occurred.', errorId: expect.stringMatching(UUID) })
    expect(validation).toEqual({ errorId: expect.stringMatching(UUID) })
    expect(validation?.errorId).not.toBe(unknown?.errorId)

    log.mockClear()
    expect(await answerTo({ kind: 'app', error: { status: 403, message: 'permission-denied' } })).toBeUndefined()
    expect(await answerTo({ kind: 'framework', error: { status: 404, message: 'Not Found' } })).toBeUndefined()
    expect(log).not.toHaveBeenCalled()
  })
})
