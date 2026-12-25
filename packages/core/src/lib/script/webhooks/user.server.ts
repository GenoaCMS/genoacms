import { WEBHOOK_SETTINGS, WEBHOOK_SETTING_BOUNDS, webhookSettingRefusal, type WebhookSetting, type WebhookSettings } from '@genoacms/config'
import { requirePermission } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { recordChange, recordResultChange } from '#lib/script/activity/record.server.js'
import { isConflict } from '#lib/script/components/conflict.js'
import type { DeliveryOutcome } from './delivery.server'
import { deleteDelivery, listDeliveryRecords, resendDelivery, type ListedRecord } from './records.server'
import { declaredSettings, effectiveSettings } from './settings'
import { readStoredSettings, writeStoredSettings, type StoredSettings } from './settings.server'

interface ShownSetting {
  setting: WebhookSetting
  value: number
  min: number
  max: number
  declared: boolean
}

interface WebhookScreen {
  settings: ShownSetting[]
  damaged?: string
  /** The stored document's, damaged or not; `''` when nothing is stored. */
  version: string
  deliveries: ListedRecord[]
}

type WebhookResult<T> =
  | { ok: true, value: T }
  | { ok: false, reason: string }

type SaveResult =
  | { ok: true }
  | { ok: false, reason: string }

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

// WEBHOOKS.SETTINGS-4
function shownSettings (stored: StoredSettings): ShownSetting[] {
  const declared = declaredSettings()
  const values = effectiveSettings(declared, stored.state === 'stored' ? stored.settings : {})
  return WEBHOOK_SETTINGS.map(setting => ({
    setting,
    value: values[setting],
    ...WEBHOOK_SETTING_BOUNDS[setting],
    declared: declared[setting] !== undefined
  }))
}

const versionShown = (stored: StoredSettings): string =>
  stored.state === 'stored' || stored.state === 'damaged' ? stored.version ?? '' : ''

async function readUserWebhookScreen (ctx: AuthContext): Promise<WebhookResult<WebhookScreen>> {
  requirePermission(ctx, 'config:webhooks:manage')
  const stored = await readStoredSettings()
  if (stored.state === 'unreachable') return { ok: false, reason: stored.reason }
  let deliveries: ListedRecord[]
  try {
    deliveries = await listDeliveryRecords()
  } catch (error) {
    return { ok: false, reason: messageOf(error) }
  }
  return {
    ok: true,
    value: {
      settings: shownSettings(stored),
      ...(stored.state === 'damaged' ? { damaged: stored.reason } : {}),
      version: versionShown(stored),
      deliveries
    }
  }
}

// WEBHOOKS.SETTINGS-5
function undeclared (submitted: Record<string, unknown>): Record<string, unknown> {
  const declared = declaredSettings()
  return Object.fromEntries(WEBHOOK_SETTINGS
    .filter(setting => Object.hasOwn(submitted, setting) && declared[setting] === undefined)
    .map(setting => [setting, submitted[setting]]))
}

function firstRefusal (settings: Record<string, unknown>): string | undefined {
  for (const setting of WEBHOOK_SETTINGS.filter(name => Object.hasOwn(settings, name))) {
    const refusal = webhookSettingRefusal(setting, settings[setting])
    if (refusal !== undefined) return `webhooks/invalid-setting: ${setting} ${refusal}`
  }
  return undefined
}

async function writeSettings (settings: Record<string, unknown>, version: string | undefined): Promise<SaveResult> {
  try {
    await writeStoredSettings(settings as Partial<WebhookSettings>, version)
  } catch (error) {
    if (isConflict(error)) return { ok: false, reason: error.message }
    throw error
  }
  return { ok: true }
}

async function saveUserWebhookSettings (
  ctx: AuthContext,
  submitted: Record<string, unknown>,
  version: string | undefined
): Promise<SaveResult> {
  return await recordResultChange(ctx, 'webhooks.settings.update', {}, async (): Promise<SaveResult> => {
    requirePermission(ctx, 'config:webhooks:manage')
    const settings = undeclared(submitted)
    const reason = firstRefusal(settings)
    return reason === undefined ? await writeSettings(settings, version) : { ok: false, reason }
  })
}

async function resendUserDelivery (ctx: AuthContext, deliveryId: string): Promise<DeliveryOutcome> {
  const target = { delivery: deliveryId }
  return await recordChange(ctx, 'webhooks.resend', target, target, async () => {
    requirePermission(ctx, 'config:webhooks:manage')
    return await resendDelivery(deliveryId)
  })
}

async function deleteUserDelivery (ctx: AuthContext, deliveryId: string): Promise<void> {
  const target = { delivery: deliveryId }
  await recordChange(ctx, 'webhooks.delete', target, target, async () => {
    requirePermission(ctx, 'config:webhooks:manage')
    await deleteDelivery(deliveryId)
  })
}

export { readUserWebhookScreen, saveUserWebhookSettings, resendUserDelivery, deleteUserDelivery }
export type { WebhookScreen, WebhookResult, ShownSetting }
