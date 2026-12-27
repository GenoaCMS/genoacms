import type { AuthContext } from '#lib/script/authorization/context.js'
import { hasPermission } from '#lib/script/authorization/enforce.js'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { PageEntry } from './entry/types'

/** COMPONENTS.COMPOSITION-19: what every page editor command answers with, and what the layout load opens with. */
interface PageSnapshot {
  version: string
  page: PageEntry
  componentSchemas: ComponentHeader[]
  canUndo: boolean
  canRedo: boolean
  built: boolean
}

interface SnapshotSource {
  version?: string | undefined
  page: PageEntry<boolean>
  headers: Map<string, ComponentHeader> | ComponentHeader[]
}

// COMPONENTS.COMPOSITION-18
const visiblePage = (ctx: AuthContext, page: PageEntry): PageEntry => {
  if (hasPermission(ctx, 'pages:publish')) return page
  const { webhookURLs: _webhookURLs, ...visible } = page
  return visible
}

// COMPONENTS.COMPOSITION-19, COMPONENTS.HISTORY-1
function pageSnapshot (ctx: AuthContext, { version, page, headers }: SnapshotSource, built: boolean): PageSnapshot {
  const entry = page as PageEntry
  return {
    version: version ?? '',
    page: { ...visiblePage(ctx, entry), history: [], future: [] },
    componentSchemas: [...(Array.isArray(headers) ? headers : headers.values())],
    canUndo: entry.history.length > 0,
    canRedo: entry.future.length > 0,
    built
  }
}

export type { PageSnapshot }
export { pageSnapshot, visiblePage }
