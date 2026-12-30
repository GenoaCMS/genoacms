import type { Schema } from '@exodus/schemasafe'
import { command, getRequestEvent } from '$app/server'
import { validator } from '@exodus/schemasafe'
import { addUserComponentTarget, removeUserComponentTarget } from '#lib/script/components/editor/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { recordIfDenied } from '#lib/script/activity/record.server.js'
import { formats } from '#lib/script/database/validators.js'
import type { AuthContext } from '#lib/script/authorization/context.js'

interface TargetChange { uid: string, target: string, version: string }

const targetChangeSchema: Schema = {
  type: 'object',
  properties: { uid: { type: 'string', format: 'uuid' }, target: { type: 'string', minLength: 1 }, version: { type: 'string' } },
  required: ['uid', 'target', 'version']
}

const validate = validator(targetChangeSchema, { formats })

type Change = (ctx: AuthContext, uid: string, target: string, version: string) => Promise<{ version: string | undefined }>

// COMPONENTS.CODE-4, ACTIVITY.RECORD-4
async function changeTargets (data: TargetChange, change: Change, done: string) {
  if (!validate(data as never)) return { status: 'fail', text: 'Invalid data' }

  const ctx = requireAuthContext(getRequestEvent().locals) // ACCESS.CHECK-2
  try {
    const { version } = await change(ctx, data.uid, data.target, data.version)
    return { status: 'success', text: done, version }
  } catch (e) {
    console.log(e)
    await recordIfDenied(ctx, e)
    return { status: 'fail', text: e instanceof Error ? e.message : String(e) }
  }
}

export const addComponentTarget = command('unchecked', async (data: TargetChange) =>
  await changeTargets(data, addUserComponentTarget, 'Target added'))

export const removeComponentTarget = command('unchecked', async (data: TargetChange) =>
  await changeTargets(data, removeUserComponentTarget, 'Target removed'))
