import { isNotFound, isPreconditionFailed, type UploadOptions } from '@genoacms/contracts/storage'
import type { WebhookSettings } from '@genoacms/config'
import { getInternalObjectStringVersioned, uploadInternalObjectJSON } from '#lib/script/storage/storage.server.js'
import { sign, type DocumentType } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { getCurrentSigningKey } from '#lib/script/signing/keyResolution.server.js'
import { readSignedDocument } from '#lib/script/signing/signedDocument.server.js'
import { ConflictError } from '#lib/script/components/conflict.js'
import { declaredSettings, effectiveSettings, parseStoredSettings } from './settings'

const settingsPath = '.genoacms/configuration/webhooks.json'
const SETTINGS_DOCUMENT: DocumentType = 'genoacms.webhookSettings.v1'

type StoredSettings =
  | { state: 'absent' }
  | { state: 'stored', settings: Partial<WebhookSettings>, version?: string }
  | { state: 'damaged', reason: string, version?: string }
  | { state: 'unreachable', reason: string }

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

const damaged = (reason: string, version?: string): StoredSettings =>
  ({ state: 'damaged', reason, ...(version === undefined ? {} : { version }) })

function parseJSON (text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// WEBHOOKS.SETTINGS-3
async function judge (text: string, version?: string): Promise<StoredSettings> {
  const candidate = parseJSON(text)
  if (candidate === undefined) return damaged('not JSON', version)
  const read = await readSignedDocument(candidate, SETTINGS_DOCUMENT)
  if (!read.ok) return damaged(read.reason, version)
  const parsed = parseStoredSettings(read.payload)
  if (!parsed.ok) return damaged(parsed.reason, version)
  return { state: 'stored', settings: parsed.settings, ...(version === undefined ? {} : { version }) }
}

/** WEBHOOKS.SETTINGS-3 */
async function readStoredSettings (): Promise<StoredSettings> {
  try {
    const { text, version } = await getInternalObjectStringVersioned(settingsPath)
    return await judge(text, version)
  } catch (error) {
    if (isNotFound(error)) return { state: 'absent' }
    return { state: 'unreachable', reason: messageOf(error) }
  }
}

function warnUnread (reason: string): void {
  console.warn(
    `[genoacms:webhooks] the stored webhook settings could not be read (${reason}). ` +
    'Delivery uses genoa.config and the defaults until they are saved on /configuration/webhooks.'
  )
}

/** WEBHOOKS.SETTINGS-2, WEBHOOKS.SETTINGS-3 */
async function deliverySettings (): Promise<WebhookSettings> {
  const stored = await readStoredSettings()
  if (stored.state === 'damaged' || stored.state === 'unreachable') warnUnread(stored.reason)
  return effectiveSettings(declaredSettings(), stored.state === 'stored' ? stored.settings : {})
}

const conditionOn = (version: string | undefined): UploadOptions =>
  version === undefined || version === '' ? { ifAbsent: true } : { ifVersion: version }

/** WEBHOOKS.SETTINGS-5 */
async function writeStoredSettings (settings: Partial<WebhookSettings>, version: string | undefined): Promise<void> {
  const envelope = sign(SETTINGS_DOCUMENT, settings as unknown as JsonValue, await getCurrentSigningKey())
  try {
    await uploadInternalObjectJSON(settingsPath, envelope, conditionOn(version))
  } catch (error) {
    if (isPreconditionFailed(error)) throw new ConflictError('webhook settings', version || 'none')
    throw error
  }
}

export { readStoredSettings, deliverySettings, writeStoredSettings }
export type { StoredSettings }
