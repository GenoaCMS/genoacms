/** One of the webhook delivery settings (WEBHOOKS.SETTINGS-1). */
type WebhookSetting = 'attempts' | 'attemptTimeoutSeconds' | 'backoffMilliseconds' | 'budgetSeconds'

type WebhookSettings = Record<WebhookSetting, number>

/** Every setting, in the order faults are reported. */
const WEBHOOK_SETTINGS: readonly WebhookSetting[] = ['attempts', 'attemptTimeoutSeconds', 'backoffMilliseconds', 'budgetSeconds']

// WEBHOOKS.SETTINGS-1
const WEBHOOK_SETTING_BOUNDS: Readonly<Record<WebhookSetting, { min: number, max: number }>> = {
  attempts: { min: 1, max: 5 },
  attemptTimeoutSeconds: { min: 1, max: 30 },
  backoffMilliseconds: { min: 0, max: 10_000 },
  budgetSeconds: { min: 1, max: 120 }
}

// WEBHOOKS.SETTINGS-1
const WEBHOOK_SETTING_DEFAULTS: Readonly<WebhookSettings> = { attempts: 3, attemptTimeoutSeconds: 5, backoffMilliseconds: 1_000, budgetSeconds: 10 }

/** Whether `name` is a webhook delivery setting. */
function isWebhookSetting (name: string): name is WebhookSetting {
  return (WEBHOOK_SETTINGS as readonly string[]).includes(name)
}

/** `must be an integer from <min> to <max>`, or undefined for a value within the bounds. */
function webhookSettingRefusal (setting: WebhookSetting, value: unknown): string | undefined {
  const { min, max } = WEBHOOK_SETTING_BOUNDS[setting]
  const within = typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
  return within ? undefined : `must be an integer from ${min} to ${max}`
}

export { WEBHOOK_SETTINGS, WEBHOOK_SETTING_BOUNDS, WEBHOOK_SETTING_DEFAULTS, isWebhookSetting, webhookSettingRefusal }
export type { WebhookSetting, WebhookSettings }
