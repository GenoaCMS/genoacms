import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { LogRecord } from '@genoacms/contracts/logging'
import { verify } from '#lib/script/signing/envelope.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { withRequestIdentity } from '#lib/script/authorization/context.js'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memoryDatabase } from '#lib/script/testing/memoryDatabase.js'
import { testKeyResolution } from '#lib/script/testing/signingKeys.js'
import { setLoggingAdapter, clearLoggingAdapter, clearDeclarations } from '#lib/script/testing/host.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { storePublishedComponent, storeComposition, storedComposition, entryPath } from '#lib/script/testing/componentStorage.js'
import { principal, type Parsed } from '#lib/script/testing/requests.js'

const request = vi.hoisted(() => ({ locals: {} as Record<string, unknown> }))

vi.mock('$app/server', () => ({
  command: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'command' } }),
  query: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'query' } }),
  getRequestEvent: () => request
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
vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => {
  const { testPolicyReaders, testSecurityPolicy } = await import('#lib/script/testing/signingKeys.js')
  return {
    ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
    ...testPolicyReaders,
    governingPolicy: async () => ({ ok: true as const, policy: { ...testSecurityPolicy, webhookOrigins: ['https://hooks.test'] } })
  }
})

const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [attribute.components('4f0d9e6c-5071-4293-9e3f-4a5b6c7d8e9f', 'children')])
const card = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Card', [attribute.string('9d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6', 'heading')])
const strict = header('7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e', 'Strict', [
  attribute.string('title-uid', 'title'),
  attribute.components('slot-uid', 'slot', undefined, { minItems: 1 })
])
const linky = header('1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', 'Linky', [attribute.string('title-uid', 'title'), attribute.link('link-uid', 'link')])
const refs = header('5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', 'Refs', [
  attribute.string('heading-uid', 'heading'),
  attribute.documentReference('refs-uid', 'authors')
])
const [HEADING] = card.attributeOrder
const [CHILDREN] = section.attributeOrder
const NEW_CARD = '11111111-1111-4111-8111-111111111111'
const NEW_REFS = '22222222-2222-4222-8222-222222222222'

const editor = ['compositions:read', 'compositions:content_edit', 'compositions:structure_edit'] as const
const versionOf = (name: string): string => memory.versionOf(entryPath(name)) as string
const contentsOf = (name: string): Parsed => structuredClone(storedComposition(name).contents)

const remote = async (): Promise<Record<string, (argument: unknown) => Promise<Parsed>>> => {
  const path = './composition.remote'
  return await import(/* @vite-ignore */ path)
}

const call = async (name: string, argument: unknown): Promise<Parsed> => await (await remote())[name](argument)

const withChild = (contents: Parsed, added: Parsed): Parsed => {
  contents.nodes[added.uid] = added
  contents.nodes.root.data[CHILDREN].value.push(added.uid)
  return contents
}

let records: LogRecord[] = []

beforeEach(() => {
  memory.clear()
  memoryDatabase.clear()
  clearDeclarations()
  records = []
  setLoggingAdapter({ write: async (record) => { records.push(record) } })
  for (const stored of [section, card, strict, linky, refs]) storePublishedComponent(stored)
  storeComposition(compositionEntry('home', 'root', [node('root', section, { [CHILDREN]: ['c1'] }), node('c1', card, { [HEADING]: 'hello' })]))
  request.locals = { auth: principal(['*']) }
})

afterEach(() => {
  clearLoggingAdapter()
  vi.restoreAllMocks()
})

describe('saving the composition', () => {
  it('COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19: saveComposition rebuilds added nodes from headers and returns componentSchemas', async () => {
    const version = versionOf('home')
    const contents = withChild(contentsOf('home'), node(NEW_CARD, card))

    const answer = await call('saveComposition', { composition: 'home', version, contents })

    expect(answer).toMatchObject({ ok: true, canUndo: true, canRedo: false, built: false })
    expect(answer.version).not.toBe(version)
    expect(answer.version).toBe(versionOf('home'))
    expect(answer.composition.contents.nodes[NEW_CARD]).toMatchObject({ name: 'Card', data: { [HEADING]: { schema: { type: 'string' } } } })
    expect(answer.componentSchemas.map((item: Parsed) => item.uid)).toEqual(expect.arrayContaining([section.uid, card.uid]))
    expect(storedComposition('home').contents.nodes[NEW_CARD]).toBeDefined()
  })

  it('COMPONENTS.COMPOSITION-4: missing inputs answer no-diff', async () => {
    expect(await call('saveComposition', { composition: 'home', version: versionOf('home') }))
      .toEqual({ ok: false, status: 400, reason: 'no-diff' })
  })

  it('COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, COMPONENTS.HISTORY-2: stale version returns 409 before diffing or checking permissions', async () => {
    const stale = versionOf('home')
    const staleContents = contentsOf('home')
    await call('saveComposition', { composition: 'home', version: stale, contents: withChild(contentsOf('home'), node(NEW_CARD, card)) })
    request.locals = { auth: principal(['compositions:read', 'compositions:content_edit']) }

    const answer = await call('saveComposition', { composition: 'home', version: stale, contents: staleContents })

    expect(answer).toMatchObject({ ok: false, status: 409, reason: expect.stringMatching(/^conflict\/modified-since/) })
  })

  it('COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, COMPONENTS.PREVIEW-5: buildComposition checks publish before write and returns saved on any build failure', async () => {
    storeComposition(compositionEntry('constrained', 'root', [node('root', strict, { 'title-uid': 'a' })]))
    storeComposition(compositionEntry('linked', 'root', [node('root', linky, { 'title-uid': 'a', 'link-uid': [{ isExternal: false, compositionName: 'nowhere' }] })]))

    for (const name of ['constrained', 'linked']) {
      const version = versionOf(name)
      const contents = contentsOf(name)
      contents.nodes.root.data['title-uid'].value = 'b'

      request.locals = { auth: principal([...editor]) }
      await expect(call('buildComposition', { composition: name, version, contents })).rejects.toBeInstanceOf(PermissionDeniedError)
      expect(versionOf(name), name).toBe(version)

      request.locals = { auth: principal([...editor, 'compositions:publish']) }
      const answer = await call('buildComposition', { composition: name, version, contents })
      expect(answer, name).toMatchObject({ ok: false, status: 400, saved: { version: versionOf(name) } })
      expect(typeof answer.reason).toBe('string')
      expect(answer.saved.version).not.toBe(version)
      expect(storedComposition(name).contents.nodes.root.data['title-uid'].value).toBe('b')
    }
  })

  it('COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, COMPONENTS.TREE-6: buildComposition succeeds with webhooks and built true', async () => {
    const version = versionOf('home')

    const answer = await call('buildComposition', { composition: 'home', version, contents: withChild(contentsOf('home'), node(NEW_CARD, card)) })

    expect(answer).toMatchObject({ ok: true, built: true })
    expect(answer.webhooks).toBeDefined()
  })

  it('COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-10, COMPONENTS.COMPOSITION-14: saveComposition requires content_edit for non-default pasted nodes and db:collection:read for new references', async () => {
    const version = versionOf('home')
    const pasted = withChild(contentsOf('home'), node(NEW_CARD, card, { [HEADING]: 'pasted text' }))
    const referencing = withChild(contentsOf('home'), node(NEW_REFS, refs, { 'refs-uid': [{ collection: 'secret', id: '1' }] }))

    request.locals = { auth: principal(['compositions:read', 'compositions:structure_edit']) }
    await expect(call('saveComposition', { composition: 'home', version, contents: pasted })).rejects.toBeInstanceOf(PermissionDeniedError)

    request.locals = { auth: principal([...editor]) }
    await expect(call('saveComposition', { composition: 'home', version, contents: referencing })).rejects.toBeInstanceOf(PermissionDeniedError)

    expect(versionOf('home')).toBe(version)
  })

  it('COMPONENTS.COMPOSITION-10: saving contents that change nothing requires one of the two edit permissions', async () => {
    const unchanged = async (...permissions: string[]): Promise<Parsed> => {
      request.locals = { auth: principal(['compositions:read', ...permissions] as Parameters<typeof principal>[0]) }
      return await call('saveComposition', { composition: 'home', version: versionOf('home'), contents: contentsOf('home') })
    }

    await expect(unchanged()).rejects.toBeInstanceOf(PermissionDeniedError)
    expect(await unchanged('compositions:content_edit')).toMatchObject({ ok: true })
    expect(await unchanged('compositions:structure_edit')).toMatchObject({ ok: true })
  })
})

describe('the activity of saving', () => {
  const entriesOf = async (): Promise<Parsed[]> => await Promise.all(records.map(async record => {
    const resolved = await testKeyResolution.resolveVerificationKey((record.payload as { keyId: string }).keyId)
    if (!resolved.ok) throw new Error(resolved.reason)
    const result = verify<Parsed>(record.payload, 'genoacms.activityEntry.v1', resolved.key)
    if (!result.valid) throw new Error(result.reason)
    return result.payload
  }))

  it('ACTIVITY.RECORD-1, COMPONENTS.COMPOSITION-19: saveUserCompositionContents records composition.edit with sorted changed nodes on success and composition alone on failure', async () => {
    request.locals = { auth: withRequestIdentity(principal(['*'], 'u1'), { email: 'editor@example.com', address: '203.0.113.7' }) }
    const stale = versionOf('home')
    const contents = withChild(contentsOf('home'), node(NEW_CARD, card))
    contents.nodes.c1.data[HEADING].value = 'edited'
    records = []

    await call('saveComposition', { composition: 'home', version: stale, contents })
    await call('saveComposition', { composition: 'home', version: stale, contents })

    const [succeeded, failed] = await entriesOf()
    expect(succeeded).toMatchObject({ action: 'composition.edit', outcome: 'succeeded', target: { composition: 'home' } })
    expect(succeeded.target.nodes).toEqual(expect.arrayContaining(['c1', NEW_CARD]))
    expect(succeeded.target.nodes).toEqual([...succeeded.target.nodes].sort())
    expect(failed).toMatchObject({ action: 'composition.edit', outcome: 'failed', target: { composition: 'home' } })
    expect(failed.target).toEqual({ composition: 'home' })
  })
})

describe('the composition metadata commands', () => {
  it('COMPONENTS.COMPOSITION-6, COMPONENTS.COMPOSITION-18, COMPONENTS.COMPOSITION-19: setPreviewURL and setWebhookURLs update metadata conditionally and return new version', async () => {
    const version = versionOf('home')

    const preview = await call('setPreviewURL', { composition: 'home', version, value: 'https://site.example/home' })
    expect(preview).toMatchObject({ ok: true, previewURL: 'https://site.example/home', version: versionOf('home') })
    expect(preview.version).not.toBe(version)

    expect(await call('setPreviewURL', { composition: 'home', version: versionOf('home'), value: 'javascript:alert(1)' }))
      .toMatchObject({ ok: false, status: 400 })
    expect(await call('setPreviewURL', { composition: 'home', version, value: 'https://site.example/other' }))
      .toMatchObject({ ok: false, status: 409 })

    const webhooks = await call('setWebhookURLs', { composition: 'home', version: versionOf('home'), urls: ['https://hooks.test/a'] })
    expect(webhooks).toMatchObject({ ok: true, webhookURLs: ['https://hooks.test/a'], version: versionOf('home') })
    expect(await call('setWebhookURLs', { composition: 'home', version: versionOf('home'), urls: ['https://evil.example/a'] }))
      .toMatchObject({ ok: false, status: 400 })
    expect(await call('setWebhookURLs', { composition: 'home', version, urls: [] }))
      .toMatchObject({ ok: false, status: 409 })
  })
})

describe('undoing and redoing', () => {
  it('COMPONENTS.COMPOSITION-7, COMPONENTS.COMPOSITION-19: undoComposition and redoComposition rebuild headers and return updated flags', async () => {
    const saved = await call('saveComposition', { composition: 'home', version: versionOf('home'), contents: withChild(contentsOf('home'), node(NEW_CARD, card)) })
    expect(saved.ok).toBe(true)

    const undone = await call('undoComposition', { composition: 'home', version: saved.version })
    expect(undone).toMatchObject({ ok: true, canUndo: false, canRedo: true })
    expect(undone.composition.contents.nodes[NEW_CARD]).toBeUndefined()
    expect(undone.componentSchemas.map((item: Parsed) => item.uid)).toContain(card.uid)

    const redone = await call('redoComposition', { composition: 'home', version: undone.version })
    expect(redone).toMatchObject({ ok: true, canUndo: true, canRedo: false })
    expect(redone.composition.contents.nodes[NEW_CARD]).toMatchObject({ name: 'Card' })

    expect(await call('undoComposition', { composition: 'home', version: saved.version })).toMatchObject({ ok: false, status: 409 })
  })
})

describe('the referenced documents of a node', () => {
  it('COMPONENTS.COMPOSITION-15, COMPONENTS.COMPOSITION-19: nodeReferencedDocuments reads stored references by version with compositions:read alone', async () => {
    storeComposition(compositionEntry('authors-composition', 'root', [node('root', refs, { 'refs-uid': [{ collection: 'unreadable', id: '1' }] })]))
    request.locals = { auth: principal(['compositions:read']) }

    const documents = await call('nodeReferencedDocuments', { composition: 'authors-composition', nodeUid: 'root', version: versionOf('authors-composition') })

    expect(documents).toHaveLength(1)
    expect(documents[0]).toMatchObject({ collection: 'unreadable', id: '1' })
    await expect(call('nodeReferencedDocuments', { composition: 'ghost', nodeUid: 'root', version: 'v' })).rejects.toMatchObject({ status: 404 })
    await expect(call('nodeReferencedDocuments', { composition: 'authors-composition', nodeUid: 'ghost', version: versionOf('authors-composition') })).rejects.toMatchObject({ status: 404 })

    request.locals = { auth: principal([]) }
    await expect(call('nodeReferencedDocuments', { composition: 'authors-composition', nodeUid: 'root', version: versionOf('authors-composition') })).rejects.toBeInstanceOf(PermissionDeniedError)
  })
})
