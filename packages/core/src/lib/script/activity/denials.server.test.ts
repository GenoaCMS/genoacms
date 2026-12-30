import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { LogRecord } from '@genoacms/contracts/logging'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memoryDatabase } from '#lib/script/testing/memoryDatabase.js'
import { setLoggingAdapter, clearLoggingAdapter, clearDeclarations } from '#lib/script/testing/host.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { storeComponent, storePublishedComponent, storeComposition } from '#lib/script/testing/componentStorage.js'
import { importModule, principal, runAction, type Parsed } from '#lib/script/testing/requests.js'
import { compositionRequest as request } from '#lib/script/testing/compositionCommands.js'

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

vi.mock('$app/server', async () => ({
  ...(await import('#lib/script/testing/compositionCommands.js')).appServerMock,
  form: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'form' } })
}))
vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/database/providers.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/database/providers.server.js')>(),
  ...(await import('#lib/script/testing/memoryDatabase.js')).memoryDatabaseProviders
}))
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
  ...(await import('#lib/script/testing/signingKeys.js')).testPolicyReaders
}))

const card = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Card', [attribute.string('9d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6', 'heading')])
const source = header('1c7a6b3f-2d4e-4f60-9b0c-1d2e3f4a5b6c', 'Source', [attribute.string('2e3f4a5b-6c7d-4e8f-9a0b-1c2d3e4f5a6b', 'heading')], 'dynamic')
const reader: AuthContext = principal(['components:read'], 'u1')

let records: LogRecord[] = []

const selected = (name: string, uid: string): Record<string, string> =>
  ({ ids: JSON.stringify([uid]), names: JSON.stringify([name]), confirmation: name })

const denials = (): LogRecord[] => records.filter(record => record.labels?.action === 'permission.denied')

const route = async (path: string): Promise<Parsed> => await importModule(`../../../routes/(admin)/${path}`)

beforeEach(() => {
  memory.clear()
  memoryDatabase.clear()
  clearDeclarations()
  records = []
  request.locals = { auth: reader }
  setLoggingAdapter({ write: async (record) => { records.push(record) } })
  storePublishedComponent(card)
  storeComponent(source, 'return heading')
  storeComposition(compositionEntry('home', 'root', [node('root', card)]))
})

afterEach(() => {
  clearLoggingAdapter()
  vi.restoreAllMocks()
})

describe('a remote function without a known principal', () => {
  const UNREADABLE = 'Your permissions cannot be read right now. Try again in a moment.'
  const thrownBy = async (run: Promise<unknown>): Promise<unknown> => await run.then(answer => ({ answered: answer }), (thrown: unknown) => thrown)

  it.each([
    ['saveComponentRemote', 'components/editor/[componentId]/save.remote.ts', { uid: source.uid, target: 'web-esmodule', body: 'return 1', version: 'v' }],
    ['publishComponentRemote', 'components/registrar/[componentId]/publish.remote.ts', { componentId: card.uid, note: 'n' }],
    ['compositionsPinningComponent', '../../lib/script/components/dependents.remote.ts', card.uid]
  ])('ACCESS.CHECK-2: %s answers the status, not a failure of its own', async (name, path, argument) => {
    const remote = (await route(path))[name]

    request.locals = { authUnavailable: true } as never
    expect(await thrownBy(remote(argument))).toMatchObject({ status: 503, body: { message: UNREADABLE } })
    request.locals = {} as never
    expect(await thrownBy(remote(argument))).toMatchObject({ status: 401, body: { message: 'unauthenticated' } })
    expect(records).toEqual([])
  })
})

describe('denials a route answers itself', () => {
  it('ACTIVITY.RECORD-4: saving code without components:code answers as before and records the denial', async () => {
    const { saveComponentRemote } = await route('components/editor/[componentId]/save.remote.ts')

    const answer = await saveComponentRemote({ uid: source.uid, target: 'web-esmodule', body: 'return 1', version: 'v' })

    expect(answer).toMatchObject({ status: 'fail' })
    expect(denials()).toHaveLength(1)
  })

  it.each(['addComponentTarget', 'removeComponentTarget'])('COMPONENTS.CODE-4, ACTIVITY.RECORD-4: %s without components:code writes nothing and records the denial', async (name) => {
    const change = (await route('components/editor/[componentId]/targets.remote.ts'))[name]
    const before = memory.snapshot()

    expect(await change({ uid: source.uid, target: 'web-esmodule', version: 'v' })).toMatchObject({ status: 'fail' })

    expect(memory.snapshot()).toEqual(before)
    expect(denials()).toHaveLength(1)
  })

  it.each(['addComponentTarget', 'removeComponentTarget'])('COMPONENTS.CODE-4: %s refuses arguments of another shape', async (name) => {
    const change = (await route('components/editor/[componentId]/targets.remote.ts'))[name]

    for (const argument of [{ uid: 'no-uuid', target: 'web-esmodule', version: 'v' }, { uid: source.uid, target: '', version: 'v' }, { uid: source.uid, target: 'web-esmodule' }]) {
      expect(await change(argument)).toEqual({ status: 'fail', text: 'Invalid data' })
    }
  })

  it('ACCESS.GRANT-5, ACTIVITY.RECORD-4: publishing without components:modify throws the denial, which handleError records once', async () => {
    const { publishComponentRemote } = await route('components/registrar/[componentId]/publish.remote.ts')
    const { handleError } = await importModule('../../../hooks.server.ts')

    const answer = await publishComponentRemote({ componentId: card.uid, note: 'n' }).catch((error: unknown) => error)
    expect(denials()).toHaveLength(0)
    const body = await handleError({ kind: 'unknown', error: answer, event: { locals: { auth: reader } } })

    expect(answer).toBeInstanceOf(PermissionDeniedError)
    expect(body).toEqual({ status: 403, message: 'Forbidden' })
    expect(denials()).toHaveLength(1)
  })

  it('ACCESS.GRANT-5, ACTIVITY.RECORD-4: deleting selected code components without permission answers 403 and records the denial', async () => {
    const { actions } = await route('components/editor/+page.server.ts')

    const outcome = await runAction(actions, 'deleteSelected', selected(source.name, source.uid), { auth: reader, path: '/components/editor' })

    expect(outcome.status).toBe(403)
    expect(outcome.data).toEqual({ reason: 'permission-denied' })
    expect(denials()).toHaveLength(1)
  })

  it('ACCESS.GRANT-5, ACTIVITY.RECORD-4: deleting selected components without permission answers 403 and records the denial', async () => {
    const { actions } = await route('components/registrar/+page.server.ts')

    const outcome = await runAction(actions, 'deleteSelected', selected(card.name, card.uid), { auth: reader, path: '/components/registrar' })

    expect(outcome.status).toBe(403)
    expect(outcome.data).toEqual({ reason: 'permission-denied' })
    expect(denials()).toHaveLength(1)
  })

  it('ACCESS.GRANT-5, ACTIVITY.RECORD-4: opening a composition without compositions:read throws the denial, which handleError records once', async () => {
    const { load } = await route('components/compositions/[compositionName]/+layout.server.ts')
    const { handleError } = await importModule('../../../hooks.server.ts')

    const answer = await load({ params: { compositionName: 'home' }, locals: { auth: reader }, depends: () => undefined }).catch((error: unknown) => error)
    expect(denials()).toHaveLength(0)
    await handleError({ kind: 'unknown', error: answer, event: { locals: { auth: reader } } })

    expect(answer).toBeInstanceOf(PermissionDeniedError)
    expect(denials()).toHaveLength(1)
  })

  it('ACCESS.GRANT-5: form actions on keys, security, iam, document, and editor routes answer 403 on denial', async () => {
    const cases: Array<{ file: string, action: string, fields: Record<string, string>, params?: Record<string, string>, path: string }> = [
      { file: 'configuration/keys/+page.server.ts', action: 'rotate', fields: {}, path: '/configuration/keys' },
      { file: 'configuration/security/+page.server.ts', action: 'save', fields: {}, path: '/configuration/security' },
      { file: 'configuration/iam/+page.server.ts', action: 'createAgent', fields: { name: 'bot', label: 'Bot', roles: '[]' }, path: '/configuration/iam' },
      { file: 'collections/[collectionName]/[documentId]/+page.server.ts', action: 'delete', fields: {}, params: { collectionName: 'test', documentId: 'd1' }, path: '/collections/test/d1' },
      { file: 'components/editor/[componentId]/+page.server.ts', action: 'undo', fields: { version: 'v1' }, params: { componentId: source.uid }, path: `/components/editor/${source.uid}` }
    ]

    for (const entry of cases) {
      const { actions } = await route(entry.file)
      const outcome = await runAction(actions, entry.action, entry.fields, { auth: reader, params: entry.params, path: entry.path })
      expect(outcome, entry.file).toEqual({ status: 403, data: { reason: 'permission-denied' } })
    }
  })
})

describe('denials that end a request', () => {
  it('ACTIVITY.RECORD-4: a denial a selection recorded is not recorded again when the action answers 403', async () => {
    const remover = principal(['db:collection:read', 'db:collection:delete'], 'u1')
    memoryDatabase.set('test', 'd1', { name: 'a' })
    memoryDatabase.set('test', 'd2', { name: 'b' })
    const remove = memoryDatabase.deleteDocument
    vi.spyOn(memoryDatabase, 'deleteDocument').mockImplementation(async (reference: Parsed) => {
      if (reference.id === 'd2') throw new PermissionDeniedError('u1', 'db:collection:delete', 'test')
      return await remove(reference)
    })
    const { actions } = await route('collections/[collectionName]/+page.server.ts')

    const outcome = await runAction(actions, 'delete', { documents: JSON.stringify(['d1', 'd2']) }, { auth: remover, params: { collectionName: 'test' }, path: '/collections/test' })

    expect(outcome.status).toBe(403)
    expect(outcome.data).toEqual({ reason: 'permission-denied' })
    expect(denials()).toHaveLength(1)
  })
})

describe('denials that end a request in handleError', () => {
  const nobody: AuthContext = principal([], 'u2')
  const handleError = async (error: unknown, auth: AuthContext): Promise<void> => {
    const hooks = await importModule('../../../hooks.server.ts')
    await hooks.handleError({ error, event: { locals: { auth } }, status: 500, message: 'Internal Error' })
  }

  it('ACTIVITY.RECORD-4: a denial that ends a request in handleError is recorded', async () => {
    await handleError(new PermissionDeniedError('u2', 'db:collection:read', 'test'), nobody)

    expect(denials()).toHaveLength(1)
    expect(denials()[0].payload).toMatchObject({ payload: { target: { permission: 'db:collection:read', resource: 'test' }, outcome: 'denied' } })
  })

  it('ACTIVITY.RECORD-4: a denial in the storage page\'s load is recorded once', async () => {
    request.locals = { auth: nobody }
    const { load } = await route('storage/[bucketId]/[...path]/contents/+page.server.ts')

    const answer = await load({ params: { bucketId: 'genoacms', path: '' }, locals: { auth: nobody } }).catch((error: unknown) => error)
    await handleError(answer, nobody)

    expect(answer).toMatchObject({ status: 403 })
    expect(denials()).toHaveLength(1)
  })

  it('ACTIVITY.RECORD-4: a denial in nextPage is recorded once', async () => {
    request.locals = { auth: nobody }
    const { nextPage } = await route('storage/[bucketId]/[...path]/contents/listing.remote.ts')

    const answer = await nextPage({ bucket: 'genoacms', directory: '', pageToken: 't' }).catch((error: unknown) => error)
    await handleError(answer, nobody)

    expect(answer).toMatchObject({ status: 403 })
    expect(denials()).toHaveLength(1)
  })

  it('ACTIVITY.RECORD-4, COMPONENTS.COMPOSITION-10: opening a composition editor without compositions:read and components:read records both denials', async () => {
    request.locals = { auth: nobody }
    const { load } = await route('components/compositions/[compositionName]/+layout.server.ts')

    const answer = await load({ params: { compositionName: 'home' }, locals: { auth: nobody }, depends: () => undefined }).catch((error: unknown) => error)
    const permissions = (): string[] => denials().map(record => (record.payload as Parsed).payload.target.permission).sort()
    const recordedBeforeRejection = permissions()
    await handleError(answer, nobody)

    expect(answer).toBeInstanceOf(PermissionDeniedError)
    expect(answer).toMatchObject({ permission: 'components:read' })
    expect(recordedBeforeRejection).toEqual(['compositions:read'])
    expect(permissions()).toEqual(['components:read', 'compositions:read'])
  })

  it('ACTIVITY.RECORD-4: a request that meets two denials records two', async () => {
    request.locals = { auth: nobody }
    const { load } = await route('components/compositions/[compositionName]/+layout.server.ts')

    const answer = await load({ params: { compositionName: 'home' }, locals: { auth: nobody }, depends: () => undefined }).catch((error: unknown) => error)
    await handleError(answer, nobody)

    expect(denials().map(record => (record.payload as Parsed).payload.target.permission).sort()).toEqual(['components:read', 'compositions:read'])
  })
})

describe('the error that ends a request', () => {
  const nobody: AuthContext = principal([], 'u2')
  const handleError = async (caught: Parsed): Promise<unknown> => {
    const hooks = await importModule('../../../hooks.server.ts')
    return await hooks.handleError({ ...caught, event: { locals: { auth: nobody } } })
  }
  const logged = (): ReturnType<typeof vi.spyOn> => vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const headerOf = (answer: unknown): string => `[genoacms:error] [${(answer as { errorId: string }).errorId}]`
  const unexpected = { status: 500, message: 'An unexpected error occurred.', errorId: expect.any(String) }

  it('ACTIVITY.RECORD-4, SHELL.PAGE-2: an unexpected error is logged under its correlation ID with the stack of each of its causes', async () => {
    const log = logged()
    const cause = new Error('storage/unavailable')
    const error = new Error('collection/unverifiable', { cause })

    const answer = await handleError({ kind: 'unknown', error })

    expect(log.mock.calls).toEqual([[headerOf(answer)], [error.stack], [cause.stack]])
    expect(answer).toEqual(unexpected)
  })

  it('ACTIVITY.RECORD-4, SHELL.PAGE-2: a thrown value that is not an Error is logged as a string', async () => {
    const log = logged()

    const answer = await handleError({ kind: 'unknown', error: 42 })

    expect(log.mock.calls).toEqual([[headerOf(answer)], ['42']])
  })

  it('ACTIVITY.RECORD-4, SHELL.PAGE-2: a cause that is not an Error ends the chain, logged as a string, and a stack empty or undefined is not logged', async () => {
    const log = logged()
    const unstacked = new Error('storage/unavailable', { cause: 42 })
    unstacked.stack = undefined
    const stackless = new Error('collection/not-found', { cause: unstacked })
    stackless.stack = ''
    const error = new Error('collection/unverifiable', { cause: stackless })

    const answer = await handleError({ kind: 'unknown', error })

    expect(log.mock.calls).toEqual([[headerOf(answer)], [error.stack], ['42']])
  })

  it('ACCESS.GRANT-5, ACTIVITY.RECORD-4: handleError returns 403 Forbidden for an uncaught PermissionDeniedError, records once, and skips console.error', async () => {
    const log = logged()
    const error = new PermissionDeniedError('u2', 'db:collection:read', 'test')

    const answer = await handleError({ kind: 'unknown', error })

    expect(denials()).toHaveLength(1)
    expect(log).not.toHaveBeenCalled()
    expect(answer).toEqual({ status: 403, message: 'Forbidden' })
  })

  it('ACTIVITY.RECORD-4, SHELL.PAGE-2: a remote function\'s invalid arguments are logged with their correlation ID and issues', async () => {
    const log = logged()
    const issues = [{ message: 'Expected string' }]

    const answer = await handleError({ kind: 'validation', error: { status: 400, message: 'Bad Request' }, issues })

    expect(log.mock.calls).toEqual([[`${headerOf(answer)} Remote function schema validation failed:`, issues]])
    expect(answer).toEqual({ errorId: expect.any(String) })
  })

  it('ACTIVITY.RECORD-4: an app or framework error is not logged', async () => {
    const log = logged()

    await handleError({ kind: 'app', error: { status: 403, message: 'permission-denied' } })
    await handleError({ kind: 'framework', error: { status: 404, message: 'Not Found' } })

    expect(log).not.toHaveBeenCalled()
  })
})
