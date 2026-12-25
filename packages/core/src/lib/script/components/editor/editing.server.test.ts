import { describe, it, expect, vi, beforeEach } from 'vitest'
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

const {
  saveComponentBody,
  undoComponentBody,
  redoComponentBody,
  getComponentDefinitionDepth
} = await import('./editing.server')

const UID = 'component-1'

const definitionOf = (): ComponentDefinition => stored.get(`definition:${UID}`) as ComponentDefinition
const bodyOf = (): string => definitionOf().body

beforeEach(() => {
  stored.clear()
  stored.set(`definition:${UID}`, {
    uid: UID,
    language: 'typescript',
    body: 'first',
    publishedBody: '',
    publishedSignature: ''
  })
})

describe('saving', () => {
  it('COMPONENTS.CODE-4: writes the body', async () => {
    await saveComponentBody(UID, 'second', VERSION)

    expect(bodyOf()).toBe('second')
  })

  it('COMPONENTS.HISTORY-1: records a step that can be undone', async () => {
    const depth = await saveComponentBody(UID, 'second', VERSION)

    expect(depth).toMatchObject({ historyLength: 1, futureLength: 0 })
  })

  it('COMPONENTS.HISTORY-1: records nothing when the body has not changed', async () => {
    // Pressing save twice is harmless, and undoing once afterwards has to actually undo something.
    // An empty step would occupy a place in the history and appear to do nothing when replayed.
    await saveComponentBody(UID, 'second', VERSION)
    const depth = await saveComponentBody(UID, 'second', VERSION)

    expect(depth).toMatchObject({ historyLength: 1, futureLength: 0 })
  })

  it('reports the depth without a reload being needed', async () => {
    await saveComponentBody(UID, 'second', VERSION)
    await saveComponentBody(UID, 'third', VERSION)

    expect(await getComponentDefinitionDepth(UID)).toEqual({ historyLength: 2, futureLength: 0 })
  })
})

describe('undoing', () => {
  it('COMPONENTS.HISTORY-1: returns the body to the state before the last save', async () => {
    await saveComponentBody(UID, 'second', VERSION)

    await undoComponentBody(UID, VERSION)

    expect(bodyOf()).toBe('first')
  })

  it('COMPONENTS.HISTORY-1: walks back through several saves in order', async () => {
    await saveComponentBody(UID, 'second', VERSION)
    await saveComponentBody(UID, 'third', VERSION)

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
    await saveComponentBody(UID, 'second', VERSION)
    await undoComponentBody(UID, VERSION)

    expect(await getComponentDefinitionDepth(UID)).toEqual({ historyLength: 0, futureLength: 1 })
  })
})

describe('redoing', () => {
  it('COMPONENTS.HISTORY-1: reapplies what was undone', async () => {
    await saveComponentBody(UID, 'second', VERSION)
    await undoComponentBody(UID, VERSION)

    await redoComponentBody(UID, VERSION)

    expect(bodyOf()).toBe('second')
  })

  it('COMPONENTS.HISTORY-1: does nothing at the end of the history', async () => {
    await saveComponentBody(UID, 'second', VERSION)

    await redoComponentBody(UID, VERSION)

    expect(bodyOf()).toBe('second')
  })

  it('COMPONENTS.HISTORY-1: is discarded by editing from an undone state', async () => {
    // The abandoned branch is unreachable once the author writes over it, and its diffs were
    // computed against a state that no longer exists — replaying them would corrupt the body rather
    // than restore it.
    await saveComponentBody(UID, 'second', VERSION)
    await undoComponentBody(UID, VERSION)

    const depth = await saveComponentBody(UID, 'elsewhere', VERSION)

    expect(depth.futureLength).toBe(0)
    expect(bodyOf()).toBe('elsewhere')
  })
})

describe('what the history does not touch', () => {
  it('leaves a publication where it is', async () => {
    // Publishing records no step, so undo has nothing that would revert it. Were a step ever to
    // cover these members, an author could walk a component back to a body the last publication did
    // not compile, and `no change, no publication` would then refuse a release that had changed.
    await saveComponentBody(UID, 'second', VERSION)

    stored.set(`definition:${UID}`, {
      ...definitionOf(),
      publishedBody: 'second',
      publishedSignature: 'a signature'
    })

    await undoComponentBody(UID, VERSION)

    expect(bodyOf()).toBe('first')
    expect(definitionOf().publishedBody).toBe('second')
    expect(definitionOf().publishedSignature).toBe('a signature')
  })
})
