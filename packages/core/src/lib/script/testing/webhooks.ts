import type { LogRecord } from '@genoacms/contracts/logging'
import { sign, toBase64, verify, type DocumentType } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { memory } from './memoryStorage'
import { memorySecrets } from './memorySecrets'
import { ROOT_SEED_SECRET, testRootSeed } from './keyManifests'
import { signingKey, testKeyResolution } from './signingKeys'
import { storeTestPolicy } from './securityPolicies'
import { setLoggingAdapter } from './host'
import type { Parsed } from './requests'

const DELIVERIES_PATH = '.genoacms/webhooks/deliveries/'
const SETTINGS_PATH = '.genoacms/configuration/webhooks.json'
const SETTINGS_TYPE: string = 'genoacms.webhookSettings.v1'
const CREATED_AT = '2026-01-01T10:00:00.000Z'
const TREE_DIGEST = 'ab'.repeat(32)

/** Version 4 UUIDs, as WEBHOOKS.EVENT-1 gives a delivery. */
const DELIVERY = '3f2b8c1a-5d6e-4f70-8a9b-0c1d2e3f4a5b'
const OTHER_DELIVERY = '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d'

const DELIVERY_ID_FORM = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const recordPath = (deliveryId: string): string => `${DELIVERIES_PATH}${deliveryId}.json`

const recordNames = (): string[] => memory.names().filter(name => name.startsWith(DELIVERIES_PATH))

/** A record matching WEBHOOKS.DELIVERY-2, every URL failed once with `status 503`. */
function deliveryRecord (urls: string[], deliveryId = DELIVERY, createdAt = CREATED_AT): Parsed {
  return {
    deliveryId,
    event: { event: 'composition.built', composition: 'home', treeDigest: TREE_DIGEST },
    createdAt,
    outstanding: urls.map(url => ({ url, reason: 'status 503', at: createdAt }))
  }
}

const storeRecord = (record: Parsed): void => { memory.set(recordPath(record.deliveryId), JSON.stringify(record)) }

/** A root-signed security policy listing `origins` in `webhookOrigins`, with the root seed it verifies against. */
function storeWebhookPolicy (origins: string[]): void {
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  storeTestPolicy({ webhookOrigins: origins })
}

/** Stores settings as WEBHOOKS.SETTINGS-3 does, signed by the test key. */
function storeSettings (payload: Record<string, unknown>, type = SETTINGS_TYPE): void {
  memory.set(SETTINGS_PATH, JSON.stringify(sign(type as DocumentType, payload as unknown as JsonValue, signingKey)))
}

/** The payload of a stored envelope that must verify with the test key as `type`. */
async function verifiedPayload (envelope: Parsed, type: string): Promise<Parsed> {
  const resolved = await testKeyResolution.resolveVerificationKey(envelope.keyId)
  if (!resolved.ok) throw new Error(resolved.reason)
  const result = verify<Parsed>(envelope, type as DocumentType, resolved.key)
  if (!result.valid) throw new Error(result.reason)
  return result.payload
}

/** Records every activity entry written from now on, and reads them back verified. */
function recordingEntries (): () => Promise<Parsed[]> {
  const records: LogRecord[] = []
  setLoggingAdapter({ write: async record => { records.push(record) } })
  return async () => await Promise.all(records.map(async record => await verifiedPayload(record.payload, 'genoacms.activityEntry.v1')))
}

export {
  DELIVERIES_PATH,
  SETTINGS_PATH,
  SETTINGS_TYPE,
  CREATED_AT,
  TREE_DIGEST,
  DELIVERY,
  OTHER_DELIVERY,
  DELIVERY_ID_FORM,
  recordPath,
  recordNames,
  deliveryRecord,
  storeRecord,
  storeWebhookPolicy,
  storeSettings,
  verifiedPayload,
  recordingEntries
}
