import type { Schema } from '@exodus/schemasafe'
import { form, getRequestEvent } from '$app/server'
import { publishUserComponent } from '#lib/script/components/publication/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { validator } from '@exodus/schemasafe'
import { componentPublicationOrderSchema } from '#lib/script/components/publication/schemas.js'
import { formats } from '#lib/script/database/validators.js'

const validate = validator(componentPublicationOrderSchema as Schema, { formats })

/**
 * Publishing, from the registrar.
 *
 * The registrar rather than the editor, because publishing is an act on the whole component and a
 * prebuilt component has no editor to publish from. What the browser sends is the component and a
 * note; who is publishing comes from the session on the server.
 *
 * A refusal is **returned**, not thrown. Nothing has changed, the code does not compile, or the
 * principal may not release code they cannot read — all of these are things a person did, and the
 * page reports them and stays where it is. A denial is the exception: it is thrown, so the boundary
 * records it once and answers 403 (COMPONENTS.PUBLICATION-6).
 */
export const publishComponentRemote = form('unchecked', async (data: { componentId: string, note: string }) => {
  const isValid = validate(data)
  if (!isValid) return { status: 'fail', text: 'Invalid data' }

  const ctx = requireAuthContext(getRequestEvent().locals) // ACCESS.CHECK-2

  try {
    const { record, warnings } = await publishUserComponent(ctx, data)
    return {
      status: 'success',
      text: 'Component published',
      publicationId: record.publicationId,
      publishedAt: record.publishedAt,
      // Reported alongside the success rather than swallowed by it: a warning names a line a runtime
      // guard is watching, which is the one moment the author is looking at that code.
      warnings: warnings.map(one => ({
        ...(one.platform === undefined ? {} : { platform: one.platform }), // COMPONENTS.PUBLICATION-6
        rule: one.rule,
        message: one.message,
        ...(one.line === undefined ? {} : { line: one.line })
      }))
    }
  } catch (e) {
    if (e instanceof PermissionDeniedError) throw e // COMPONENTS.PUBLICATION-6, ACTIVITY.RECORD-4, ACCESS.GRANT-5
    return { status: 'fail', text: e instanceof Error ? e.message : String(e) }
  }
})
