import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { CRC32C } from '@google-cloud/storage'
import type { Adapter } from '@genoacms/contracts/storage'
import runtime from './runtime.js'

type Reply = (response: ServerResponse) => void
type Payload = Parameters<Adapter['uploadObject']>[1]

const REFERENCE = { bucket: 'b', name: 'o/n.txt' }
const TEXT = 'žltý kôň '.repeat(20_000)

const unavailable: Reply = (response) => {
  response.writeHead(503, { 'content-type': 'application/json' })
  response.end(JSON.stringify({ error: { code: 503, message: 'unavailable' } }))
}
const dropping: Reply = (response) => { response.socket?.destroy() }

const checksumOf = (body: Buffer): string => {
  const checksum = new CRC32C()
  checksum.update(body)
  return checksum.toString()
}

const sockets = new Set<Socket>()
let server: Server | undefined
let savedEmulatorHost: string | undefined

/** Meets the first `failures` requests with `failure`, then takes resumable uploads. */
async function storageFailing (failures: number, failure: Reply) {
  const seen = { requests: 0, stored: [] as Buffer[] }
  const accept = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const body = await buffer(request)
    if (request.method === 'POST') {
      response.writeHead(200, { location: `${process.env.STORAGE_EMULATOR_HOST}/session` }).end()
      return
    }
    seen.stored.push(body)
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ name: REFERENCE.name, size: body.length, crc32c: checksumOf(body) }))
  }
  const listening = createServer((request, response) => {
    seen.requests++
    if (seen.requests <= failures) {
      request.resume()
      failure(response)
      return
    }
    void accept(request, response)
  })
  listening.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
  await new Promise<void>(resolve => listening.listen(0, '127.0.0.1', resolve))
  server = listening
  process.env.STORAGE_EMULATOR_HOST = `http://127.0.0.1:${(listening.address() as AddressInfo).port}`
  return seen
}

async function stopServer (): Promise<void> {
  for (const socket of sockets) socket.destroy()
  const stopping = server
  server = undefined
  if (stopping !== undefined) await new Promise<void>(resolve => { stopping.close(() => { resolve() }) })
}

async function skippingBackoff<T> (work: Promise<T>): Promise<PromiseSettledResult<T>> {
  let outcome: PromiseSettledResult<T> | undefined
  void Promise.allSettled([work]).then(([settled]) => { outcome = settled })
  while (outcome === undefined) {
    await vi.advanceTimersByTimeAsync(100)
    await new Promise(resolve => setImmediate(resolve))
  }
  return outcome
}

async function writeIfAbsent (payload: Payload): Promise<PromiseSettledResult<void>> {
  const storage = await runtime.create({ projectId: 'p' }, { name: 'a', resources: ['b'] })
  return await skippingBackoff(storage.uploadObject(REFERENCE, payload, { ifAbsent: true }))
}

beforeEach(() => {
  savedEmulatorHost = process.env.STORAGE_EMULATOR_HOST
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(async () => {
  vi.useRealTimers()
  await stopServer()
  if (savedEmulatorHost === undefined) delete process.env.STORAGE_EMULATOR_HOST
  else process.env.STORAGE_EMULATOR_HOST = savedEmulatorHost
})

const PAYLOADS: Array<[string, () => Payload, Buffer]> = [
  ['a string', () => TEXT, Buffer.from(TEXT)],
  ['a buffer', () => Buffer.from(TEXT), Buffer.from(TEXT)],
  ['a stream', () => Readable.from([Buffer.from(TEXT)]), Buffer.from(TEXT)],
  ['an empty string', () => '', Buffer.alloc(0)]
]

describe('writing an object conditionally while Cloud Storage fails', () => {
  it.each([
    ['answers 503', unavailable, 503],
    ['drops the connection', dropping, 'ECONNRESET']
  ])('GCP.STORAGE-6: a conditional write asks an unavailable service 4 times, then rejects with its error (it %s)', async (_case, failure, code) => {
    for (const [name, payload] of PAYLOADS) {
      const seen = await storageFailing(Infinity, failure)
      expect(await writeIfAbsent(payload()), name).toMatchObject({ status: 'rejected', reason: { code } })
      expect(seen.requests, name).toBe(4)
      await stopServer()
    }
  })

  it.each(PAYLOADS)('GCP.STORAGE-6: a conditional write that succeeds on a later attempt stores the data once, whole (%s)', async (_name, payload, expected) => {
    const seen = await storageFailing(1, unavailable)
    expect(await writeIfAbsent(payload())).toMatchObject({ status: 'fulfilled' })
    expect(seen.stored.map(body => body.equals(expected))).toEqual([true])
  })
})
