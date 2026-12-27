import { getContext, setContext } from 'svelte'
import type { ReferencedDocument } from '#lib/script/components/composition/references.server.js'

type StoredReferences = () => Promise<ReferencedDocument[]>

const STORED_REFERENCES = Symbol('genoacms.storedReferences')

/** COMPONENTS.COMPOSITION-15: how the editor of one node reads the documents its saved references point at. */
function provideStoredReferences (read: StoredReferences): void {
  setContext(STORED_REFERENCES, read)
}

const noStoredReferences: StoredReferences = async () => []

function useStoredReferences (): StoredReferences {
  return getContext<StoredReferences | undefined>(STORED_REFERENCES) ?? noStoredReferences
}

export { STORED_REFERENCES, provideStoredReferences, useStoredReferences }
export type { StoredReferences }
