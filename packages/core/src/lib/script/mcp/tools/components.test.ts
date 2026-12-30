import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { publicationIdOf, storeComponent, storePublishedComponent, storeComposition, storeTreePinning, storedHeader, storedDefinition, storedComposition, readFlatted, headerPath, headerHistoryPath, definitionPath, definitionHistoryPath, pointerPath, entryPath } from '#lib/script/testing/componentStorage.js'
import { captureConsole, setLoggingAdapter, clearLoggingAdapter } from '#lib/script/testing/host.js'
import { createTestLanguage, signatureText, storeTargets, targetOf, type TestLanguage } from '#lib/script/testing/testLanguage.js'
import { callTool, useTool } from '#lib/script/testing/mcp.js'
import { principal } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 30_000 })

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
const hosting = vi.hoisted(() => ({ multilingual: false, testLanguage: undefined as unknown }))
vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const { switchedHost, withSecondLanguage } = await import('#lib/script/testing/languages.js')
  const other = { language: 'other', platforms: ['web-esmodule'], emitSignature: () => ({ text: 'other signature', diagnostics: [] }) }
  const multilingual = withSecondLanguage(host, async () => ({ default: { create: () => other } }))
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { withTestLanguage } = await import('#lib/script/testing/testLanguage.js')
  const tested = withDeclarations(withTestLanguage(host, () => (hosting.testLanguage as TestLanguage).adapter))
  return { host: switchedHost(() => hosting.testLanguage !== undefined ? tested : hosting.multilingual ? multilingual : host) }
})
const policyState = vi.hoisted(() => ({ damaged: false }))

vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => {
  const { testPolicyReaders } = await import('#lib/script/testing/signingKeys.js')
  return {
    ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
    ...testPolicyReaders,
    governingPolicy: async () => policyState.damaged ? { ok: false as const, reason: 'policy-sequence/unreadable: NAME is \'VALUE\'' } : await testPolicyReaders.governingPolicy()
  }
})

const EVERY_PERMISSION = [
  'components:read', 'components:register', 'components:modify', 'components:code',
  'compositions:read', 'compositions:content_edit', 'compositions:structure_edit', 'compositions:publish', 'compositions:delete'
] as const

const agent = principal([...EVERY_PERMISSION], 'agent:site-builder')

const card = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Card', [
  attribute.string('9d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6', 'heading', { minLength: 2 }),
  attribute.boolean('5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', 'wide')
])
const source = header('1c7a6b3f-2d4e-4f60-9b0c-1d2e3f4a5b6c', 'Source', [attribute.string('2e3f4a5b-6c7d-4e8f-9a0b-1c2d3e4f5a6b', 'heading')], 'dynamic')
const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [attribute.components('4f0d9e6c-5071-4293-9e3f-4a5b6c7d8e9f', 'children')])
const [HEADING, WIDE] = card.attributeOrder
const CHILDREN = section.attributeOrder[0]

const headerVersion = (uid: string): string => memory.versionOf(headerPath(uid)) as string
const sourceVersion = (uid: string): string => memory.versionOf(definitionPath(uid)) as string
const compositionVersion = (name: string): string => memory.versionOf(entryPath(name)) as string
const historyLength = (path: string): number => readFlatted(path)?.history?.length ?? 0

beforeEach(() => {
  policyState.damaged = false
  hosting.multilingual = false
  hosting.testLanguage = undefined
  memory.clear()
  storePublishedComponent(card)
  storeComponent(source, 'return heading')
  storePublishedComponent(section)
  storeComposition(compositionEntry('home', 'root', [node('root', section, { [CHILDREN]: ['c1'] }), node('c1', card, { [HEADING]: 'hello' })]))
})

type ToolCall = [string, readonly string[], () => Record<string, unknown>]

async function expectEachPermissionDemanded (calls: ToolCall[]): Promise<void> {
  for (const [tool, required, args] of calls) {
    for (const missing of required) {
      const lacking = principal(EVERY_PERMISSION.filter(permission => permission !== missing), 'agent:site-builder')
      const before = memory.snapshot()
      const outcome = await callTool(lacking, tool, args())
      expect(outcome.isError, `${tool} without ${missing}`).toBe(true)
      expect(outcome.text.startsWith('permission-denied:'), `${tool} without ${missing}: ${outcome.text}`).toBe(true)
      expect(memory.snapshot(), `${tool} without ${missing}`).toEqual(before)
    }
  }
}

describe('component tools', () => {
  it('AGENT.TOOL-2: components are listed with their publication, and one is read with its version', async () => {
    const listed = await useTool(agent, 'list_components', {})
    expect(listed).toEqual(expect.arrayContaining([
      { uid: card.uid, name: 'Card', type: 'prebuilt', publication: { publicationId: publicationIdOf(card.uid), publishedAt: 1_000 } },
      { uid: source.uid, name: 'Source', type: 'dynamic', publication: null }
    ]))
    expect(listed).toHaveLength(3)

    const read = await useTool(agent, 'get_component', { uid: card.uid })
    expect(read).toMatchObject({ uid: card.uid, name: 'Card', type: 'prebuilt', publication: { publicationId: publicationIdOf(card.uid) }, version: headerVersion(card.uid) })
    expect(read.attributes).toEqual([
      expect.objectContaining({ uid: HEADING, type: 'string', schema: card.attributes[HEADING].schema }),
      expect.objectContaining({ uid: WIDE, type: 'boolean', schema: card.attributes[WIDE].schema })
    ])

    const absent = '6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
    expect(await callTool(agent, 'get_component', { uid: absent }))
      .toMatchObject({ isError: true, text: `components/no-such-component: ${absent} does not exist.` })
  })

  it('AGENT.TOOL-3, AGENT.TOOL-17: creating needs components:register', async () => {
    const before = memory.snapshot()
    const denied = await callTool(principal(['components:read', 'components:modify', 'components:code']), 'create_component', { name: 'Hero', type: 'prebuilt' })
    expect(denied.isError).toBe(true)
    expect(denied.text.startsWith('permission-denied:')).toBe(true)
    expect(memory.snapshot()).toEqual(before)

    const prebuilt = await useTool(agent, 'create_component', { name: 'Hero', type: 'prebuilt' })
    expect(storedHeader(prebuilt.uid)).toEqual({ uid: prebuilt.uid, type: 'prebuilt', name: 'Hero', attributes: {}, attributeOrder: [] })
    expect(prebuilt.version).toBe(headerVersion(prebuilt.uid))

    const dynamic = await useTool(agent, 'create_component', { name: 'Script', type: 'dynamic' })
    expect(storedHeader(dynamic.uid)).toMatchObject({ type: 'dynamic', name: 'Script' })
    expect(storedDefinition(dynamic.uid)).toMatchObject({ uid: dynamic.uid, language: 'typescript', targets: { 'web-esmodule': { body: '' } } })
  })

  it('AGENT.TOOL-3, COMPONENTS.CODE-6: an agent creates a component in a language', async () => {
    hosting.multilingual = true

    const created = await useTool(agent, 'create_component', { name: 'Script', type: 'dynamic', language: 'other' })

    expect(await useTool(agent, 'get_component_source', { uid: created.uid })).toMatchObject({ language: 'other' })
  })

  it.each([
    { name: 'absent with two languages', args: { name: 'Script', type: 'dynamic' }, text: 'components/language-required: choose one of typescript, other.' },
    {
      name: 'unknown',
      args: { name: 'Script', type: 'dynamic', language: 'kotlin' },
      text: "language/not-configured: No language adapter is configured for 'kotlin'. Configured languages: typescript, other."
    },
    { name: 'one with prebuilt', args: { name: 'Hero', type: 'prebuilt', language: 'typescript' }, text: 'tools/invalid-arguments: a prebuilt component has no language' }
  ])('AGENT.TOOL-3, AGENT.ENDPOINT-4, COMPONENTS.CODE-6: a refused language is a refusal: $name', async ({ args, text }) => {
    hosting.multilingual = true
    const logged = captureConsole()
    const before = memory.snapshot()

    const outcome = await callTool(agent, 'create_component', args)

    expect(outcome).toMatchObject({ isError: true, text })
    expect(logged).toEqual([])
    expect(memory.snapshot()).toEqual(before)
  })

  it('AGENT.TOOL-3, AGENT.ENDPOINT-4, COMPONENTS.CODE-6: an empty language is a refusal', async () => {
    const before = memory.snapshot()

    const outcome = await callTool(agent, 'create_component', { name: 'Script', type: 'dynamic', language: '' })

    expect(outcome).toMatchObject({ isError: true, text: expect.stringMatching(/^tools\/invalid-arguments: /) })
    expect(memory.snapshot()).toEqual(before)
  })

  it('AGENT.TOOL-2, AGENT.TOOL-4: a component read with get_component saves back through update_component unchanged', async () => {
    const read = await useTool(agent, 'get_component', { uid: card.uid })
    expect(read.attributes).toEqual(card.attributeOrder.map((uid: string) => {
      const { name, type, schema } = card.attributes[uid]
      return { uid, name, type, schema }
    }))

    const saved = await callTool(agent, 'update_component', { uid: card.uid, version: read.version, name: read.name, attributes: read.attributes })
    expect(saved.isError).toBe(false)
    expect(storedHeader(card.uid).attributes).toEqual(card.attributes)
    expect(storedHeader(card.uid).attributeOrder).toEqual(card.attributeOrder)
  })

  it('AGENT.TOOL-4: attributes are a list; uids are kept, new ones generated, unknown ones refused', async () => {
    const count = { name: 'count', type: 'number', schema: { type: 'number', title: 'count', description: '', required: false, maximum: 5 } }
    const saved = await useTool(agent, 'update_component', {
      uid: card.uid,
      version: headerVersion(card.uid),
      name: 'Card v2',
      attributes: [count, { uid: HEADING, name: 'heading', type: 'string', schema: card.attributes[HEADING].schema }]
    })

    const stored = storedHeader(card.uid)
    expect(saved.version).toBe(headerVersion(card.uid))
    expect(stored.name).toBe('Card v2')
    expect(stored.type).toBe('prebuilt')
    expect(stored.attributeOrder).toHaveLength(2)
    const [generated, kept] = stored.attributeOrder
    expect(kept).toBe(HEADING)
    expect(generated).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(Object.keys(stored.attributes).sort()).toEqual([generated, HEADING].sort())
    expect(stored.attributes[generated]).toEqual({ uid: generated, name: 'count', type: 'number', schema: count.schema })
    expect(stored.attributes[HEADING]).toEqual({ ...card.attributes[HEADING], name: 'heading' })

    const unknown = '7b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
    const before = memory.snapshot()
    expect(await callTool(agent, 'update_component', {
      uid: card.uid, version: headerVersion(card.uid), name: 'Card', attributes: [{ uid: unknown, ...count }]
    })).toMatchObject({ isError: true, text: `components/unknown-attribute: ${unknown}` })
    expect(await callTool(agent, 'update_component', {
      uid: card.uid,
      version: headerVersion(card.uid),
      name: 'Card',
      attributes: [{ uid: HEADING, ...count }, { uid: HEADING, name: 'heading', type: 'string', schema: card.attributes[HEADING].schema }]
    })).toMatchObject({ isError: true, text: `components/unknown-attribute: ${HEADING}` })
    expect(memory.snapshot()).toEqual(before)
  })

  it('AGENT.TOOL-5: the source is read and saved with its signature, prebuilt refused', async () => {
    const read = await useTool(agent, 'get_component_source', { uid: source.uid })
    expect(read).toMatchObject({ language: 'typescript', targets: [{ platform: 'web-esmodule', body: 'return heading' }], version: sourceVersion(source.uid) })
    const [{ signature }] = read.targets
    expect(typeof signature.text).toBe('string')
    expect(signature.text).toContain('heading')
    expect(Array.isArray(signature.diagnostics)).toBe(true)

    const saved = await useTool(agent, 'save_component_source', { uid: source.uid, version: read.version, target: 'web-esmodule', body: 'return heading + "!"' })
    expect(saved.version).toBe(sourceVersion(source.uid))
    expect(saved.version).not.toBe(read.version)
    expect(saved.signature).toEqual(signature)
    expect(storedDefinition(source.uid)).toMatchObject({ targets: { 'web-esmodule': { body: 'return heading + "!"', publishedBody: '', publishedSignature: '' } } })

    const refusal = `components/no-such-component: ${card.uid} is a prebuilt component.`
    const readPrebuilt = await callTool(agent, 'get_component_source', { uid: card.uid })
    expect(readPrebuilt.isError).toBe(true)
    expect(readPrebuilt.text.startsWith(refusal), readPrebuilt.text).toBe(true)
    const savePrebuilt = await callTool(agent, 'save_component_source', { uid: card.uid, version: headerVersion(card.uid), target: 'web-esmodule', body: 'return 1' })
    expect(savePrebuilt.isError).toBe(true)
    expect(savePrebuilt.text.startsWith(refusal), savePrebuilt.text).toBe(true)
  })

  it('AGENT.TOOL-6: publishing names the agent as publisher and returns warnings', async () => {
    const published = await useTool(agent, 'publish_component', { uid: source.uid, note: 'by an agent' })

    expect(published).toEqual({ publicationId: expect.any(String), publishedAt: expect.any(Number), warnings: expect.any(Array) })
    expect(readFlatted(pointerPath(source.uid))).toMatchObject({ publicationId: published.publicationId, publisherId: 'agent:site-builder', note: 'by an agent' })
    const publication = memory.json(`.genoacms/components/public/${source.uid}/${published.publicationId}.json`)
    expect(publication.payload).toMatchObject({ publisherId: 'agent:site-builder', type: 'dynamic' })

    const again = await callTool(agent, 'publish_component', { uid: source.uid, note: 'nothing new' })
    expect(again).toMatchObject({ isError: true, text: "Nothing has changed since the last publication: neither the component's description nor, where it has one, its code." })
  })

  it('AGENT.TOOL-7: a component a published composition pins is not deleted', async () => {
    storeTreePinning('home', card.uid)

    const refused = await callTool(agent, 'delete_component', { uid: card.uid })
    expect(refused.isError).toBe(true)
    expect(refused.text.startsWith('components/in-use:')).toBe(true)
    expect(refused.text).toContain('home')
    expect(memory.has(headerPath(card.uid))).toBe(true)

    await useTool(agent, 'delete_component', { uid: source.uid })
    expect(memory.has(headerPath(source.uid))).toBe(false)
    expect(memory.has(definitionPath(source.uid))).toBe(false)
  })

  it('AGENT.TOOL-16: each changing call records exactly one step', async () => {
    await useTool(agent, 'update_component', {
      uid: card.uid,
      version: headerVersion(card.uid),
      name: 'Renamed',
      attributes: card.attributeOrder.map((uid: string) => ({ uid, name: card.attributes[uid].name, type: card.attributes[uid].type, schema: card.attributes[uid].schema }))
    })
    expect(historyLength(headerHistoryPath(card.uid))).toBe(1)

    await useTool(agent, 'save_component_source', { uid: source.uid, version: sourceVersion(source.uid), target: 'web-esmodule', body: 'return heading + 1' })
    expect(historyLength(definitionHistoryPath(source.uid))).toBe(1)

    const compositionSteps = (): number => storedComposition('home').history.length
    const added = await useTool(agent, 'add_node', { composition: 'home', version: compositionVersion('home'), parent: 'root', slot: CHILDREN, component: card.uid })
    expect(compositionSteps()).toBe(1)
    await useTool(agent, 'set_values', { composition: 'home', version: compositionVersion('home'), node: 'c1', values: { [HEADING]: 'changed' } })
    expect(compositionSteps()).toBe(2)
    await useTool(agent, 'move_node', { composition: 'home', version: compositionVersion('home'), node: added.node, parent: 'root', slot: CHILDREN, position: 0 })
    expect(compositionSteps()).toBe(3)
    await useTool(agent, 'remove_node', { composition: 'home', version: compositionVersion('home'), node: added.node })
    expect(compositionSteps()).toBe(4)
  })

  it('AGENT.TOOL-17: every tool demands its permissions', async () => {
    const ADD = { composition: 'home', parent: 'root', slot: CHILDREN, component: card.uid }
    const calls: ToolCall[] = [
      ['list_components', ['components:read'], () => ({})],
      ['get_component', ['components:read'], () => ({ uid: card.uid })],
      ['create_component', ['components:register'], () => ({ name: 'Hero', type: 'prebuilt' })],
      ['delete_component', ['components:register'], () => ({ uid: card.uid })],
      ['update_component', ['components:modify'], () => ({ uid: card.uid, version: headerVersion(card.uid), name: 'Renamed', attributes: [] })],
      ['get_component_source', ['components:code'], () => ({ uid: source.uid })],
      ['save_component_source', ['components:code'], () => ({ uid: source.uid, version: sourceVersion(source.uid), target: 'web-esmodule', body: 'return 1' })],
      ['publish_component', ['components:modify'], () => ({ uid: card.uid, note: '' })],
      ['publish_component', ['components:modify', 'components:code'], () => ({ uid: source.uid, note: '' })],
      ['list_compositions', ['compositions:read'], () => ({})],
      ['get_composition', ['compositions:read'], () => ({ name: 'home' })],
      ['create_composition', ['compositions:read', 'compositions:structure_edit'], () => ({ name: 'about', component: card.uid })],
      ['add_node', ['compositions:read', 'compositions:structure_edit'], () => ({ ...ADD, version: compositionVersion('home') })],
      ['move_node', ['compositions:read', 'compositions:structure_edit'], () => ({ composition: 'home', version: compositionVersion('home'), node: 'c1', parent: 'root', slot: CHILDREN, position: 0 })],
      ['remove_node', ['compositions:read', 'compositions:structure_edit'], () => ({ composition: 'home', version: compositionVersion('home'), node: 'c1' })],
      ['set_values', ['compositions:read', 'compositions:content_edit'], () => ({ composition: 'home', version: compositionVersion('home'), node: 'c1', values: { [HEADING]: 'changed' } })],
      ['set_preview_url', ['compositions:read', 'compositions:content_edit'], () => ({ composition: 'home', version: compositionVersion('home'), url: 'https://example.com/home' })],
      ['build_composition', ['compositions:read', 'compositions:content_edit', 'compositions:publish'], () => ({ composition: 'home' })],
      ['delete_composition', ['compositions:delete'], () => ({ composition: 'home' })]
    ]

    await expectEachPermissionDemanded(calls)
  })

  it('AGENT.TOOL-17: set_webhook_urls needs compositions:read and compositions:publish', async () => {
    await expectEachPermissionDemanded([
      ['set_webhook_urls', ['compositions:read', 'compositions:publish'], () => ({ composition: 'home', version: compositionVersion('home'), urls: ['https://hooks.test/h'] })]
    ])
  })
})

describe('component tools and refusals', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('AGENT.TOOL-6, AGENT.F-12: publishing under a damaged policy keeps the reason in the log', async () => {
    const lines = captureConsole()
    policyState.damaged = true

    const outcome = await callTool(agent, 'publish_component', { uid: source.uid, note: '' })

    expect(outcome.isError).toBe(true)
    const [message, errorId] = outcome.text.split(' Reference: ')
    expect(message).toBe('security-policy/damaged: The security policy is damaged. An administrator has to rewrite it on /configuration/security.')
    expect(errorId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(lines.join('\n')).toContain('NAME is \'VALUE\'')
  })

  it('AGENT.TOOL-4, AGENT.ENDPOINT-4: a header that does not match its schema is a refusal', async () => {
    const { version, name } = await useTool(agent, 'get_component', { uid: card.uid })

    const outcome = await callTool(agent, 'update_component', {
      uid: card.uid, version, name, attributes: [{ name: 'broken', type: 'number', schema: { type: 'no-such-type' } }]
    })

    expect(outcome.isError).toBe(true)
    expect(outcome.text.startsWith('components/invalid-header:'), outcome.text).toBe(true)
  })
})

describe('component tools and prop names', () => {
  const KINDS = ['prebuilt', 'dynamic'] as const
  const subjectUid = '2b8d7c4a-3e5f-4071-8c1d-2e3f4a5b6c7d'
  const attributeUid = '8c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f'

  const storeSubject = (type: 'prebuilt' | 'dynamic', title: string, name: string): void => {
    storeComponent(header(subjectUid, 'Subject', [{ ...attribute.string(attributeUid, title), name }], type), 'return 1')
  }

  const inputNamed = (name: string) => ({
    uid: attributeUid,
    name,
    type: 'string',
    schema: { type: 'string', title: 'Hero heading', description: '', required: false }
  })

  const update = async (attributes: unknown[]) => await callTool(agent, 'update_component', {
    uid: subjectUid, version: headerVersion(subjectUid), name: 'Subject', attributes
  })

  it('AGENT.TOOL-2, AGENT.TOOL-4: get_component returns each attribute\'s name and round-trips through update_component', async () => {
    storeSubject('prebuilt', 'Hero heading', 'heading')

    const read = await useTool(agent, 'get_component', { uid: subjectUid })
    expect(read.attributes).toEqual([expect.objectContaining({ uid: attributeUid, name: 'heading' })])

    const saved = await callTool(agent, 'update_component', { uid: subjectUid, version: read.version, name: read.name, attributes: read.attributes })
    expect(saved.isError, saved.text).toBe(false)
    expect(storedHeader(subjectUid).attributes[attributeUid].name).toBe('heading')
  })

  it('AGENT.TOOL-4, AGENT.ENDPOINT-4: update_component refuses attributes missing name as invalid arguments', async () => {
    for (const type of KINDS) {
      storeSubject(type, 'Hero heading', 'heading')
      const { name: _name, ...unnamed } = inputNamed('heading')

      const outcome = await update([unnamed])

      expect(outcome.isError, type).toBe(true)
      expect(outcome.text.startsWith('tools/invalid-arguments:'), outcome.text).toBe(true)
    }
  })

  it('AGENT.TOOL-4, COMPONENTS.CATALOG-15: update_component stores explicit or empty name and refuses invalid or reserved names on both kinds', async () => {
    for (const type of KINDS) {
      storeSubject(type, 'Hero heading', 'previous')

      for (const name of ['heading', '']) {
        const outcome = await update([inputNamed(name)])
        expect(outcome.isError, `${type} "${name}": ${outcome.text}`).toBe(false)
        expect(storedHeader(subjectUid).attributes[attributeUid].name, type).toBe(name)
      }

      const refused: Array<[string, string]> = [['bad-name', 'components/invalid-prop-name:'], ['key', 'components/reserved-prop-name:']]
      for (const [name, prefix] of refused) {
        const outcome = await update([inputNamed(name)])
        expect(outcome.isError, `${type} "${name}"`).toBe(true)
        expect(outcome.text.startsWith(prefix), outcome.text).toBe(true)
      }
    }
  })

  it('AGENT.TOOL-6, COMPONENTS.PUBLICATION-4: publish_component surfaces COMPONENTS.PUBLICATION-4 prop-name refusal', async () => {
    for (const type of KINDS) {
      storeSubject(type, 'heading', '')

      const outcome = await callTool(agent, 'publish_component', { uid: subjectUid, note: '' })

      expect(outcome.isError, type).toBe(true)
      expect(outcome.text.startsWith('components/missing-prop-name:'), outcome.text).toBe(true)
    }
  })
})

const WITH_TARGETS = '7d2e8f63-7a5f-4a58-8e1f-2b3c4d5e6f70'
const coder = principal([...EVERY_PERMISSION], 'agent:coder')

describe('component tools and targets', () => {
  let records: Array<{ payload: unknown }> = []

  const recordedActions = (): string[] => records.map(record => (record.payload as { payload: { action: string } }).payload.action)

  beforeEach(() => {
    records = []
    hosting.testLanguage = createTestLanguage()
    setLoggingAdapter({ write: async (record) => { records.push(record) } })
    memory.set(headerPath(WITH_TARGETS), JSON.stringify(header(WITH_TARGETS, 'Ghost', [], 'dynamic')))
    storeTargets(WITH_TARGETS, { first: targetOf('one') })
  })

  afterEach(() => { clearLoggingAdapter() })

  it('AGENT.TOOL-31, AGENT.TOOL-5: an agent reads every target and what can be added', async () => {
    const read = await useTool(coder, 'get_component_source', { uid: WITH_TARGETS })

    expect(read).toEqual({
      language: 'test',
      targets: [{ platform: 'first', body: 'one', signature: { text: signatureText('first'), diagnostics: [] } }],
      platforms: ['second'],
      version: sourceVersion(WITH_TARGETS)
    })
  })

  it('AGENT.TOOL-31: saving a target the component lacks adds it in one step', async () => {
    const saved = await useTool(coder, 'save_component_source', { uid: WITH_TARGETS, version: sourceVersion(WITH_TARGETS), target: 'second', body: 'two' })

    expect(storedDefinition(WITH_TARGETS).targets).toEqual({ first: targetOf('one'), second: targetOf('two') })
    expect(saved).toEqual({ version: sourceVersion(WITH_TARGETS), signature: { text: signatureText('second'), diagnostics: [] } })
    expect(historyLength(definitionHistoryPath(WITH_TARGETS))).toBe(1)
    expect(recordedActions()).toEqual(['component.source.save'])
  })

  it.each([
    {
      name: 'saving an unknown one',
      held: { first: targetOf('one') },
      tool: 'save_component_source',
      args: { target: 'third', body: 'x' },
      text: 'components/unknown-target: third'
    },
    {
      name: 'saving without target',
      held: { first: targetOf('one') },
      tool: 'save_component_source',
      args: { body: 'x' },
      text: 'tools/invalid-arguments: #/target does not match #/required'
    },
    {
      name: 'removing the last',
      held: { first: targetOf('one') },
      tool: 'remove_component_target',
      args: { target: 'first' },
      text: 'components/target-required: a dynamic component needs at least one target.'
    },
    {
      name: 'removing one it lacks',
      held: { first: targetOf('one') },
      tool: 'remove_component_target',
      args: { target: 'second' },
      text: 'components/unknown-target: second'
    }
  ])('AGENT.TOOL-31, AGENT.ENDPOINT-4: refusals of targets: $name', async ({ held, tool, args, text }) => {
    storeTargets(WITH_TARGETS, held)
    const before = memory.snapshot()

    const outcome = await callTool(coder, tool, { uid: WITH_TARGETS, version: sourceVersion(WITH_TARGETS), ...args })

    expect(outcome).toMatchObject({ isError: true, text })
    expect(memory.snapshot()).toEqual(before)
  })

  it('AGENT.TOOL-31: removing a target takes it out in one step', async () => {
    storeTargets(WITH_TARGETS, { first: targetOf('one'), second: targetOf('two') })

    const removed = await useTool(coder, 'remove_component_target', { uid: WITH_TARGETS, version: sourceVersion(WITH_TARGETS), target: 'second' })

    expect(removed).toEqual({ version: sourceVersion(WITH_TARGETS) })
    expect(storedDefinition(WITH_TARGETS).targets).toEqual({ first: targetOf('one') })
    expect(historyLength(definitionHistoryPath(WITH_TARGETS))).toBe(1)
    expect(recordedActions()).toEqual(['component.target.remove'])
  })

  it('AGENT.TOOL-3, AGENT.TOOL-31: a component is created with targets', async () => {
    const created = await useTool(coder, 'create_component', { name: 'Multi', type: 'dynamic', language: 'test', targets: ['second', 'first'] })

    expect(storedDefinition(created.uid).targets).toEqual({ first: targetOf(''), second: targetOf('') })
  })

  it('AGENT.TOOL-3, AGENT.TOOL-31: a component is not created with an unknown target', async () => {
    const before = memory.snapshot()

    const outcome = await callTool(coder, 'create_component', { name: 'Multi', type: 'dynamic', language: 'test', targets: ['third'] })

    expect(outcome).toMatchObject({ isError: true, text: 'components/unknown-target: third' })
    expect(memory.snapshot()).toEqual(before)
  })

  it('AGENT.TOOL-31, AGENT.TOOL-17: removing a target needs components:code', async () => {
    storeTargets(WITH_TARGETS, { first: targetOf('one'), second: targetOf('two') })
    const lacking = principal(EVERY_PERMISSION.filter(permission => permission !== 'components:code'), 'agent:coder')
    const before = memory.snapshot()

    const outcome = await callTool(lacking, 'remove_component_target', { uid: WITH_TARGETS, version: sourceVersion(WITH_TARGETS), target: 'second' })

    expect(outcome.isError).toBe(true)
    expect(outcome.text.startsWith('permission-denied:'), outcome.text).toBe(true)
    expect(memory.snapshot()).toEqual(before)
  })
})
