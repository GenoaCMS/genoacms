import { WEBHOOK_SETTINGS, WEBHOOK_SETTING_DEFAULTS, isWebhookSetting, webhookSettingRefusal, type WebhookSettings } from '@genoacms/config'
import { host } from '#lib/script/host.server.js'

type ParsedSettings =
  | { ok: true, settings: Partial<WebhookSettings> }
  | { ok: false, reason: string }

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function firstRefusal (payload: Record<string, unknown>): string | undefined {
  for (const setting of WEBHOOK_SETTINGS.filter(name => Object.hasOwn(payload, name))) {
    const refusal = webhookSettingRefusal(setting, payload[setting])
    if (refusal !== undefined) return `webhooks/invalid-setting: ${setting} ${refusal}`
  }
  return undefined
}

/** WEBHOOKS.SETTINGS-3 */
function parseStoredSettings (payload: unknown): ParsedSettings {
  if (!isPlainObject(payload)) return { ok: false, reason: 'settings are not an object' }
  const unexpected = Object.keys(payload).filter(key => !isWebhookSetting(key))
  if (unexpected.length > 0) return { ok: false, reason: `settings have unexpected fields: ${unexpected.join(', ')}` }
  const reason = firstRefusal(payload)
  return reason === undefined ? { ok: true, settings: { ...payload } as Partial<WebhookSettings> } : { ok: false, reason }
}

/** WEBHOOKS.SETTINGS-2 */
function effectiveSettings (declared: Partial<WebhookSettings>, stored: Partial<WebhookSettings>): WebhookSettings {
  return { ...WEBHOOK_SETTING_DEFAULTS, ...stored, ...declared }
}

/** WEBHOOKS.SETTINGS-2: the members of the host's `webhooks` stanza. */
function declaredSettings (): Partial<WebhookSettings> {
  return { ...host.webhooks }
}

export { parseStoredSettings, effectiveSettings, declaredSettings }
