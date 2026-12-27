import type { PageServerLoad } from './$types'
import {
  getUserComponentHeaderVersioned,
  getUserComponentHeaderDepth,
  undoUserComponentHeader,
  redoUserComponentHeader
} from '#lib/script/components/componentHeader/user.server.js'
import { deleteUserComponentByReference } from '#lib/script/components/registration.server.js'
import { isComponentInUse } from '#lib/script/components/composition/tree/dependents.server.js'
import { getUserPublishedComponent } from '#lib/script/components/publication/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { withPermissionActions } from '#lib/script/authorization/http.server.js'
import { fail, type Actions, type RequestEvent, redirect, error } from '@sveltejs/kit'
import { isString, settle, settledValue } from '#lib/script/utils.js'
import { isConflict } from '#lib/script/components/conflict.js'
import { getCollectionReferences } from '#lib/script/database/database.server.js'

export const load: PageServerLoad = async ({ params, locals }) => {
  const { componentId } = params
  const ctx = requireAuthContext(locals)

  // How deep the history runs is what enables or disables the buttons. Without it they render
  // permanently disabled, which is how undo appeared to exist without working.
  //
  // The publication record is what the status badge reads, and it is `null` for a component nobody
  // has released. Read for both kinds: a prebuilt component publishes a signed header, so "never
  // published" is as meaningful for it as for one with code.
  const [read, depth, published] = await Promise.all([
    getUserComponentHeaderVersioned(ctx, componentId),
    settle(getUserComponentHeaderDepth(ctx, componentId)),
    settle(getUserPublishedComponent(ctx, componentId))
  ])
  if (!read) error(404, 'No such component') // COMPONENTS.CATALOG-7, COMPONENTS.D-14

  return {
    id: componentId,
    componentHeader: read.header,
    collections: getCollectionReferences(), // COMPONENTS.CATALOG-14
    version: read.version ?? '',
    publishedAt: settledValue(published)?.publishedAt,
    ...settledValue(depth)
  }
}

/**
 * Moving through the history.
 *
 * Returns plainly rather than redirecting. The buttons are progressively enhanced, so `use:enhance`
 * applies the result and calls `invalidateAll()` — `load` re-runs and the editor is rebuilt from
 * storage, which is the state the move just produced, without leaving the page. Redirecting would
 * navigate for no reason: the destination is the page the author is already on.
 *
 * Without JavaScript the same POST still runs and the browser renders the response, so the feature
 * works either way. That is the point of the form being a form.
 */
const stepThroughHistory = (
  move: typeof undoUserComponentHeader
) => async ({ params, locals, request }: RequestEvent) => {
  const ctx = requireAuthContext(locals)
  const { componentId } = params
  if (!isString(componentId)) return fail(400, { reason: 'no-component-entry-name' })
  const version = (await request.formData()).get('version')
  if (!isString(version)) return fail(400, { reason: 'no-version' })
  try {
    await move(ctx, componentId, version)
  } catch (cause) {
    if (isConflict(cause)) return fail(409, { reason: cause.message })
    throw cause
  }
  return { success: true }
}

export const actions = withPermissionActions({
  undo: stepThroughHistory(undoUserComponentHeader),
  redo: stepThroughHistory(redoUserComponentHeader),
  delete: async ({ params, locals }) => {
    const ctx = requireAuthContext(locals)
    const { componentId } = params
    if (!isString(componentId)) return fail(400, { reason: 'no-component-entry-name' })
    // Routed by the component's stored kind: deleting a dynamic component means its source and
    // every publication it made, not only the description shown on this page.
    try {
      await deleteUserComponentByReference(ctx, componentId)
    } catch (error) {
      // A component a published composition is built on is refused. Reported rather than thrown: the
      // author is meant to go and change those compositions, and a 500 page tells them nothing about which.
      if (isComponentInUse(error)) return fail(409, { reason: (error as Error).message })
      throw error
    }
    return redirect(307, '.')
  }
} satisfies Actions)
