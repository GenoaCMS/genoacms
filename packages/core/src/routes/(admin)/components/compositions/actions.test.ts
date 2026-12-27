import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { storeComponent, storePublishedComponent, storeComposition, storedComposition, entryPath, headerPath, pointerPath } from '#lib/script/testing/componentStorage.js'
import { principal, runAction, type Parsed } from '#lib/script/testing/requests.js'
import { runCompositionAction } from '#lib/script/testing/compositionCommands.js'
import { declareWebhooks, clearDeclarations } from '#lib/script/testing/host.js'
import { startReceiver, closeReceivers } from '#lib/script/testing/receiver.js'
import { storeWebhookPolicy } from '#lib/script/testing/webhooks.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { old, publishAgain } from '#lib/script/testing/fitComponents.js'
import { storeFitComponents } from '#lib/script/testing/fitStorage.js'

vi.setConfig({ testTimeout: 60_000 })

vi.mock('$app/server', async () => (await import('#lib/script/testing/compositionCommands.js')).appServerMock)
vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const { actions: compositionsActions } = await import('./+page.server')
const { load: loadEditorData } = await import('./[compositionName]/+layout.server')

const structureEditor = principal(['components:read', 'compositions:read', 'compositions:structure_edit', 'compositions:content_edit'])
const contentEditor = principal(['components:read', 'compositions:read', 'compositions:content_edit'])

const card = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Card', [
  attribute.string('9d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6', 'heading', { default: 'Hello' }),
  attribute.number('5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', 'count')
])
const banner = header('2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d', 'Banner', [])
const draft = header('8c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f', 'Draft', [])
const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [attribute.components('4f0d9e6c-5071-4293-9e3f-4a5b6c7d8e9f', 'children', ['Card'])])
const [HEADING, COUNT] = card.attributeOrder
const CHILDREN = section.attributeOrder[0]

const compositionVersion = (name: string): string => memory.versionOf(entryPath(name)) as string
/** A pointer that parses but does not validate, which reading refuses with `Invalid publication record`. */
const storeCorruptPointer = (uid: string): void => { memory.set(pointerPath(uid), '[{}]') }
const headerless = '7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e'
const INVALID_PREVIEW_URL = 'compositions/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials'

const createComposition = async (fields: Record<string, string>) =>
  await runAction(compositionsActions, 'createComposition', fields, { auth: structureEditor, path: '/components/compositions' })
const onNode = async (action: string, nodeUid: string, fields: Record<string, string>, auth = structureEditor) =>
  await runCompositionAction(action, fields, { auth, params: { compositionName: 'home', nodeUid } })

beforeEach(() => {
  memory.clear()
  storePublishedComponent(card)
  storePublishedComponent(banner)
  storePublishedComponent(section)
  storeComponent(draft)
  storeComposition(compositionEntry('home', 'root', [
    node('root', section, { [CHILDREN]: ['c1', 'c2'] }),
    node('c1', card, { [HEADING]: 'first' }),
    node('c2', card, { [HEADING]: 'second' })
  ]))
})

describe('the composition form actions', () => {
  it('COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-11: a composition is created only under a valid, free name, of a published component', async () => {
    const before = memory.snapshot()
    expect(await createComposition({ componentUID: card.uid })).toEqual({ status: 400, data: { reason: 'no-composition-name' } })
    for (const name of ['a/b', '../../components/headers/x.json', '..', 'a\u0001']) {
      expect(await createComposition({ name, componentUID: card.uid }), name).toEqual({ status: 400, data: { reason: 'compositions/invalid-name' } })
    }
    expect(await createComposition({ name: 'home', componentUID: card.uid })).toEqual({ status: 409, data: { reason: 'compositions/exists' } })
    expect(await createComposition({ name: 'about', componentUID: draft.uid })).toEqual({ status: 400, data: { reason: 'compositions/unpublished-component' } })
    expect(await createComposition({ name: 'about', componentUID: '6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' })).toEqual({ status: 400, data: { reason: 'compositions/unpublished-component' } })
    expect(memory.snapshot()).toEqual(before)

    expect(await createComposition({ name: 'about', componentUID: card.uid })).toEqual({ status: 307, location: 'compositions/about' })
    const entry = storedComposition('about')
    expect(entry).toMatchObject({ name: 'about', previewURL: '' })
    expect(Object.keys(entry.contents.nodes)).toEqual([entry.contents.rootNodeUid])
    expect(entry.contents.nodes[entry.contents.rootNodeUid]).toMatchObject({
      entryReference: card.uid,
      data: { [HEADING]: { value: 'Hello' }, [COUNT]: { value: 0 } }
    })
  })

  it('COMPONENTS.COMPOSITION-5: a child is of the component named, from storage, never the client\'s header', async () => {
    const forged = { ...header(card.uid, 'Forged', [attribute.string('forged-attribute', 'forged')]), uid: banner.uid }
    const added = await onNode('addChildNode', 'root', {
      componentUID: card.uid,
      attributeUID: CHILDREN,
      version: compositionVersion('home'),
      schema: JSON.stringify(forged)
    })
    expect(added.status).toBeLessThan(400)
    const entry = storedComposition('home')
    const slot = entry.contents.nodes.root.data[CHILDREN].value
    expect(slot).toHaveLength(3)
    expect(slot.slice(0, 2)).toEqual(['c1', 'c2'])
    const child = entry.contents.nodes[slot[2]]
    expect(child.entryReference).toBe(card.uid)
    expect(Object.keys(child.data).sort()).toEqual([COUNT, HEADING].sort())
    expect(entry.history).toHaveLength(1)

    const version = compositionVersion('home')
    const before = memory.snapshot()
    expect(await onNode('addChildNode', 'root', { attributeUID: CHILDREN, version })).toEqual({ status: 400, data: { reason: 'no-component' } })
    expect(await onNode('addChildNode', 'root', { componentUID: card.uid, version })).toEqual({ status: 400, data: { reason: 'no-target-attribute' } })
    expect(await onNode('addChildNode', 'root', { componentUID: card.uid, attributeUID: CHILDREN })).toEqual({ status: 400, data: { reason: 'no-version' } })

    const unpublished = await onNode('addChildNode', 'root', { componentUID: draft.uid, attributeUID: CHILDREN, version })
    expect(unpublished.status).toBe(400)
    expect(unpublished.data.reason.startsWith('compositions/unpublished-component')).toBe(true)
    const refused = await onNode('addChildNode', 'root', { componentUID: banner.uid, attributeUID: CHILDREN, version })
    expect(refused.status).toBe(400)
    expect(refused.data.reason.startsWith('compositions/not-accepted')).toBe(true)
    const missing = await onNode('addChildNode', 'missing', { componentUID: card.uid, attributeUID: CHILDREN, version })
    expect(missing.status).toBe(404)
    expect(missing.data.reason.startsWith('compositions/no-such-node')).toBe(true)
    expect(memory.snapshot()).toEqual(before)
  })

  it('COMPONENTS.COMPOSITION-2: a component with no header but a corrupt pointer is refused as unpublished', async () => {
    storeCorruptPointer(headerless)

    expect(await createComposition({ name: 'about', componentUID: headerless })).toEqual({ status: 400, data: { reason: 'compositions/unpublished-component' } })
  })

  it('COMPONENTS.COMPOSITION-5: adding a child with no header but a corrupt pointer is refused as unpublished', async () => {
    storeCorruptPointer(headerless)

    const added = await onNode('addChildNode', 'root', { componentUID: headerless, attributeUID: CHILDREN, version: compositionVersion('home') })

    expect(added).toEqual({ status: 400, data: { reason: `compositions/unpublished-component: ${headerless}` } })
  })

  it('addChildNode reads the added component header once', async () => {
    const before = memory.reads(headerPath(card.uid))

    const added = await onNode('addChildNode', 'root', { componentUID: card.uid, attributeUID: CHILDREN, version: compositionVersion('home') })

    expect(added.status).toBeLessThan(400)
    expect(memory.reads(headerPath(card.uid)) - before).toBe(1)
  })

  it('COMPONENTS.COMPOSITION-4: a content editor cannot reorder or remove children', async () => {
    const before = memory.snapshot()
    const reordered = node('root', section, { [CHILDREN]: ['c2', 'c1'] })
    const reorder = await onNode('update', 'root', { componentNode: JSON.stringify(reordered), version: compositionVersion('home') }, contentEditor)
    expect(reorder).toMatchObject({ status: 403, data: { reason: 'permission-denied' } })
    const removed = node('root', section, { [CHILDREN]: ['c1'] })
    const remove = await onNode('update', 'root', { componentNode: JSON.stringify(removed), version: compositionVersion('home') }, contentEditor)
    expect(remove).toMatchObject({ status: 403, data: { reason: 'permission-denied' } })
    expect(memory.snapshot()).toEqual(before)

    const changed = node('c1', card, { [HEADING]: 'edited' })
    const content = await onNode('update', 'c1', { componentNode: JSON.stringify(changed), version: compositionVersion('home') }, contentEditor)
    expect(content.status).toBeLessThan(400)
    expect(storedComposition('home').contents.nodes.c1.data[HEADING].value).toBe('edited')
  })

  it('ACCESS.GRANT-5: deleting selected compositions without permission answers 403 instead of 409 partial selection', async () => {
    const before = memory.snapshot()
    const outcome = await runAction(compositionsActions, 'deleteSelected', {
      ids: JSON.stringify(['home']),
      names: JSON.stringify(['home']),
      confirmation: 'home'
    }, { auth: contentEditor, path: '/components/compositions' })

    expect(outcome).toEqual({ status: 403, data: { reason: 'permission-denied' } })
    expect(memory.snapshot()).toEqual(before)
  })

  it('COMPONENTS.TREE-1: updateAndGenerateTree below a slot minimum answers 400 and writes no readable tree', async () => {
    const publisher = principal(['components:read', 'compositions:read', 'compositions:structure_edit', 'compositions:content_edit', 'compositions:publish'])
    const requiredSection = header('9f1e2d3c-4b5a-4c6d-8e7f-0a1b2c3d4e5f', 'RequiredSection', [
      attribute.components('8e2d3c4b-5a6f-4d7e-9f8a-1b2c3d4e5f6a', 'children', ['Card'], { minItems: 1 })
    ])
    const SLOT = requiredSection.attributeOrder[0]
    storePublishedComponent(requiredSection)
    storeComposition(compositionEntry('constrained', 'root', [
      node('root', requiredSection, { [SLOT]: ['c1'] }),
      node('c1', card, { [HEADING]: 'only' })
    ]))

    const emptied = node('root', requiredSection, { [SLOT]: [] })
    const outcome = await runCompositionAction('updateAndGenerateTree', {
      componentNode: JSON.stringify(emptied),
      version: compositionVersion('constrained')
    }, { auth: publisher, params: { compositionName: 'constrained', nodeUid: 'root' } })

    expect(outcome.status).toBe(400)
    expect(outcome.data.reason).toContain('compositions/slot-under-minimum')
    expect(memory.has('.genoacms/compositions/readables/constrained')).toBe(false)
  })

  const changePreviewURL = async (value: string) => await onNode('changePreviewURL', 'root', { value, version: compositionVersion('home') })

  it('COMPONENTS.COMPOSITION-6: changePreviewURL refuses a URL with credentials with 400', async () => {
    const answer = await changePreviewURL('https://user:pass@site.example/')

    expect(answer).toEqual({ status: 400, data: { reason: INVALID_PREVIEW_URL } })
  })

  it('COMPONENTS.COMPOSITION-6, COMPONENTS.F-36: changePreviewURL refuses another scheme with 400', async () => {
    const answer = await changePreviewURL('javascript:alert(1)')

    expect(answer).toEqual({ status: 400, data: { reason: INVALID_PREVIEW_URL } })
  })
})

describe('webhooks of a composition', () => {
  const LISTED = 'https://hooks.test'
  const publisher = principal(['components:read', 'compositions:read', 'compositions:publish'])

  beforeEach(() => {
    memorySecrets.clear()
    clearDeclarations()
    declareWebhooks({ attempts: 1 })
  })

  afterEach(async () => {
    clearDeclarations()
    await closeReceivers()
  })

  const listing = (urls: string[]): void => {
    storeComposition({
      ...compositionEntry('home', 'root', [node('root', section, { [CHILDREN]: ['c1'] }), node('c1', card, { [HEADING]: 'first' })]),
      webhookURLs: urls
    } as never)
  }

  it('COMPONENTS.COMPOSITION-18: changeWebhookURLs answers its refusals', async () => {
    storeWebhookPolicy([LISTED])
    const before = memory.snapshot()
    const change = async (fields: Record<string, string>) =>
      await onNode('changeWebhookURLs', 'root', { version: compositionVersion('home'), ...fields }, publisher)

    expect(await change({})).toEqual({ status: 400, data: { reason: 'no-diff' } })
    expect(await onNode('changeWebhookURLs', 'root', { urls: JSON.stringify([`${LISTED}/h`]) }, publisher))
      .toEqual({ status: 400, data: { reason: 'no-diff' } })
    for (const urls of ['not-json', '[1]', '{}']) {
      expect(await change({ urls }), urls).toEqual({ status: 400, data: { reason: 'compositions/invalid-webhook-urls' } })
    }
    expect(await change({ urls: JSON.stringify(['https://other.test/h']) }))
      .toEqual({ status: 400, data: { reason: 'compositions/webhook-origin-not-allowed: https://other.test' } })
    expect(memory.snapshot()).toEqual(before)
  })

  it('COMPONENTS.COMPOSITION-18: the editor\'s data has webhook URLs only for compositions:publish', async () => {
    listing([`${LISTED}/h`])
    const compositionFor = async (auth: typeof publisher): Promise<Parsed> => {
      const data = await loadEditorData({ params: { compositionName: 'home' }, locals: { auth } } as never) as Parsed
      data.composableComponents?.catch?.(() => {})
      return data.composition
    }

    expect(await compositionFor(principal(['components:read', 'compositions:read']))).not.toHaveProperty('webhookURLs')
    expect((await compositionFor(publisher)).webhookURLs).toEqual([`${LISTED}/h`])
  })

  it('COMPONENTS.TREE-6: updateAndGenerateTree answers the webhooks outcome', async () => {
    const receiver = await startReceiver({ status: 500 })
    storeWebhookPolicy([receiver.origin])
    listing([receiver.url])

    const answer = await onNode('updateAndGenerateTree', 'c1', {
      componentNode: JSON.stringify(node('c1', card, { [HEADING]: 'built' })), version: compositionVersion('home')
    }, principal(['*']))

    expect(answer).toEqual({ status: 200, data: { webhooks: { delivered: [], failed: [{ url: receiver.url, reason: 'status 500' }] } } })
  })
})

describe('creating from a component to publish again', () => {
  it.fails('COMPONENTS.COMPOSITION-2: creating from a component to publish again is answered with its message', async () => {
    storeFitComponents()

    const refused = await createComposition({ name: 'about', componentUID: old.uid })

    expect(refused).toEqual({ status: 400, data: { reason: 'components/publish-again', message: publishAgain('old') } })
    expect(await createComposition({ name: 'about', componentUID: draft.uid })).toEqual({ status: 400, data: { reason: 'compositions/unpublished-component' } })
    expect(memory.has(entryPath('about'))).toBe(false)
  })
})
