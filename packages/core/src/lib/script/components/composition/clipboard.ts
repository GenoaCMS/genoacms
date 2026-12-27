import type { SubtreeSnapshot } from './edits'

const CLIPBOARD_KEY = 'genoacms:composition-subtree-clipboard'

let remembered: string | undefined

const storage = (): Storage | undefined => {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** COMPONENTS.COMPOSITION-23: copies a subtree where every tab and composition of this browser can paste it. */
function writeSubtreeClipboard (snapshot: SubtreeSnapshot): void {
  remembered = JSON.stringify(snapshot)
  try {
    storage()?.setItem(CLIPBOARD_KEY, remembered)
  } catch {
    // the in-memory copy still serves this tab
  }
}

function readSubtreeClipboard (): SubtreeSnapshot | undefined {
  let text = remembered
  try {
    text = storage()?.getItem(CLIPBOARD_KEY) ?? remembered
  } catch {
    text = remembered
  }
  if (text === undefined) return undefined
  try {
    return JSON.parse(text) as SubtreeSnapshot
  } catch {
    return undefined
  }
}

function clearSubtreeClipboard (): void {
  remembered = undefined
  try {
    storage()?.removeItem(CLIPBOARD_KEY)
  } catch {
    // nothing stored to clear
  }
}

export { CLIPBOARD_KEY, writeSubtreeClipboard, readSubtreeClipboard, clearSubtreeClipboard }
