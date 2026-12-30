type EditorShortcut = 'save' | 'undo' | 'redo'

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-content'

/** COMPONENTS.COMPOSITION-20 */
function isEditableTarget (target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(EDITABLE_SELECTOR) !== null
}

const hasCommandKey = (event: KeyboardEvent): boolean => event.ctrlKey || event.metaKey

function historyShortcut (event: KeyboardEvent): 'undo' | 'redo' | undefined {
  const key = event.key.toLowerCase()
  if (key === 'y' && !event.shiftKey) return 'redo'
  if (key !== 'z') return undefined
  return event.shiftKey ? 'redo' : 'undo'
}

/** COMPONENTS.COMPOSITION-20: save works while typing; undo and redo stay with the focused field. */
function matchEditorShortcut (event: KeyboardEvent): EditorShortcut | undefined {
  if (!hasCommandKey(event) || event.altKey) return undefined
  if (event.key.toLowerCase() === 's' && !event.shiftKey) return 'save'
  return isEditableTarget(event.target) ? undefined : historyShortcut(event)
}

export { isEditableTarget, matchEditorShortcut }
export type { EditorShortcut }
