import type { PageServerLoad } from './$types'
import {
  createUserComposition, listUserCompositions, deleteUserCompositions
} from '#lib/script/components/composition/user.server.js'
import { listUserComposableComponents } from '#lib/script/components/publication/user.server.js'
import { PermissionDeniedError, hasPermission } from '#lib/script/authorization/enforce.js'
import { withPermissionActions } from '#lib/script/authorization/http.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { fail, redirect, type Actions } from '@sveltejs/kit'
import { CompositionEditError } from '#lib/script/components/composition/edits.js'
import { isString } from '#lib/script/utils.js'
import { parseBulkDeletion } from '#lib/script/selection/request.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import type { ComposableComponent } from '#lib/script/components/publication/types.js'

// COMPONENTS.COMPOSITION-10
const composableComponentsIfPermitted = (ctx: AuthContext): Promise<ComposableComponent[]> | null =>
  hasPermission(ctx, 'components:read') ? listUserComposableComponents(ctx) : null

export const load: PageServerLoad = async ({ locals }) => {
  const ctx = requireAuthContext(locals)
  const composableComponents = composableComponentsIfPermitted(ctx)
  // Awaited rather than streamed: the list drives a selection in the top panel, which cannot be
  // built from a promise that has not resolved, and the list is a directory listing rather than
  // anything worth streaming.
  const compositions = await listUserCompositions(ctx).catch((cause: unknown) => {
    composableComponents?.catch(() => undefined)
    throw cause
  })

  return {
    compositions,
    composableComponents
  }
}

// COMPONENTS.COMPOSITION-2
const creationFailure = ({ code, message }: CompositionEditError) =>
  fail(code === 'compositions/exists' ? 409 : 400, code === 'components/publish-again' ? { reason: code, message } : { reason: code })

export const actions = withPermissionActions({
  createComposition: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const data = await request.formData()
    const name = data.get('name')
    const componentUID = data.get('componentUID')
    if (!isString(name) || !isString(componentUID)) return fail(400, { reason: 'no-composition-name' })
    try {
      await createUserComposition(ctx, name, componentUID)
    } catch (error) {
      if (error instanceof CompositionEditError) return creationFailure(error)
      throw error
    }
    return redirect(307, `compositions/${name}`)
  },

  /**
   * Removes every selected composition.
   *
   * Sequential and stopping at the first failure, for the same reason as the component list: a
   * partial result the person can see beats one error standing for an unknown number of deletions.
   */
  deleteSelected: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const parsed = parseBulkDeletion(await request.formData())
    if (!parsed.ok) return fail(400, { reason: parsed.reason })

    const { done, failed } = await deleteUserCompositions(ctx, parsed.ids)
    if (failed.length > 0) {
      if (failed[0].error instanceof PermissionDeniedError) throw failed[0].error // ACCESS.GRANT-5
      return fail(409, {
        reason: `selection/partial: removed ${done.length} of ${parsed.ids.length}; ${(failed[0].error as Error).message}`
      })
    }

    return { success: true }
  }
} satisfies Actions)
