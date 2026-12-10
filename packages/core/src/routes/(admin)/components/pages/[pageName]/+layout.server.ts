import type { LayoutServerLoad } from './$types'
import type { AuthContext } from '#lib/script/authorization/context.js'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { ComponentHeaderReader } from '#lib/script/components/page/entry/index.js'
import { openUserPageEntry } from '#lib/script/components/page/user.server.js'
import { sharedHeaderReader } from '#lib/script/components/page/page.server.js'
import { listUserComposableComponents } from '#lib/script/components/publication/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { recordIfDenied } from '#lib/script/activity/record.server.js'
import { settledValue, type Settled } from '#lib/script/utils.js'
import { error } from '@sveltejs/kit'
import { pageEditorData } from '#lib/script/components/page/editorData.js'

type OpenedPage = Awaited<ReturnType<typeof openUserPageEntry>>

const openOrRecordDenial = async (
  ctx: AuthContext,
  pageName: string,
  readHeader: ComponentHeaderReader
): Promise<OpenedPage | null> =>
  await openUserPageEntry(ctx, pageName, readHeader).catch(async (cause: unknown) => {
    console.log(cause)
    await recordIfDenied(ctx, cause) // ACT-4
    return null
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

// PGE-13, HIS-1
const editorData = ({ page, version, headers }: OpenedPage, composableComponents: Promise<ComponentHeader[]>) => ({
  page: { ...page, history: [], future: [] },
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

  const opening = openOrRecordDenial(ctx, pageName, readHeader)
  const listing = startComposableListing(ctx, readHeader)
  const opened = await opening // ACT-4
  const composableComponents = settledValue(listing)
  if (opened === null) {
    composableComponents.catch(() => undefined)
    return error(404, { message: `No page named "${pageName}"` })
  }
  return editorData(opened, composableComponents)
}
