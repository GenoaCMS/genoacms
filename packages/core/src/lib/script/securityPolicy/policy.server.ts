import { join } from 'path'
import { host } from '#lib/script/host.server.js'
import { isNotFound, isPreconditionFailed } from '@genoacms/contracts/storage'
import {
  getInternalObjectStringVersioned,
  uploadInternalObjectJSON
} from '#lib/script/storage/storage.server.js'
import { sign, type DocumentType } from '#lib/script/signing/envelope.js'
import { readRootSignedDocument } from '#lib/script/signing/signedDocument.server.js'
import { getRootSigningKey } from '#lib/script/signing/rootKey.server.js'
import { POLICY_SEQUENCE_SECRET } from '#lib/script/signing/secretNames.js'
import {
  MarkFormatError,
  readMark,
  checkAndAdvanceMark,
  recordMark,
  overwriteMark
} from '#lib/script/signing/sequenceMark.server.js'
import {
  parseSecurityPolicy,
  parseStoredPolicy,
  omitsDefaulted,
  STRICTEST_ACCESS,
  DEFAULT_SIGN_IN_LIMITS,
  MIN_ROTATION_DAYS,
  MAX_ROTATION_DAYS,
  MIN_ACCESS_TOKEN_MINUTES,
  MAX_ACCESS_TOKEN_MINUTES,
  type SecurityPolicy,
  type SignInLimitDefaults,
  type PolicyDefaults,
  type StoredSecurityPolicy
} from './policy'
import type { JsonValue } from '#lib/script/signing/canonical.js'

/**
 * The signed security policy document (SIGNING.POLICY-1 to SIGNING.POLICY-3), signed by the root because it governs the
 * subordinate keys.
 */

const policyPath = join('.genoacms', 'security', 'policy.json')
const POLICY_DOCUMENT: DocumentType = 'genoacms.securityPolicy.v2'
const EARLIER_DOCUMENT = 'genoacms.securityPolicy.v1'

/** The stored document as read: trusted, or damaged and why (SIGNING.POLICY-3). */
type StoredPolicy =
  | { state: 'trusted', policy: StoredSecurityPolicy, version?: string }
  | { state: 'damaged', reason: string, version?: string, verifiedSequence?: number }

type AccessPolicy =
  & Pick<SecurityPolicy, 'accessTokenMinutes' | 'refreshTokenDays' | 'grantCacheSeconds'>
  & SignInLimitDefaults

type GoverningPolicy =
  | { ok: true, policy: SecurityPolicy }
  | { ok: false, reason: string }

interface StoredText {
  text: string
  version?: string
}

const reportedDamage = new Set<string>()

const unreadableMark = (value: string): string =>
  `policy-sequence/unreadable: ${POLICY_SEQUENCE_SECRET} is '${value}'`

/**
 * The policy of the `security` stanza of `genoa.config`. A value out of bounds is refused, never
 * clamped.
 */
function defaultPolicy (): SecurityPolicy {
  const parsed = parseSecurityPolicy({
    subordinateKeyRotationDays: host.security.subordinateKeyRotationDays ?? 90,
    accessTokenMinutes: host.security.accessTokenMinutes ?? 15,
    grantCacheSeconds: host.security.grantCacheSeconds ?? 30,
    refreshTokenDays: host.security.refreshTokenDays ?? 14,
    maxFuel: host.security.maxFuel ?? 1_000_000,
    maxDepth: host.security.maxDepth ?? 100,
    maxAllocation: host.security.maxAllocation ?? 10_000_000,
    fetchOrigins: host.security.fetchOrigins ?? [],
    webhookOrigins: host.security.webhookOrigins ?? [],
    signInFailuresPerPair: host.security.signInFailuresPerPair ?? DEFAULT_SIGN_IN_LIMITS.signInFailuresPerPair,
    signInFailuresPerAddress: host.security.signInFailuresPerAddress ?? DEFAULT_SIGN_IN_LIMITS.signInFailuresPerAddress,
    signInWindowMinutes: host.security.signInWindowMinutes ?? DEFAULT_SIGN_IN_LIMITS.signInWindowMinutes
  })
  if (!parsed.ok) {
    throw new Error(
      `security-policy/invalid-default: ${parsed.reason}. Check the security stanza in genoa.config ` +
      `(rotation ${MIN_ROTATION_DAYS}-${MAX_ROTATION_DAYS} days, token ${MIN_ACCESS_TOKEN_MINUTES}-${MAX_ACCESS_TOKEN_MINUTES} minutes)`
    )
  }
  return parsed.policy
}

/** SIGNING.POLICY-1, SIGNING.POLICY-4: the policy envelope, signed by the given root key. */
async function signedPolicy (policy: StoredSecurityPolicy, signingKey?: Parameters<typeof sign>[2]): Promise<unknown> {
  return sign(POLICY_DOCUMENT, policy as unknown as JsonValue, signingKey ?? await getRootSigningKey())
}

/** SIGNING.POLICY-3: `verifiedSequence` is given only when the signature and payload verified and the mark alone was malformed. */
function damaged (reason: string, version?: string, verifiedSequence?: number): StoredPolicy {
  if (!reportedDamage.has(reason)) {
    reportedDamage.add(reason)
    console.warn(
      `[genoacms:security] ${policyPath} is damaged (${reason}). Sign-in runs on the strictest token ` +
      'lifetimes and publishing is refused until an administrator rewrites the policy on /configuration/security.'
    )
  }
  return {
    state: 'damaged',
    reason,
    ...(version === undefined ? {} : { version }),
    ...(verifiedSequence === undefined ? {} : { verifiedSequence })
  }
}

function trusted (policy: StoredSecurityPolicy, version?: string): StoredPolicy {
  return version === undefined ? { state: 'trusted', policy } : { state: 'trusted', policy, version }
}

/** SIGNING.POLICY-1: the stored text, or `undefined` when nothing is stored; any other failure propagates. */
async function readStoredText (): Promise<StoredText | undefined> {
  try {
    return await getInternalObjectStringVersioned(policyPath)
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw error
  }
}

async function markOrDamage<T> (read: () => Promise<T>, version?: string, verifiedSequence?: number): Promise<T | StoredPolicy> {
  try {
    return await read()
  } catch (error) {
    if (error instanceof MarkFormatError) return damaged(error.message, version, verifiedSequence)
    throw error
  }
}

function isStoredPolicy (value: unknown): value is StoredPolicy {
  return typeof value === 'object' && value !== null && 'state' in value
}

/** SIGNING.POLICY-1: creates the configured policy at sequence 1, only if still nothing is stored. */
async function createConfiguredPolicy (): Promise<StoredPolicy | undefined> {
  const policy: StoredSecurityPolicy = { ...defaultPolicy(), sequence: 1 }
  try {
    await uploadInternalObjectJSON(policyPath, await signedPolicy(policy), { ifAbsent: true })
  } catch (error) {
    if (isPreconditionFailed(error)) return undefined
    throw error
  }
  await recordMark(POLICY_SEQUENCE_SECRET, 1, unreadableMark)
  return trusted(policy)
}

/** SIGNING.POLICY-1: nothing is stored; damaged once a mark exists, otherwise created. */
async function readAbsent (): Promise<StoredPolicy | undefined> {
  const mark = await markOrDamage(async () => await readMark(POLICY_SEQUENCE_SECRET, unreadableMark))
  if (isStoredPolicy(mark)) return mark
  if (mark > 0) return damaged(`policy-absent: nothing is stored, but the mark is ${mark}`)
  return await createConfiguredPolicy()
}

function parseJSON (text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function isEarlierDocument (candidate: unknown): boolean {
  return typeof candidate === 'object' && candidate !== null && (candidate as { type?: unknown }).type === EARLIER_DOCUMENT
}

/** SIGNING.POLICY-2: trusted when at or above the mark, raising it; damaged below it. */
async function checkedAgainstMark (policy: StoredSecurityPolicy, version?: string): Promise<StoredPolicy> {
  const verdict = await markOrDamage(
    async () => await checkAndAdvanceMark(POLICY_SEQUENCE_SECRET, policy.sequence, unreadableMark),
    version,
    policy.sequence
  )
  if (isStoredPolicy(verdict)) return verdict
  if (!verdict.ok) return damaged(`policy-rollback: sequence ${verdict.seen} is below the highest seen (${verdict.mark})`, version)
  return trusted(policy, version)
}

/** CONTRACT.SIGNIN-11, SIGNING.POLICY-1: the stanza is read only for a document that leaves a member out. */
function policyDefaultsFor (payload: unknown): PolicyDefaults | undefined {
  return omitsDefaulted(payload) ? defaultPolicy() : undefined
}

/** SIGNING.POLICY-3: what a stored document is, in the order of its checks. */
async function judge ({ text, version }: StoredText): Promise<StoredPolicy> {
  const candidate = parseJSON(text)
  if (candidate === undefined) return damaged('not JSON', version)
  if (isEarlierDocument(candidate)) {
    return damaged(`policy-needs-migration: the stored policy is ${EARLIER_DOCUMENT}, which this version of core does not read`, version)
  }
  const read = await readRootSignedDocument(candidate, POLICY_DOCUMENT)
  if (!read.ok) return damaged(`signature: ${read.reason}`, version)
  const parsed = parseStoredPolicy(read.payload, policyDefaultsFor(read.payload))
  if (!parsed.ok) return damaged(parsed.reason, version)
  return await checkedAgainstMark(parsed.policy, version)
}

async function readOnce (): Promise<StoredPolicy | undefined> {
  const stored = await readStoredText()
  return stored === undefined ? await readAbsent() : await judge(stored)
}

/** SIGNING.POLICY-1 to SIGNING.POLICY-3: the stored policy, trusted or damaged. A failure to read propagates. */
async function readStoredPolicy (): Promise<StoredPolicy> {
  const first = await readOnce()
  if (first !== undefined) return first
  const second = await readOnce()
  if (second === undefined) throw new Error('security-policy/unsettled: the policy was created and removed while it was read')
  return second
}

const isConfigurationFault = (error: unknown): boolean =>
  error instanceof Error && error.message.startsWith('security-policy/invalid-default')

/** SIGNING.POLICY-3: storage or secrets unreachable reads as the strictest access; a fault in the configuration does not. */
async function readStoredPolicyOrOutage (): Promise<StoredPolicy | undefined> {
  try {
    return await readStoredPolicy()
  } catch (error) {
    if (isConfigurationFault(error)) throw error
    console.warn(
      `[genoacms:security] the security policy could not be read (${(error as Error).message}). ` +
      'Sign-in runs on the strictest token lifetimes until it can be.'
    )
    return undefined
  }
}

/** SIGNING.POLICY-3: the values sign-in reads, the strictest while the policy is damaged or unreachable. */
async function accessPolicy (): Promise<AccessPolicy> {
  const stored = await readStoredPolicyOrOutage()
  if (stored === undefined || stored.state === 'damaged') return { ...STRICTEST_ACCESS }
  return accessValuesOf(stored.policy)
}

function accessValuesOf (policy: SecurityPolicy): AccessPolicy {
  const {
    accessTokenMinutes, refreshTokenDays, grantCacheSeconds,
    signInFailuresPerPair, signInFailuresPerAddress, signInWindowMinutes
  } = policy
  return {
    accessTokenMinutes,
    refreshTokenDays,
    grantCacheSeconds,
    signInFailuresPerPair,
    signInFailuresPerAddress,
    signInWindowMinutes
  }
}

const ACCESS_POLICY_REFRESH_MS = 60_000

interface CachedAccessPolicy {
  policy: AccessPolicy
  readAt: number
}

let cachedAccess: CachedAccessPolicy | undefined

const isFresh = (cached: CachedAccessPolicy, now: number): boolean =>
  now - cached.readAt < ACCESS_POLICY_REFRESH_MS

/** ACCESS.RESOLUTION-4: the access policy re-read at least every 60,000 ms, so a shortened `grantCacheSeconds` takes effect without a restart. */
async function cachedAccessPolicy (now: number = Date.now()): Promise<AccessPolicy> {
  if (cachedAccess !== undefined && isFresh(cachedAccess, now)) return { ...cachedAccess.policy }
  const policy = await accessPolicy()
  cachedAccess = { policy, readAt: now }
  return { ...policy }
}

/** ACCESS.RESOLUTION-4: called when this process writes the policy, so the new window applies at once. */
function invalidateAccessPolicyCache (): void {
  cachedAccess = undefined
}

/** SIGNING.POLICY-3: the policy everything but sign-in reads, or why there is none to read. */
async function governingPolicy (): Promise<GoverningPolicy> {
  const stored = await readStoredPolicy()
  if (stored.state === 'damaged') return { ok: false, reason: stored.reason }
  const { sequence: _sequence, ...policy } = stored.policy
  return { ok: true, policy }
}

interface CurrentMark {
  value: number
  malformed: boolean
}

/** SIGNING.POLICY-2: the mark, or 0 flagged malformed when it does not match SIGNING.REGISTRY-4's format. */
async function currentMark (): Promise<CurrentMark> {
  try {
    return { value: await readMark(POLICY_SEQUENCE_SECRET, unreadableMark), malformed: false }
  } catch (error) {
    if (error instanceof MarkFormatError) return { value: 0, malformed: true }
    throw error
  }
}

const verifiedSequenceOf = (stored: StoredPolicy): number =>
  stored.state === 'trusted' ? stored.policy.sequence : stored.verifiedSequence ?? 0

/** SIGNING.POLICY-2: a malformed mark is overwritten, since recording over it would refuse. */
async function recordWrittenSequence (sequence: number, mark: CurrentMark): Promise<void> {
  if (mark.malformed) await overwriteMark(POLICY_SEQUENCE_SECRET, sequence)
  else await recordMark(POLICY_SEQUENCE_SECRET, sequence, unreadableMark)
}

/** SIGNING.POLICY-2: writes the policy one above the stored policy's verified sequence and the mark, then records the mark. */
async function writePolicy (policy: SecurityPolicy, stored: StoredPolicy): Promise<StoredSecurityPolicy> {
  const mark = await currentMark()
  const written: StoredSecurityPolicy = { ...policy, sequence: Math.max(verifiedSequenceOf(stored), mark.value) + 1 }
  await uploadInternalObjectJSON(
    policyPath,
    await signedPolicy(written),
    stored.version === undefined ? { ifAbsent: true } : { ifVersion: stored.version }
  )
  await recordWrittenSequence(written.sequence, mark)
  return written
}

export {
  policyPath,
  POLICY_DOCUMENT,
  defaultPolicy,
  signedPolicy,
  unreadableMark,
  readStoredPolicy,
  accessPolicy,
  cachedAccessPolicy,
  invalidateAccessPolicyCache,
  governingPolicy,
  writePolicy
}

export type { StoredPolicy, AccessPolicy, GoverningPolicy }
