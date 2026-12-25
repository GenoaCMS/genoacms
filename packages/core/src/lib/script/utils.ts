import ITC from './ITC'

const isString = (variable: unknown): variable is string => {
  return !!variable && typeof variable === 'string'
}

const parsedJSON = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

const duplicateObject = <T extends object> (object: T): T => JSON.parse(JSON.stringify(object))

/** Wraps an asynchronous read so each key is read at most once over the wrapper's lifetime. */
const readingOnceEach = <K, V>(read: (key: K) => Promise<V>): ((key: K) => Promise<V>) => {
  const reads = new Map<K, Promise<V>>()
  return async key => {
    const pending = reads.get(key) ?? read(key)
    reads.set(key, pending)
    return await pending
  }
}

type Settled<T> = { ok: true, value: T } | { ok: false, error: unknown }

/**
 * Settles a dependent read started alongside a primary check, so that its failure cannot preempt
 * the check. The caller rethrows the error only once the check has passed (COMPONENTS.D-14).
 */
const settle = async <T>(pending: Promise<T>): Promise<Settled<T>> =>
  await pending.then(
    value => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error })
  )

/** The value of a settled read, or its error thrown. */
const settledValue = <T>(settled: Settled<T>): T => {
  if (!settled.ok) throw settled.error
  return settled.value
}

export type { Settled }

export {
  isString,
  parsedJSON,
  messageOf,
  settle,
  settledValue,
  duplicateObject,
  readingOnceEach,
  ITC
}
