import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Parsed } from '#lib/script/testing/requests.js'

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
