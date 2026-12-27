import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { publicationIdOf, storeComponent, storePublishedComponent, storeComposition, storedComposition, entryPath, treePath } from '#lib/script/testing/componentStorage.js'
import { callTool, useTool } from '#lib/script/testing/mcp.js'
import { principal } from '#lib/script/testing/requests.js'
import { createAuthContext } from '#lib/script/authorization/context.js'
import type { Grant } from '#lib/script/authorization/grants.js'
import { SLOT, web, wasm, old, frame, tree, entryOf, doesNotFit, publishAgain } from '#lib/script/testing/fitComponents.js'
import { storeFitComponents } from '#lib/script/testing/fitStorage.js'

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/database/providers.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/database/providers.server.js')>(),
  ...(await import('#lib/script/testing/memoryDatabase.js')).memoryDatabaseProviders
}))
const policyState = vi.hoisted(() => ({ damaged: false }))

vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => {
  const { testPolicyReaders, testSecurityPolicy } = await import('#lib/script/testing/signingKeys.js')
  return {
    ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
    ...testPolicyReaders,
    governingPolicy: async () => policyState.damaged
      ? { ok: false as const, reason: 'policy-sequence/unreadable: NAME is \'VALUE\'' }
      : { ok: true as const, policy: { ...testSecurityPolicy, webhookOrigins: ['https://hooks.test'] } }
  }
})

const agent = principal(['components:read', 'compositions:read', 'compositions:content_edit', 'compositions:structure_edit', 'compositions:publish', 'compositions:delete'], 'agent:site-builder')

const card = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Card', [
  attribute.boolean('5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', 'wide'),
  attribute.string('9d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6', 'heading')
])
const draft = header('8c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f', 'Draft', [])
const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [attribute.components('4f0d9e6c-5071-4293-9e3f-4a5b6c7d8e9f', 'children')])
const [WIDE, HEADING] = card.attributeOrder
const CHILDREN = section.attributeOrder[0]

const compositionVersion = (name: string): string => memory.versionOf(entryPath(name)) as string
const INVALID_PREVIEW_URL = 'compositions/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials'
const setPreviewURL = async (url: string) => await callTool(agent, 'set_preview_url', { composition: 'home', version: compositionVersion('home'), url })

const MISSING_COMPOSITION_CALLS: Array<[string, Record<string, unknown>]> = [
  ['get_composition', { name: 'absent' }],
  ['add_node', { composition: 'absent', version: 'v1', parent: 'root', slot: CHILDREN, component: card.uid }],
  ['set_values', { composition: 'absent', version: 'v1', node: 'c1', values: { [HEADING]: 'changed' } }],
  ['move_node', { composition: 'absent', version: 'v1', node: 'c1', parent: 'root', slot: CHILDREN }],
  ['remove_node', { composition: 'absent', version: 'v1', node: 'c1' }],
  ['set_preview_url', { composition: 'absent', version: 'v1', url: 'https://site.example/' }],
  ['set_webhook_urls', { composition: 'absent', version: 'v1', urls: ['https://hooks.test/h'] }],
  ['build_composition', { composition: 'absent' }],
  ['delete_composition', { composition: 'absent' }]
]

const DAMAGED_POLICY = 'security-policy/damaged: The security policy is damaged. An administrator has to rewrite it on /configuration/security.'
const STORAGE_FAILED = 'tools/failed: The storage service did not complete the request. It may be unavailable or overloaded. ' +
  'A change may have been made all the same, so read the object again before you repeat it.'

function referenceAfter (message: string, text: string): string {
  const prefix = `${message} Reference: `
  expect(text.slice(0, prefix.length)).toBe(prefix)
  const errorId = text.slice(prefix.length)
  expect(errorId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  return errorId
}

afterEach(() => { vi.restoreAllMocks() })

beforeEach(() => {
  policyState.damaged = false
  memory.clear()
  storePublishedComponent(card)
  storePublishedComponent(section)
  storeComponent(draft)
  storeComposition(compositionEntry('home', 'root', [
    node('root', section, { [CHILDREN]: ['c1'] }),
    node('c1', card, { [HEADING]: 'hello', [WIDE]: true }),
    node('orphan', card)
  ]))
})

describe('composition tools', () => {
  it('AGENT.TOOL-8: a composition is read with its reachable nodes, values in attribute order, and its version', async () => {
    const listed = await useTool(agent, 'list_compositions', {})
    expect(listed).toEqual([{ name: 'home', lastModified: expect.anything(), built: false }])

    const composition = await useTool(agent, 'get_composition', { name: 'home' })
    expect(composition).toMatchObject({ name: 'home', previewURL: '', root: 'root', version: compositionVersion('home') })
    expect(composition.nodes.map((item: { uid: string }) => item.uid).sort()).toEqual(['c1', 'root'])
    const c1 = composition.nodes.find((item: { uid: string }) => item.uid === 'c1')
    expect(c1).toEqual({
      uid: 'c1',
      component: { uid: card.uid, name: 'Card' },
      values: [
        { uid: WIDE, name: 'wide', type: 'boolean', value: true },
        { uid: HEADING, name: 'heading', type: 'string', value: 'hello' }
      ]
    })
    expect(composition.nodes.find((item: { uid: string }) => item.uid === 'root').values)
      .toEqual([{ uid: CHILDREN, name: 'children', type: 'components', value: ['c1'] }])

    expect(await callTool(agent, 'get_composition', { name: 'absent' })).toMatchObject({ isError: true, text: 'compositions/no-such-composition: absent' })
  })

  it('AGENT.TOOL-9: create_composition refuses a bad name, a taken name and an unpublished component', async () => {
    for (const name of ['a/b', 'a\\b', '.', '..', 'x'.repeat(201)]) {
      expect(await callTool(agent, 'create_composition', { name, component: card.uid }), name)
        .toMatchObject({ isError: true, text: `compositions/invalid-name: ${name}` })
    }
    const before = memory.snapshot()
    expect(await callTool(agent, 'create_composition', { name: 'home', component: card.uid })).toMatchObject({ isError: true, text: 'compositions/exists: home' })
    expect(await callTool(agent, 'create_composition', { name: 'about', component: draft.uid }))
      .toMatchObject({ isError: true, text: `compositions/unpublished-component: ${draft.uid}` })
    expect(memory.snapshot()).toEqual(before)

    const created = await useTool(agent, 'create_composition', { name: 'about', component: card.uid })
    expect(created.version).toBe(compositionVersion('about'))
    const entry = storedComposition('about')
    expect(entry).toMatchObject({ name: 'about', previewURL: '' })
    expect(entry.contents.nodes[entry.contents.rootNodeUid]).toMatchObject({
      entryReference: card.uid,
      data: { [WIDE]: { value: false }, [HEADING]: { value: '' } }
    })
  })

  it('AGENT.TOOL-14, AGENT.TOOL-15: the preview URL is set; a composition is built and deleted', async () => {
    const set = await useTool(agent, 'set_preview_url', { composition: 'home', version: compositionVersion('home'), url: 'https://example.com/home' })
    expect(set.version).toBe(compositionVersion('home'))
    expect(storedComposition('home').previewURL).toBe('https://example.com/home')

    await useTool(agent, 'build_composition', { composition: 'home' })
    const tree = memory.json(treePath('home'))
    expect(tree).toMatchObject({ type: 'genoacms.compositionTree.v1', payload: { component: 'Section', uid: section.uid, publicationId: publicationIdOf(section.uid) } })
    expect(tree.payload.data.children).toEqual([expect.objectContaining({ component: 'Card', publicationId: publicationIdOf(card.uid), data: { wide: true, heading: 'hello' } })])
    expect((await useTool(agent, 'list_compositions', {}))[0].built).toBe(true)

    await useTool(agent, 'delete_composition', { composition: 'home' })
    expect(memory.has(entryPath('home'))).toBe(false)
    expect(memory.has(treePath('home'))).toBe(false)
  })

  it('AGENT.TOOL-14, COMPONENTS.F-36: set_preview_url refuses another scheme', async () => {
    const before = storedComposition('home')

    const refused = await setPreviewURL('javascript:alert(1)')

    expect(refused).toMatchObject({ isError: true, text: INVALID_PREVIEW_URL })
    expect(storedComposition('home')).toEqual(before)
  })

  it('AGENT.TOOL-14: set_preview_url refuses a URL with credentials', async () => {
    const before = storedComposition('home')

    const refused = await setPreviewURL('https://user:pass@site.example/')

    expect(refused).toMatchObject({ isError: true, text: INVALID_PREVIEW_URL })
    expect(storedComposition('home')).toEqual(before)
  })

  it('AGENT.TOOL-14: set_preview_url stores an empty or a web URL', async () => {
    for (const url of ['', 'https://site.example/']) {
      const set = await useTool(agent, 'set_preview_url', { composition: 'home', version: compositionVersion('home'), url })

      expect(set).toEqual({ version: compositionVersion('home') })
      expect((await useTool(agent, 'get_composition', { name: 'home' })).previewURL).toBe(url)
    }
  })

  it('COMPONENTS.TREE-1, COMPONENTS.COMPOSITION-8, AGENT.TOOL-15: a build under a slot minimum and a deletion of a linked composition are tool errors', async () => {
    const strict = header('7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e', 'Strict', [attribute.components('8c9d0e1f-2a3b-4c4d-9e5f-6a7b8c9d0e1f', 'slot', [], { minItems: 2 })])
    const linky = header('9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a', 'Linky', [attribute.link('a0f1a2b3-c4d5-4e6f-9a7b-8c9d0e1f2a3b', 'link')])
    storePublishedComponent(strict)
    storePublishedComponent(linky)
    storeComposition(compositionEntry('strict', 'root', [node('root', strict, { [strict.attributeOrder[0]]: ['c1'] }), node('c1', card)]))
    storeComposition(compositionEntry('links', 'root', [node('root', linky, { [linky.attributeOrder[0]]: [{ isExternal: false, compositionName: 'home' }] })]))

    const built = await callTool(agent, 'build_composition', { composition: 'strict' })
    const deleted = await callTool(agent, 'delete_composition', { composition: 'home' })

    expect(built.isError).toBe(true)
    expect(built.text.startsWith('compositions/slot-under-minimum: root: ')).toBe(true)
    expect(memory.has(treePath('strict'))).toBe(false)
    expect(deleted).toMatchObject({ isError: true, text: 'compositions/in-use: linked by links' })
    expect(memory.has(entryPath('home'))).toBe(true)
  })
  it('AGENT.TOOL-17, COMPONENTS.COMPOSITION-14: set_values needs read on the collection of a reference it adds', async () => {
    const library = header('2b3c4d5e-6f70-4a81-9b2c-3d4e5f6a7b8c', 'Library', [attribute.documentReference('5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b', 'authors')])
    const AUTHORS = library.attributeOrder[0]
    storePublishedComponent(library)
    storeComposition(compositionEntry('library', 'n1', [node('n1', library)]))
    const added = [{ collection: 'articles', id: 'a1' }]
    const articleReader = createAuthContext('agent:site-builder', [
      ...agent.grants,
      { permission: 'db:collection:read', resource: { scope: 'collection', id: 'articles' } } as Grant
    ])
    const before = storedComposition('library')

    const denied = await callTool(agent, 'set_values', { composition: 'library', version: compositionVersion('library'), node: 'n1', values: { [AUTHORS]: added } })
    expect(denied.isError).toBe(true)
    expect(denied.text.startsWith('permission-denied:'), denied.text).toBe(true)
    expect(storedComposition('library')).toEqual(before)

    const set = await useTool(articleReader, 'set_values', { composition: 'library', version: compositionVersion('library'), node: 'n1', values: { [AUTHORS]: added } })
    expect(set.version).toBe(compositionVersion('library'))
    expect(storedComposition('library').contents.nodes.n1.data[AUTHORS].value).toEqual(added)
  })
})

describe('webhook URLs through the tools', () => {
  const URL_LISTED = 'https://hooks.test/h'
  const publisher = principal(['components:read', 'compositions:read', 'compositions:publish'], 'agent:publisher')
  const reader = principal(['components:read', 'compositions:read'], 'agent:reader')
  const listing = (urls: string[]): void => {
    storeComposition({ ...compositionEntry('home', 'root', [node('root', section, { [CHILDREN]: [] })]), webhookURLs: urls } as never)
  }

  it('AGENT.TOOL-30: set_webhook_urls sets the URLs and returns the new version, with COMPONENTS.COMPOSITION-18\'s refusals', async () => {
    const depth = storedComposition('home').history.length

    const set = await useTool(publisher, 'set_webhook_urls', { composition: 'home', version: compositionVersion('home'), urls: [URL_LISTED] })

    expect(set).toEqual({ version: compositionVersion('home') })
    expect((await useTool(publisher, 'get_composition', { name: 'home' })).webhookURLs).toEqual([URL_LISTED])

    const unlisted = await callTool(publisher, 'set_webhook_urls', { composition: 'home', version: set.version, urls: ['https://other.test/h'] })
    expect(unlisted).toMatchObject({ isError: true, text: 'compositions/webhook-origin-not-allowed: https://other.test' })

    const tooMany = Array.from({ length: 17 }, (_, index) => `${URL_LISTED}${index}`)
    const refused = await callTool(publisher, 'set_webhook_urls', { composition: 'home', version: set.version, urls: tooMany })
    expect(refused).toMatchObject({ isError: true, text: 'compositions/too-many-webhook-urls: at most 16' })

    expect(storedComposition('home').history).toHaveLength(depth)
  })

  it('AGENT.TOOL-8: get_composition shows webhookURLs only to an agent holding compositions:publish', async () => {
    listing([URL_LISTED])

    expect(await useTool(reader, 'get_composition', { name: 'home' })).not.toHaveProperty('webhookURLs')
    expect((await useTool(publisher, 'get_composition', { name: 'home' })).webhookURLs).toEqual([URL_LISTED])
  })

  it('COMPONENTS.TREE-6: build_composition answers built and webhooks', async () => {
    expect(await useTool(agent, 'build_composition', { composition: 'home' }))
      .toEqual({ built: 'home', webhooks: { delivered: [], failed: [] } })
  })
})

describe('composition tools and failures', () => {
  it('AGENT.TOOL-8, AGENT.F-10: every tool that takes a composition names a missing one', async () => {
    for (const [tool, args] of MISSING_COMPOSITION_CALLS) {
      expect(await callTool(agent, tool, args), tool).toMatchObject({ isError: true, text: 'compositions/no-such-composition: absent' })
    }
  })

  it('AGENT.TOOL-8, AGENT.F-10: a build names the missing composition a link points to', async () => {
    const linky = header('9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a', 'Linky', [attribute.link('a0f1a2b3-c4d5-4e6f-9a7b-8c9d0e1f2a3b', 'link')])
    storePublishedComponent(linky)
    storeComposition(compositionEntry('home', 'root', [node('root', linky, { [linky.attributeOrder[0]]: [{ isExternal: false, compositionName: 'gone' }] })]))

    const built = await callTool(agent, 'build_composition', { composition: 'home' })

    expect(built).toMatchObject({ isError: true, text: 'compositions/no-such-composition: gone' })
    expect(memory.has(treePath('home'))).toBe(false)
  })

  it('AGENT.TOOL-30, AGENT.F-12: setting webhook URLs under a damaged policy keeps the reason in the log', async () => {
    const lines = captureConsole()
    policyState.damaged = true

    const outcome = await callTool(agent, 'set_webhook_urls', { composition: 'home', version: compositionVersion('home'), urls: [] })

    expect(outcome.isError).toBe(true)
    referenceAfter(DAMAGED_POLICY, outcome.text)
    expect(outcome.text).not.toMatch(/NAME|VALUE/)
    expect(lines.join('\n')).toContain('NAME is \'VALUE\'')
  })

  it('AGENT.J-3b, AGENT.ENDPOINT-4: a storage failure while saving values answers a reference', async () => {
    const lines = captureConsole()
    refuseStorage('uploadObject', '.genoacms/compositions/entries/', 'denied for robot@project')

    const outcome = await callTool(agent, 'set_values', { composition: 'home', version: compositionVersion('home'), node: 'c1', values: { [HEADING]: 'changed' } })

    expect(outcome.isError).toBe(true)
    const errorId = referenceAfter(STORAGE_FAILED, outcome.text)
    expect(outcome.text).not.toContain('robot@project')
    expect(lines.join('\n')).toContain(`[genoacms:mcp] [${errorId}] set_values failed`)
    expect(lines.join('\n')).toContain('robot@project')
  })
})

describe('composition tools where a component does not fit', () => {
  beforeEach(() => {
    storeFitComponents()
    storeComposition(entryOf('fitted', tree('root', frame, [tree('w', wasm), tree('x', web)])))
  })

  const into = () => ({ composition: 'fitted', version: compositionVersion('fitted') })

  it.fails.each([
    { name: 'old as the root', tool: 'create_composition', args: () => ({ name: 'fresh', component: old.uid }), message: publishAgain('old') },
    { name: 'old as a child', tool: 'add_node', args: () => ({ ...into(), parent: 'root', slot: SLOT, component: old.uid }), message: publishAgain('old') },
    { name: 'web added under wasm', tool: 'add_node', args: () => ({ ...into(), parent: 'w', slot: SLOT, component: web.uid }), message: doesNotFit('web', 'wasm') },
    { name: 'web moved under wasm', tool: 'move_node', args: () => ({ ...into(), node: 'x', parent: 'w', slot: SLOT }), message: doesNotFit('web', 'wasm') }
  ])('AGENT.TOOL-9, AGENT.TOOL-10, AGENT.TOOL-12: the refusals of COMPONENTS.COMPOSITION-25 reach an agent: $name', async ({ tool, args, message }) => {
    const before = memory.snapshot()

    const outcome = await callTool(agent, tool, args())

    expect(outcome).toMatchObject({ isError: true, text: message })
    expect(memory.text(entryPath('fitted'))).toBe(before.get(`${memory.bucket}/${entryPath('fitted')}`))
    expect(memory.has(entryPath('fresh'))).toBe(false)
  })
})
