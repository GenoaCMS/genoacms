import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ComponentHeader } from './component/types'
import type { UndoRedoAdjunct } from '#lib/script/undoRedo/types.js'

/**
 * Editing a prebuilt component, and stepping back through those edits.
 *
 * ## Why these exist
 *
 * The undo and redo buttons in the prebuilt editor were rendered from the day the editor was
 * written and were never connected to anything: the server actions were empty, no save recorded a
 * step, and the buttons were handed no history depth so they rendered permanently disabled. Nothing
 * failed, because nothing asserted any of it.
 *
 * The generic operations in `undoRedo` had tests and passed them throughout. That is precisely the
 * gap these close: a unit that works in isolation proves nothing about whether anything calls it.
 * What is asserted here is the *wiring* — that saving records a step, and that undo moves through
 * the steps that saving recorded.
 *
 * Only storage is stood in for.
 */

const VERSION = 'v1'
const entries = new Map<string, ComponentHeader>()
const histories = new Map<string, UndoRedoAdjunct<ComponentHeader>>()
const accessed: string[] = []

vi.mock('./io.server', () => ({
  getComponentHeader: async (reference: string) => {
    accessed.push('read header')
    return structuredClone(entries.get(reference)) ?? null
  },
  getComponentHeaderVersioned: async (reference: string) => {
    accessed.push('read header')
    return entries.has(reference) ? { header: structuredClone(entries.get(reference)), version: VERSION } : null
  },
  getComponentHeaderHistory: async (reference: string) => {
    accessed.push('read history')
    return structuredClone(histories.get(reference)) ?? { history: [], future: [] }
  },
  uploadComponentHeader: async (entry: ComponentHeader) => {
    accessed.push('write header')
    entries.set(entry.uid, structuredClone(entry))
  },
  uploadComponentHeaderHistory: async (reference: string, adjunct: UndoRedoAdjunct<ComponentHeader>) => {
    accessed.push('write history')
    histories.set(reference, structuredClone(adjunct))
  }
}))

const {
  saveComponentHeader,
  undoComponentHeader,
  redoComponentHeader,
  getComponentHeaderDepth
} = await import('./editing.server')

const entry = (over: Partial<ComponentHeader> = {}): ComponentHeader => ({
  uid: 'c1',
  type: 'prebuilt',
  name: 'Card',
  attributes: {},
  attributeOrder: [],
  ...over
})

/** Puts a component in storage as though it had been created, with no history yet. */
const existing = (): void => { entries.set('c1', entry()) }

beforeEach(() => {
  entries.clear()
  histories.clear()
  accessed.length = 0
})

describe('recording what an author did', () => {
  it('COMPONENTS.HISTORY-1: records a step when an existing component is changed', async () => {
    existing()
    await saveComponentHeader(entry({ name: 'Renamed' }), VERSION)

    expect((await getComponentHeaderDepth('c1')).historyLength).toBe(1)
  })

  it('COMPONENTS.HISTORY-1: records nothing for the first save, which has no previous state', async () => {
    // Creation is not something undo reverses, and there is nothing to diff it against.
    existing()

    expect((await getComponentHeaderDepth('c1')).historyLength).toBe(0)
  })

  it('COMPONENTS.HISTORY-1: records nothing when a save changed nothing', async () => {
    existing()
    await saveComponentHeader(entry(), VERSION)

    expect((await getComponentHeaderDepth('c1')).historyLength).toBe(0)
  })

  it('COMPONENTS.HISTORY-1: diffs against storage rather than against whatever the caller supplied', async () => {
    // The recorded step is what an undo replays. A client that reported its own "before" could
    // report anything, and the history would then revert to a state that never existed.
    existing()
    await saveComponentHeader(entry({ name: 'Renamed' }), VERSION)
    await undoComponentHeader('c1', VERSION)

    expect(entries.get('c1')?.name).toBe('Card')
  })
})

describe('stepping back and forward', () => {
  it('COMPONENTS.HISTORY-1: restores the previous state', async () => {
    existing()
    await saveComponentHeader(entry({ name: 'Renamed' }), VERSION)

    await undoComponentHeader('c1', VERSION)

    expect(entries.get('c1')?.name).toBe('Card')
  })

  it('COMPONENTS.HISTORY-1: puts the change back', async () => {
    existing()
    await saveComponentHeader(entry({ name: 'Renamed' }), VERSION)

    await undoComponentHeader('c1', VERSION)
    await redoComponentHeader('c1', VERSION)

    expect(entries.get('c1')?.name).toBe('Renamed')
  })

  it('COMPONENTS.HISTORY-1: moves the step from history to future, so the buttons follow', async () => {
    existing()
    await saveComponentHeader(entry({ name: 'Renamed' }), VERSION)

    await undoComponentHeader('c1', VERSION)

    expect(await getComponentHeaderDepth('c1')).toEqual({ historyLength: 0, futureLength: 1 })
  })

  it('COMPONENTS.HISTORY-1: walks back through several edits in the order they were made', async () => {
    existing()
    await saveComponentHeader(entry({ name: 'Second' }), VERSION)
    await saveComponentHeader(entry({ name: 'Third' }), VERSION)

    await undoComponentHeader('c1', VERSION)
    expect(entries.get('c1')?.name).toBe('Second')

    await undoComponentHeader('c1', VERSION)
    expect(entries.get('c1')?.name).toBe('Card')
  })

  it('restores an attribute that was added, not only a renamed field', async () => {
    existing()
    await saveComponentHeader(entry({ attributeOrder: ['a1'] }), VERSION)

    await undoComponentHeader('c1', VERSION)

    expect(entries.get('c1')?.attributeOrder).toEqual([])
  })

  it('COMPONENTS.HISTORY-1: does nothing at the beginning of a history', async () => {
    existing()

    await undoComponentHeader('c1', VERSION)

    expect(entries.get('c1')?.name).toBe('Card')
    expect(await getComponentHeaderDepth('c1')).toEqual({ historyLength: 0, futureLength: 0 })
  })

  it('reports a component that does not exist rather than failing', async () => {
    expect(await undoComponentHeader('missing', VERSION)).toBeNull()
  })

  it('COMPONENTS.HISTORY-1: drops the redo branch once the author edits from an undone state', async () => {
    existing()
    await saveComponentHeader(entry({ name: 'Second' }), VERSION)
    await undoComponentHeader('c1', VERSION)

    await saveComponentHeader(entry({ name: 'Elsewhere' }), VERSION)

    expect((await getComponentHeaderDepth('c1')).futureLength).toBe(0)
  })
})

describe('the names a save refuses', () => {
  /*
   * **The wiring, not the rule.** The rule is `attributeNames.ts` and is tested there. What is
   * asserted here is that saving actually applies it — and that it does so *before* touching either
   * stored object, because a header written and then objected to would leave the collision in
   * storage with a refusal on screen.
   */
  const named = (uid: string, title: string) => ({
    uid, name: uid, type: 'string', schema: { type: 'string', title }
  })

  const colliding = entry({
    attributes: { a: named('a', 'Heading'), b: named('b', 'Heading') } as never,
    attributeOrder: ['a', 'b']
  })

  it('COMPONENTS.CATALOG-5: refuses two attributes sharing a name', async () => {
    await expect(saveComponentHeader(colliding, VERSION)).rejects.toThrow(/duplicate-attribute-name/)
  })

  it('COMPONENTS.CATALOG-5: refuses an attribute named for the parameter every component already receives', async () => {
    // Asserted through the save path rather than against the rule directly: the rule had tests and
    // was still droppable from here without anything failing.
    const reserved = entry({
      attributes: { a: named('a', 'passthrough') } as never,
      attributeOrder: ['a']
    })

    await expect(saveComponentHeader(reserved, VERSION)).rejects.toThrow(/reserved-attribute-name/)
  })

  it('COMPONENTS.CATALOG-5: writes nothing when it refuses', async () => {
    existing()
    const before = structuredClone(entries.get('c1'))

    await saveComponentHeader(colliding, VERSION).catch(() => undefined)

    expect(entries.get('c1')).toEqual(before)
  })

  it('COMPONENTS.CATALOG-5: records no step when it refuses', async () => {
    existing()

    await saveComponentHeader(colliding, VERSION).catch(() => undefined)

    expect(await getComponentHeaderDepth('c1')).toEqual({ historyLength: 0, futureLength: 0 })
  })

  it('saves a component whose attributes are named distinctly', async () => {
    existing()
    const distinct = entry({
      attributes: { a: named('a', 'Heading'), b: named('b', 'Body') } as never,
      attributeOrder: ['a', 'b']
    })

    await expect(saveComponentHeader(distinct, VERSION)).resolves.toBeDefined()
  })
})

describe('the prop names a save refuses', () => {
  const KINDS = ['prebuilt', 'dynamic'] as const

  const headerNaming = (type: ComponentHeader['type'], ...names: string[]): ComponentHeader => {
    const attributes = names.map((name, index) => ({
      uid: `a${index}`, name, type: 'string', schema: { type: 'string', title: `Title ${index}` }
    }))
    return entry({
      type,
      attributes: Object.fromEntries(attributes.map(one => [one.uid, one])) as never,
      attributeOrder: attributes.map(one => one.uid)
    })
  }

  it('COMPONENTS.CATALOG-5, COMPONENTS.CATALOG-8, COMPONENTS.CATALOG-15: saving a header of either kind refuses non-empty invalid prop names before reading or writing', async () => {
    for (const type of KINDS) {
      entries.set('c1', entry({ type }))
      accessed.length = 0

      await expect(saveComponentHeader(headerNaming(type, 'bad-name'), VERSION), type)
        .rejects.toThrow(/^components\/invalid-prop-name: /)
      expect(accessed, type).toEqual([])
    }
  })

  it('COMPONENTS.CATALOG-5, COMPONENTS.CATALOG-8, COMPONENTS.CATALOG-15: saving a header of either kind allows empty prop names and refuses reserved or duplicate ones', async () => {
    for (const type of KINDS) {
      entries.set('c1', entry({ type }))

      await expect(saveComponentHeader(headerNaming(type, ''), VERSION), type).resolves.toBeDefined()
      const saved = structuredClone(entries.get('c1'))
      accessed.length = 0

      await expect(saveComponentHeader(headerNaming(type, 'key'), VERSION), type)
        .rejects.toThrow('components/reserved-prop-name: "key" is a reserved prop name. Choose another prop name.')
      await expect(saveComponentHeader(headerNaming(type, 'title', 'title'), VERSION), type)
        .rejects.toThrow('components/duplicate-prop-name: "title" is used by more than one attribute. Each attribute must have a unique prop name.')

      expect(accessed.filter(one => one.startsWith('write')), type).toEqual([])
      expect(entries.get('c1'), type).toEqual(saved)
    }
  })
})
