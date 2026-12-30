import type { AuthContext } from '#lib/script/authorization/context.js'
import { hasPermission } from '#lib/script/authorization/enforce.js'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { CompositionEntry } from './entry/types'

/** COMPONENTS.COMPOSITION-19: what every composition editor command answers with, and what the layout load opens with. */
interface CompositionSnapshot {
  version: string
  composition: CompositionEntry
  componentSchemas: ComponentHeader[]
  canUndo: boolean
  canRedo: boolean
  built: boolean
}

interface SnapshotSource {
  version?: string | undefined
  composition: CompositionEntry<boolean>
  headers: Map<string, ComponentHeader> | ComponentHeader[]
}

// COMPONENTS.COMPOSITION-18
const visibleComposition = (ctx: AuthContext, composition: CompositionEntry): CompositionEntry => {
  if (hasPermission(ctx, 'compositions:publish')) return composition
  const { webhookURLs: _webhookURLs, ...visible } = composition
  return visible
}

// COMPONENTS.COMPOSITION-19, COMPONENTS.HISTORY-1
function compositionSnapshot (ctx: AuthContext, { version, composition, headers }: SnapshotSource, built: boolean): CompositionSnapshot {
  const entry = composition as CompositionEntry
  return {
    version: version ?? '',
    composition: { ...visibleComposition(ctx, entry), history: [], future: [] },
    componentSchemas: [...(Array.isArray(headers) ? headers : headers.values())],
    canUndo: entry.history.length > 0,
    canRedo: entry.future.length > 0,
    built
  }
}

export type { CompositionSnapshot }
export { compositionSnapshot, visibleComposition }
