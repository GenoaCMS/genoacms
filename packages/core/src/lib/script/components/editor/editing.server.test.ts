import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest'
import { stringify as stringifyFlatted } from 'flatted'
import { recordChange } from '#lib/script/undoRedo/index.js'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { header } from '#lib/script/testing/components.js'
import { headerPath, definitionPath, definitionHistoryPath, storedDefinition } from '#lib/script/testing/componentStorage.js'
import { createTestLanguage, signatureText, storeTargets, targetOf, type TestLanguage } from '#lib/script/testing/testLanguage.js'
import { importModule, principal, type Parsed } from '#lib/script/testing/requests.js'
import type { ComponentDefinition } from './types'
import type { UndoRedoAdjunct } from '#lib/script/undoRedo/types.js'

/**
 * Saving a body, and stepping back through the saves.
 *
 * **This is what replaced commits**, so the properties worth asserting are the ones an author would
 * previously have got from one: a save marks a point, and undo returns to the point before it.
 *
 * The `UndoRedoAdjunct` itself is real — only storage is stood in for. The adjunct applies and
 * reverts diffs *in place*, which is a sharp edge worth exercising rather than mocking: a stored
 * definition handed to `recordChange` as both the before and the after would diff against itself and
 * record nothing, and every undo would silently do nothing.
 */

const VERSION = 'v1'
const stored = new Map<string, unknown>()

vi.mock('./io', () => ({
  getComponentDefiniton: async (uid: string) => {
    const definition = stored.get(`definition:${uid}`)
    if (definition === undefined) throw Error(`no definition ${uid}`)
    // A copy, as a real read would be. Returning the same object twice would let the two reads in
    // `saveComponentBody` alias, which is exactly the defect this file exists to catch.
    return structuredClone(definition)
  },
  getComponentDefinitionVersioned: async (uid: string) => ({ definition: structuredClone(stored.get(`definition:${uid}`)), version: VERSION }),
  uploadComponentDefinition: async (definition: ComponentDefinition) => {
    stored.set(`definition:${definition.uid}`, structuredClone(definition))
  },
  getComponentDefinitionHistory: async (uid: string) =>
    structuredClone(stored.get(`history:${uid}`) ?? { history: [], future: [] }),
  uploadComponentDefinitionHistory: async (uid: string, adjunct: UndoRedoAdjunct<ComponentDefinition>) => {
    stored.set(`history:${uid}`, structuredClone(adjunct))
  }
}))

const request = vi.hoisted(() => ({ locals: {} as Record<string, unknown> }))
const testLanguage = vi.hoisted(() => ({ current: undefined as unknown }))

vi.mock('$app/server', () => ({
  command: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'command' } }),
  form: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'form' } }),
  query: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'query' } }),
  getRequestEvent: () => request
}))
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
  ...(await import('#lib/script/testing/signingKeys.js')).testPolicyReaders
}))
vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const { withTestLanguage } = await import('#lib/script/testing/testLanguage.js')
  return { host: withTestLanguage(host, () => (testLanguage.current as TestLanguage).adapter) }
})

const {
  saveComponentBody,
  undoComponentBody,
  redoComponentBody,
  getComponentDefinitionDepth
} = await import('./editing.server')

const UID = 'component-1'

const TARGET = 'web-esmodule'
const definitionOf = (): ComponentDefinition => stored.get(`definition:${UID}`) as ComponentDefinition
const bodyOf = (): string => definitionOf().targets[TARGET].body

beforeEach(() => {
  stored.clear()
  stored.set(`definition:${UID}`, {
    uid: UID,
    language: 'typescript',
    targets: { [TARGET]: targetOf('first') }
  })
})

describe('saving', () => {
  it('COMPONENTS.CODE-4: writes the body', async () => {
    await saveComponentBody(UID, TARGET, 'second', VERSION)

    expect(bodyOf()).toBe('second')
  })

  it('COMPONENTS.HISTORY-1: records a step that can be undone', async () => {
    const depth = await saveComponentBody(UID, TARGET, 'second', VERSION)

    expect(depth).toMatchObject({ historyLength: 1, futureLength: 0 })
  })

  it('COMPONENTS.HISTORY-1: records nothing when the body has not changed', async () => {
    // Pressing save twice is harmless, and undoing once afterwards has to actually undo something.
    // An empty step would occupy a place in the history and appear to do nothing when replayed.
    await saveComponentBody(UID, TARGET, 'second', VERSION)
    const depth = await saveComponentBody(UID, TARGET, 'second', VERSION)

    expect(depth).toMatchObject({ historyLength: 1, futureLength: 0 })
  })

  it('reports the depth without a reload being needed', async () => {
    await saveComponentBody(UID, TARGET, 'second', VERSION)
    await saveComponentBody(UID, TARGET, 'third', VERSION)

    expect(await getComponentDefinitionDepth(UID)).toEqual({ historyLength: 2, futureLength: 0 })
  })
})

describe('undoing', () => {
  it('COMPONENTS.HISTORY-1: returns the body to the state before the last save', async () => {
    await saveComponentBody(UID, TARGET, 'second', VERSION)

    await undoComponentBody(UID, VERSION)

    expect(bodyOf()).toBe('first')
  })

  it('COMPONENTS.HISTORY-1: walks back through several saves in order', async () => {
    await saveComponentBody(UID, TARGET, 'second', VERSION)
    await saveComponentBody(UID, TARGET, 'third', VERSION)

    await undoComponentBody(UID, VERSION)
    expect(bodyOf()).toBe('second')

    await undoComponentBody(UID, VERSION)
    expect(bodyOf()).toBe('first')
  })

  it('COMPONENTS.HISTORY-1: does nothing at the beginning of the history', async () => {
    await undoComponentBody(UID, VERSION)

    expect(bodyOf()).toBe('first')
    expect(await getComponentDefinitionDepth(UID)).toEqual({ historyLength: 0, futureLength: 0 })
  })

  it('COMPONENTS.HISTORY-1: moves the step onto the future, so it can be redone', async () => {
    await saveComponentBody(UID, TARGET, 'second', VERSION)
    await undoComponentBody(UID, VERSION)

    expect(await getComponentDefinitionDepth(UID)).toEqual({ historyLength: 0, futureLength: 1 })
  })
})

describe('redoing', () => {
  it('COMPONENTS.HISTORY-1: reapplies what was undone', async () => {
    await saveComponentBody(UID, TARGET, 'second', VERSION)
    await undoComponentBody(UID, VERSION)

    await redoComponentBody(UID, VERSION)

    expect(bodyOf()).toBe('second')
  })

  it('COMPONENTS.HISTORY-1: does nothing at the end of the history', async () => {
    await saveComponentBody(UID, TARGET, 'second', VERSION)

    await redoComponentBody(UID, VERSION)

    expect(bodyOf()).toBe('second')
  })

  it('COMPONENTS.HISTORY-1: is discarded by editing from an undone state', async () => {
    // The abandoned branch is unreachable once the author writes over it, and its diffs were
    // computed against a state that no longer exists — replaying them would corrupt the body rather
    // than restore it.
    await saveComponentBody(UID, TARGET, 'second', VERSION)
    await undoComponentBody(UID, VERSION)

    const depth = await saveComponentBody(UID, TARGET, 'elsewhere', VERSION)

    expect(depth.futureLength).toBe(0)
    expect(bodyOf()).toBe('elsewhere')
  })
})

describe('what the history does not touch', () => {
  it('leaves a publication where it is', async () => {
    // Publishing records no step, so undo has nothing that would revert it. Were a step ever to
    // cover these members, an author could walk a component back to a body the last publication did
    // not compile, and `no change, no publication` would then refuse a release that had changed.
    await saveComponentBody(UID, TARGET, 'second', VERSION)

    stored.set(`definition:${UID}`, {
      ...definitionOf(),
      targets: { [TARGET]: { ...definitionOf().targets[TARGET], publishedBody: 'second', publishedSignature: 'a signature' } }
    })

    await undoComponentBody(UID, VERSION)

    expect(bodyOf()).toBe('first')
    expect(definitionOf().targets[TARGET].publishedBody).toBe('second')
    expect(definitionOf().targets[TARGET].publishedSignature).toBe('a signature')
  })
})

const HERO = header('7d2e8f63-7a5f-4a58-8e1f-2b3c4d5e6f70', 'Hero', [], 'dynamic')
const author = principal(['*'])

interface Services {
  open: (target?: string) => Promise<Parsed>
  save: (target: string, body: string) => Promise<Parsed>
  add: (target: string, version?: string) => Promise<Parsed>
  remove: (target: string, version?: string) => Promise<Parsed>
  undo: () => Promise<unknown>
  redo: () => Promise<unknown>
  publish: () => Promise<unknown>
  read: () => Promise<unknown>
}

const version = (): string => memory.versionOf(definitionPath(HERO.uid)) as string

async function storedServices (): Promise<Services> {
  vi.doUnmock('./io')
  vi.resetModules()
  const user = await importModule('#lib/script/components/editor/user.server')
  const editing = await importModule('#lib/script/components/editor/editing.server')
  const io = await importModule('#lib/script/components/editor/io')
  const publication = await importModule('#lib/script/components/publication/index')
  const saving = await importModule('/src/routes/(admin)/components/editor/[componentId]/save.remote')
  const targets = async (): Promise<Parsed> => await importModule('/src/routes/(admin)/components/editor/[componentId]/targets.remote')
  return {
    open: async target => await user.openUserComponentSource(author, HERO.uid, target ?? null),
    save: async (target, body) => await saving.saveComponentRemote({ uid: HERO.uid, target, body, version: version() }),
    add: async (target, given) => await (await targets()).addComponentTarget({ uid: HERO.uid, target, version: given ?? version() }),
    remove: async (target, given) => await (await targets()).removeComponentTarget({ uid: HERO.uid, target, version: given ?? version() }),
    undo: async () => await editing.undoComponentBody(HERO.uid, version()),
    redo: async () => await editing.redoComponentBody(HERO.uid, version()),
    publish: async () => await publication.publishComponent({ componentId: HERO.uid, note: '' }, 'publisher'),
    read: async () => await io.getComponentDefiniton(HERO.uid)
  }
}

const fromBefore = (body: string) => ({ uid: HERO.uid, language: 'test', body, publishedBody: '', publishedSignature: '' })

function historyOfThreeSteps (): Parsed {
  const states = ['first', 'second', 'third', 'fourth'].map(fromBefore)
  return states.slice(1).reduce((adjunct, state, index) => recordChange(state, adjunct, states[index]), { history: [], future: [] } as Parsed)
}

function storeFromBefore (history: Parsed, body = 'fourth'): void {
  memory.set(definitionPath(HERO.uid), stringifyFlatted(fromBefore(body)))
  memory.set(definitionHistoryPath(HERO.uid), stringifyFlatted(history))
}

const depth = async (services: Services): Promise<Parsed> => {
  const { historyLength, futureLength } = await services.open()
  return { historyLength, futureLength }
}

describe('targets in the stored definition', () => {
  let services: Services
  let language: TestLanguage

  beforeAll(async () => { services = await storedServices() })

  beforeEach(() => {
    memory.clear()
    language = createTestLanguage()
    testLanguage.current = language
    request.locals = { auth: author }
    memory.set(headerPath(HERO.uid), JSON.stringify(HERO))
  })

  it('COMPONENTS.CODE-7, COMPONENTS.CODE-4: saving one target leaves the other', async () => {
    storeTargets(HERO.uid, { first: targetOf('one'), second: targetOf('two') })

    expect(await services.save('second', 'changed')).toMatchObject({ status: 'success' })

    expect(storedDefinition(HERO.uid).targets).toEqual({ first: targetOf('one'), second: targetOf('changed') })
  })

  it.each([
    { name: 'the second', query: '?target=second', shown: 'second' },
    { name: 'none', query: '', shown: 'first' },
    { name: 'one the component lacks', query: '?target=__proto__', shown: 'first' }
  ])('COMPONENTS.CODE-2, COMPONENTS.CODE-7: the address names the target shown: $name', async ({ query, shown }) => {
    storeTargets(HERO.uid, { first: targetOf('one'), second: targetOf('two') })
    const { load } = await importModule('/src/routes/(admin)/components/editor/[componentId]/+page.server')

    const opened = await load({ params: { componentId: HERO.uid }, locals: request.locals, url: new URL(`http://localhost/${query}`) })

    expect(opened.target).toBe(shown)
    expect(opened.signature.text).toBe(signatureText(shown))
  })

  it('COMPONENTS.CODE-7, COMPONENTS.HISTORY-1: undo brings a removed target back with its body', async () => {
    storeTargets(HERO.uid, { first: targetOf('one'), second: targetOf('two') })
    expect(await services.remove('second')).toMatchObject({ status: 'success', text: 'Target removed' })

    await services.undo()
    expect(storedDefinition(HERO.uid).targets).toEqual({ first: targetOf('one'), second: targetOf('two') })

    await services.redo()
    expect(storedDefinition(HERO.uid).targets).toEqual({ first: targetOf('one') })
  })

  it.each([
    { name: 'adding', change: 'add' as const, held: { first: targetOf('one') } },
    { name: 'removing', change: 'remove' as const, held: { first: targetOf('one'), second: targetOf('two') } }
  ])('COMPONENTS.CODE-7, COMPONENTS.HISTORY-2: changing targets with an old version writes nothing: $name', async ({ change, held }) => {
    storeTargets(HERO.uid, held)
    const old = version()
    storeTargets(HERO.uid, held)
    const before = memory.snapshot()

    const answer = await services[change]('second', old)

    expect(answer).toMatchObject({ status: 'fail', text: expect.stringMatching(/^conflict\/modified-since: /) })
    expect(memory.snapshot()).toEqual(before)
  })

  it('COMPONENTS.CODE-8: a definition from before is one target with an empty history', async () => {
    storeFromBefore(historyOfThreeSteps())

    const opened = await services.open()

    expect(opened.componentDefinition.targets).toEqual({ first: targetOf('fourth') })
    expect(opened.targets).toEqual(['first'])
    expect({ historyLength: opened.historyLength, futureLength: opened.futureLength }).toEqual({ historyLength: 0, futureLength: 0 })
  })

  it.each([
    { name: 'saved', write: async (services: Services) => { await services.save('first', 'after') }, undone: targetOf('fourth') },
    { name: 'published', write: async (services: Services) => { await services.publish() }, undone: targetOf('fourth', 'fourth', signatureText('first')) }
  ])('COMPONENTS.CODE-8, COMPONENTS.HISTORY-1: steps from before are never applied, whatever wrote the definition last: $name', async ({ write, undone }) => {
    storeFromBefore(historyOfThreeSteps())
    await write(services)

    await services.undo()
    await services.undo()

    const stored = storedDefinition(HERO.uid)
    expect(stored.targets).toEqual({ first: undone })
    expect(stored).not.toHaveProperty('body')
  })

  it('COMPONENTS.CODE-8, COMPONENTS.HISTORY-1: a step undone before targets existed is not redone', async () => {
    const [before, after] = [fromBefore('first'), fromBefore('second')]
    const recorded = recordChange(after, { history: [], future: [] }, before)
    storeFromBefore({ history: [], future: recorded.history }, 'first')

    expect(await depth(services)).toEqual({ historyLength: 0, futureLength: 0 })
    await services.redo()

    expect((await services.open()).componentDefinition.targets).toEqual({ first: targetOf('first') })
    expect(storedDefinition(HERO.uid)).toEqual(before)
  })

  it('COMPONENTS.CODE-4: saving a body does not add a target', async () => {
    storeTargets(HERO.uid, { first: targetOf('one') })
    const before = memory.snapshot()

    expect(await services.save('second', 'two')).toEqual({ status: 'fail', text: 'components/unknown-target: second' })

    expect(memory.snapshot()).toEqual(before)
  })

  it('COMPONENTS.CODE-7: a target the adapter has ceased to declare is shown with its refusal and can be removed', async () => {
    storeTargets(HERO.uid, { gone: targetOf('old'), first: targetOf('one') })

    const opened = await services.open('gone')

    expect(opened).toMatchObject({ target: 'gone', targets: ['first', 'gone'], addable: ['second'] })
    expect(opened.componentDefinition.targets.gone.body).toBe('old')
    expect(opened.signature).toEqual({
      text: '',
      diagnostics: [expect.objectContaining({ severity: 'fatal', rule: 'unknown-target', message: 'components/unknown-target: gone' })]
    })
    expect(language.calls).toEqual([])

    expect(await services.remove('gone')).toMatchObject({ status: 'success' })
    expect(Object.keys(storedDefinition(HERO.uid).targets)).toEqual(['first'])
  })

  it.each([
    { name: 'no targets', definition: {} },
    { name: 'an empty targets', definition: { targets: {} } },
    { name: 'a target without a body', definition: { targets: { first: { publishedBody: '', publishedSignature: '' } } } }
  ])('COMPONENTS.CODE-1: a definition that is neither is refused: $name', async ({ definition }) => {
    memory.set(definitionPath(HERO.uid), stringifyFlatted({ uid: HERO.uid, language: 'test', ...definition }))

    await expect(services.read()).rejects.toThrow(`Invalid component definition: ${HERO.uid}`)
  })
})
