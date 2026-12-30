import { describe, it, expect, vi } from 'vitest'
import { parse, stringify } from 'flatted'
import type { ComponentNode, CompositionEntry, IsSerializable } from './types'

/**
 * Stepping a composition's tree backwards and forwards.
 *
 * **Written to reproduce three defects the end-to-end suite could only describe.** Undo left the tree
 * unchanged, redo restored nothing, and a drag rotated the list instead of swapping two nodes. All
 * three were masked for a long time by a stuck overlay, and all three are about the same thing: what
 * a composition's history records and what replaying it does.
 *
 * The generic operations are `undoRedo`'s and are tested there against plain objects. What is tested
 * here is the **composition's use of them** — which is where the difference between a recorded step and a
 * replayable one shows up.
 */

vi.mock('#lib/script/components/componentHeader/io.server.js', () => ({
  getComponentHeader: async () => null
}))

const {
  addChildNodeToNodeInComposition,
  undoCompositionEntryState,
  redoCompositionEntryState,
  updateComponentNode
} = await import('./index')

const child = (uid: string): ComponentNode<IsSerializable> => ({
  uid,
  entryReference: 'component-child',
  data: {}
})

/** A composition whose root has one slot, holding whichever children are named. */
const compositionWith = (...children: string[]): CompositionEntry<IsSerializable> => ({
  name: 'home',
  previewURL: '',
  contents: {
    rootNodeUid: 'root',
    nodes: {
      root: {
        uid: 'root',
        entryReference: 'component-root',
        name: 'Composition',
        data: {
          slot: { uid: 'slot', name: 'body', type: 'components', value: [...children] }
        }
      },
      ...Object.fromEntries(children.map(uid => [uid, child(uid)]))
    }
  },
  history: [],
  future: [],
  lastModified: ''
} as unknown as CompositionEntry<IsSerializable>)

const slotOf = (composition: CompositionEntry<IsSerializable>): string[] =>
  composition.contents.nodes.root.data.slot.value as unknown as string[]

describe('undoing a change to the tree', () => {
  it('COMPONENTS.HISTORY-1: takes a nested component back out', () => {
    // The defect the end-to-end suite reported as "undo leaves the tree unchanged".
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))
    expect(slotOf(composition)).toEqual(['a', 'b'])

    composition = undoCompositionEntryState(composition)

    expect(slotOf(composition)).toEqual(['a'])
  })

  it('removes the node itself, not only its place in the slot', () => {
    // A slot holds references. Reverting the list and leaving the node behind would produce a composition
    // that renders correctly and grows an orphan on every undo.
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))

    composition = undoCompositionEntryState(composition)

    expect('b' in composition.contents.nodes).toBe(false)
  })

  it('COMPONENTS.HISTORY-1: moves the step onto the future so it can be replayed', () => {
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))

    composition = undoCompositionEntryState(composition)

    expect(composition.history).toHaveLength(0)
    expect(composition.future).toHaveLength(1)
  })

  it('COMPONENTS.HISTORY-1: does nothing to a composition with no history', () => {
    const composition = undoCompositionEntryState(compositionWith('a'))

    expect(slotOf(composition)).toEqual(['a'])
    expect(composition.future).toHaveLength(0)
  })
})

describe('redoing what was undone', () => {
  it('COMPONENTS.HISTORY-1: puts the tree back exactly as it was', () => {
    // The property `redoes it` should have asserted and did not: an undo makes the tree differ from
    // where it started, and a redo makes it match again.
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))
    const built = [...slotOf(composition)]

    composition = undoCompositionEntryState(composition)
    composition = redoCompositionEntryState(composition)

    expect(slotOf(composition)).toEqual(built)
    expect('b' in composition.contents.nodes).toBe(true)
  })

  it('restores the history so the step can be undone again', () => {
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))

    composition = redoCompositionEntryState(undoCompositionEntryState(composition))

    expect(composition.history).toHaveLength(1)
    expect(composition.future).toHaveLength(0)
  })

  it('COMPONENTS.HISTORY-1: does nothing when nothing has been undone', () => {
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))
    const built = [...slotOf(composition)]

    composition = redoCompositionEntryState(composition)

    expect(slotOf(composition)).toEqual(built)
  })

  it('COMPONENTS.HISTORY-1: is discarded once the composition is edited from the undone state', () => {
    // The abandoned branch is unreachable, and its differences were computed against a state that no
    // longer exists — replaying them would corrupt the composition rather than restore it.
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))
    composition = undoCompositionEntryState(composition)

    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('c'))

    expect(composition.future).toHaveLength(0)
  })
})

describe('across the two requests undo and redo actually are', () => {
  /*
   * **The step that the in-memory tests skip.** Undo and redo are separate form actions: each reads
   * the composition from storage, changes it, and writes it back. So a history only works if the recorded
   * steps survive being serialized and read again — and the end-to-end suite showed redo restoring
   * nothing while every in-memory assertion passed.
   */
  const stored = (composition: CompositionEntry<IsSerializable>): CompositionEntry<IsSerializable> =>
    parse(stringify(composition)) as CompositionEntry<IsSerializable>

  it('COMPONENTS.HISTORY-1: undoes a step recorded in an earlier request', () => {
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))

    composition = undoCompositionEntryState(stored(composition))

    expect(slotOf(composition)).toEqual(['a'])
  })

  it('COMPONENTS.HISTORY-1: redoes a step undone in an earlier request', () => {
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))
    composition = undoCompositionEntryState(stored(composition))

    composition = redoCompositionEntryState(stored(composition))

    expect(slotOf(composition)).toEqual(['a', 'b'])
    expect('b' in composition.contents.nodes).toBe(true)
  })

  it('keeps the future across a write and a read', () => {
    // If the undone step does not survive storage, redo has nothing to replay and reports success
    // for doing nothing — which is exactly what it looked like from the editor.
    let composition = compositionWith('a')
    composition = addChildNodeToNodeInComposition(composition, composition.contents.nodes.root, 'slot', child('b'))
    composition = undoCompositionEntryState(composition)

    expect(stored(composition).future).toHaveLength(1)
  })
})

describe('reordering the nodes in a slot', () => {
  /*
   * A drag rewrites the slot's list of references and nothing else. It reaches the server as an
   * ordinary node update, which is why it is recorded and replayed like one — and why "the drag does
   * not reorder" is a question about this path rather than about the drag itself.
   */
  const reorder = (
    composition: CompositionEntry<IsSerializable>,
    order: string[]
  ): CompositionEntry<IsSerializable> => {
    const root = JSON.parse(JSON.stringify(composition.contents.nodes.root))
    root.data.slot.value = order
    return updateComponentNode(composition, root)
  }

  it('swaps two nodes', () => {
    let composition = compositionWith('a', 'b', 'c')

    composition = reorder(composition, ['b', 'a', 'c'])

    expect(slotOf(composition)).toEqual(['b', 'a', 'c'])
  })

  it('records the reorder as a step that can be undone', () => {
    let composition = compositionWith('a', 'b', 'c')

    composition = reorder(composition, ['b', 'a', 'c'])
    composition = undoCompositionEntryState(composition)

    expect(slotOf(composition)).toEqual(['a', 'b', 'c'])
  })

  it('replays the reorder on redo', () => {
    let composition = compositionWith('a', 'b', 'c')
    composition = reorder(composition, ['b', 'a', 'c'])

    composition = redoCompositionEntryState(undoCompositionEntryState(composition))

    expect(slotOf(composition)).toEqual(['b', 'a', 'c'])
  })
})
