import { isNotFound, isPreconditionFailed } from '@genoacms/contracts/storage'
import {
  getInternalObjectStringVersioned,
  uploadInternalObjectJSON,
  deleteInternalObject
} from '#lib/script/storage/storage.server.js'
import { cachedAccessPolicy } from '#lib/script/securityPolicy/policy.server.js'
import { messageOf, parsedJSON } from '#lib/script/utils.js'
import {
  pairKey,
  accountKey,
  addressKey,
  counterPath,
  parseFailures,
  withFailure,
  isExceeded,
  type Failures
} from './limits'

/**
 * The sign-in failure counters in the default bucket (contracts/authentication.md CONTRACT.SIGNIN-8 to
 * CONTRACT.SIGNIN-10, CONTRACT.D-7).
 */

const WRITE_ATTEMPTS = 3

const keyQueues = new Map<string, Promise<void>>()

/** Serializes counter mutations per key within one process so local bursts do not starve CAS retries. */
async function withKeyQueue (key: string, action: () => Promise<void>): Promise<void> {
  const previous = keyQueues.get(key) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>(resolve => { release = resolve })
  const tail = previous.then(() => current)
  keyQueues.set(key, tail)
  await previous
  try {
    await action()
  } finally {
    release()
    if (keyQueues.get(key) === tail) keyQueues.delete(key)
  }
}

/** One submission, as the limits see it (CONTRACT.SIGNIN-8). */
interface Attempt {
  provider: string
  identifier: string | null
  address: string
  passwordAccepted: boolean
}

interface Counter {
  kind: 'pair' | 'account' | 'address'
  key: string
  limit: number
  windowMinutes: number
}

interface StoredCounter {
  failures: Failures
  version?: string
}

// CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-10
function keysOf ({ provider, identifier, address, passwordAccepted }: Attempt): Array<{ kind: Counter['kind'], key: string }> {
  const byAddress = { kind: 'address' as const, key: addressKey(address) }
  if (identifier === null) return [byAddress]
  const byPair = { kind: 'pair' as const, key: pairKey(identifier, address) }
  const byAccount = { kind: 'account' as const, key: accountKey(provider, identifier) }
  return passwordAccepted ? [byPair, byAccount, byAddress] : [byPair, byAddress]
}

// CONTRACT.SIGNIN-11, ACCESS.RESOLUTION-4
async function countersOf (attempt: Attempt): Promise<Counter[]> {
  const { signInFailuresPerPair, signInFailuresPerAddress, signInWindowMinutes } = await cachedAccessPolicy()
  const limits = { pair: signInFailuresPerPair, account: signInFailuresPerPair, address: signInFailuresPerAddress }
  return keysOf(attempt).map(({ kind, key }) => ({ kind, key, limit: limits[kind], windowMinutes: signInWindowMinutes }))
}

// CONTRACT.SIGNIN-8, CONTRACT.D-7
async function readCounter (key: string): Promise<StoredCounter> {
  try {
    const { text, version } = await getInternalObjectStringVersioned(counterPath(key))
    return { failures: parseFailures(parsedJSON(text)), version }
  } catch (error) {
    if (isNotFound(error)) return { failures: parseFailures(undefined) }
    throw error
  }
}

async function isReached ({ key, limit, windowMinutes }: Counter, now: number): Promise<boolean> {
  const { failures } = await readCounter(key)
  return isExceeded(failures, now, windowMinutes, limit)
}

/** Whether a submission may go to its provider (CONTRACT.SIGNIN-8). Rejects when a counter cannot be read. */
async function checkLimits (attempt: Attempt, now: number = Date.now()): Promise<'allowed' | 'too-many-attempts'> {
  const counters = await countersOf(attempt)
  const reached = await Promise.all(counters.map(async counter => await isReached(counter, now)))
  return reached.includes(true) ? 'too-many-attempts' : 'allowed'
}

/** One conditional write; `false` when the counter changed since it was read (CONTRACT.SIGNIN-10). */
async function writeFailure ({ key, limit, windowMinutes }: Counter, now: number | undefined): Promise<boolean> {
  const { failures, version } = await readCounter(key)
  try {
    await uploadInternalObjectJSON(
      counterPath(key),
      withFailure(failures, now ?? Date.now(), windowMinutes, limit),
      version === undefined ? { ifAbsent: true } : { ifVersion: version }
    )
    return true
  } catch (error) {
    if (isPreconditionFailed(error)) return false
    throw error
  }
}

// CONTRACT.SIGNIN-10
async function addFailure (counter: Counter, now: number | undefined): Promise<void> {
  await withKeyQueue(counter.key, async () => {
    for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt++) {
      if (await writeFailure(counter, now)) return
    }
    throw new Error(`${counter.kind} sign-in counter changed during each of ${WRITE_ATTEMPTS} attempts`)
  })
}

// CONTRACT.SIGNIN-9
async function loggingFailure (what: string, action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch (error) {
    console.warn(`[genoacms:auth] ${what}: ${messageOf(error)}`)
  }
}

/** Records a failed sign-in in each counter that applied to it (CONTRACT.SIGNIN-9). Never rejects. */
async function recordFailure (attempt: Attempt, now?: number): Promise<void> {
  const what = 'could not record a failed sign-in'
  await loggingFailure(what, async () => {
    const counters = await countersOf(attempt)
    await Promise.all(counters.map(async counter => {
      await loggingFailure(what, async () => { await addFailure(counter, now) })
    }))
  })
}

async function removeCounter (key: string): Promise<void> {
  try {
    await deleteInternalObject(counterPath(key))
  } catch (error) {
    if (!isNotFound(error)) throw error
  }
}

async function clearCounter (key: string): Promise<void> {
  await loggingFailure('could not clear sign-in failures', async () => {
    await withKeyQueue(key, async () => { await removeCounter(key) })
  })
}

/**
 * Removes the pair's and the account's failures after a completed sign-in, whatever
 * `passwordAccepted` says; the address's stay (CONTRACT.SIGNIN-9). Never rejects.
 */
async function clearFailures ({ provider, identifier, address }: Attempt): Promise<void> {
  if (identifier === null) return
  await Promise.all([pairKey(identifier, address), accountKey(provider, identifier)].map(clearCounter))
}

export { checkLimits, recordFailure, clearFailures }
export type { Attempt }
