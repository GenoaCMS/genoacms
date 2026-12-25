import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { Readable } from 'node:stream'
import { gzipSync } from 'node:zlib'
import type { Adapter } from '@genoacms/contracts/storage'
import runtimeModule from './runtime.js'

type Sleep = (ms: number, signal: AbortSignal) => Promise<void>
interface ReadRetryOptions { delaysMs?: readonly number[], sleep?: Sleep }
type CreateStorageRuntime = (
  options: { projectId: string },
  context: { name: string, resources: string[] },
  readRetryOptions?: ReadRetryOptions
) => Adapter | Promise<Adapter>
type Reply = (response: ServerResponse, request: IncomingMessage) => void

const REFERENCE = { bucket: 'b', name: 'o/n.txt' }
const BACKOFF = [500, 1000, 2000]
const BODY = Buffer.from(Array.from({ length: 300_000 }, (_, index) => index % 251))

async function adapterWith (readRetryOptions: ReadRetryOptions): Promise<Adapter> {
  const loaded = await import('./runtime.js') as { createStorageRuntime: CreateStorageRuntime, default: typeof runtimeModule }
  const context = { name: 'a', resources: ['b'] }
  return await loaded.createStorageRuntime({ projectId: 'p' }, context, readRetryOptions)
}

function recordingSleep () {
  const delays: number[] = []
  const signals: AbortSignal[] = []
  const pending: Array<() => void> = []
  const resolving: Sleep = async (ms, signal) => { delays.push(ms); signals.push(signal) }
  const waiting: Sleep = async (ms, signal) => {
    delays.push(ms)
    signals.push(signal)
    await new Promise<void>(resolve => { pending.push(resolve) })
  }
  const releaseAll = (): void => { for (const release of pending.splice(0)) release() }
  return { delays, signals, resolving, waiting, releaseAll }
}

const isMedia = (request: IncomingMessage): boolean => (request.url ?? '').includes('alt=media')

function fakeStorage (mediaReplies: Reply[]) {
  const sockets = new Set<Socket>()
  const requests = { metadata: 0, media: 0 }
  const server: Server = createServer((request, response) => {
    if (!isMedia(request)) {
      requests.metadata++
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ generation: '5' }))
      return
    }
    const reply = mediaReplies[Math.min(requests.media, mediaReplies.length - 1)]
    requests.media++
    reply(response, request)
  })
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
  const port = async (): Promise<number> => {
    if (!server.listening) await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    return (server.address() as { port: number }).port
  }
  const stop = async (): Promise<void> => {
    for (const socket of sockets) socket.destroy()
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()))
  }
  const listenAgain = async (portNumber: number): Promise<void> => {
    await new Promise<void>(resolve => server.listen(portNumber, '127.0.0.1', resolve))
  }
  return { requests, port, stop, listenAgain }
}

const failingWith = (status: number, message: string): Reply => (response) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify({ error: { code: status, message } }))
}

const failingWithGzip = (status: number, message: string): Reply => (response) => {
  response.writeHead(status, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
  response.end(gzipSync(JSON.stringify({ error: { code: status, message } })))
}

const answering: Reply = (response) => {
  response.writeHead(200, { 'content-type': 'application/octet-stream' })
  response.end(BODY)
}

const resettingBeforeHeaders: Reply = (response) => { response.socket?.destroy() }

const cuttingMidBody = (partial: Buffer): Reply => (response) => {
  response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(partial.length + 1000) })
  response.write(partial, () => setTimeout(() => response.socket?.destroy(), 50))
}

interface Outcome { body: Buffer, error?: { code?: unknown, message?: unknown } }

async function readToTheEnd (stream: NodeJS.ReadableStream): Promise<Outcome> {
  const data = stream as Readable
  const chunks: Buffer[] = []
  return await new Promise(resolve => {
    let error: Outcome['error']
    data.on('data', (chunk: Buffer | string) => chunks.push(Buffer.from(chunk)))
    data.on('error', (caught: Outcome['error']) => { error = caught })
    data.on('close', () => resolve({ body: Buffer.concat(chunks), ...(error === undefined ? {} : { error }) }))
  })
}

const pause = async (ms: number): Promise<void> => { await new Promise(resolve => setTimeout(resolve, ms)) }

const uncaught: unknown[] = []
const record = (error: unknown): void => { uncaught.push(error) }
const SIGNALS = ['uncaughtException', 'unhandledRejection'] as const
const savedListeners = new Map<string, Array<(...args: any[]) => void>>()
let savedEmulatorHost: string | undefined
const fakes: Array<ReturnType<typeof fakeStorage>> = []

async function servedBy (mediaReplies: Reply[]): Promise<ReturnType<typeof fakeStorage>> {
  const fake = fakeStorage(mediaReplies)
  fakes.push(fake)
  process.env.STORAGE_EMULATOR_HOST = `http://127.0.0.1:${await fake.port()}`
  return fake
}

async function nothingRaisedOutsideData (): Promise<void> {
  await pause(50)
  expect(uncaught).toEqual([])
}

beforeEach(() => {
  uncaught.length = 0
  savedEmulatorHost = process.env.STORAGE_EMULATOR_HOST
  for (const name of SIGNALS) {
    savedListeners.set(name, process.listeners(name) as Array<(...args: any[]) => void>)
    process.removeAllListeners(name)
    process.on(name, record)
  }
})

afterEach(async () => {
  for (const fake of fakes.splice(0)) await fake.stop()
  for (const name of SIGNALS) {
    process.removeListener(name, record)
    for (const listener of savedListeners.get(name) ?? []) process.on(name, listener)
  }
  if (savedEmulatorHost === undefined) delete process.env.STORAGE_EMULATOR_HOST
  else process.env.STORAGE_EMULATOR_HOST = savedEmulatorHost
})

describe('reading object bytes from Cloud Storage', () => {
  it('GCP.STORAGE-14: bytes are requested lazily when reading starts', async () => {
    const server = await servedBy([answering])
    const storage = await adapterWith({ sleep: recordingSleep().resolving })

    const { data } = await storage.getObject(REFERENCE)
    await pause(100)
    expect(server.requests).toEqual({ metadata: 1, media: 0 })

    const { body, error } = await readToTheEnd(data)
    expect(error).toBeUndefined()
    expect(body.equals(BODY)).toBe(true)
    expect(server.requests.media).toBe(1)
    await nothingRaisedOutsideData()
  })

  it('GCP.STORAGE-14: retries transient HTTP statuses with 500 ms, 1 s, 2 s delays before byte 1', async () => {
    const statuses: Array<[label: string, failure: (status: number) => Reply, status: number]> = [
      ['503 plain', status => failingWith(status, 'unavailable'), 503],
      ['503 gzip', status => failingWithGzip(status, 'unavailable'), 503],
      ['500', status => failingWith(status, 'internal'), 500],
      ['502', status => failingWith(status, 'bad gateway'), 502],
      ['504', status => failingWith(status, 'timeout'), 504],
      ['429', status => failingWith(status, 'slow down'), 429],
      ['408', status => failingWith(status, 'request timeout'), 408]
    ]
    for (const [label, failure, status] of statuses) {
      for (const failures of [1, 2, 3]) {
        const server = await servedBy([...Array.from({ length: failures }, () => failure(status)), answering])
        const sleep = recordingSleep()
        const storage = await adapterWith({ sleep: sleep.resolving })

        const { data } = await storage.getObject(REFERENCE)
        const { body, error } = await readToTheEnd(data)

        expect(error, `${label} after ${failures} failures`).toBeUndefined()
        expect(body.equals(BODY), `${label} after ${failures} failures`).toBe(true)
        expect(sleep.delays, `${label} after ${failures} failures`).toEqual(BACKOFF.slice(0, failures))
        expect(server.requests.media, `${label} after ${failures} failures`).toBe(failures + 1)
        await server.stop()
      }
    }
    await nothingRaisedOutsideData()
  })

  it('GCP.STORAGE-14: retries connection errors before byte 1', async () => {
    const reset = await servedBy([resettingBeforeHeaders, resettingBeforeHeaders, answering])
    const resetSleep = recordingSleep()
    const resetStorage = await adapterWith({ sleep: resetSleep.resolving })

    const afterReset = await readToTheEnd((await resetStorage.getObject(REFERENCE)).data)

    expect(afterReset.error, 'ECONNRESET').toBeUndefined()
    expect(afterReset.body.equals(BODY), 'ECONNRESET').toBe(true)
    expect(resetSleep.delays, 'ECONNRESET').toEqual([500, 1000])
    expect(reset.requests.media, 'ECONNRESET').toBe(3)
    await reset.stop()

    const refused = await servedBy([answering])
    const refusedPort = await refused.port()
    const refusedSleep = recordingSleep()
    const refusedStorage = await adapterWith({
      sleep: async (ms, signal) => { await refusedSleep.resolving(ms, signal); await refused.listenAgain(refusedPort) }
    })
    const { data } = await refusedStorage.getObject(REFERENCE)
    await refused.stop()

    const afterRefusal = await readToTheEnd(data)

    expect(afterRefusal.error, 'ECONNREFUSED').toBeUndefined()
    expect(afterRefusal.body.equals(BODY), 'ECONNREFUSED').toBe(true)
    expect(refusedSleep.delays, 'ECONNREFUSED').toEqual([500])
    expect(refused.requests.media, 'ECONNREFUSED').toBe(1)
    await nothingRaisedOutsideData()
  })

  it('GCP.STORAGE-14, CONTRACT.STORAGE-15: fails with service error unchanged after 3 retries or on non-retriable status', async () => {
    const exhausted = await servedBy([failingWith(503, 'still unavailable')])
    const exhaustedSleep = recordingSleep()
    const afterRetries = await readToTheEnd((await (await adapterWith({ sleep: exhaustedSleep.resolving })).getObject(REFERENCE)).data)

    expect(afterRetries.body.length, '503').toBe(0)
    expect(afterRetries.error?.code, '503').toBe(503)
    expect(String(afterRetries.error?.message), '503').toContain('still unavailable')
    expect(exhaustedSleep.delays, '503').toEqual(BACKOFF)
    expect(exhausted.requests.media, '503').toBe(4)
    await exhausted.stop()

    const missing = await servedBy([failingWith(404, 'no such object'), answering])
    const missingSleep = recordingSleep()
    const afterNotFound = await readToTheEnd((await (await adapterWith({ sleep: missingSleep.resolving })).getObject(REFERENCE)).data)

    expect(afterNotFound.body.length, '404').toBe(0)
    expect(afterNotFound.error?.code, '404').toBe(404)
    expect(String(afterNotFound.error?.message), '404').toContain('no such object')
    expect(missingSleep.delays, '404').toEqual([])
    expect(missing.requests.media, '404').toBe(1)
    await nothingRaisedOutsideData()
  })

  it('GCP.STORAGE-14, CONTRACT.STORAGE-15: mid-body socket cut errors without retrying or truncating silently', async () => {
    const partial = BODY.subarray(0, 5000)
    const server = await servedBy([cuttingMidBody(partial), answering])
    const sleep = recordingSleep()
    const storage = await adapterWith({ sleep: sleep.resolving })

    const { body, error } = await readToTheEnd((await storage.getObject(REFERENCE)).data)

    expect(error?.code).toBe('ECONNRESET')
    expect(body.equals(partial)).toBe(true)
    expect(sleep.delays).toEqual([])
    expect(server.requests.media).toBe(1)
    await nothingRaisedOutsideData()
  })

  it('GCP.STORAGE-14: reading an object over 64 KB emits no process warning', async () => {
    const warnings: Error[] = []
    const recordWarning = (warning: Error): void => { warnings.push(warning) }
    process.on('warning', recordWarning)
    try {
      await servedBy([answering])
      const storage = await adapterWith({ sleep: recordingSleep().resolving })
      const { body } = await readToTheEnd((await storage.getObject(REFERENCE)).data)
      await pause(50)
      expect(body.equals(BODY)).toBe(true)
      expect(warnings).toEqual([])
    } finally {
      process.removeListener('warning', recordWarning)
    }
    await nothingRaisedOutsideData()
  })

  it('GCP.STORAGE-14: destroying data during retry backoff cancels further attempts', async () => {
    const server = await servedBy([failingWith(503, 'unavailable')])
    const sleep = recordingSleep()
    const storage = await adapterWith({ sleep: sleep.waiting })
    const data = (await storage.getObject(REFERENCE)).data as Readable
    data.on('error', () => {})
    data.on('data', () => {})

    await expect.poll(() => sleep.delays.length).toBe(1)
    expect(server.requests.media).toBe(1)

    data.destroy()
    await expect.poll(() => sleep.signals[0].aborted).toBe(true)
    sleep.releaseAll()
    await pause(200)

    expect(server.requests.media).toBe(1)
    await nothingRaisedOutsideData()
  })
})
