import { error, fail, type Actions, type RequestEvent } from '@sveltejs/kit'
import {
  openUserComponentSource,
  undoUserComponentBody,
  redoUserComponentBody
} from '#lib/script/components/editor/user.server.js'
import { NoSuchComponentError } from '#lib/script/components/editor/errors.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { withPermissionActions } from '#lib/script/authorization/http.server.js'
import { isString } from '#lib/script/utils.js'
import { isConflict } from '#lib/script/components/conflict.js'

/**
 * Opens a component for editing, or says plainly that there is nothing to open.
 *
 * **A component that does not exist is a 404, not a 500.** It used to be the latter: the service
 * threw a bare `Error` and this passed it through, so a deleted component, a stale bookmark or a
 * mistyped uid all rendered the CMS reporting its own fault. Deleting a dynamic component from the
 * registrar is what makes that ordinary, since it leaves the editor URL behind.
 *
 * The permission failure is deliberately *not* caught here: an unauthorized read is not a missing
 * component, and answering 404 for it would be a different lie.
 */
export const load = async ({ params, locals, url }) => {
  const ctx = requireAuthContext(locals)
  const componentId = params.componentId
  if (typeof componentId !== 'string' || componentId.length === 0) return error(404)

  try {
    return await openUserComponentSource(ctx, componentId, url.searchParams.get('target'))
  } catch (cause) {
    if (cause instanceof NoSuchComponentError) error(404, cause.message)
    throw cause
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
 * works either way. That is the point of the form being a form. It is also the same arrangement the
 * registrar uses one directory over, so the two histories behave identically.
 */
const stepThroughHistory = (
  move: typeof undoUserComponentBody
) => async ({ params, locals, request }: RequestEvent) => {
  const ctx = requireAuthContext(locals)
  const { componentId } = params
  if (!isString(componentId)) return fail(400, { reason: 'no-component-id' })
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
  undo: stepThroughHistory(undoUserComponentBody),
  redo: stepThroughHistory(redoUserComponentBody)
} satisfies Actions)
