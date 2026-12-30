import { isNotFound } from '@genoacms/contracts/storage'
import {
  defaultBucketId,
  deleteInternalObject,
  fullyQualifiedNameToFilename,
  getInternalObjectStringVersioned,
  listWholeDirectory,
  uploadInternalObjectJSON
} from '#lib/script/storage/storage.server.js'
import { requireCurrent, writeConditionally } from '#lib/script/components/conflict.js'
import { sendCompositionEvent, type DeliveryOutcome } from './delivery.server'
import type { CompositionEventBody } from './event'

const deliveryRecordsPath = '.genoacms/webhooks/deliveries/'
const deliveryRecordPath = (deliveryId: string): string => `${deliveryRecordsPath}${deliveryId}.json`

// WEBHOOKS.EVENT-1
const DELIVERY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const TREE_DIGEST = /^[0-9a-f]{64}$/

/** WEBHOOKS.EVENT-1's form of a deliveryId: a lowercase version 4 UUID. */
const isDeliveryId = (value: string): boolean => DELIVERY_ID.test(value)

class WebhookError extends Error {
  constructor (readonly code: string, message: string) {
    super(message)
    this.name = 'WebhookError'
  }
}

const noSuchDelivery = (deliveryId: string): WebhookError =>
  new WebhookError('webhooks/no-such-delivery', `webhooks/no-such-delivery: ${deliveryId}`)

const unreadableDelivery = (deliveryId: string): WebhookError =>
  new WebhookError('webhooks/unreadable-delivery', `webhooks/unreadable-delivery: ${deliveryId}`)

interface DeliveryRecord {
  deliveryId: string
  event: CompositionEventBody
  createdAt: string
  outstanding: Array<{ url: string, reason: string, at: string }>
}

/** `deliveryId` is present when the file's name is `<deliveryId>.json` (WEBHOOKS.SETTINGS-6). */
type ListedRecord =
  | { ok: true, record: DeliveryRecord }
  | { ok: false, name: string, deliveryId?: string }

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

const hasExactly = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))

const isInstant = (value: unknown): boolean =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value

const isRecordedEvent = (value: unknown): boolean =>
  hasExactly(value, ['event', 'composition', 'treeDigest']) && value.event === 'composition.built' &&
  typeof value.composition === 'string' && value.composition !== '' &&
  typeof value.treeDigest === 'string' && TREE_DIGEST.test(value.treeDigest)

const isOutstanding = (value: unknown): boolean =>
  hasExactly(value, ['url', 'reason', 'at']) && typeof value.url === 'string' &&
  typeof value.reason === 'string' && isInstant(value.at)

// WEBHOOKS.DELIVERY-2
const hasDistinctURLs = (outstanding: DeliveryRecord['outstanding']): boolean =>
  new Set(outstanding.map(entry => entry.url)).size === outstanding.length

const isOutstandingList = (value: unknown): boolean =>
  Array.isArray(value) && value.length > 0 && value.every(isOutstanding) && hasDistinctURLs(value)

const isRecordOf = (value: unknown, deliveryId: string): value is DeliveryRecord =>
  hasExactly(value, ['deliveryId', 'event', 'createdAt', 'outstanding']) &&
  value.deliveryId === deliveryId && isDeliveryId(deliveryId) &&
  isRecordedEvent(value.event) && isInstant(value.createdAt) &&
  isOutstandingList(value.outstanding)

/** WEBHOOKS.DELIVERY-2's match, for the file named `<deliveryId>.json`; undefined when `value` does not match. */
function parseDeliveryRecord (value: unknown, deliveryId: string): DeliveryRecord | undefined {
  return isRecordOf(value, deliveryId) ? value : undefined
}

function parseRecordText (text: string, deliveryId: string): DeliveryRecord | undefined {
  try {
    return parseDeliveryRecord(JSON.parse(text), deliveryId)
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}

/** WEBHOOKS.DELIVERY-2: writes the record, only if none of its name exists, every URL `pending`. */
async function writePendingRecord (deliveryId: string, event: CompositionEventBody, urls: string[], now: Date = new Date()): Promise<DeliveryRecord> {
  const createdAt = now.toISOString()
  const outstanding = [...new Set(urls)].map(url => ({ url, reason: 'pending', at: createdAt }))
  const record: DeliveryRecord = { deliveryId, event, createdAt, outstanding }
  await uploadInternalObjectJSON(deliveryRecordPath(deliveryId), record, { ifAbsent: true })
  return record
}

const withFailures = (record: DeliveryRecord, failed: DeliveryOutcome['failed'], now: Date): DeliveryRecord => ({
  ...record,
  outstanding: failed.map(({ url, reason }) => ({ url, reason, at: now.toISOString() }))
})

/** WEBHOOKS.DELIVERY-2: deletes the record when nothing failed, else rewrites it with the failures; a failure is logged. */
async function settleRecord (record: DeliveryRecord, outcome: DeliveryOutcome, now: Date = new Date()): Promise<void> {
  const path = deliveryRecordPath(record.deliveryId)
  try {
    if (outcome.failed.length === 0) await deleteInternalObject(path)
    else await uploadInternalObjectJSON(path, withFailures(record, outcome.failed, now))
  } catch (error) {
    console.warn(`[genoacms:webhooks] delivery ${record.deliveryId} ended but its record was not updated: ${messageOf(error)}`)
  }
}

const nameWithoutSuffix = (name: string): string => name.replace(/\.json$/, '')

function unreadableFile (name: string): ListedRecord {
  const deliveryId = nameWithoutSuffix(name)
  return name.endsWith('.json') && isDeliveryId(deliveryId) ? { ok: false, name, deliveryId } : { ok: false, name }
}

// WEBHOOKS.SETTINGS-6
async function readListed (name: string): Promise<ListedRecord | undefined> {
  let text: string
  try {
    text = (await getInternalObjectStringVersioned(`${deliveryRecordsPath}${name}`)).text
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw error
  }
  const record = name.endsWith('.json') ? parseRecordText(text, nameWithoutSuffix(name)) : undefined
  return record === undefined ? unreadableFile(name) : { ok: true, record }
}

type Readable = Extract<ListedRecord, { ok: true }>
type Unreadable = Extract<ListedRecord, { ok: false }>

const newestFirst = (a: Readable, b: Readable): number => b.record.createdAt.localeCompare(a.record.createdAt)
const byName = (a: Unreadable, b: Unreadable): number => a.name < b.name ? -1 : a.name > b.name ? 1 : 0

/** WEBHOOKS.SETTINGS-6: newest createdAt first, then every file that does not match, by name. */
async function listDeliveryRecords (): Promise<ListedRecord[]> {
  const { files } = await listWholeDirectory({ bucket: defaultBucketId, name: deliveryRecordsPath })
  const listed = await Promise.all(files.map(async file => await readListed(fullyQualifiedNameToFilename(file.name))))
  const found = listed.filter(item => item !== undefined)
  return [
    ...found.filter((item): item is Readable => item.ok).sort(newestFirst),
    ...found.filter((item): item is Unreadable => !item.ok).sort(byName)
  ]
}

interface ReadRecord {
  record: DeliveryRecord
  version?: string
}

async function readForResend (deliveryId: string): Promise<ReadRecord> {
  let read: { text: string, version?: string }
  try {
    read = await getInternalObjectStringVersioned(deliveryRecordPath(deliveryId))
  } catch (error) {
    if (isNotFound(error)) throw noSuchDelivery(deliveryId)
    throw error
  }
  const record = parseRecordText(read.text, deliveryId)
  if (record === undefined) throw unreadableDelivery(deliveryId)
  return { record, version: read.version }
}

async function versionOfRecord (deliveryId: string): Promise<string | undefined> {
  try {
    return (await getInternalObjectStringVersioned(deliveryRecordPath(deliveryId))).version
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw error
  }
}

async function deleteRecordFile (deliveryId: string): Promise<void> {
  try {
    await deleteInternalObject(deliveryRecordPath(deliveryId))
  } catch (error) {
    if (!isNotFound(error)) throw error
  }
}

// WEBHOOKS.DELIVERY-3, WEBHOOKS.F-1
async function deleteUnchangedRecord (deliveryId: string, version: string | undefined): Promise<void> {
  requireCurrent(`delivery ${deliveryId}`, version, await versionOfRecord(deliveryId))
  await deleteRecordFile(deliveryId)
}

async function keepFailures ({ record, version }: ReadRecord, failed: DeliveryOutcome['failed']): Promise<void> {
  const path = deliveryRecordPath(record.deliveryId)
  const kept = withFailures(record, failed, new Date())
  await writeConditionally(async options => { await uploadInternalObjectJSON(path, kept, options) }, `delivery ${record.deliveryId}`, version)
}

/** WEBHOOKS.DELIVERY-3 */
async function resendDelivery (deliveryId: string): Promise<DeliveryOutcome> {
  if (!isDeliveryId(deliveryId)) throw noSuchDelivery(deliveryId)
  const read = await readForResend(deliveryId)
  const urls = read.record.outstanding.map(entry => entry.url)
  const outcome = await sendCompositionEvent(read.record.event, deliveryId, urls)
  if (outcome.failed.length === 0) await deleteUnchangedRecord(deliveryId, read.version)
  else await keepFailures(read, outcome.failed)
  return outcome
}

/** WEBHOOKS.DELIVERY-4 */
async function deleteDelivery (deliveryId: string): Promise<void> {
  if (!isDeliveryId(deliveryId)) throw noSuchDelivery(deliveryId)
  await deleteRecordFile(deliveryId)
}

export {
  deliveryRecordsPath,
  deliveryRecordPath,
  isDeliveryId,
  WebhookError,
  parseDeliveryRecord,
  writePendingRecord,
  settleRecord,
  listDeliveryRecords,
  resendDelivery,
  deleteDelivery
}
export type { DeliveryRecord, ListedRecord }
