import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { isRedirect } from '@sveltejs/kit'
import { memory, memoryProviders, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { storeComponent, storePublishedComponent, storePublication, storeComposition, storedComposition, publicationIdOf, entryPath, treePath, headerPath, pointerPath } from '#lib/script/testing/componentStorage.js'
import { captureConsole, clearDeclarations, declareWebhooks } from '#lib/script/testing/host.js'
import { importModule, principal, runAction, type Parsed } from '#lib/script/testing/requests.js'
import { startReceiver, closeReceivers, type Receiver } from '#lib/script/testing/receiver.js'
import { recordNames, storeWebhookPolicy } from '#lib/script/testing/webhooks.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { POLICY_PATH } from '#lib/script/testing/securityPolicies.js'
import { digest } from '#lib/script/signing/canonical.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { createAuthContext } from '#lib/script/authorization/context.js'
import type { Grant } from '#lib/script/authorization/grants.js'
import { CompositionEditError } from './edits'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import { memoryDatabase } from '#lib/script/testing/memoryDatabase.js'
import { compositionRequest, runCompositionAction } from '#lib/script/testing/compositionCommands.js'
import { web, wasm, old, never, frame, tree, contentsOf, entryOf, doesNotFit, publishAgain, WEB_BUILD, WASM_BUILD, type Tree } from '#lib/script/testing/fitComponents.js'
import { storePointer, storeFitComponents, damagePointer } from '#lib/script/testing/fitStorage.js'

vi.mock('$app/server', async () => (await import('#lib/script/testing/compositionCommands.js')).appServerMock)
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  return {
    ...memoryProviders,
    getObject: async (reference: { bucket: string, name: string }) => await memoryProviders.getObject(reference),
    listDirectory: async (reference: { bucket: string, name: string }) => await memoryProviders.listDirectory(reference),
    uploadObject: async (...args: Parameters<typeof memoryProviders.uploadObject>) => await memoryProviders.uploadObject(...args),
    deleteObject: async (reference: { bucket: string, name: string }) => await memoryProviders.deleteObject(reference),
    getPublicURL: async (reference: { bucket: string, name: string }) => {
      if (reference.name === 'unreachable') throw new Error('no public URL')
      return await memoryProviders.getPublicURL(reference)
    }
  }
})
vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/database/providers.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/database/providers.server.js')>(),
  ...(await import('#lib/script/testing/memoryDatabase.js')).memoryDatabaseProviders
}))

const compositionsList = await import('../../../../routes/(admin)/components/compositions/+page.server')
const compositionLayout = await import('../../../../routes/(admin)/components/compositions/[compositionName]/+layout.server')
const compositionRoot = await import('../../../../routes/(admin)/components/compositions/[compositionName]/+page.server')
const nodeRoute = await import('../../../../routes/(admin)/components/compositions/[compositionName]/[nodeUid]/+page.server')
const compositionRemote = await import('../../../../routes/(admin)/components/compositions/[compositionName]/composition.remote') as unknown as Record<string, (argument: unknown) => Promise<Parsed>>
const { getReadableCompositionTree } = await import('./tree/io.server')
const { getUserCompositionEntry, generateUserReadableCompositionTree, editUserNode, setUserPreviewURL, setUserValues } = await import('./user.server')
const { deleteCompositionEntry, applyCompositionContents, createCompositionIfAbsent } = await import('./composition.server')

const editor = principal(['*'])

const hero = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Hero', [
  attribute.string('heading-uid', 'heading', { default: 'Hello' })
])
const [HEADING] = hero.attributeOrder

const onNode = async (action: string, fields: Record<string, string>, nodeUid = 'n1', auth = editor, compositionName = 'home') =>
  await runCompositionAction(action, fields, { auth, params: { compositionName, nodeUid } })
const versionOf = (name = 'home'): string => memory.versionOf(entryPath(name)) as string
const buildRecordPath = (name: string): string => `.genoacms/compositions/builds/${name}`
const INVALID_PREVIEW_URL = 'compositions/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials'

async function outcomeOf (run: () => Promise<unknown>): Promise<Parsed> {
  try {
    return { returned: await run() }
  } catch (error) {
    return { thrown: error }
  }
}

const loadLayout = async (compositionName: string, auth = editor): Promise<Parsed> =>
  await compositionLayout.load({ params: { compositionName }, locals: { auth }, parent: async () => ({ composableComponents: [] }), depends: () => {} } as never)

beforeEach(() => {
  memory.clear()
  compositionRequest.locals = { auth: editor }
  storePublishedComponent(hero)
  storeComposition(compositionEntry('home', 'n1', [node('n1', hero, { [HEADING]: 'first' })]))
})

afterEach(() => { vi.restoreAllMocks() })

describe('a composition entry', () => {
  it('COMPONENTS.COMPOSITION-1: is stored with its name, preview URL, contents, history and a lastModified set on every write', async () => {
    await runAction(compositionsList.actions, 'createComposition', { name: 'about', componentUID: hero.uid }, { auth: editor })

    const entry = storedComposition('about')
    expect(Object.keys(entry).sort()).toEqual(['contents', 'future', 'history', 'lastModified', 'name', 'previewURL'])
    expect(entry).toMatchObject({ name: 'about', previewURL: '', history: [], future: [] })
    expect(Object.keys(entry.contents).sort()).toEqual(['nodes', 'rootNodeUid'])
    const root = entry.contents.nodes[entry.contents.rootNodeUid]
    expect(root.uid).toBe(entry.contents.rootNodeUid)
    expect(root.entryReference).toBe(hero.uid)
    expect(root.data[HEADING]).toMatchObject({ uid: HEADING, name: 'heading', type: 'string', value: 'Hello' })
    expect(new Date(entry.lastModified).toISOString()).toBe(entry.lastModified)

    expect(storedComposition('home').lastModified).toBe(new Date(0).toISOString())
    await onNode('changePreviewURL', { value: 'https://example.com/', version: versionOf() })
    expect(new Date(storedComposition('home').lastModified).getTime()).toBeGreaterThan(Date.now() - 60_000)
  })

  it('COMPONENTS.COMPOSITION-1: a slot\'s value lists node uids of the same composition', async () => {
    const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [attribute.components('children-uid', 'children')])
    storePublishedComponent(section)
    storeComposition(compositionEntry('nested', 'root', [node('root', section)]))

    await onNode('addChildNode', { componentUID: hero.uid, attributeUID: 'children-uid', version: versionOf('nested') }, 'root', editor, 'nested')

    const entry = storedComposition('nested')
    const slot = entry.contents.nodes.root.data['children-uid'].value
    expect(slot).toHaveLength(1)
    expect(Object.keys(entry.contents.nodes)).toContain(slot[0])
  })
})

describe('opening a composition', () => {
  it('COMPONENTS.COMPOSITION-3: /components/compositions lists the entry names', async () => {
    storeComposition(compositionEntry('about', 'n1', [node('n1', hero)]))

    const listed = await compositionsList.load({ locals: { auth: editor } } as never) as Parsed

    expect([...listed.compositions].sort()).toEqual(['about', 'home'])
  })

  it('COMPONENTS.COMPOSITION-3: a composition redirects 307 to its root node, and so does a node uid the composition lacks', async () => {
    const composition = (await loadLayout('home')).composition

    const root = await outcomeOf(async () => await compositionRoot.load({ parent: async () => ({ composition }) } as never))
    expect(isRedirect(root.thrown)).toBe(true)
    expect(root.thrown).toMatchObject({ status: 307, location: 'home/n1' })

    const missing = await outcomeOf(async () => await nodeRoute.load({ params: { nodeUid: 'nowhere' }, parent: async () => ({ composition }), locals: { auth: editor } } as never))
    expect(missing.thrown).toMatchObject({ status: 307, location: 'n1' })

    const present = await nodeRoute.load({ params: { nodeUid: 'n1' }, parent: async () => ({ composition }), locals: { auth: editor } } as never)
    expect(present).toEqual({ nodeUid: 'n1' })
  })

  it('COMPONENTS.COMPOSITION-3: reading rebuilds each node from its component\'s current header', async () => {
    const stored = node('n1', hero, { [HEADING]: 'kept' })
    stored.name = 'stale name'
    stored.data[HEADING].name = 'stale attribute name'
    stored.data[HEADING].schema = { stale: true }
    stored.data.removed = { uid: 'removed', name: 'removed', type: 'string', value: 'gone' }
    storeComposition(compositionEntry('home', 'n1', [stored]))
    const changed = header(hero.uid, 'Hero 2', [
      attribute.string('heading-uid', 'headline', { default: 'Hello' }),
      attribute.number('count-uid', 'count'),
      attribute.boolean('flag-uid', 'flag', { default: true })
    ])
    storeComponent(changed)

    const { composition } = await loadLayout('home')

    const read = composition.contents.nodes.n1
    expect(read.name).toBe('Hero 2')
    expect(Object.keys(read.data).sort()).toEqual(['count-uid', 'flag-uid', 'heading-uid'])
    expect(read.data['heading-uid']).toMatchObject({ name: 'headline', value: 'kept', schema: changed.attributes['heading-uid'].schema })
    expect(read.data['count-uid']).toMatchObject({ name: 'count', type: 'number', value: 0 })
    expect(read.data['flag-uid']).toMatchObject({ type: 'boolean', value: true })
  })

  it('COMPONENTS.COMPOSITION-3: an entry that does not exist answers 404 No composition named, and one that cannot be parsed propagates', async () => {
    memory.set(entryPath('broken'), 'not flatted')

    const nobody = await outcomeOf(async () => await loadLayout('nobody'))
    const broken = await outcomeOf(async () => await loadLayout('broken'))

    expect(nobody.thrown).toMatchObject({ status: 404, body: { message: 'No composition named "nobody"' } })
    expect(broken.thrown).toBeInstanceOf(SyntaxError)
  })

  it('COMPONENTS.COMPOSITION-3: opening a composition answers 404 only on ObjectNotFoundError or NoSuchComponentError, propagating denials and outages', async () => {
    const orphan = header('0d0d0d0d-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Gone', [attribute.string('a', 'a')])
    storeComposition(compositionEntry('orphaned', 'n1', [node('n1', orphan)]))
    const outage = new Error('network unreachable')
    const reading = memoryProviders.getObject
    const readComposition = vi.spyOn(memoryProviders, 'getObject')

    const missing = await outcomeOf(async () => await loadLayout('nobody'))
    const noComponent = await outcomeOf(async () => await loadLayout('orphaned'))
    const denied = await outcomeOf(async () => await loadLayout('home', principal(['components:read'])))
    readComposition.mockImplementation(async (reference) => {
      if (reference.name === entryPath('home')) throw outage
      return await reading(reference)
    })
    const down = await outcomeOf(async () => await loadLayout('home'))

    expect(missing.thrown).toMatchObject({ status: 404 })
    expect(noComponent.thrown).toMatchObject({ status: 404, body: { message: 'No composition named "orphaned"' } })
    expect(denied.thrown).toBeInstanceOf(PermissionDeniedError)
    expect(down.thrown).toBe(outage)
  })

  it('COMPONENTS.COMPOSITION-13: opening a composition answers without waiting for the composable components', async () => {
    const listDirectory = memoryProviders.listDirectory
    vi.spyOn(memoryProviders, 'listDirectory').mockImplementation(async reference =>
      reference.name.startsWith('.genoacms/components/publications') ? await new Promise<never>(() => {}) : await listDirectory(reference))

    const opened = await loadLayout('home')

    expect(opened.composition.contents.nodes.n1.entryReference).toBe(hero.uid)
    expect(opened.version).toBe(versionOf())
    expect(opened.componentSchemas).toEqual([hero])
  })

  it('COMPONENTS.COMPOSITION-13, COMPONENTS.PUBLICATION-7: opening a composition reads the entry and each header once across composition and composable components', async () => {
    const other = header('5c4b3a29-1807-4f6e-9d5c-4b3a29180716', 'Other', [attribute.string('label-uid', 'label')])
    storePublishedComponent(other)
    storeComposition(compositionEntry('home', 'n1', [node('n1', hero, { [HEADING]: 'first' }), node('n2', hero, { [HEADING]: 'second' })]))
    const before = { entry: memory.reads(entryPath('home')), hero: memory.reads(headerPath(hero.uid)), other: memory.reads(headerPath(other.uid)) }

    const opened = await loadLayout('home')
    const composable = await opened.composableComponents

    expect(memory.reads(entryPath('home')) - before.entry).toBe(1)
    expect(memory.reads(headerPath(hero.uid)) - before.hero).toBe(1)
    expect(memory.reads(headerPath(other.uid)) - before.other).toBe(1)
    expect(composable.map((item: Parsed) => item.uid).sort()).toEqual([hero.uid, other.uid].sort())
  })

  it('opening a composition strips history and future from the browser payload and scopes componentSchemas', async () => {
    const other = header('5c4b3a29-1807-4f6e-9d5c-4b3a29180716', 'Other', [attribute.string('label-uid', 'label')])
    storePublishedComponent(other)
    const edit = async (heading: string) =>
      await onNode('update', { componentNode: JSON.stringify(node('n1', hero, { [HEADING]: heading })), version: versionOf() })
    await edit('one')
    await edit('two')
    await onNode('undo', { version: versionOf() })

    const opened = await loadLayout('home')

    expect(opened.componentSchemas).toEqual([hero])
    expect(opened.composition.history).toEqual([])
    expect(opened.composition.future).toEqual([])
    expect(opened.canUndo).toBe(true)
    expect(opened.canRedo).toBe(true)
  })

  it('COMPONENTS.PUBLICATION-7, COMPONENTS.F-31: opening a composition surfaces a failed composable components listing as a rejection', async () => {
    const listDirectory = memoryProviders.listDirectory
    vi.spyOn(memoryProviders, 'listDirectory').mockImplementation(async reference => {
      if (reference.name.startsWith('.genoacms/components/publications')) throw new Error('storage/unavailable')
      return await listDirectory(reference)
    })

    const opened = await loadLayout('home')

    await expect(opened.composableComponents).rejects.toThrow('storage/unavailable')
  })

  it('COMPONENTS.COMPOSITION-3: an entry with a node whose component has no header answers 404 No composition named', async () => {
    const orphan = header('0d0d0d0d-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Gone', [attribute.string('a', 'a')])
    storeComposition(compositionEntry('orphaned', 'n1', [node('n1', orphan)]))

    const outcome = await outcomeOf(async () => await loadLayout('orphaned'))

    expect(outcome.thrown).toMatchObject({ status: 404, body: { message: 'No composition named "orphaned"' } })
  })
})

describe('document references on a composition', () => {
  const library = header('6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d', 'Library', [
    attribute.documentReference('limited-uid', 'limited', { enum: ['authors', 'gone', 'test'] }),
    attribute.documentReference('any-uid', 'any')
  ])
  const onComposition = (permissions: Grant[]) => createAuthContext('subject-1', permissions)
  const everywhere = (permission: string): Grant => ({ permission, resource: '*' }) as Grant
  const onCollection = (id: string): Grant => ({ permission: 'db:collection:read', resource: { scope: 'collection', id } }) as Grant
  const referencedDocuments = async (auth = editor): Promise<Parsed> => {
    compositionRequest.locals = { auth }
    return await compositionRemote.nodeReferencedDocuments({ composition: 'library', nodeUid: 'n1', version: versionOf('library') })
  }

  beforeEach(() => {
    memoryDatabase.clear()
    storePublishedComponent(library)
    storeComposition(compositionEntry('library', 'n1', [node('n1', library, { 'any-uid': [{ collection: 'test', id: 'd1' }] })]))
  })

  it('COMPONENTS.COMPOSITION-14, AGENT.TOOL-11: a node edit refuses a new reference the user cannot read, and writes nothing', async () => {
    const user = onComposition([everywhere('compositions:read'), everywhere('compositions:content_edit'), onCollection('authors')])
    const before = storedComposition('library')
    const sent = { uid: 'n1', data: { 'any-uid': { value: [{ collection: 'test', id: 'd1' }, { collection: 'articles', id: 'a1' }] } } }

    const outcome = await outcomeOf(async () => await editUserNode(user, 'library', versionOf('library'), sent))

    expect(outcome.thrown).toBeInstanceOf(PermissionDeniedError)
    expect(outcome.thrown).toMatchObject({ permission: 'db:collection:read', resource: 'articles' })
    expect(storedComposition('library')).toEqual(before)
  })

  it('COMPONENTS.COMPOSITION-14: the checks run row by row, enum before permission', async () => {
    const restricted = header('7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e', 'Restricted', [
      attribute.documentReference('r1', 'refs', { enum: ['authors', 'test'] })
    ])
    storePublishedComponent(restricted)
    storeComposition(compositionEntry('restricted', 'n1', [node('n1', restricted, { r1: [] })]))
    const user = onComposition([everywhere('compositions:read'), everywhere('compositions:content_edit'), onCollection('authors')])
    const before = storedComposition('restricted')
    const sent = { uid: 'n1', data: { r1: { value: [{ collection: 'test', id: 'd1' }, { collection: 'articles', id: 'a1' }] } } }

    const outcome = await outcomeOf(async () => await editUserNode(user, 'restricted', versionOf('restricted'), sent))

    expect(outcome.thrown).toBeInstanceOf(CompositionEditError)
    expect(outcome.thrown).toMatchObject({ code: 'compositions/invalid-value', message: 'compositions/invalid-value: r1: articles is not accepted' })
    expect(storedComposition('restricted')).toEqual(before)
  })

  it('COMPONENTS.COMPOSITION-13, COMPONENTS.COMPOSITION-15: opening a composition reads no referenced document', async () => {
    const reading = vi.spyOn(memoryDatabase, 'getDocument').mockImplementation(async () => await new Promise<never>(() => {}))

    const opened = await loadLayout('library')

    expect(opened.composition.contents.nodes.n1.uid).toBe('n1')
    expect(opened).not.toHaveProperty('referencedDocuments')
    expect(reading).not.toHaveBeenCalled()
  })

  it('COMPONENTS.COMPOSITION-15, COMPONENTS.COMPOSITION-10: a reader with compositions:read alone sees the referenced documents whole', async () => {
    memoryDatabase.set('test', 'd1', { name: 'first', isA: true, markdown: '# heading' })
    const reader = onComposition([everywhere('compositions:read'), everywhere('components:read')])

    const documents = await referencedDocuments(reader)

    expect(documents).toEqual([{
      collection: 'test',
      id: 'd1',
      state: 'found',
      fields: [
        { name: 'id', kind: 'uuid', value: 'd1' },
        { name: 'name', kind: 'string', value: 'first' },
        { name: 'isA', kind: 'boolean', value: true },
        { name: 'markdown', kind: 'markdown', value: '# heading' }
      ]
    }])
  })

  it('COMPONENTS.COMPOSITION-16: readableCollections holds the collections the user can read, in the catalog\'s order, with the compositions for internal links', async () => {
    const reader = onComposition([everywhere('compositions:read'), everywhere('components:read'), onCollection('authors'), onCollection('test')])

    const opened = await loadLayout('library', reader)

    expect(opened.readableCollections).toEqual(['test', 'authors'])
    expect([...opened.compositions].sort()).toEqual(['home', 'library'])
    expect(opened.built).toBe(false)
  })
})

describe('the preview URL', () => {
  it('COMPONENTS.COMPOSITION-6: is written conditionally on the version, without recording a step', async () => {
    const read = versionOf()

    const changed = await onNode('changePreviewURL', { value: 'https://example.com/home', version: read })
    expect(changed.status).toBeLessThan(400)
    expect(storedComposition('home').previewURL).toBe('https://example.com/home')
    expect(storedComposition('home').history).toEqual([])

    const stale = await onNode('changePreviewURL', { value: 'https://example.com/other', version: read })
    expect(stale.status).toBe(409)
    expect(stale.data.reason.startsWith('conflict/modified-since:')).toBe(true)
    expect(storedComposition('home').previewURL).toBe('https://example.com/home')
  })

  it('COMPONENTS.COMPOSITION-6: changing the preview URL writes back the stored nodes untouched', async () => {
    const gone = header('6d5c4b3a-2918-4a7f-8e6d-5c4b3a291807', 'Gone', [attribute.string('gone-uid', 'gone')])
    const stale = node('n1', hero, { [HEADING]: 'kept' })
    stale.data.removed = { uid: 'removed', name: 'removed', type: 'string', value: 'no longer in the header' }
    storeComposition(compositionEntry('home', 'n1', [stale, node('n2', gone)]))
    const before = storedComposition('home')
    const headerReads = { hero: memory.reads(headerPath(hero.uid)), gone: memory.reads(headerPath(gone.uid)) }

    const changed = await onNode('changePreviewURL', { value: 'https://example.com/home', version: versionOf() })

    expect(changed.status).toBeLessThan(400)
    expect(memory.reads(headerPath(hero.uid))).toBe(headerReads.hero)
    expect(memory.reads(headerPath(gone.uid))).toBe(headerReads.gone)
    expect(storedComposition('home').previewURL).toBe('https://example.com/home')
    expect(storedComposition('home').contents).toEqual(before.contents)
    expect(storedComposition('home').history).toEqual(before.history)
  })

  it('COMPONENTS.COMPOSITION-6: without value or version it fails with 400 no-diff', async () => {
    const before = memory.snapshot()

    expect(await onNode('changePreviewURL', { version: versionOf() })).toEqual({ status: 400, data: { reason: 'no-diff' } })
    expect(await onNode('changePreviewURL', { value: 'https://example.com/' })).toEqual({ status: 400, data: { reason: 'no-diff' } })
    expect(memory.snapshot()).toEqual(before)
  })

  const setURL = async (url: string): Promise<unknown> => await setUserPreviewURL(editor, 'home', versionOf(), url)

  it('COMPONENTS.COMPOSITION-6, COMPONENTS.F-36: a preview URL of another scheme is refused, and nothing is written', async () => {
    const read = versionOf()

    for (const url of ['javascript:alert(1)', 'data:text/html,x', '/home', 'https://user:pass@site.example/']) {
      const outcome = await outcomeOf(async () => await setURL(url))

      expect(outcome.thrown, url).toMatchObject({ message: INVALID_PREVIEW_URL })
      expect(versionOf(), url).toBe(read)
    }
  })

  it('COMPONENTS.COMPOSITION-6: an empty or a web preview URL is stored', async () => {
    for (const url of ['', 'https://site.example/home']) {
      await setURL(url)

      expect(storedComposition('home').previewURL).toBe(url)
    }
  })

  it('COMPONENTS.COMPOSITION-6: a stored preview URL of another scheme is written back by other edits', async () => {
    storeComposition({ ...storedComposition('home'), previewURL: 'javascript:x' })

    await setUserValues(editor, 'home', versionOf(), 'n1', { [HEADING]: 'edited' })

    expect(storedComposition('home').contents.nodes.n1.data[HEADING].value).toBe('edited')
    expect(storedComposition('home').previewURL).toBe('javascript:x')
  })
})

describe('undoing and redoing a composition', () => {
  const edit = async (heading: string) =>
    await onNode('update', { componentNode: JSON.stringify(node('n1', hero, { [HEADING]: heading })), version: versionOf() })

  it('COMPONENTS.COMPOSITION-7: undo and redo step the history over contents', async () => {
    await edit('second')
    expect(storedComposition('home').contents.nodes.n1.data[HEADING].value).toBe('second')

    expect((await onNode('undo', { version: versionOf() })).status).toBeLessThan(400)
    expect(storedComposition('home').contents.nodes.n1.data[HEADING].value).toBe('first')
    expect(storedComposition('home').future).toHaveLength(1)

    expect((await onNode('redo', { version: versionOf() })).status).toBeLessThan(400)
    expect(storedComposition('home').contents.nodes.n1.data[HEADING].value).toBe('second')
    expect(storedComposition('home').history).toHaveLength(1)
  })

  it('COMPONENTS.COMPOSITION-7: the entry is written, conditionally on the version, also when there was nothing to step', async () => {
    const read = versionOf()

    expect((await onNode('undo', { version: read })).status).toBeLessThan(400)
    expect(versionOf()).not.toBe(read)
    expect((await onNode('redo', { version: versionOf() })).status).toBeLessThan(400)

    const stale = await onNode('undo', { version: read })
    expect(stale.status).toBe(409)
    expect(stale.data.reason.startsWith('conflict/modified-since:')).toBe(true)
  })

  it('COMPONENTS.COMPOSITION-7: without a version it fails with 400 no-version', async () => {
    expect(await onNode('undo', {})).toEqual({ status: 400, data: { reason: 'no-version' } })
    expect(await onNode('redo', {})).toEqual({ status: 400, data: { reason: 'no-version' } })
  })
})

describe('deleting compositions', () => {
  const selection = (names: string[]) => ({ ids: JSON.stringify(names), names: JSON.stringify(names), confirmation: names.join(', ') })
  const deleteSelected = async (names: string[]) =>
    await runAction(compositionsList.actions, 'deleteSelected', selection(names), { auth: editor })

  it('COMPONENTS.COMPOSITION-8: removes the entry and then its published tree', async () => {
    await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'home'))
    expect(memory.has(treePath('home'))).toBe(true)

    await deleteCompositionEntry('home')

    expect(memory.has(entryPath('home'))).toBe(false)
    expect(memory.has(treePath('home'))).toBe(false)
  })

  it('COMPONENTS.COMPOSITION-8: a failure to remove the entry propagates', async () => {
    memory.set(treePath('nobody'), '{}')

    await expect(deleteCompositionEntry('nobody')).rejects.toThrow()
    expect(memory.has(treePath('nobody'))).toBe(true)
  })

  it('COMPONENTS.COMPOSITION-8: a failure to remove the tree is logged as a warning and the deletion succeeds', async () => {
    const lines = captureConsole()

    await expect(deleteCompositionEntry('home')).resolves.toBeUndefined()

    expect(memory.has(entryPath('home'))).toBe(false)
    expect(lines.some(line => line.startsWith('[genoacms:compositions] deleted the entry for home but not its readable tree: '))).toBe(true)
  })

  it('COMPONENTS.COMPOSITION-8, COMPONENTS.PREVIEW-5: deleting a composition removes its build record', async () => {
    await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'home'))
    expect(memory.has(buildRecordPath('home'))).toBe(true)

    await deleteCompositionEntry('home')

    expect(memory.has(buildRecordPath('home'))).toBe(false)
  })

  it('COMPONENTS.COMPOSITION-8: a failure to remove the build record is logged, and deletion succeeds', async () => {
    const lines = captureConsole()
    refuseStorage('deleteObject', buildRecordPath(''), 'record refused')

    await expect(deleteCompositionEntry('home')).resolves.toBeUndefined()

    expect(memory.has(entryPath('home'))).toBe(false)
    expect(lines.some(line => line.startsWith('[genoacms:compositions] deleted home but not its build record: '))).toBe(true)
  })

  it('COMPONENTS.COMPOSITION-8: deleteSelected deletes by name', async () => {
    storeComposition(compositionEntry('about', 'n1', [node('n1', hero)]))

    expect(await deleteSelected(['home', 'about'])).toEqual({ status: 200, data: { success: true } })

    expect(memory.names().filter(name => name.startsWith('.genoacms/compositions/'))).toEqual([])
  })

  describe('with links between compositions', () => {
    const linky = header('1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', 'Linky', [attribute.link('l', 'link')])
    const linking = (name: string, target: string) =>
      storeComposition(compositionEntry(name, 'n1', [node('n1', linky, { l: [{ isExternal: false, compositionName: target }] })]))

    beforeEach(() => {
      linking('home', 'about')
      linking('about', 'home')
    })

    it('COMPONENTS.COMPOSITION-8: deleting a linked composition is refused while self-links and same-batch siblings are allowed', async () => {
      const refused = await deleteSelected(['about'])

      expect(refused.status).toBe(409)
      expect(refused.data.reason).toBe('selection/partial: removed 0 of 1; compositions/in-use: linked by home')
      expect(memory.has(entryPath('about'))).toBe(true)

      expect(await deleteSelected(['home', 'about'])).toEqual({ status: 200, data: { success: true } })
      expect(memory.has(entryPath('home'))).toBe(false)
      expect(memory.has(entryPath('about'))).toBe(false)

      linking('solo', 'solo')
      expect(await deleteSelected(['solo'])).toEqual({ status: 200, data: { success: true } })
    })

    it('COMPONENTS.COMPOSITION-8: a link only in another composition\'s undo history, or an unreadable entry, does not block the deletion', async () => {
      const past = [{ kind: 'N', path: ['nodes', 'old'], rhs: node('old', linky, { l: [{ isExternal: false, compositionName: 'about' }] }) }]
      storeComposition({ ...compositionEntry('home', 'n1', [node('n1', hero)]), history: [past], future: [past] })
      memory.set(entryPath('broken'), 'not flatted')

      expect(await deleteSelected(['about'])).toEqual({ status: 200, data: { success: true } })
    })
  })

  it('COMPONENTS.COMPOSITION-8: deleteSelected refuses a malformed, empty, mismatched or unconfirmed selection with 400', async () => {
    const run = async (fields: Record<string, string>) => await runAction(compositionsList.actions, 'deleteSelected', fields, { auth: editor })
    const good = selection(['home'])

    expect(await run({ ...good, ids: 'x' })).toEqual({ status: 400, data: { reason: 'selection/malformed' } })
    expect(await run({ ids: '[]', names: '[]', confirmation: '' })).toEqual({ status: 400, data: { reason: 'selection/empty' } })
    expect(await run({ ...good, names: '["home","x"]' })).toEqual({ status: 400, data: { reason: 'selection/mismatched' } })
    expect(await run({ ...good, confirmation: 'other' })).toEqual({ status: 400, data: { reason: 'selection/not-confirmed' } })
    expect(memory.has(entryPath('home'))).toBe(true)
  })

  it('COMPONENTS.COMPOSITION-8: deleteSelected stops at a failure as 409 selection/partial', async () => {
    const outcome = await deleteSelected(['home', 'nobody'])

    expect(outcome.status).toBe(409)
    expect(outcome.data.reason.startsWith('selection/partial: removed 1 of 2; ')).toBe(true)
    expect(memory.has(entryPath('home'))).toBe(false)
  })
})

describe('compositions and the components they use', () => {
  it('COMPONENTS.COMPOSITION-9: changing a component changes no composition; reading applies COMPONENTS.COMPOSITION-3 and building applies COMPONENTS.TREE-2', async () => {
    const before = memory.text(entryPath('home'))
    const changed = header(hero.uid, 'Hero renamed', [
      attribute.string('heading-uid', 'headline'),
      attribute.number('count-uid', 'count')
    ])
    storeComponent(changed)

    expect(memory.text(entryPath('home'))).toBe(before)

    const { composition } = await loadLayout('home')
    expect(composition.contents.nodes.n1.name).toBe('Hero renamed')
    expect(Object.keys(composition.contents.nodes.n1.data).sort()).toEqual(['count-uid', 'heading-uid'])
    expect(memory.text(entryPath('home'))).toBe(before)

    await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'home'))
    expect((await getReadableCompositionTree('home'))?.component).toBe('Hero renamed')
  })

  it('COMPONENTS.COMPOSITION-9: nothing records on a component which compositions use it, except their published trees', async () => {
    const component = (): Map<string, string | undefined> =>
      new Map([headerPath(hero.uid), pointerPath(hero.uid)].map(path => [path, memory.text(path)]))
    const before = component()

    await runAction(compositionsList.actions, 'createComposition', { name: 'about', componentUID: hero.uid }, { auth: editor })
    await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'about'))

    expect(component()).toEqual(before)
    expect(memory.names().filter(name => name.includes(hero.uid))).toEqual([headerPath(hero.uid), pointerPath(hero.uid)])
  })
})

const FIRST = '11111111-1111-4111-8111-111111111111'
const SECOND = '22222222-2222-4222-8222-222222222222'

describe('building a composition', () => {
  it('COMPONENTS.TREE-1: writes a signed compositionTree envelope of the root node over any tree there, which records neither who nor when', async () => {
    memory.set(treePath('home'), 'a previous tree')

    const built = await onNode('updateAndGenerateTree', { componentNode: JSON.stringify(node('n1', hero, { [HEADING]: 'built' })), version: versionOf() })

    expect(built.status).toBeLessThan(400)
    const stored = memory.json(treePath('home'))
    expect(JSON.stringify(stored)).toContain('genoacms.compositionTree.v1')
    expect(stored.payload).toEqual({
      component: 'Hero', type: 'prebuilt', uid: hero.uid, publicationId: publicationIdOf(hero.uid), data: { heading: 'built' }
    })
    expect(JSON.stringify(stored)).not.toContain('subject-1')
    expect(await getReadableCompositionTree('home')).toEqual(stored.payload)
  })

  it('COMPONENTS.TREE-1: reading back a tree that does not verify fails with compositions/tree-unverifiable, and an absent one is none', async () => {
    await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'home'))
    const stored = memory.json(treePath('home'))
    memory.set(treePath('home'), JSON.stringify({ ...stored, payload: { ...stored.payload, component: 'Forged' } }))

    await expect(getReadableCompositionTree('home')).rejects.toThrow(/^compositions\/tree-unverifiable:/)
    expect(await getReadableCompositionTree('never-built')).toBeNull()
  })

  it('COMPONENTS.TREE-2: a node of a published component carries its uid and the pointer\'s publicationId, read when the composition is built', async () => {
    storePublication(hero.uid, FIRST)
    await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'home'))
    expect(await getReadableCompositionTree('home')).toMatchObject({ component: 'Hero', type: 'prebuilt', uid: hero.uid, publicationId: FIRST })

    storePublication(hero.uid, SECOND)
    expect(await getReadableCompositionTree('home')).toMatchObject({ publicationId: FIRST })
  })

  it('COMPONENTS.TREE-2: a node of a component never published carries neither, and a dynamic one says so', async () => {
    const draft = header('6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', 'Draft', [], 'dynamic')
    storeComponent(draft)
    storeComposition(compositionEntry('drafts', 'n1', [node('n1', draft)]))

    await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'drafts'))

    const tree = await getReadableCompositionTree('drafts') as Parsed
    expect(tree).toEqual({ component: 'Draft', type: 'dynamic', data: {} })
    expect(tree).not.toHaveProperty('uid')
    expect(tree).not.toHaveProperty('publicationId')
  })
})

describe('editing and building a composition', () => {
  it('COMPONENTS.TREE-1, COMPONENTS.COMPOSITION-4: updateAndGenerateTree reuses the headers read during the edit', async () => {
    const before = memory.reads(headerPath(hero.uid))

    const answer = await onNode('updateAndGenerateTree', { componentNode: JSON.stringify(node('n1', hero, { [HEADING]: 'built' })), version: versionOf() })

    expect(answer.status ?? 200).toBeLessThan(400)
    expect(memory.has(treePath('home'))).toBe(true)
    expect(memory.reads(headerPath(hero.uid)) - before).toBe(1)
  })
})

describe('the build record', () => {
  const build = async (): Promise<unknown> => await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'home'))
  const changeHeading = async (heading: string): Promise<unknown> =>
    await onNode('update', { componentNode: JSON.stringify(node('n1', hero, { [HEADING]: heading })), version: versionOf() })

  it('COMPONENTS.TREE-1, COMPONENTS.PREVIEW-5: a build writes the digest of the contents it built', async () => {
    await build()

    const contents = {
      rootNodeUid: 'n1',
      nodes: {
        n1: { uid: 'n1', entryReference: hero.uid, data: { [HEADING]: { uid: HEADING, name: 'heading', type: 'string', value: 'first' } } }
      }
    }
    expect(memory.json(buildRecordPath('home'))).toStrictEqual({ contentsDigest: bytesToHex(digest(contents)) })
  })

  it('COMPONENTS.TREE-1, COMPONENTS.PREVIEW-5: the record is removed before the tree is written', async () => {
    await build()
    expect(memory.has(buildRecordPath('home'))).toBe(true)
    await changeHeading('second')
    refuseStorage('uploadObject', treePath(''), 'tree refused')

    await expect(build()).rejects.toThrow('tree refused')

    expect(memory.has(buildRecordPath('home'))).toBe(false)
  })

  it('COMPONENTS.PREVIEW-5: a failure to write the record is logged, and the build succeeds', async () => {
    const lines = captureConsole()
    refuseStorage('uploadObject', buildRecordPath(''), 'record refused')

    await expect(build()).resolves.toEqual({ webhooks: { delivered: [], failed: [] }, built: false })

    expect(memory.has(treePath('home'))).toBe(true)
    expect(lines.some(line => line.startsWith('[genoacms:compositions] built home but did not record what it built: '))).toBe(true)
  })
})

describe('values in the tree', () => {
  const everything = header('9d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6', 'Everything', [
    attribute.boolean('b', 'flag'),
    attribute.number('n', 'count'),
    attribute.string('s', 'title'),
    attribute.string('t', 'blurb', {}, 'text'),
    attribute.string('m', 'body', {}, 'markdown'),
    attribute.link('l', 'links'),
    attribute.storageResource('sr', 'files'),
    attribute.components('c', 'slot')
  ])
  const leaf = header('5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', 'Leaf', [attribute.string('x', 'text')])

  const build = async (values: Parsed, extra: Parsed[] = []): Promise<Parsed> => {
    storePublishedComponent(everything)
    storePublishedComponent(leaf)
    storeComposition(compositionEntry('values', 'root', [node('root', everything, values), ...extra]))
    await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'values'))
    return (await getReadableCompositionTree('values') as Parsed).data
  }

  it('COMPONENTS.TREE-3: boolean, number, string and text are stored as they are', async () => {
    const data = await build({ b: true, n: 4.5, s: 'a title', t: 'some\ntext' })

    expect(data).toMatchObject({ flag: true, count: 4.5, title: 'a title', blurb: 'some\ntext' })
  })

  it('COMPONENTS.TREE-3: markdown becomes sanitized HTML', async () => {
    const data = await build({ m: '**bold** <script>alert(1)</script>' })

    expect(data.body).toContain('<strong>bold</strong>')
    expect(data.body).not.toContain('<script')
  })

  it('COMPONENTS.TREE-3: a built composition holds no style and no form of its markdown', async () => {
    const data = await build({ m: 'Kept <style>.gone { color: red }</style>\n\n<form action="https://evil.test/"><p>asked</p></form>' })

    expect(data.body).not.toContain('<style')
    expect(data.body).not.toContain('.gone')
    expect(data.body).not.toContain('<form')
    expect(data.body).not.toContain('action=')
    expect(data.body).toContain('Kept')
    expect(data.body).toContain('<p>asked</p>')
  })

  it('COMPONENTS.TREE-3: a link becomes one URL per link, in order', async () => {
    storeComposition(compositionEntry('target', 'n1', [node('n1', leaf)]))
    const target = storedComposition('target')
    storeComposition({ ...target, previewURL: 'https://site.test/target' })

    const data = await build({
      l: [
        { isExternal: true, url: 'https://example.com/' },
        { isExternal: false, compositionName: 'target' },
        { isExternal: true },
        { isExternal: false, compositionName: '' }
      ]
    })

    expect(data.links).toEqual(['https://example.com/', 'https://site.test/target', '', ''])
  })

  it('COMPONENTS.TREE-3: an internal link to a composition with no entry fails the build', async () => {
    storePublishedComponent(everything)
    storeComposition(compositionEntry('values', 'root', [node('root', everything, { l: [{ isExternal: false, compositionName: 'nowhere' }] })]))

    await expect(generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'values'))).rejects.toThrow()
    expect(memory.has(treePath('values'))).toBe(false)
  })

  it('COMPONENTS.TREE-3: a storage resource becomes its public URL, or an empty string when that fails', async () => {
    const data = await build({
      sr: [{ bucket: 'genoacms', name: 'a.png' }, { bucket: 'genoacms', name: 'unreachable' }, { bucket: 'other', name: 'b.png' }]
    })

    expect(data.files).toEqual(['https://storage.test/genoacms/a.png', '', 'https://storage.test/other/b.png'])
  })

  it('COMPONENTS.TREE-3: a slot becomes its nodes, in order, as nodes of the tree', async () => {
    const data = await build({ c: ['second', 'first'] }, [node('first', leaf, { x: '1' }), node('second', leaf, { x: '2' })])

    expect(data.slot.map((child: Parsed) => child.data.text)).toEqual(['2', '1'])
    expect(data.slot[0]).toMatchObject({ component: 'Leaf', type: 'prebuilt', uid: leaf.uid, publicationId: publicationIdOf(leaf.uid) })
  })

  it('COMPONENTS.TREE-3: the data is keyed by attribute name', async () => {
    const data = await build({})

    expect(Object.keys(data).sort()).toEqual(['blurb', 'body', 'count', 'files', 'flag', 'links', 'slot', 'title'])
  })
})

describe('setting webhook URLs and telling them', { timeout: 15_000 }, () => {
  const UNPUBLISHED = '7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e'
  const LISTED = 'https://hooks.test'

  beforeEach(() => {
    memorySecrets.clear()
    clearDeclarations()
    declareWebhooks({ attempts: 1 })
  })

  afterEach(async () => {
    clearDeclarations()
    await closeReceivers()
  })

  const setURLs = async (version: string, urls: string[]): Promise<unknown> => {
    const { setUserWebhookURLs } = await importModule('#lib/script/components/composition/user.server.js')
    return await setUserWebhookURLs(editor, 'home', version, urls)
  }

  const listing = (urls: string[]): void => {
    storeComposition({ ...compositionEntry('home', 'n1', [node('n1', hero, { [HEADING]: 'first' })]), webhookURLs: urls } as never)
  }

  const answering = async (status: number): Promise<Receiver> => {
    const receiver = await startReceiver({ status })
    storeWebhookPolicy([receiver.origin])
    listing([receiver.url])
    return receiver
  }

  const build = async (): Promise<Parsed> => await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'home'))

  it('COMPONENTS.COMPOSITION-18, COMPONENTS.COMPOSITION-1: setting webhook URLs writes only webhookURLs, conditionally, without a step', async () => {
    storeWebhookPolicy([LISTED])
    const entry = compositionEntry('home', 'n1', [node('n1', hero, { [HEADING]: 'first' }), node('n2', { uid: UNPUBLISHED, attributeOrder: [], attributes: {} } as never)])
    storeComposition({ ...entry, history: [[], []] } as never)
    const before = storedComposition('home')
    const version = versionOf()

    await setURLs(version, [`${LISTED}/a`])

    const after = storedComposition('home')
    expect(after).toEqual({ ...before, webhookURLs: [`${LISTED}/a`], lastModified: after.lastModified })
    expect(after.lastModified).not.toBe(before.lastModified)
    expect(after.history).toHaveLength(2)

    const snapshot = memory.snapshot()
    await expect(setURLs(version, [`${LISTED}/b`])).rejects.toThrow(/^conflict\/modified-since:/)
    expect(memory.snapshot()).toEqual(snapshot)
  })

  it('COMPONENTS.COMPOSITION-18: a damaged policy refuses setting webhook URLs', async () => {
    storeWebhookPolicy([LISTED])
    memory.set(POLICY_PATH, 'not json')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const snapshot = memory.snapshot()

    await expect(setURLs(versionOf(), [`${LISTED}/a`])).rejects.toThrow(/^security-policy\/damaged:/)
    expect(memory.snapshot()).toEqual(snapshot)
  })

  it('COMPONENTS.TREE-6: building tells every webhook URL once the tree is written', async () => {
    const receiver = await answering(200)
    const treesAtRequest: Parsed[] = []
    receiver.answer(() => {
      treesAtRequest.push(memory.json(treePath('home')))
      return { status: 200 }
    })

    const answer = await build()

    expect(answer).toEqual({ webhooks: { delivered: [receiver.url], failed: [] }, built: true })
    expect(receiver.requests).toHaveLength(1)
    const stored = memory.json(treePath('home'))
    expect(treesAtRequest).toEqual([stored])
    expect(JSON.parse(receiver.requests[0].body).payload).toMatchObject({
      event: 'composition.built', composition: 'home', treeDigest: bytesToHex(digest(stored.payload))
    })
  })

  it('COMPONENTS.PREVIEW-5: the record is written before the webhooks are told', async () => {
    await answering(200)
    const send = globalThis.fetch
    const recordedAtRequest: boolean[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (...request) => {
      recordedAtRequest.push(memory.has(buildRecordPath('home')))
      return await send(...request)
    })

    await build()

    expect(recordedAtRequest).toEqual([true])
  })

  it('COMPONENTS.TREE-6: a failed webhook does not fail the build', async () => {
    const receiver = await answering(503)

    const answer = await build()

    expect(answer).toEqual({ webhooks: { delivered: [], failed: [{ url: receiver.url, reason: 'status 503' }] }, built: true })
    expect(await getReadableCompositionTree('home')).toMatchObject({ component: 'Hero' })
  })

  it('COMPONENTS.TREE-6: a composition without webhook URLs is told nothing and writes no record', async () => {
    storeWebhookPolicy([LISTED])

    const answer = await build()

    expect(answer).toEqual({ webhooks: { delivered: [], failed: [] }, built: true })
    expect(recordNames()).toEqual([])
  })

  it('COMPONENTS.TREE-6: a build that fails sends nothing', async () => {
    const receiver = await startReceiver({ status: 200 })
    storeWebhookPolicy([receiver.origin])
    const wrap = header('5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e', 'Wrap', [attribute.components('slot-uid', 'children', undefined, { minItems: 1 })])
    storePublishedComponent(wrap)
    const stored = (children: string[]): void => {
      storeComposition({
        ...compositionEntry('home', 'w1', [node('w1', wrap, { 'slot-uid': children }), node('n1', hero, { [HEADING]: 'first' })]),
        webhookURLs: [receiver.url]
      } as never)
    }

    stored([])
    await expect(build()).rejects.toThrow(/^compositions\/slot-under-minimum:/)
    expect(receiver.requests).toEqual([])

    stored(['n1'])
    await build()
    expect(receiver.requests).toHaveLength(1)
  })
})

const ADDED = 'aaaaaaaa-0000-4000-8000-000000000001'
const ADDED_AGAIN = 'aaaaaaaa-0000-4000-8000-000000000002'
const WEB_UNDER_WASM = { code: 'compositions/does-not-fit', message: doesNotFit('web', 'wasm') }

const storeFit = (root: Tree): void => { storeComposition(entryOf('fitted', root)) }
const saveFit = async (root: Tree): Promise<unknown> =>
  await applyCompositionContents('fitted', versionOf('fitted'), contentsOf(root), () => {})
const storedSlot = (uid: string): string[] => storedComposition('fitted').contents.nodes[uid].data['slot-uid'].value
const pointerReads = (): number[] => [web, wasm, old, frame].map(component => memory.reads(pointerPath(component.uid)))

describe('saving where a component does not fit', () => {
  beforeEach(() => { storeFitComponents() })

  const upper = tree('w', wasm)
  const lower = tree('x', web)

  it.fails.each([
    { name: 'web added under wasm', stored: tree('root', frame, [upper]), sent: tree('root', frame, [tree('w', wasm, [tree(ADDED, web)])]) },
    { name: 'web moved there', stored: tree('root', frame, [upper, lower]), sent: tree('root', frame, [tree('w', wasm, [lower])]) },
    {
      name: 'frame holding web moved there',
      stored: tree('root', frame, [upper, tree('f', frame, [lower])]),
      sent: tree('root', frame, [tree('w', wasm, [tree('f', frame, [lower])])])
    }
  ])('COMPONENTS.COMPOSITION-25, COMPONENTS.COMPOSITION-4: saving refuses what does not fit: $name', async ({ stored, sent }) => {
    storeFit(stored)
    const version = versionOf('fitted')
    const before = storedComposition('fitted')

    await expect(saveFit(sent)).rejects.toMatchObject(WEB_UNDER_WASM)

    expect(versionOf('fitted')).toBe(version)
    expect(storedComposition('fitted')).toEqual(before)
  })

  it.fails('COMPONENTS.COMPOSITION-25: saving is judged by the publications of that moment', async () => {
    storeFit(tree('root', frame, [upper]))

    storePointer(wasm.uid, [WEB_BUILD])
    await saveFit(tree('root', frame, [tree('w', wasm, [tree(ADDED, web)])]))
    expect(storedSlot('w')).toEqual([ADDED])

    storePointer(wasm.uid, [WASM_BUILD])
    await expect(saveFit(tree('root', frame, [tree('w', wasm, [tree(ADDED, web), tree(ADDED_AGAIN, web)])])))
      .rejects.toMatchObject(WEB_UNDER_WASM)
    expect(storedSlot('w')).toEqual([ADDED])
  })

  it('COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-25: a change elsewhere is saved beside a misfit, reading no pointer', async () => {
    const misfit = tree('w', wasm, [tree('x', web)])
    const text = tree('t', hero as ComponentHeader)
    const first = tree('a', frame)
    const second = tree('b', frame)
    storeFit(tree('root', frame, [misfit, text, first, second]))
    const before = pointerReads()
    const edited = contentsOf(tree('root', frame, [misfit, text, first, second]))
    Object.assign(edited.nodes.t.data[HEADING], { value: 'changed' })

    await applyCompositionContents('fitted', versionOf('fitted'), edited, () => {})
    await saveFit(tree('root', frame, [misfit, first, second]))
    await saveFit(tree('root', frame, [misfit, second, first]))

    expect(storedSlot('root')).toEqual(['w', 'b', 'a'])
    expect(pointerReads()).toEqual(before)
  })

  it('COMPONENTS.COMPOSITION-4: an unrelated damaged pointer does not stop a move', async () => {
    storeFit(tree('root', frame, [tree('a', frame), tree('x', web), tree('o', old)]))
    damagePointer(old.uid)

    await saveFit(tree('root', frame, [tree('a', frame, [tree('x', web)]), tree('o', old)]))

    expect(storedSlot('a')).toEqual(['x'])
  })

  it.fails.each([
    { name: 'of the moved component', damaged: web },
    { name: 'of the one above', damaged: wasm }
  ])('COMPONENTS.COMPOSITION-4: a pointer that cannot be read fails the save it is needed for: $name', async ({ damaged }) => {
    storeFit(tree('root', frame, [upper, lower]))
    damagePointer(damaged.uid)
    const before = memory.snapshot()

    await expect(saveFit(tree('root', frame, [tree('w', wasm, [lower])])))
      .rejects.toThrow(`Invalid publication record for component ${damaged.uid}`)

    expect(memory.snapshot()).toEqual(before)
  })

  it.fails('COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-25: a composition cannot start from a component to publish again', async () => {
    await expect(createCompositionIfAbsent('fresh', old.uid))
      .rejects.toMatchObject({ code: 'components/publish-again', message: publishAgain('old') })
    expect(memory.has(entryPath('fresh'))).toBe(false)

    await createCompositionIfAbsent('fresh', frame.uid)
    expect(memory.has(entryPath('fresh'))).toBe(true)
  })
})

describe('building where a component does not fit', () => {
  const strict = header('8e9f0a1b-2c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Strict', [attribute.components('strict-slot', 'needed', undefined, { minItems: 1 })])
  const misfit = tree('w', wasm, [tree('x', web)])

  beforeEach(() => {
    storeFitComponents()
    storePublishedComponent(strict)
  })

  const build = async (): Promise<unknown> =>
    await generateUserReadableCompositionTree(editor, await getUserCompositionEntry(editor, 'fitted'))
  const builtObjects = (): Array<string | undefined> => [memory.text(treePath('fitted')), memory.text(buildRecordPath('fitted'))]

  const refusedBuild = async (root: Tree, message: string | RegExp): Promise<void> => {
    storeFit(tree('root', frame))
    await build()
    const before = builtObjects()
    storeFit(root)

    await expect(build()).rejects.toThrow(message)

    expect(builtObjects()).toEqual(before)
  }

  const exactly = (message: string): RegExp => new RegExp(`^${message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)

  it.fails.each([
    { name: 'a web under a wasm', root: tree('root', frame, [misfit]), message: exactly(`${doesNotFit('web', 'wasm')} (node x)`) },
    { name: 'an old', root: tree('root', frame, [tree('o', old)]), message: exactly(`${publishAgain('old')} (node o)`) }
  ])('COMPONENTS.TREE-7: a build refuses a misfit and keeps the old tree: $name', async ({ root, message }) => {
    await refusedBuild(root, message)
  })

  it.each([
    { name: 'both a slot under its minimum and a misfit', root: tree('root', frame, [misfit, tree('s', strict as ComponentHeader)]), message: /^compositions\/slot-under-minimum: s: / }
  ])('COMPONENTS.TREE-7: a build refuses a misfit and keeps the old tree: $name', async ({ root, message }) => {
    await refusedBuild(root, message)
  })

  const FIRST_ID = '33333333-3333-4333-8333-333333333333'
  const LATER_ID = '44444444-4444-4444-8444-444444444444'

  const changeAfterFirstRead = (first: typeof WEB_BUILD, later: typeof WEB_BUILD): void => {
    storePointer(wasm.uid, [first], FIRST_ID)
    const read = memoryProviders.getObject
    let changed = false
    vi.spyOn(memoryProviders, 'getObject').mockImplementation(async reference => {
      const answer = await read(reference)
      if (!changed && reference.name === pointerPath(wasm.uid)) {
        changed = true
        storePointer(wasm.uid, [later], LATER_ID)
      }
      return answer
    })
  }

  it.fails('COMPONENTS.TREE-7, COMPONENTS.TREE-1: a build judges the publications it pins', async () => {
    storeFit(misfit)

    changeAfterFirstRead(WEB_BUILD, WASM_BUILD)
    await build()
    expect((await getReadableCompositionTree('fitted'))).toMatchObject({ publicationId: FIRST_ID })
    vi.restoreAllMocks()

    changeAfterFirstRead(WASM_BUILD, WEB_BUILD)
    await expect(build()).rejects.toThrow(exactly(`${doesNotFit('web', 'wasm')} (node x)`))
  })

  it('COMPONENTS.TREE-7: a node never published does not stop a build', async () => {
    storeFit(tree('w', wasm, [tree('n', never)]))

    await build()

    const built = await getReadableCompositionTree('fitted') as Parsed
    expect(built.data['slot-uid']).toEqual([{ component: 'never', type: 'dynamic', data: { 'slot-uid': [] } }])
  })
})
