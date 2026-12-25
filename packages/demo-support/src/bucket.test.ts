import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { Socket } from 'node:net'
import { isImmutable, type Served } from './bucket.js'

describe('what may be cached without bound', () => {
  it('DEMOS.ARTIFACT-2: caches a publication forever', () => {
    expect(isImmutable('.genoacms/components/public/component-1/publication-1.json')).toBe(true)
  })

  it('DEMOS.ARTIFACT-2: caches a key file forever', () => {
    expect(isImmutable('.genoacms/keys/public/0123456789abcdef.json')).toBe(true)
  })

  it('DEMOS.ARTIFACT-2: never caches the key manifest', () => {
    expect(isImmutable('.genoacms/keys/public.json')).toBe(false)
  })

  it('DEMOS.ARTIFACT-2: does not cache a traversal out of the key files, or a key id of 15 or 17 characters', () => {
    expect(isImmutable('.genoacms/keys/public/../secrets.json')).toBe(false)
    expect(isImmutable('.genoacms/keys/public/0123456789abcde.json')).toBe(false)
    expect(isImmutable('.genoacms/keys/public/0123456789abcdef0.json')).toBe(false)
  })
})

describe('a storage outage', () => {
  const uncaught: unknown[] = []
  const record = (error: unknown): void => { uncaught.push(error) }
  const SIGNALS = ['uncaughtException', 'unhandledRejection'] as const
  const savedListeners = new Map<string, Array<(...args: any[]) => void>>()
  const sockets = new Set<Socket>()
  let savedEmulatorHost: string | undefined
  let server: Server | undefined

  const answeringEveryRequestWith503 = async (): Promise<void> => {
    server = createServer((_request, response) => {
      response.writeHead(503, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { code: 503, message: 'unavailable' } }))
    })
    server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
    await new Promise<void>(resolve => server?.listen(0, '127.0.0.1', resolve))
    process.env.STORAGE_EMULATOR_HOST = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  }

  beforeEach(() => {
    uncaught.length = 0
    savedEmulatorHost = process.env.STORAGE_EMULATOR_HOST
    vi.resetModules()
    for (const name of SIGNALS) {
      savedListeners.set(name, process.listeners(name) as Array<(...args: any[]) => void>)
      process.removeAllListeners(name)
      process.on(name, record)
    }
  })

  afterEach(async () => {
    for (const socket of sockets) socket.destroy()
    if (server?.listening === true) await new Promise<void>(resolve => server?.close(() => resolve()))
    server = undefined
    for (const name of SIGNALS) {
      process.removeListener(name, record)
      for (const listener of savedListeners.get(name) ?? []) process.on(name, listener)
    }
    if (savedEmulatorHost === undefined) delete process.env.STORAGE_EMULATOR_HOST
    else process.env.STORAGE_EMULATOR_HOST = savedEmulatorHost
  })

  it('DEMOS.ARTIFACT-2: answers a 503 from storage with 502 demo/unreachable, without crashing', async () => {
    await answeringEveryRequestWith503()
    const { serveArtifact } = await import('./bucket.js')

    let served: Served | undefined
    void serveArtifact('.genoacms/keys/public.json', { bucket: 'b' }).then(result => { served = result })
    await vi.waitFor(() => { expect(served !== undefined || uncaught.length > 0).toBe(true) }, { timeout: 4000 })
    await new Promise(resolve => setTimeout(resolve, 50))

    expect(uncaught).toEqual([])
    expect(served?.status).toBe(502)
    expect(served?.body).toMatch(/^demo\/unreachable:/)
  })
})
