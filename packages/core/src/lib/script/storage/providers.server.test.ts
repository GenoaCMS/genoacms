import { describe, it, expect, vi } from 'vitest'
import { importModule } from '#lib/script/testing/requests.js'
import * as providers from './providers.server'

const { failures, storageForBucket } = vi.hoisted(() => {
  const METHODS = [
    'getObject', 'uploadObject', 'moveObject', 'deleteObject', 'getSignedURL', 'getPublicURL',
    'listDirectory', 'createDirectory', 'moveDirectory', 'deleteDirectory'
  ]
  const failures = new Map(METHODS.map(method => [method, new Error(`${method} failed`)]))
  const failingAdapter = Object.fromEntries(METHODS.map(method => [method, async () => { throw failures.get(method) }]))
  return { failures, storageForBucket: vi.fn(async (): Promise<unknown> => failingAdapter) }
})

vi.mock('#lib/script/host.server.js', () => ({ host: { storageForBucket } }))

const reference = { bucket: 'b', name: 'x' }

const calls: Record<keyof typeof providers, () => Promise<unknown>> = {
  getObject: async () => await providers.getObject(reference),
  uploadObject: async () => await providers.uploadObject(reference, 'text'),
  moveObject: async () => await providers.moveObject(reference, 'y'),
  deleteObject: async () => await providers.deleteObject(reference),
  getSignedURL: async () => await providers.getSignedURL(reference, new Date(0)),
  getPublicURL: async () => await providers.getPublicURL(reference),
  listDirectory: async () => await providers.listDirectory(reference),
  createDirectory: async () => await providers.createDirectory(reference),
  moveDirectory: async () => await providers.moveDirectory(reference, 'y/'),
  deleteDirectory: async () => await providers.deleteDirectory(reference)
}

describe('the storage providers', () => {
  it('AGENT.ENDPOINT-4: a failure of any storage call is noted for storage', async () => {
    const { failingServiceOf } = await importModule('#lib/script/failingService.server.js')

    expect(Object.keys(calls).sort()).toEqual(Object.keys(providers).sort())
    for (const [method, call] of Object.entries(calls)) {
      const failure = failures.get(method)
      await expect(call(), method).rejects.toBe(failure)
      expect(failingServiceOf(failure), method).toBe('storage service')
    }
  })

  it('AGENT.ENDPOINT-4: an adapter that cannot be resolved is noted as configuration', async () => {
    const { failingServiceOf } = await importModule('#lib/script/failingService.server.js')
    const failure = new Error('the secret store refused')
    storageForBucket.mockRejectedValueOnce(failure)

    await expect(providers.getObject(reference)).rejects.toBe(failure)

    expect(failingServiceOf(failure)).toBe('configuration')
  })
})
