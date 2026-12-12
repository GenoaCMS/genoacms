import { isNotFound, isPreconditionFailed } from '@genoacms/contracts/storage'
import {
  getInternalObjectStringVersioned,
  uploadInternalObjectJSON,
  deleteInternalObject
} from '#lib/script/storage/storage.server.js'
import { cachedAccessPolicy } from '#lib/script/securityPolicy/policy.server.js'
import {
  pairKey,
  addressKey,
  counterPath,
  parseFailures,
  withFailure,
  isExceeded,
  type Failures
} from './limits'

/**
 * The sign-in failure counters in the default bucket (contracts/authentication.md AUTHN-8 to
 * AUTHN-10, CD7).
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

interface Counter {
  kind: 'pair' | 'address'
  key: string
  limit: number
  windowMinutes: number
}

interface StoredCounter {
  failures: Failures
  version?: string
}

// AUTHN-11, RES-4
async function countersOf (email: string, address: string): Promise<Counter[]> {
  const { signInFailuresPerPair, signInFailuresPerAddress, signInWindowMinutes } = await cachedAccessPolicy()
  return [
    { kind: 'pair', key: pairKey(email, address), limit: signInFailuresPerPair, windowMinutes: signInWindowMinutes },
    { kind: 'address', key: addressKey(address), limit: signInFailuresPerAddress, windowMinutes: signInWindowMinutes }
  ]
}

function parseJSON (text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// AUTHN-8, CD7
async function readCounter (key: string): Promise<StoredCounter> {
  try {
    const { text, version } = await getInternalObjectStringVersioned(counterPath(key))
    return { failures: parseFailures(parseJSON(text)), version }
  } catch (error) {
    if (isNotFound(error)) return { failures: parseFailures(undefined) }
    throw error
  }
}

async function isReached ({ key, limit, windowMinutes }: Counter, now: number): Promise<boolean> {
  const { failures } = await readCounter(key)
  return isExceeded(failures, now, windowMinutes, limit)
}

/** Whether a sign-in may go to the providers (AUTHN-8). Rejects when a counter cannot be read. */
async function checkLimits (email: string, address: string, now: number = Date.now()): Promise<'allowed' | 'too-many-attempts'> {
  const counters = await countersOf(email, address)
  const reached = await Promise.all(counters.map(async counter => await isReached(counter, now)))
  return reached.includes(true) ? 'too-many-attempts' : 'allowed'
}

/** One conditional write; `false` when the counter changed since it was read (AUTHN-10). */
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

// AUTHN-10
async function addFailure (counter: Counter, now: number | undefined): Promise<void> {
  await withKeyQueue(counter.key, async () => {
    for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt++) {
      if (await writeFailure(counter, now)) return
    }
    throw new Error(`${counter.kind} sign-in counter changed during each of ${WRITE_ATTEMPTS} attempts`)
  })
}

// AUTHN-9
async function loggingFailure (what: string, action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch (error) {
    console.warn(`[genoacms:auth] ${what}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Records a failed sign-in for the pair and for the address (AUTHN-9). Never rejects. */
async function recordFailure (email: string, address: string, now?: number): Promise<void> {
  const what = 'could not record a failed sign-in'
  await loggingFailure(what, async () => {
    const counters = await countersOf(email, address)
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

/** Removes the pair's failures after a successful sign-in; the address's stay (AUTHN-9). Never rejects. */
async function clearPair (email: string, address: string): Promise<void> {
  await loggingFailure('could not clear sign-in failures', async () => {
    const key = pairKey(email, address)
    await withKeyQueue(key, async () => { await removeCounter(key) })
  })
}

export { checkLimits, recordFailure, clearPair }
