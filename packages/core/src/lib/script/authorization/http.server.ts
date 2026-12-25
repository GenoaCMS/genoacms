import { fail, type ActionFailure } from '@sveltejs/kit'
import { recordDenial } from '#lib/script/activity/record.server.js'
import { PermissionDeniedError } from './enforce'
import { requireAuthContext } from './request.server'
import type { AuthContext } from './context'

/**
 * Form actions answer a denial as HTTP 403 with `{ reason: 'permission-denied' }` (ACCESS.GRANT-5), after
 * recording it once (ACTIVITY.RECORD-4). Every other outcome, including every other error, passes through.
 */

type PermissionRefusal = ActionFailure<{ reason: 'permission-denied' }>

async function refusalFor (ctx: AuthContext, caught: unknown): Promise<PermissionRefusal> {
  if (!(caught instanceof PermissionDeniedError)) throw caught
  await recordDenial(ctx, caught)
  return fail(403, { reason: 'permission-denied' })
}

async function withPermissionAction<T> (ctx: AuthContext, run: () => Promise<T>): Promise<T | PermissionRefusal> {
  try {
    return await run()
  } catch (caught) {
    return await refusalFor(ctx, caught)
  }
}

type FormAction = (event: never) => unknown

/** ACCESS.GRANT-5: every action of a route, each run under `withPermissionAction` for the request's principal. */
function withPermissionActions<A extends Record<string, FormAction>> (actions: A): A {
  const guarded = Object.entries(actions).map(([name, action]) => [name, guardedAction(action)])
  return Object.fromEntries(guarded) as A
}

const guardedAction = (action: FormAction) => async (event: { locals: App.Locals }) =>
  await withPermissionAction(requireAuthContext(event.locals), async () => await (action as (event: unknown) => Promise<unknown>)(event))

export {
  withPermissionAction,
  withPermissionActions
}
