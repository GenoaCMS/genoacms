import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Parsed } from '#lib/script/testing/requests.js'
import { extractSubtreeSnapshot } from '#lib/script/components/composition/summary.js'
import { SLOT, web, wasm, frame, FIT_COMPONENTS, composableOf, tree, contentsOf, doesNotFit, type Tree } from '#lib/script/testing/fitComponents.js'

const toastError = vi.hoisted(() => vi.fn())

vi.mock('#lib/script/alert.svelte.js', () => ({ toastError, toastSuccess: vi.fn(), toastWarning: vi.fn() }))

const contentsWith = (heading: string): Parsed => ({
  rootNodeUid: 'root',
  nodes: { root: { uid: 'root', entryReference: 'card', data: { heading: { uid: 'heading', name: 'heading', type: 'string', value: heading } } } }
})

const editorOf = async (): Promise<Parsed> => {
  const path = './editorState.svelte'
  const { CompositionEditorState } = await import(/* @vite-ignore */ path)
  return new CompositionEditorState({
    version: 'v1',
    composition: { name: 'home', previewURL: '', contents: contentsWith(''), history: [], future: [], lastModified: new Date(0).toISOString() },
    componentSchemas: [],
    canUndo: false,
    canRedo: false,
    built: false
  })
}

const headingOf = (editor: Parsed): string => editor.workingContents.nodes.root.data.heading.value

const undoneHeadings = (editor: Parsed): string[] => {
  const headings: string[] = []
  while (editor.undoLocal() === true) headings.push(headingOf(editor))
  return headings
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 }) })
afterEach(() => { vi.useRealTimers() })

describe('the undo steps of unsaved edits', () => {
  it('COMPONENTS.COMPOSITION-19: changes of one value less than 1000 ms apart are one undo step', async () => {
    const editor = await editorOf()
    for (const heading of ['a', 'ab', 'abc']) {
      editor.mutateWorking(contentsWith(heading), 'root:heading')
      vi.advanceTimersByTime(999)
    }
    vi.advanceTimersByTime(1)
    editor.mutateWorking(contentsWith('abcd'), 'root:heading')

    expect(undoneHeadings(editor)).toEqual(['abc', ''])
  })

  it('COMPONENTS.COMPOSITION-19: another edit, an undo or a redo between two changes of a value makes them two undo steps', async () => {
    const edited = await editorOf()
    edited.mutateWorking(contentsWith('a'), 'root:heading')
    edited.mutateWorking(contentsWith('b'), 'root:other')
    edited.mutateWorking(contentsWith('c'), 'root:heading')
    expect(undoneHeadings(edited)).toEqual(['b', 'a', ''])

    const stepped = await editorOf()
    stepped.mutateWorking(contentsWith('a'), 'root:heading')
    stepped.undoLocal()
    stepped.redoLocal()
    stepped.mutateWorking(contentsWith('b'), 'root:heading')
    expect(undoneHeadings(stepped)).toEqual(['a', ''])
  })

  it('COMPONENTS.COMPOSITION-19: the last 50 undo steps are kept', async () => {
    const editor = await editorOf()
    for (let count = 1; count <= 60; count += 1) editor.mutateWorking(contentsWith(String(count)))

    const undone = undoneHeadings(editor)
    expect(undone).toHaveLength(50)
    expect(undone.at(-1)).toBe('10')
  })
})

const fitEditorOf = async (root: Tree): Promise<Parsed> => {
  const path = './editorState.svelte'
  const { CompositionEditorState } = await import(/* @vite-ignore */ path)
  return new CompositionEditorState({
    version: 'v1',
    composition: { name: 'home', previewURL: '', contents: contentsOf(root), history: [], future: [], lastModified: new Date(0).toISOString() },
    componentSchemas: FIT_COMPONENTS,
    canUndo: false,
    canRedo: false,
    built: false
  })
}

const besideWasm = (): Tree => tree('root', frame, [tree('w', wasm), tree('x', web)])
const misplaced = (): Tree => tree('root', frame, [tree('w', wasm, [tree('x', web)])])

describe('edits that do not fit', () => {
  beforeEach(() => { toastError.mockReset() })

  it.each([
    { name: 'add', root: besideWasm, edit: (editor: Parsed) => editor.addChild('w', SLOT, web) },
    { name: 'move', root: besideWasm, edit: (editor: Parsed) => editor.moveNode('x', 'w', SLOT) },
    { name: 'duplicate', root: misplaced, edit: (editor: Parsed) => editor.duplicateNode('x') },
    { name: 'paste', root: besideWasm, edit: (editor: Parsed) => editor.pasteSubtree('w', SLOT, extractSubtreeSnapshot(editor.workingContents, 'x')) }
  ])('COMPONENTS.COMPOSITION-5, COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-25: an edit that does not fit changes nothing: $name', async ({ root, edit }) => {
    const editor = await fitEditorOf(root())
    editor.mergeComposable(FIT_COMPONENTS.map(composableOf))
    const before = editor.workingContents

    edit(editor)

    expect(toastError.mock.calls).toEqual([[doesNotFit('web', 'wasm')]])
    expect(editor.workingContents).toBe(before)
    expect(editor.localHistory).toEqual([])
  })

  it('COMPONENTS.COMPOSITION-25: undo and redo are not judged', async () => {
    const editor = await fitEditorOf(misplaced())
    editor.mergeComposable(FIT_COMPONENTS.map(composableOf))
    editor.removeNode('x')

    editor.undoLocal()

    expect(editor.workingContents.nodes.w.data[SLOT].value).toEqual(['x'])
    expect(toastError).not.toHaveBeenCalled()
  })

  it('COMPONENTS.COMPOSITION-25: until the list is there the editor does not judge', async () => {
    const editor = await fitEditorOf(besideWasm())

    const added = editor.addChild('w', SLOT, web)

    expect(editor.workingContents.nodes.w.data[SLOT].value).toEqual([added])
    expect(toastError).not.toHaveBeenCalled()
  })
})
