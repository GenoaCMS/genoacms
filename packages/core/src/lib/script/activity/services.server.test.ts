import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { LogRecord } from '@genoacms/contracts/logging'
import { verify } from '#lib/script/signing/envelope.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { withRequestIdentity, type AuthContext } from '#lib/script/authorization/context.js'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import { memoryDatabase } from '#lib/script/testing/memoryDatabase.js'
import { testKeyResolution } from '#lib/script/testing/signingKeys.js'
import { setLoggingAdapter, clearLoggingAdapter, clearDeclarations } from '#lib/script/testing/host.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { storeComponent, storePublishedComponent, storeComposition, headerPath, definitionPath, entryPath } from '#lib/script/testing/componentStorage.js'
import { createTestLanguage, storeTargets, targetOf, type TestLanguage } from '#lib/script/testing/testLanguage.js'
import { handle, useTool, callTool } from '#lib/script/testing/mcp.js'
import { importModule, principal, type Parsed } from '#lib/script/testing/requests.js'
import { collections } from '../../../../genoa.config/collections'

vi.setConfig({ testTimeout: 60_000 })

const lock = vi.hoisted(() => ({ locked: false }))
const testLanguage = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('$app/server', () => ({
  command: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'command' } }),
  form: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'form' } }),
  query: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'query' } }),
  getRequestEvent: () => ({ locals: { auth: person } })
}))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { switchedHost } = await import('#lib/script/testing/languages.js')
  const { withTestLanguage } = await import('#lib/script/testing/testLanguage.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const declared = withDeclarations(host)
  const tested = withTestLanguage(declared, () => (testLanguage.current as TestLanguage).adapter)
  return { host: switchedHost(() => testLanguage.current !== undefined ? tested : declared) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/database/providers.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/database/providers.server.js')>(),
  ...(await import('#lib/script/testing/memoryDatabase.js')).memoryDatabaseProviders
}))
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => {
  const { testPolicyReaders, testSecurityPolicy } = await import('#lib/script/testing/signingKeys.js')
  return {
    ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
    ...testPolicyReaders,
    governingPolicy: async () => ({ ok: true as const, policy: { ...testSecurityPolicy, webhookOrigins: ['https://hooks.test'] } })
  }
})
vi.mock('#lib/script/authorization/declared.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/authorization/declared.server.js')>(),
  isAdministrationLocked: () => lock.locked
}))

interface Entry {
  actor: Parsed
  action: string
  target: Record<string, unknown>
  outcome: string
  error?: string
}

const EMAIL = 'editor@example.com'
const ADDRESS = '203.0.113.7'
const person: AuthContext = withRequestIdentity(principal(['*'], 'u1'), { email: EMAIL, address: ADDRESS })
const agent = withRequestIdentity(principal(['*'], 'agent:site-builder'), { address: '198.51.100.1' })
const bucket = memory.bucket

const card = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Card', [attribute.string('9d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6', 'heading')])
const source = header('1c7a6b3f-2d4e-4f60-9b0c-1d2e3f4a5b6c', 'Source', [attribute.string('2e3f4a5b-6c7d-4e8f-9a0b-1c2d3e4f5a6b', 'heading')], 'dynamic')
const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [attribute.components('4f0d9e6c-5071-4293-9e3f-4a5b6c7d8e9f', 'children')])
const [HEADING] = card.attributeOrder
const CHILDREN = section.attributeOrder[0]
const testCollection = collections.find(collection => collection.name === 'test') as NonNullable<typeof collections[number]>

const headerVersion = (uid: string): string => memory.versionOf(headerPath(uid)) as string
const sourceVersion = (uid: string): string => memory.versionOf(definitionPath(uid)) as string
const compositionVersion = (name: string): string => memory.versionOf(entryPath(name)) as string

let records: LogRecord[] = []

const verifiedEntry = async (record: LogRecord): Promise<Entry> => {
  const resolved = await testKeyResolution.resolveVerificationKey((record.payload as { keyId: string }).keyId)
  if (!resolved.ok) throw new Error(resolved.reason)
  const result = verify<Parsed>(record.payload, 'genoacms.activityEntry.v1', resolved.key)
  if (!result.valid) throw new Error(result.reason)
  return result.payload
}

/** Runs `act` and returns the entries it recorded, each verified with its key. */
async function entriesOf (act: () => Promise<unknown>): Promise<Entry[]> {
  records = []
  await act()
  return await Promise.all(records.map(verifiedEntry))
}

/** Runs `act` and expects one `succeeded` entry of `action` on `target`. */
async function expectSucceeded (act: () => Promise<unknown>, action: string, target: Record<string, unknown>): Promise<Entry> {
  const entries = await entriesOf(act)
  expect(entries.map(({ action, target, outcome }) => ({ action, target, outcome }))).toEqual([{ action, target, outcome: 'succeeded' }])
  return entries[0]
}

const service = async (path: string): Promise<Parsed> => await importModule(path)
const compositionsService = async () => await service('#lib/script/components/composition/user.server.js')
const storageService = async () => await service('#lib/script/storage/user.server.js')
const databaseService = async () => await service('#lib/script/database/user.server.js')
const configurationService = async () => await service('#lib/script/configuration/user.server.js')
const agentService = async () => await service('#lib/script/agents/administration.server.js')
const headerService = async () => await service('#lib/script/components/componentHeader/user.server.js')
const editorService = async () => await service('#lib/script/components/editor/user.server.js')
const recordDenial = async () => (await service('#lib/script/activity/record.server.js')).recordDenial

const failWhen = (method: 'deleteObject', fails: (name: string) => boolean, message: (name: string) => string): void => {
  const original = memoryProviders[method]
  vi.spyOn(memoryProviders, method).mockImplementation(async (reference: Parsed) => {
    if (fails(reference.name)) throw new Error(message(reference.name))
    return await original(reference)
  })
}

const storeSimpleComposition = (name: string): void => { storeComposition(compositionEntry(name, 'root', [node('root', card)])) }

beforeEach(() => {
  memory.clear()
  memoryDatabase.clear()
  clearDeclarations()
  lock.locked = false
  testLanguage.current = undefined
  records = []
  setLoggingAdapter({ write: async (record) => { records.push(record) } })
  storePublishedComponent(card)
  storePublishedComponent(section)
  storeComponent(source, 'return heading')
  storeComposition(compositionEntry('home', 'root', [node('root', section, { [CHILDREN]: ['c1'] }), node('c1', card, { [HEADING]: 'hello' })]))
})

afterEach(() => {
  clearLoggingAdapter()
  vi.restoreAllMocks()
})

describe('changes', () => {
  it('ACTIVITY.RECORD-1, ACTIVITY.RECORD-2: every change operation records succeeded with its documented action and target', async () => {
    const components = await headerService()
    const editor = await editorService()
    const compositions = await compositionsService()
    const storage = await storageService()
    const database = await databaseService()
    const configuration = await configurationService()
    const agents = await agentService()

    const hero = await expectSucceeded(async () => await useTool(agent, 'create_component', { name: 'Hero', type: 'prebuilt' }), 'component.register', { component: expect.any(String), name: 'Hero' })
    expect(hero.actor).toEqual({ kind: 'agent', subject: 'agent:site-builder', address: '198.51.100.1' })
    await expectSucceeded(async () => await editor.createUserComponent(person, 'Script'), 'component.register', { component: expect.any(String), name: 'Script' })
    const read = await useTool(agent, 'get_component', { uid: card.uid })
    await expectSucceeded(async () => await useTool(agent, 'update_component', { uid: card.uid, version: read.version, name: 'Card 2', attributes: read.attributes }), 'component.header.save', { component: card.uid })
    await expectSucceeded(async () => await components.undoUserComponentHeader(person, card.uid, headerVersion(card.uid)), 'component.undo', { component: card.uid, part: 'header' })
    await expectSucceeded(async () => await components.redoUserComponentHeader(person, card.uid, headerVersion(card.uid)), 'component.redo', { component: card.uid, part: 'header' })
    await expectSucceeded(async () => await useTool(agent, 'save_component_source', { uid: source.uid, version: sourceVersion(source.uid), target: 'web-esmodule', body: 'return heading + "!"' }), 'component.source.save', { component: source.uid })
    await expectSucceeded(async () => await editor.undoUserComponentBody(person, source.uid, sourceVersion(source.uid)), 'component.undo', { component: source.uid, part: 'source' })
    await expectSucceeded(async () => await editor.redoUserComponentBody(person, source.uid, sourceVersion(source.uid)), 'component.redo', { component: source.uid, part: 'source' })
    await expectSucceeded(async () => await useTool(agent, 'publish_component', { uid: source.uid, note: 'by an agent' }), 'component.publish', { component: source.uid })
    await expectSucceeded(async () => await useTool(agent, 'delete_component', { uid: hero.target.component }), 'component.delete', { component: hero.target.component })

    await expectSucceeded(async () => await useTool(agent, 'create_composition', { name: 'about', component: card.uid }), 'composition.create', { composition: 'about' })
    const added = await expectSucceeded(async () => await useTool(agent, 'add_node', { composition: 'home', version: compositionVersion('home'), parent: 'root', slot: CHILDREN, component: card.uid }), 'composition.edit', { composition: 'home', node: expect.any(String) })
    const addedNode = added.target.node as string
    await expectSucceeded(async () => await useTool(agent, 'set_values', { composition: 'home', version: compositionVersion('home'), node: 'c1', values: { [HEADING]: 'changed' } }), 'composition.edit', { composition: 'home', node: 'c1' })
    await expectSucceeded(async () => await useTool(agent, 'move_node', { composition: 'home', version: compositionVersion('home'), node: addedNode, parent: 'root', slot: CHILDREN, position: 0 }), 'composition.edit', { composition: 'home', node: addedNode })
    await expectSucceeded(async () => await compositions.editUserNode(person, 'home', compositionVersion('home'), { uid: 'c1', data: { [HEADING]: { value: 'edited' } } }), 'composition.edit', { composition: 'home', node: 'c1' })
    await expectSucceeded(async () => await useTool(agent, 'remove_node', { composition: 'home', version: compositionVersion('home'), node: addedNode }), 'composition.edit', { composition: 'home', node: addedNode })
    await expectSucceeded(async () => await useTool(agent, 'set_preview_url', { composition: 'home', version: compositionVersion('home'), url: 'https://example.com/home' }), 'composition.preview-url', { composition: 'home' })
    await expectSucceeded(async () => await compositions.stepUserComposition(person, 'home', compositionVersion('home'), 'undo'), 'composition.undo', { composition: 'home' })
    await expectSucceeded(async () => await compositions.stepUserComposition(person, 'home', compositionVersion('home'), 'redo'), 'composition.redo', { composition: 'home' })
    await expectSucceeded(async () => await useTool(agent, 'build_composition', { composition: 'home' }), 'composition.build', { composition: 'home' })
    await expectSucceeded(async () => await useTool(agent, 'delete_composition', { composition: 'about' }), 'composition.delete', { compositions: ['about'] })

    const created = await expectSucceeded(async () => await database.createUserDocument(person, testCollection, { name: 'a', isA: true }), 'document.create', { collection: 'test', document: expect.any(String) })
    expect(created.actor).toEqual({ kind: 'person', subject: 'u1', email: EMAIL, address: ADDRESS })
    const id = created.target.document as string
    expect(memoryDatabase.get('test', id)).toEqual({ name: 'a', isA: true })
    await expectSucceeded(async () => await useTool(agent, 'update_document', { collection: 'test', id, data: { name: 'b' } }), 'document.update', { collection: 'test', document: id })
    await expectSucceeded(async () => await useTool(agent, 'delete_document', { collection: 'test', id }), 'document.delete', { collection: 'test', documents: [id] })

    await expectSucceeded(async () => await useTool(agent, 'upload_object', { bucket, name: 'a/1.txt', content: 'x' }), 'storage.upload', { bucket, items: ['a/1.txt'] })
    await expectSucceeded(async () => await useTool(agent, 'create_directory', { bucket, path: 'd/' }), 'storage.create-directory', { bucket, directory: 'd/' })
    await expectSucceeded(async () => await useTool(agent, 'move_object', { bucket, name: 'a/1.txt', destination: 'c/1.txt' }), 'storage.move', { bucket, items: ['a/1.txt'], destination: 'c/1.txt' })
    await expectSucceeded(async () => await storage.moveUserDirectory(person, { bucket, name: 'd/' }, 'e/'), 'storage.move', { bucket, items: ['d/'], destination: 'e/' })
    await expectSucceeded(async () => await useTool(agent, 'delete_object', { bucket, name: 'c/1.txt' }), 'storage.delete', { bucket, items: ['c/1.txt'] })
    await expectSucceeded(async () => await storage.deleteUserDirectory(person, { bucket, name: 'e/' }), 'storage.delete', { bucket, items: ['e/'] })

    const { writeRolesManifest, writeUsersManifest } = await service('#lib/script/authorization/manifests.server.js')
    await writeRolesManifest([])
    await writeUsersManifest([])
    const role = { name: 'Editor', grants: [{ permission: 'compositions:read', resource: '*' }] }
    await expectSucceeded(async () => await configuration.createUserRole(person, role), 'role.create', { role: 'Editor' })
    await expectSucceeded(async () => await configuration.updateUserRole(person, { ...role, grants: [] }), 'role.update', { role: 'Editor' })
    const account = { subject: 'array:s-1', email: 's-1@example.com', roles: [] }
    await expectSucceeded(async () => await configuration.upsertUserAccount(person, account), 'account.create', { account: 'array:s-1' })
    await expectSucceeded(async () => await configuration.upsertUserAccount(person, { ...account, email: 's-2@example.com' }), 'account.update', { account: 'array:s-1' })
    await expectSucceeded(async () => await configuration.assignUserAccountRoles(person, 'array:s-1', ['Editor']), 'account.update', { account: 'array:s-1' })
    await expectSucceeded(async () => await configuration.removeUserAccount(person, 'array:s-1'), 'account.delete', { account: 'array:s-1' })
    await expectSucceeded(async () => await configuration.deleteUserRole(person, 'Editor'), 'role.delete', { role: 'Editor' })

    await expectSucceeded(async () => await agents.createAgent(person, { name: 'bot', label: 'Bot', roles: [] }), 'agent.create', { agent: 'agent:bot' })
    await expectSucceeded(async () => await agents.updateAgent(person, 'agent:bot', { label: 'Robot', roles: [] }), 'agent.update', { agent: 'agent:bot' })
    await expectSucceeded(async () => await agents.reissueAgentToken(person, 'agent:bot'), 'agent.token', { agent: 'agent:bot' })
    await expectSucceeded(async () => await agents.revokeAgent(person, 'agent:bot'), 'agent.revoke', { agent: 'agent:bot' })
  })

  it('ACTIVITY.RECORD-2: a failed change records failed with its error code and rethrows', async () => {
    const compositions = await compositionsService()
    const configuration = await configurationService()
    const database = await databaseService()

    const stale = compositionVersion('home')
    await compositions.setUserValues(person, 'home', stale, 'c1', { [HEADING]: 'first' })
    let conflict: unknown
    const conflicted = await entriesOf(async () => { await compositions.setUserValues(person, 'home', stale, 'c1', { [HEADING]: 'second' }).catch((error: unknown) => { conflict = error }) })
    expect((conflict as Error).message).toMatch(/^conflict\/modified-since: /)
    expect(conflicted).toMatchObject([{ action: 'composition.edit', target: { composition: 'home', node: 'c1' }, outcome: 'failed', error: 'conflict/modified-since' }])

    lock.locked = true
    let refused: Parsed
    const locked = await entriesOf(async () => { refused = await configuration.createUserRole(person, { name: 'Editor', grants: [] }) })
    expect(refused).toEqual({ ok: false, reason: 'administration/locked-by-configuration' })
    expect(locked).toMatchObject([{ action: 'role.create', target: { role: 'Editor' }, outcome: 'failed', error: 'administration/locked-by-configuration' }])

    const missing = await entriesOf(async () => {
      await expect(database.updateUserDocument(person, { collection: testCollection, id: 'x' }, { name: 'b' })).rejects.toThrow('documents/not-found: test/x')
    })
    expect(missing).toMatchObject([{ action: 'document.update', target: { collection: 'test', document: 'x' }, outcome: 'failed', error: 'documents/not-found' }])
  })

  it('ACTIVITY.RECORD-2, ACTIVITY.RECORD-4: a denied change records permission.denied once at the boundary, never as a failed change', async () => {
    const reader = withRequestIdentity(principal(['compositions:read', 'components:read'], 'agent:reader'), { address: '198.51.100.1' })

    const entries = await entriesOf(async () => {
      const response = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_composition', arguments: { name: 'about', component: card.uid } } }, reader, undefined, await recordDenial())
      expect(response?.result.isError).toBe(true)
    })

    expect(entries).toEqual([{
      at: expect.any(Number),
      actor: { kind: 'agent', subject: 'agent:reader', address: '198.51.100.1' },
      action: 'permission.denied',
      target: { permission: 'compositions:structure_edit' },
      outcome: 'denied'
    }])
    expect(await callTool(reader, 'create_composition', { name: 'about', component: card.uid })).toMatchObject({ isError: true })
  })
})

describe('changes the audit found untested', () => {
  it('ACTIVITY.RECORD-1: deleting a component the user registered records component.delete', async () => {
    const editor = await editorService()
    const uid = await editor.createUserComponent(person, 'Script')
    const component = await editor.getUserComponent(person, uid)

    await expectSucceeded(async () => await editor.deleteUserComponent(person, component), 'component.delete', { component: uid })
  })

  it('ACTIVITY.RECORD-1: a failed create records the target of a failure', async () => {
    const components = await headerService()
    const editor = await editorService()
    const compositions = await compositionsService()
    const database = await databaseService()
    const failedOf = async (act: () => Promise<unknown>): Promise<Array<Pick<Entry, 'action' | 'target' | 'outcome'>>> =>
      (await entriesOf(async () => await act().catch(() => undefined))).map(({ action, target, outcome }) => ({ action, target, outcome }))

    expect(await failedOf(async () => await database.createUserDocument(person, testCollection, { name: 1 })))
      .toEqual([{ action: 'document.create', target: { collection: 'test' }, outcome: 'failed' }])
    expect(await failedOf(async () => await components.registerUserComponentHeader(person, { name: 'Dyn', type: 'dynamic', attributes: [] })))
      .toEqual([{ action: 'component.register', target: { name: 'Dyn' }, outcome: 'failed' }])
    vi.spyOn(memoryProviders, 'uploadObject').mockRejectedValueOnce(new Error('storage/unavailable: down'))
    expect(await failedOf(async () => await editor.createUserComponent(person, 'Script')))
      .toEqual([{ action: 'component.register', target: { name: 'Script' }, outcome: 'failed' }])
    expect(await failedOf(async () => await compositions.addUserChildNode(person, 'home', compositionVersion('home'), { parent: 'root', slot: CHILDREN, componentUID: '5a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' })))
      .toEqual([{ action: 'composition.edit', target: { composition: 'home', node: 'root' }, outcome: 'failed' }])
  })

  it('ACTIVITY.RECORD-1: a read writes no entry', async () => {
    const components = await headerService()
    const compositions = await compositionsService()
    const { listUserComposableComponents } = await service('#lib/script/components/publication/user.server.js')

    const entries = await entriesOf(async () => {
      await components.getUserComponentHeader(person, { uid: card.uid })
      await listUserComposableComponents(person)
      await compositions.openUserCompositionEntry(person, 'home')
    })

    expect(entries).toEqual([])
  })
})

describe('selections', () => {
  it('ACTIVITY.RECORD-2: a selection done whole writes one succeeded entry', async () => {
    for (const name of ['a', 'b', 'c']) storeSimpleComposition(name)
    const compositions = await compositionsService()

    const entries = await entriesOf(async () => await compositions.deleteUserCompositions(person, ['a', 'b', 'c']))

    expect(entries).toMatchObject([{ action: 'composition.delete', outcome: 'succeeded', target: { compositions: ['a', 'b', 'c'] } }])
  })

  it('ACTIVITY.RECORD-2: a partly failed selection writes one succeeded and one failed entry', async () => {
    const names = ['1.txt', '2.txt', '3.txt', '4.txt']
    for (const name of names) memory.set(name, 'x')
    failWhen('deleteObject', name => name === '2.txt' || name === '4.txt', name => `storage/not-found: ${name}`)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const storage = await storageService()
    const { bulkResultOf } = await importModule('#lib/script/storage/bulkResult.js')

    let outcome: Parsed
    const entries = await entriesOf(async () => { outcome = await storage.deleteUserItems(person, names.map(name => ({ bucket, name }))) })

    expect(entries).toMatchObject([
      { action: 'storage.delete', outcome: 'succeeded', target: { bucket, items: ['1.txt', '3.txt'] } },
      { action: 'storage.delete', outcome: 'failed', target: { bucket, items: ['2.txt', '4.txt'] }, error: 'storage/not-found' }
    ])
    expect(bulkResultOf(outcome, ({ name }: { name: string }) => name)).toEqual({ done: 2, failed: ['2.txt', '4.txt'] })
  })

  it('ACTIVITY.RECORD-2: a storage selection across buckets writes the entries of each bucket under its name', async () => {
    const other = 'other-bucket'
    memory.set('a.txt', 'x')
    memory.set('c.txt', 'x')
    await memoryProviders.uploadObject({ bucket: other, name: 'b.txt' }, 'x', {})
    failWhen('deleteObject', name => name === 'c.txt', name => `storage/not-found: ${name}`)
    const storage = await storageService()

    const entries = await entriesOf(async () => await storage.deleteUserItems(person, [
      { bucket, name: 'a.txt' }, { bucket: other, name: 'b.txt' }, { bucket, name: 'c.txt' }
    ]))

    expect(entries.map(({ action, target, outcome, error }) => ({ action, target, outcome, error }))).toEqual([
      { action: 'storage.delete', outcome: 'succeeded', target: { bucket, items: ['a.txt'] }, error: undefined },
      { action: 'storage.delete', outcome: 'failed', target: { bucket, items: ['c.txt'] }, error: 'storage/not-found' },
      { action: 'storage.delete', outcome: 'succeeded', target: { bucket: other, items: ['b.txt'] }, error: undefined }
    ])
  })

  it('ACTIVITY.RECORD-2: uploading a selection records storage.upload per bucket', async () => {
    const storage = await storageService()

    const entries = await entriesOf(async () => await storage.uploadUserObjects(person, [
      { reference: { bucket, name: 'u/1.txt' }, data: 'x' }, { reference: { bucket, name: 'u/2.txt' }, data: 'y' }
    ]))

    expect(entries).toMatchObject([{ action: 'storage.upload', outcome: 'succeeded', target: { bucket, items: ['u/1.txt', 'u/2.txt'] } }])
  })

  it('ACTIVITY.RECORD-2: moving a selection records storage.move with its destination', async () => {
    memory.set('m/1.txt', 'x')
    memory.set('m/2.txt', 'y')
    const storage = await storageService()

    const entries = await entriesOf(async () => await storage.moveUserItems(person, 'n/', [
      { reference: { bucket, name: 'm/1.txt' }, destination: 'n/1.txt' }, { reference: { bucket, name: 'm/2.txt' }, destination: 'n/2.txt' }
    ], () => undefined))

    expect(entries).toMatchObject([{ action: 'storage.move', outcome: 'succeeded', target: { bucket, items: ['m/1.txt', 'm/2.txt'], destination: 'n/' } }])
  })

  it('ACTIVITY.RECORD-2: a selection with nothing done writes no succeeded entry', async () => {
    failWhen('deleteObject', () => true, name => `storage/not-found: ${name}`)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const storage = await storageService()

    const entries = await entriesOf(async () => await storage.deleteUserItems(person, [{ bucket, name: 'x.txt' }]))

    expect(entries.map(({ outcome }) => outcome)).toEqual(['failed'])
  })

  it('ACTIVITY.RECORD-2: a selection\'s failed entry carries the first failure\'s code', async () => {
    memory.set('f/1.txt', 'x')
    memory.set('f/2.txt', 'y')
    failWhen('deleteObject', () => true, name => name === 'f/1.txt' ? `storage/unavailable: ${name}` : `storage/not-found: ${name}`)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const storage = await storageService()

    const entries = await entriesOf(async () => await storage.deleteUserItems(person, [{ bucket, name: 'f/1.txt' }, { bucket, name: 'f/2.txt' }]))

    expect(entries).toMatchObject([{ outcome: 'failed', error: 'storage/unavailable' }])
  })

  it('ACTIVITY.RECORD-2: a selection that stops at a failure lists no item it never attempted', async () => {
    for (const name of ['a', 'b', 'c']) storeSimpleComposition(name)
    failWhen('deleteObject', name => name === entryPath('b'), name => `storage/unavailable: ${name}`)
    const compositions = await compositionsService()

    const entries = await entriesOf(async () => await compositions.deleteUserCompositions(person, ['a', 'b', 'c']))

    expect(entries).toMatchObject([
      { action: 'composition.delete', outcome: 'succeeded', target: { compositions: ['a'] } },
      { action: 'composition.delete', outcome: 'failed', target: { compositions: ['b'] }, error: 'storage/unavailable' }
    ])
  })

  it('ACTIVITY.RECORD-2, ACTIVITY.RECORD-4: an item denied in a selection is a denial, not a failure', async () => {
    memoryDatabase.set('test', 'd1', { name: 'a' })
    memoryDatabase.set('test', 'd2', { name: 'b' })
    const remove = memoryDatabase.deleteDocument
    vi.spyOn(memoryDatabase, 'deleteDocument').mockImplementation(async (reference: Parsed) => {
      if (reference.id === 'd2') throw new PermissionDeniedError('u1', 'db:collection:delete', 'test')
      return await remove(reference)
    })
    const database = await databaseService()

    const entries = await entriesOf(async () => await database.deleteUserDocuments(person, testCollection, ['d1', 'd2']))

    expect(entries).toMatchObject([
      { action: 'document.delete', outcome: 'succeeded', target: { collection: 'test', documents: ['d1'] } },
      { action: 'permission.denied', outcome: 'denied', target: { permission: 'db:collection:delete', resource: 'test' } }
    ])
  })

  it('ACTIVITY.RECORD-2, ACTIVITY.LOG-1: a selection of 75 items writes its first 50 names and the total', async () => {
    const names = Array.from({ length: 75 }, (_, index) => `f/${index}.txt`)
    for (const name of names) memory.set(name, 'x')
    const storage = await storageService()

    const entries = await entriesOf(async () => await storage.deleteUserItems(person, names.map(name => ({ bucket, name }))))

    expect(entries).toHaveLength(1)
    expect(entries[0].target).toEqual({ bucket, items: names.slice(0, 50), itemsTotal: 75 })
  })
})

describe('webhook URLs of a composition', () => {
  it('ACTIVITY.RECORD-1: setting webhook URLs is recorded as composition.webhook-urls', async () => {
    const compositions = await compositionsService()
    const set = async (url: string): Promise<unknown> => await compositions.setUserWebhookURLs(person, 'home', compositionVersion('home'), [url])

    await expectSucceeded(async () => await set('https://hooks.test/h'), 'composition.webhook-urls', { composition: 'home' })

    const refused = await entriesOf(async () => { await set('https://other.test/h').catch(() => {}) })
    expect(refused).toMatchObject([{ action: 'composition.webhook-urls', target: { composition: 'home' }, outcome: 'failed', error: 'compositions/webhook-origin-not-allowed' }])
  })
})

describe('targets of a component', () => {
  const uid = source.uid

  it.each([
    { action: 'component.target.add', command: 'addComponentTarget', held: { first: targetOf('one') } },
    { action: 'component.target.remove', command: 'removeComponentTarget', held: { first: targetOf('one'), second: targetOf('two') } }
  ])('ACTIVITY.RECORD-1: changing targets is recorded: $action', async ({ action, command, held }) => {
    testLanguage.current = createTestLanguage()
    const commands = await service('/src/routes/(admin)/components/editor/[componentId]/targets.remote')
    const change = async (version: string): Promise<Parsed> => await commands[command]({ uid, target: 'second', version })
    const target = { component: uid, target: 'second' }
    storeTargets(uid, held)
    const stale = sourceVersion(uid)
    storeTargets(uid, held)

    const failed = await entriesOf(async () => await change(stale))
    expect(failed).toMatchObject([{ action, target, outcome: 'failed', error: 'conflict/modified-since' }])

    await expectSucceeded(async () => await change(sourceVersion(uid)), action, target)
  })
})
