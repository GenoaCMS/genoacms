import { describe, it, expect, vi, beforeEach } from 'vitest'
import { memory } from '#lib/script/testing/memoryStorage.js'

const hooks = vi.hoisted(() => ({
  failRead: undefined as undefined | Error
}))

vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  return {
    ...memoryProviders,
    getObject: async (reference: Parameters<typeof memoryProviders.getObject>[0]) => {
      if (hooks.failRead !== undefined) throw hooks.failRead
      return await memoryProviders.getObject(reference)
    }
  }
})

const { readPublicationEnvelope, publishedPublicationPath } = await import('./io.server')

beforeEach(() => {
  memory.clear()
  hooks.failRead = undefined
})

describe('readPublicationEnvelope', () => {
  it('COMPONENTS.PUBLICATION-2: returns the stored envelope when present and valid JSON', async () => {
    const envelope = { type: 'genoacms.componentPublication.v1', payload: { uid: 'c1', publicationId: 'p1' } }
    memory.set(publishedPublicationPath('c1', 'p1'), JSON.stringify(envelope))

    expect(await readPublicationEnvelope('c1', 'p1')).toEqual(envelope)
  })

  it('COMPONENTS.PUBLICATION-2: returns null when the envelope is absent or not JSON', async () => {
    expect(await readPublicationEnvelope('c1', 'missing')).toBeNull()

    memory.set(publishedPublicationPath('c1', 'broken'), 'not json {')
    expect(await readPublicationEnvelope('c1', 'broken')).toBeNull()
  })

  it('COMPONENTS.PUBLICATION-2: propagates storage outages instead of reporting the envelope absent', async () => {
    const outage = new Error('storage/unavailable')
    hooks.failRead = outage

    await expect(readPublicationEnvelope('c1', 'p1')).rejects.toBe(outage)
  })
})
