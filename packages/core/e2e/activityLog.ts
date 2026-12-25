import { Logging } from '@google-cloud/logging'
import { inject } from 'vitest'
import { verify, peekUnverifiedHeader } from '../src/lib/script/signing/envelope'
import { parseKeyManifest, findKey, isRevoked, type KeyManifest } from '../src/lib/script/signing/registry'
import { parseKeyFile } from '../src/lib/script/signing/keyFile'
import { readStoredJSON, readKeyFile, readRootVerificationKey } from './signing'

export interface ActivityPayload {
  at: number
  actor: { kind: string, subject?: string, email?: string, address: string }
  action: string
  target: Record<string, unknown>
  outcome: string
  error?: string
}

export interface ActivityEntry extends ActivityPayload {
  labels: Record<string, string>
  severity: string
}

interface StoredEntry {
  data: unknown
  labels: Record<string, string>
  severity: string
}

const projectId = process.env.GENOACMS_TEST_GCP_PROJECT ?? 'genoacms'
const READ_BACK_TIMEOUT_MS = 90_000
const POLL_INTERVAL_MS = 3_000

const pause = async (ms: number): Promise<void> => { await new Promise(resolve => setTimeout(resolve, ms)) }

function filterOf (action: string, since: number): string {
  const logName = `projects/${projectId}/logs/${encodeURIComponent(inject('logName'))}`
  return `logName="${logName}" AND labels.genoacms_category="activity" AND labels.genoacms_action="${action}" AND timestamp>="${new Date(since).toISOString()}"`
}

/** The entries Cloud Logging holds for `action` since `since`, oldest first. */
async function readEntries (action: string, since: number): Promise<StoredEntry[]> {
  const [entries] = await new Logging({ projectId }).getEntries({ filter: filterOf(action, since), orderBy: 'timestamp asc', pageSize: 100, autoPaginate: false })
  return entries.map(entry => ({ data: entry.data as unknown, labels: entry.metadata.labels ?? {}, severity: String(entry.metadata.severity) }))
}

/** SIGNING.REGISTRY-1: the key manifest the instance published, verified with its root key. */
async function verifiedManifest (): Promise<KeyManifest> {
  const stored = await readStoredJSON('.genoacms/keys/public.json')
  const signed = verify(stored, 'genoacms.keyRegistry.v2', await readRootVerificationKey())
  if (!signed.valid) throw new Error(`e2e/manifest-signature: ${signed.reason}`)
  const manifest = parseKeyManifest(signed.payload)
  if (!manifest.ok) throw new Error(`e2e/manifest: ${manifest.reason}`)
  return manifest.manifest
}

/** SIGNING.VERIFY-1: the payload of an activity entry, verified against the key manifest and the key file the instance published. */
async function verifiedPayload (candidate: unknown): Promise<ActivityPayload> {
  const keyId = peekUnverifiedHeader(candidate)?.keyId ?? ''
  const entry = findKey(await verifiedManifest(), keyId)
  if (entry === undefined) throw new Error(`e2e/unknown-key: ${keyId}`)
  if (isRevoked(entry)) throw new Error(`e2e/revoked-key: ${keyId}`)
  const keyFile = parseKeyFile(entry, await readKeyFile(keyId))
  if (!keyFile.ok) throw new Error(`e2e/key-file: ${keyFile.reason}`)
  const verified = verify(candidate, 'genoacms.activityEntry.v1', keyFile.key)
  if (!verified.valid) throw new Error(`e2e/activity-unverifiable: ${verified.reason}`)
  return verified.payload as unknown as ActivityPayload
}

async function verifiedActivity ({ data, labels, severity }: StoredEntry): Promise<ActivityEntry> {
  return { ...await verifiedPayload(data), labels, severity }
}

/** Waits until Cloud Logging holds an entry for `action` since `since` that `matches`, and returns every verified match. */
export async function verifiedEntries (action: string, since: number, matches: (payload: ActivityPayload) => boolean): Promise<ActivityEntry[]> {
  const deadline = Date.now() + READ_BACK_TIMEOUT_MS
  for (;;) {
    const verified = await Promise.all((await readEntries(action, since)).map(verifiedActivity))
    const matching = verified.filter(matches)
    if (matching.length > 0 || Date.now() > deadline) return matching
    await pause(POLL_INTERVAL_MS)
  }
}

/** Every verified match once ingestion has had `settleMs` more to deliver a duplicate. */
export async function settledEntries (action: string, since: number, matches: (payload: ActivityPayload) => boolean, settleMs = 15_000): Promise<ActivityEntry[]> {
  await verifiedEntries(action, since, matches)
  await pause(settleMs)
  return (await Promise.all((await readEntries(action, since)).map(verifiedActivity))).filter(matches)
}
