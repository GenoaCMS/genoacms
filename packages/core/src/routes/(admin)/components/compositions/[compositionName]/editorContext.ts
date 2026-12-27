import { getContext, setContext } from 'svelte'
import type { CompositionEditorState } from './editorState.svelte.js'

const EDITOR_STATE = Symbol('genoacms.compositionEditorState')

/** COMPONENTS.COMPOSITION-19 */
function provideEditorState (state: CompositionEditorState): void {
  setContext(EDITOR_STATE, state)
}

function useEditorState (): CompositionEditorState {
  const state = getContext<CompositionEditorState | undefined>(EDITOR_STATE)
  if (state === undefined) throw new Error('editor-state-missing: this editor is outside a composition layout')
  return state
}

function findEditorState (): CompositionEditorState | undefined {
  return getContext<CompositionEditorState | undefined>(EDITOR_STATE)
}

export { EDITOR_STATE, provideEditorState, useEditorState, findEditorState }
