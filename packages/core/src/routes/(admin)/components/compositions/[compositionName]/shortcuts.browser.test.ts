import { describe, it, expect, afterEach } from 'vitest'
import type { Parsed } from '#lib/script/testing/requests.js'

const shortcuts = async (): Promise<Parsed> => {
  const path = './shortcuts'
  return await import(/* @vite-ignore */ path)
}

const editorState = async (): Promise<Parsed> => {
  const path = './editorState.svelte'
  return await import(/* @vite-ignore */ path)
}

const press = (init: KeyboardEventInit, target: Element): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  Object.defineProperty(event, 'target', { value: target })
  return event
}

const mountEditable = (markup: string): Element => {
  document.body.innerHTML = markup
  return document.body.firstElementChild as Element
}

afterEach(() => { document.body.innerHTML = '' })

describe('keyboard shortcuts', () => {
  it('COMPONENTS.COMPOSITION-20: Ctrl/Cmd+S matches everywhere while undo/redo ignore editable targets', async () => {
    const { matchEditorShortcut, isEditableTarget } = await shortcuts()
    const targets: Record<string, [Element, boolean]> = {
      body: [document.body, false],
      input: [mountEditable('<input>'), true],
      textarea: [mountEditable('<textarea></textarea>'), true],
      select: [mountEditable('<select></select>'), true],
      contenteditable: [mountEditable('<div contenteditable="true"></div>'), true],
      codemirror: [mountEditable('<div class="cm-content"></div>'), true]
    }
    targets.body = [document.body, false]

    for (const [name, [target, editable]] of Object.entries(targets)) {
      expect(isEditableTarget(target), name).toBe(editable)
      expect(matchEditorShortcut(press({ key: 's', ctrlKey: true }, target)), `${name} ctrl+s`).toBe('save')
      expect(matchEditorShortcut(press({ key: 's', metaKey: true }, target)), `${name} cmd+s`).toBe('save')
      const undo = matchEditorShortcut(press({ key: 'z', ctrlKey: true }, target))
      const redo = matchEditorShortcut(press({ key: 'z', ctrlKey: true, shiftKey: true }, target))
      const redoY = matchEditorShortcut(press({ key: 'y', ctrlKey: true }, target))
      expect([undo, redo, redoY], name).toEqual(editable ? [undefined, undefined, undefined] : ['undo', 'redo', 'redo'])
    }

    expect(isEditableTarget(null)).toBe(false)
    expect(matchEditorShortcut(press({ key: 'z', metaKey: true, shiftKey: true }, document.body))).toBe('redo')
    expect(matchEditorShortcut(press({ key: 's' }, document.body))).toBeUndefined()
    expect(matchEditorShortcut(press({ key: 'q', ctrlKey: true }, document.body))).toBeUndefined()
  })

  it('COMPONENTS.COMPOSITION-20: server redoComposition is blocked while dirty after save -> server undo -> type', async () => {
    const { CompositionEditorState } = await editorState()
    const contents = { rootNodeUid: 'root', nodes: { root: { uid: 'root', entryReference: 'card', data: { heading: { uid: 'heading', name: 'heading', type: 'string', value: '' } } } } }
    const snapshot = {
      version: 'v2',
      composition: { name: 'home', previewURL: '', contents, history: [], future: [], lastModified: new Date(0).toISOString() },
      componentSchemas: [],
      canUndo: false,
      canRedo: true,
      built: false
    }
    const state = new CompositionEditorState(snapshot)
    expect(state.dirty).toBe(false)
    expect(state.canRedo).toBe(true)

    const typed = structuredClone(contents)
    typed.nodes.root.data.heading.value = 'typed'
    state.mutateWorking(typed, 'heading')

    expect(state.dirty).toBe(true)
    expect(state.localFuture).toEqual([])
    expect(state.redoLocal()).toBe(false)
    expect(state.workingContents.nodes.root.data.heading.value).toBe('typed')
  })
})
