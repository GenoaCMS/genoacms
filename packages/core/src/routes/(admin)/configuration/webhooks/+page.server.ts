import { error, fail, type Actions } from '@sveltejs/kit'
import { WEBHOOK_SETTINGS } from '@genoacms/config'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { requirePermission } from '#lib/script/authorization/enforce.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { withPermissionActions } from '#lib/script/authorization/http.server.js'
import { isConflict } from '#lib/script/components/conflict.js'
import { WebhookError } from '#lib/script/webhooks/records.server.js'
import {
  deleteUserDelivery,
  readUserWebhookScreen,
  resendUserDelivery,
  saveUserWebhookSettings
} from '#lib/script/webhooks/user.server.js'
import type { PageServerLoad } from './$types'

// WEBHOOKS.SETTINGS-4, WEBHOOKS.SETTINGS-6
export const load: PageServerLoad = async ({ locals }) => {
  const result = await readUserWebhookScreen(requireAuthContext(locals))
  if (!result.ok) error(503, result.reason)
  return result.value
}

// WEBHOOKS.SETTINGS-5
const numberOf = (field: FormDataEntryValue): number | undefined => {
  if (typeof field !== 'string') return Number.NaN
  return field.trim() === '' ? undefined : Number(field)
}

const submittedSettings = (form: FormData): Record<string, number> =>
  Object.fromEntries(WEBHOOK_SETTINGS.flatMap(setting => {
    const field = form.get(setting)
    const value = field === null ? undefined : numberOf(field)
    return value === undefined ? [] : [[setting, value] as const]
  }))

const textOf = (form: FormData, name: string): string => {
  const value = form.get(name)
  return typeof value === 'string' ? value : ''
}

const idRequired = () => fail(400, { reason: 'webhooks/delivery-id-required' })

// WEBHOOKS.SETTINGS-4, WEBHOOKS.SETTINGS-6
const requireDeliveryManager = (locals: App.Locals): AuthContext => {
  const ctx = requireAuthContext(locals)
  requirePermission(ctx, 'config:webhooks:manage')
  return ctx
}

// WEBHOOKS.SETTINGS-6
function refusedDelivery (cause: unknown) {
  if (cause instanceof WebhookError) return fail(409, { reason: cause.message })
  throw cause
}

export const actions = withPermissionActions({
  save: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const form = await request.formData()

    const result = await saveUserWebhookSettings(ctx, submittedSettings(form), textOf(form, 'version'))

    return result.ok ? { success: true } : fail(409, { reason: result.reason })
  },
  resend: async ({ request, locals }) => {
    const ctx = requireDeliveryManager(locals)
    const deliveryId = textOf(await request.formData(), 'deliveryId')
    if (deliveryId === '') return idRequired()

    try {
      return await resendUserDelivery(ctx, deliveryId)
    } catch (cause) {
      if (isConflict(cause)) return fail(409, { reason: cause.message })
      return refusedDelivery(cause)
    }
  },
  delete: async ({ request, locals }) => {
    const ctx = requireDeliveryManager(locals)
    const deliveryId = textOf(await request.formData(), 'deliveryId')
    if (deliveryId === '') return idRequired()

    try {
      await deleteUserDelivery(ctx, deliveryId)
    } catch (cause) {
      return refusedDelivery(cause)
    }
    return { deleted: true }
  }
} satisfies Actions)
