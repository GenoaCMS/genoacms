import { host } from '#lib/script/host.server.js'
import { getCurrentSigningKey } from '#lib/script/signing/keyResolution.server.js'
import { sign } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import {
  ACTIVITY_ENTRY_TYPE,
  boundTarget,
  buildActor,
  entryOf,
  errorCodeOf,
  toLogRecord,
  type Actor,
  type ActivityOutcome,
  type ActivityTarget
} from './entry'
import type { SelectionOutcome } from './selections'

const ACTIVITY_TIMEOUT_MS = 3_000

type Refusable = { ok: true } | { ok: false, reason: string }

// ACTIVITY.LOG-1, ACTIVITY.LOG-2, ACTIVITY.LOG-3
async function signAndWrite (actor: Actor, action: string, target: () => ActivityTarget, outcome: ActivityOutcome, error?: string): Promise<void> {
  const logging = await host.logging()
  if (logging === undefined) return
  const key = await getCurrentSigningKey()
  const meta = { at: Date.now(), actor, action, outcome, error, alg: key.alg, keyId: key.keyId }
  const entry = entryOf(meta, boundTarget(target(), meta))
  await logging.write(toLogRecord(entry, sign(ACTIVITY_ENTRY_TYPE, entry as unknown as JsonValue, key)))
}

// ACTIVITY.LOG-3
async function withinTimeout (work: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { reject(new Error('activity/timeout')) }, ACTIVITY_TIMEOUT_MS)
  })
  work.catch(() => undefined)
  try {
    await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
  }
}

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

// ACTIVITY.RECORD-5, ACTIVITY.LOG-3
async function recordEntry (actor: Actor, action: string, target: () => ActivityTarget, outcome: ActivityOutcome, error?: string): Promise<void> {
  try {
    await withinTimeout(signAndWrite(actor, action, target, outcome, error))
  } catch (failure) {
    console.error(`[genoacms:activity] unrecorded: ${action}: ${messageOf(failure)}`) // ACTIVITY.RECORD-5
  }
}

/** Signs one entry and writes it, awaited and fail-open: a failure is logged, never thrown (ACTIVITY.RECORD-5, ACTIVITY.LOG-3). */
async function recordActivity (actor: Actor, action: string, target: ActivityTarget, outcome: ActivityOutcome, error?: string): Promise<void> {
  await recordEntry(actor, action, () => target, outcome, error)
}

// ACTIVITY.RECORD-2
async function recordFailure (ctx: AuthContext, action: string, target: ActivityTarget, error: unknown): Promise<void> {
  if (error instanceof PermissionDeniedError) return
  await recordActivity(buildActor(ctx), action, target, 'failed', errorCodeOf(error))
}

// ACTIVITY.RECORD-2, ACTIVITY.RECORD-4
async function failureRecorded<T> (ctx: AuthContext, action: () => string, target: ActivityTarget, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    await recordFailure(ctx, action(), target, error)
    throw error
  }
}

/** Runs a change and records it once it settled; a denial is left to the boundary (ACTIVITY.RECORD-2, ACTIVITY.RECORD-4). */
async function recordChange<T> (
  ctx: AuthContext,
  action: string,
  target: ActivityTarget | ((result: T) => ActivityTarget),
  failedTarget: ActivityTarget,
  fn: () => Promise<T>
): Promise<T> {
  const result = await failureRecorded(ctx, () => action, failedTarget, fn)
  await recordEntry(buildActor(ctx), action, () => typeof target === 'function' ? target(result) : target, 'succeeded')
  return result
}

/**
 * As `recordChange`, for a change that reports a refusal as `{ ok: false, reason }` (ACTIVITY.RECORD-2). An
 * `action` given as a function is asked once the change settled.
 */
async function recordResultChange<T extends Refusable> (
  ctx: AuthContext,
  action: string | (() => string),
  target: ActivityTarget,
  fn: () => Promise<T>
): Promise<T> {
  const actionName = typeof action === 'string' ? () => action : action
  const result = await failureRecorded(ctx, actionName, target, fn)
  if (result.ok) await recordActivity(buildActor(ctx), actionName(), target, 'succeeded')
  else await recordActivity(buildActor(ctx), actionName(), target, 'failed', errorCodeOf(result.reason))
  return result
}

const items = <T> (failed: SelectionOutcome<T>['failed']): T[] => failed.map(({ item }) => item)

/** Records an operation on a selection: one entry for the items done, one for those that failed (ACTIVITY.RECORD-2). */
async function recordSelection<T> (
  ctx: AuthContext,
  action: string,
  target: (items: T[]) => ActivityTarget,
  { done, failed }: SelectionOutcome<T>
): Promise<void> {
  const actor = buildActor(ctx)
  const denied = failed.filter(({ error }) => error instanceof PermissionDeniedError)
  const faults = failed.filter(({ error }) => !(error instanceof PermissionDeniedError))
  if (done.length > 0) await recordActivity(actor, action, target(done), 'succeeded')
  if (faults.length > 0) await recordActivity(actor, action, target(items(faults)), 'failed', errorCodeOf(faults[0].error))
  if (denied.length > 0) await recordDenial(ctx, denied[0].error as PermissionDeniedError)
}

const deniedTarget = ({ permission, resource }: PermissionDeniedError): ActivityTarget =>
  resource === undefined ? { permission } : { permission, resource }

const recordedDenials = new WeakSet<PermissionDeniedError>()

/** Records the denial that ends a request or an MCP tool call, once however many boundaries it passes (ACTIVITY.RECORD-4). */
async function recordDenial (ctx: AuthContext, error: PermissionDeniedError): Promise<void> {
  if (recordedDenials.has(error)) return
  recordedDenials.add(error)
  await recordActivity(buildActor(ctx), 'permission.denied', deniedTarget(error), 'denied')
}

/** Records `error` when it is a denial and a principal is known (ACTIVITY.RECORD-4). */
async function recordIfDenied (ctx: AuthContext | undefined, error: unknown): Promise<void> {
  if (ctx !== undefined && error instanceof PermissionDeniedError) await recordDenial(ctx, error)
}

export { ACTIVITY_TIMEOUT_MS, recordActivity, recordChange, recordResultChange, recordSelection, recordDenial, recordIfDenied }
export type { SelectionOutcome }
