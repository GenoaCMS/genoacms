import type { ConfigIssue } from '../errors.js'
import { isPlainObject } from '../references.js'
import { isWebhookSetting, webhookSettingRefusal } from '../webhooks.js'

interface WebhookRuleContext {
  readonly config: Record<string, unknown>
}

const INVALID = 'config/invalid-webhooks'

const issue = (path: string, message: string): ConfigIssue => ({ code: INVALID, path, message })

function memberIssues ([key, value]: [string, unknown]): ConfigIssue[] {
  const path = `webhooks.${key}`
  if (!isWebhookSetting(key)) return [issue(path, 'is not a webhook setting')]
  const refusal = webhookSettingRefusal(key, value)
  return refusal === undefined ? [] : [issue(path, refusal)]
}

/** The rules of `configuration.md` CONFIG.LOADER-23. */
function webhookIssues (ctx: WebhookRuleContext): ConfigIssue[] {
  if (!Object.hasOwn(ctx.config, 'webhooks')) return []
  const stanza = ctx.config.webhooks
  if (!isPlainObject(stanza)) return [issue('webhooks', 'must be an object')]
  return Object.entries(stanza).flatMap(memberIssues)
}

export { webhookIssues }
