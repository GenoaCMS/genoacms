import type { LayoutServerLoad } from './$types'
import type { AuthContext } from '#lib/script/authorization/context.js'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { ComponentHeaderReader } from '#lib/script/components/page/entry/index.js'
import { openUserPageEntry } from '#lib/script/components/page/user.server.js'
import { sharedHeaderReader } from '#lib/script/components/page/page.server.js'
import { listUserComposableComponents } from '#lib/script/components/publication/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { recordIfDenied } from '#lib/script/activity/record.server.js'
import { hasPermission } from '#lib/script/authorization/enforce.js'
import { NoSuchComponentError } from '#lib/script/components/editor/errors.js'
import { settle, settledValue, type Settled } from '#lib/script/utils.js'
import { isNotFound } from '@genoacms/contracts/storage'
import { error } from '@sveltejs/kit'
import { pageEditorData } from '#lib/script/components/page/editorData.js'

type OpenedPage = Awaited<ReturnType<typeof openUserPageEntry>>

// PGE-3
const openOrNullWhenAbsent = async (
  ctx: AuthContext,
  pageName: string,
  readHeader: ComponentHeaderReader
): Promise<OpenedPage | null> =>
  await openUserPageEntry(ctx, pageName, readHeader).catch((cause: unknown) => {
    if (isNotFound(cause) || cause instanceof NoSuchComponentError) return null
    throw cause
  })

// PGE-10, ND14
const startComposableListing = (
  ctx: AuthContext,
  readHeader: ComponentHeaderReader
): Settled<Promise<ComponentHeader[]>> => {
  try {
    return { ok: true, value: listUserComposableComponents(ctx, readHeader) }
  } catch (cause) {
    return { ok: false, error: cause }
  }
}

// PGE-18
const visiblePage = (ctx: AuthContext, page: OpenedPage['page']): OpenedPage['page'] => {
  if (hasPermission(ctx, 'pages:publish')) return page
  const { webhookURLs: _webhookURLs, ...visible } = page
  return visible
}

// PGE-13, HIS-1
const editorData = (ctx: AuthContext, { page, version, headers }: OpenedPage, composableComponents: Promise<ComponentHeader[]>) => ({
  page: { ...visiblePage(ctx, page), history: [], future: [] },
  version: version ?? '',
  componentSchemas: headers,
  composableComponents,
  canUndo: !!page.history.length,
  canRedo: !!page.future.length
})

export const load: LayoutServerLoad = async ({ params, locals, depends }) => {
  depends(pageEditorData)
  const ctx = requireAuthContext(locals)
  const { pageName } = params
  const readHeader = sharedHeaderReader()

  const opening = settle(openOrNullWhenAbsent(ctx, pageName, readHeader))
  const listing = startComposableListing(ctx, readHeader)
  const opened = await opening
  // ACT-4, AU16: a denial the listing's one overtakes still ends a request that met it
  if (!listing.ok && !opened.ok) await recordIfDenied(ctx, opened.error)
  const composableComponents = settledValue(listing)
  if (!opened.ok) {
    composableComponents.catch(() => undefined)
    throw opened.error
  }
  if (opened.value === null) {
    composableComponents.catch(() => undefined)
    return error(404, { message: `No page named "${pageName}"` })
  }
  return editorData(ctx, opened.value, composableComponents)
}
