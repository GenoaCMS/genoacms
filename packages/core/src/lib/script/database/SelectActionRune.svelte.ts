import { SelectAction, type SelectionInitData } from '#lib/script/selection/SelectAction.svelte.js'
import type { SelectionParameters, DocumentReference } from './SelectionRune.svelte'

/**
 * The collection browser's half of a selection window.
 *
 * Nothing is forced here: a document list holds one kind of thing, so there is no counterpart to
 * storage's refusal of directories. It is bound to the selection of the collection that opens it (COLLECTIONS.F-1).
 */
class SelectActionRune extends SelectAction<DocumentReference, SelectionParameters> {}

export type { SelectionInitData }
export { SelectActionRune }
export default SelectActionRune
