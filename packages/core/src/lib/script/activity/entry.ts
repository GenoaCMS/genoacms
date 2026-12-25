import type { LogRecord } from '@genoacms/contracts/logging'
import { MAX_RECORD_BYTES, recordBytes } from '@genoacms/contracts/logging'
import { UNKNOWN_ADDRESS, type AuthContext } from '#lib/script/authorization/context.js'
import { isAgentSubject } from '#lib/script/agents/ceiling.js'
import { getAlgorithm, type AlgorithmName } from '#lib/script/signing/algorithms.js'
import type { SignedEnvelope } from '#lib/script/signing/envelope.js'

const ACTIVITY_ENTRY_TYPE = 'genoacms.activityEntry.v1' as const
const TARGET_STRING_BYTES = 512
const TARGET_ARRAY_LENGTH = 50
const ELLIPSIS = '…'
const ERROR_CODE = /^[a-z][a-z-]*(\/[a-z][a-z-]*)*$/
const UNCODED_ERROR = 'error'

type Actor =
  | { kind: 'person', subject: string, email: string, address: string }
  | { kind: 'agent', subject: string, address: string }
  | { kind: 'anonymous', email?: string, address: string }

type ActivityOutcome = 'succeeded' | 'failed' | 'denied'
type ActivityTarget = Record<string, string | string[] | number>

interface ActivityEntry {
  at: number
  actor: Actor
  action: string
  target: ActivityTarget
  outcome: ActivityOutcome
  error?: string
}

/** What an entry holds besides its target, and what signs it: what bounding the target needs. */
interface EntryMeta {
  at: number
  actor: Actor
  action: string
  outcome: ActivityOutcome
  error?: string
  alg: AlgorithmName
  keyId: string
}

const utf8Bytes = (value: string): number => Buffer.byteLength(value, 'utf8')

// ACTIVITY.RECORD-6
function buildActor (ctx: AuthContext): Actor {
  const address = ctx.address ?? UNKNOWN_ADDRESS
  if (isAgentSubject(ctx.subject)) return { kind: 'agent', subject: ctx.subject, address }
  return { kind: 'person', subject: ctx.subject, email: ctx.email ?? '', address }
}

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

// ACTIVITY.LOG-1
function errorCodeOf (error: unknown): string {
  const [prefix] = messageOf(error).split(':', 1)
  return ERROR_CODE.test(prefix) ? prefix : UNCODED_ERROR
}

// ACTIVITY.LOG-1
function truncateUtf8 (value: string, maxBytes = TARGET_STRING_BYTES): string {
  if (utf8Bytes(value) <= maxBytes) return value
  const budget = maxBytes - utf8Bytes(ELLIPSIS)
  let kept = ''
  for (const codePoint of value) {
    if (utf8Bytes(kept) + utf8Bytes(codePoint) > budget) break
    kept += codePoint
  }
  return kept + ELLIPSIS
}

const totalKey = (name: string): string => `${name}Total`

// ACTIVITY.LOG-1
function truncateStrings (target: ActivityTarget): ActivityTarget {
  return Object.fromEntries(Object.entries(target).map(([name, value]) => [
    name,
    typeof value === 'string' ? truncateUtf8(value) : Array.isArray(value) ? value.map(element => truncateUtf8(element)) : value
  ]))
}

// ACTIVITY.LOG-1
function capArrays (target: ActivityTarget): ActivityTarget {
  const capped: ActivityTarget = { ...target }
  for (const [name, value] of Object.entries(target)) {
    if (!Array.isArray(value) || value.length <= TARGET_ARRAY_LENGTH) continue
    capped[name] = value.slice(0, TARGET_ARRAY_LENGTH)
    capped[totalKey(name)] = value.length
  }
  return capped
}

function entryOf (meta: EntryMeta, target: ActivityTarget): ActivityEntry {
  const { at, actor, action, outcome, error } = meta
  return { at, actor, action, target, outcome, ...(error === undefined ? {} : { error }) }
}

const base64Length = (bytes: number): number => Math.ceil(bytes / 3) * 4

// ACTIVITY.LOG-1
function placeholderBytes (meta: EntryMeta, target: ActivityTarget): number {
  const entry = entryOf(meta, target)
  const signature = 'A'.repeat(base64Length(getAlgorithm(meta.alg).lengths.signature))
  const envelope = { alg: meta.alg, keyId: meta.keyId, type: ACTIVITY_ENTRY_TYPE, payload: entry, signature }
  return recordBytes(toLogRecord(entry, envelope as unknown as SignedEnvelope))
}

function longestArray (target: ActivityTarget): string | undefined {
  let longest: string | undefined
  for (const [name, value] of Object.entries(target)) {
    if (!Array.isArray(value) || value.length === 0) continue
    if (longest === undefined || value.length > (target[longest] as string[]).length) longest = name
  }
  return longest
}

// ACTIVITY.LOG-1
function withoutLastElement (target: ActivityTarget, name: string): ActivityTarget {
  const elements = target[name] as string[]
  return { ...target, [name]: elements.slice(0, -1), [totalKey(name)]: target[totalKey(name)] ?? elements.length }
}

// ACTIVITY.LOG-1
function fitRecord (target: ActivityTarget, meta: EntryMeta, maxBytes: number): ActivityTarget {
  let fitted = target
  for (let name = longestArray(fitted); name !== undefined && placeholderBytes(meta, fitted) > maxBytes; name = longestArray(fitted)) {
    fitted = withoutLastElement(fitted, name)
  }
  return fitted
}

// ACTIVITY.LOG-1
function boundTarget (target: ActivityTarget, meta: EntryMeta, maxBytes = MAX_RECORD_BYTES): ActivityTarget {
  return fitRecord(capArrays(truncateStrings(target)), meta, maxBytes)
}

// ACTIVITY.LOG-2
function toLogRecord (entry: ActivityEntry, envelope: SignedEnvelope): LogRecord {
  const labels: Record<string, string> = { action: entry.action }
  if (entry.actor.kind !== 'anonymous') labels.subject = entry.actor.subject
  return {
    at: entry.at,
    severity: 'notice',
    category: 'activity',
    labels,
    payload: envelope as unknown as Record<string, unknown>
  }
}

export { ACTIVITY_ENTRY_TYPE, buildActor, errorCodeOf, truncateUtf8, boundTarget, entryOf, toLogRecord }
export type { Actor, ActivityEntry, ActivityOutcome, ActivityTarget, EntryMeta }
