import { getContext, setContext } from 'svelte'
import type { PageEditorState } from './editorState.svelte.js'

const EDITOR_STATE = Symbol('genoacms.pageEditorState')

/** COMPONENTS.COMPOSITION-19 */
function provideEditorState (state: PageEditorState): void {
  setContext(EDITOR_STATE, state)
}

function useEditorState (): PageEditorState {
  const state = getContext<PageEditorState | undefined>(EDITOR_STATE)
  if (state === undefined) throw new Error('editor-state-missing: this editor is outside a page layout')
  return state
}

function findEditorState (): PageEditorState | undefined {
  return getContext<PageEditorState | undefined>(EDITOR_STATE)
}

export { EDITOR_STATE, provideEditorState, useEditorState, findEditorState }
