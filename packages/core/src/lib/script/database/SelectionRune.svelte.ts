import { getContext, setContext } from 'svelte'
import { Selection } from '#lib/script/selection/Selection.svelte.js'

/**
 * The collection browser's selection, over document references.
 *
 * A document reference is an array of path segments, so its JSON is its identity — the key this
 * selection has always used, now supplied by the shared `Selection` rather than restated.
 *
 * One instance per open collection (COLLECTIONS.LIST-3), never shared across collections.
 *
 * Nothing is added beyond the cap: unlike storage there is no second kind of thing to exclude, which
 * is why this is a facade rather than a subclass with behavior of its own.
 */

type DocumentReference = string | number | Array<string | number>

interface SelectionParameters {
  maxItems: number
}

class DocumentSelection {
  #selection = new Selection<DocumentReference>()

  setParameters (parameters: Partial<SelectionParameters>): void {
    if (parameters.maxItems !== undefined) this.#selection.setMaxItems(parameters.maxItems)
  }

  get value (): DocumentReference[] {
    return this.#selection.value
  }

  get isEmpty (): boolean {
    return this.#selection.isEmpty
  }

  /** Whether there is room for another, which is the only limit a document list has. */
  get canSelectMore (): boolean {
    return this.#selection.canSelectMore
  }

  /** Selects, or deselects when already selected. */
  toggle (reference: DocumentReference): void {
    this.#selection.toggle(reference)
  }

  /** Adds every reference given, keeping what is already selected. */
  selectAll (references: DocumentReference[]): void {
    this.#selection.selectAll(references)
  }

  isSelected (reference: DocumentReference): boolean {
    return this.#selection.isSelected(reference)
  }

  clear (): void {
    this.#selection.clear()
  }

  load (references: DocumentReference[] | undefined): void {
    this.#selection.load(references)
  }
}

const SELECTION_CONTEXT = Symbol('document-selection')

/** COLLECTIONS.F-1: each open collection owns its selection, provided to the components beneath it. */
function provideDocumentSelection (selection: DocumentSelection): void {
  setContext(SELECTION_CONTEXT, selection)
}

function documentSelectionOfCollection (): DocumentSelection {
  return getContext<DocumentSelection>(SELECTION_CONTEXT)
}

export type { SelectionParameters, DocumentReference }
export { DocumentSelection, provideDocumentSelection, documentSelectionOfCollection }
