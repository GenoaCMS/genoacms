import type { EventEmitter } from 'node:events'
import { Readable, addAbortSignal } from 'node:stream'
import { setTimeout as delayFor } from 'node:timers/promises'

const RETRY_DELAYS_MS: readonly number[] = [500, 1000, 2000]
const RETRIABLE_STATUSES = new Set<unknown>([408, 429, 500, 502, 503, 504])
const RETRIABLE_CODES = new Set<unknown>(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN'])
const CLIENT_LISTENER_LIMIT = 20

type Sleep = (ms: number, signal: AbortSignal) => Promise<void>

interface ReadRetryOptions {
  delaysMs?: readonly number[]
  sleep?: Sleep
}

interface ReadError {
  code?: unknown
  status?: unknown
  response?: { status?: unknown }
}

// GCP.STORAGE-14
function isRetriableReadError (error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { code, status, response } = error as ReadError
  return RETRIABLE_CODES.has(code) || [code, status, response?.status].some(value => RETRIABLE_STATUSES.has(value))
}

const sleepFor: Sleep = async (ms, signal) => { await delayFor(ms, undefined, { signal }) }

// GCP.STORAGE-14
async function waitBeforeRetry (sleep: Sleep, ms: number, signal: AbortSignal): Promise<void> {
  try {
    await sleep(ms, signal)
  } catch (error) {
    if (!signal.aborted) throw error
  }
}

const ignoreLateError = (): void => {}

// GCP.STORAGE-14, GCP.F-45
function raisingListenerLimit (source: Readable): Readable {
  return source.once('response', (response: EventEmitter) => { response.setMaxListeners(CLIENT_LISTENER_LIMIT) })
}

// GCP.STORAGE-14
function openAbortableAttempt (openAttempt: () => Readable, signal: AbortSignal): Readable {
  const source = raisingListenerLimit(openAttempt())
  source.on('error', ignoreLateError)
  return addAbortSignal(signal, source)
}

// GCP.STORAGE-14
async function * readWithRetries (
  openAttempt: () => Readable,
  delaysMs: readonly number[],
  sleep: Sleep,
  signal: AbortSignal
): AsyncGenerator<Buffer | string> {
  for (let attempt = 0; ; attempt++) {
    let sentByte = false
    try {
      for await (const chunk of openAbortableAttempt(openAttempt, signal) as AsyncIterable<Buffer | string>) {
        sentByte = true
        yield chunk
      }
      return
    } catch (error) {
      if (signal.aborted) return
      if (sentByte || attempt >= delaysMs.length || !isRetriableReadError(error)) throw error
    }
    await waitBeforeRetry(sleep, delaysMs[attempt], signal)
    if (signal.aborted) return
  }
}

// GCP.STORAGE-14
function abortingOnDestroy (stream: Readable, controller: AbortController): Readable {
  const destroyStream = stream._destroy.bind(stream)
  stream._destroy = (error, callback) => {
    controller.abort()
    destroyStream(error, callback)
  }
  return stream
}

// GCP.STORAGE-14
function createRetryingReadStream (
  openAttempt: () => Readable,
  { delaysMs = RETRY_DELAYS_MS, sleep = sleepFor }: ReadRetryOptions = {}
): Readable {
  const controller = new AbortController()
  const stream = Readable.from(readWithRetries(openAttempt, delaysMs, sleep, controller.signal), { objectMode: false })
  return abortingOnDestroy(stream, controller)
}

export { createRetryingReadStream, isRetriableReadError, RETRY_DELAYS_MS }
export type { ReadRetryOptions, Sleep }
