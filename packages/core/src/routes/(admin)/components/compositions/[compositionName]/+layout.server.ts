import type { LayoutServerLoad } from './$types'
import type { AuthContext } from '#lib/script/authorization/context.js'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { ComponentHeaderReader } from '#lib/script/components/composition/entry/index.js'
import { listUserCompositions, openUserCompositionEntry } from '#lib/script/components/composition/user.server.js'
import { compositionSnapshot } from '#lib/script/components/composition/snapshot.server.js'
import { sharedHeaderReader } from '#lib/script/components/composition/composition.server.js'
import { listUserComposableComponents } from '#lib/script/components/publication/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { recordIfDenied } from '#lib/script/activity/record.server.js'
import { hasPermission } from '#lib/script/authorization/enforce.js'
import { getCollectionReferences } from '#lib/script/database/database.server.js'
import { NoSuchComponentError } from '#lib/script/components/editor/errors.js'
import { settle, settledValue, type Settled } from '#lib/script/utils.js'
import { isNotFound } from '@genoacms/contracts/storage'
import { error } from '@sveltejs/kit'

type OpenedComposition = Awaited<ReturnType<typeof openUserCompositionEntry>>

// COMPONENTS.COMPOSITION-3
const openOrNullWhenAbsent = async (
  ctx: AuthContext,
  compositionName: string,
  readHeader: ComponentHeaderReader
): Promise<OpenedComposition | null> =>
  await openUserCompositionEntry(ctx, compositionName, readHeader).catch((cause: unknown) => {
    if (isNotFound(cause) || cause instanceof NoSuchComponentError) return null
    throw cause
  })

// COMPONENTS.COMPOSITION-10, COMPONENTS.D-14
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

// COMPONENTS.COMPOSITION-16
const readableCollectionsOf = (ctx: AuthContext): string[] =>
  getCollectionReferences().filter(name => hasPermission(ctx, 'db:collection:read', name))

// COMPONENTS.COMPOSITION-13, COMPONENTS.HISTORY-1
const editorData = (
  ctx: AuthContext,
  opened: OpenedComposition,
  composableComponents: Promise<ComponentHeader[]>,
  compositions: string[]
) => ({
  ...compositionSnapshot(ctx, opened, opened.built),
  composableComponents,
  readableCollections: readableCollectionsOf(ctx),
  compositions
})

export const load: LayoutServerLoad = async ({ params, locals }) => {
  const ctx = requireAuthContext(locals)
  const { compositionName } = params
  const readHeader = sharedHeaderReader()

  const opening = settle(openOrNullWhenAbsent(ctx, compositionName, readHeader))
  const listing = startComposableListing(ctx, readHeader)
  const compositions = settle(listUserCompositions(ctx))
  const opened = await opening
  // ACTIVITY.RECORD-4, ACTIVITY.U-16: a denial the listing's one overtakes still ends a request that met it
  if (!listing.ok && !opened.ok) await recordIfDenied(ctx, opened.error)
  const composableComponents = settledValue(listing)
  if (!opened.ok) {
    composableComponents.catch(() => undefined)
    throw opened.error
  }
  if (opened.value === null) {
    composableComponents.catch(() => undefined)
    return error(404, { message: `No composition named "${compositionName}"` })
  }
  return editorData(ctx, opened.value, composableComponents, settledValue(await compositions))
}
