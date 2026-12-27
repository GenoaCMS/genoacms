import { describe, it, expect, vi } from 'vitest'
import { ObjectNotFoundError, PreconditionFailedError } from '@genoacms/contracts/storage'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { entryPath, headerPath } from '#lib/script/testing/componentStorage.js'
import { importModule } from '#lib/script/testing/requests.js'

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)

const { bucket } = memory

const absentCompositionOfCore = async (): Promise<(error: unknown) => string | undefined> =>
  (await importModule('#lib/script/components/composition/composition.server.js')).absentCompositionOf

const fromAnotherCopy = (reference: { bucket: string, name: string }): Error =>
  Object.assign(new Error('missing'), { name: 'ObjectNotFoundError', reference })

describe('a missing composition', () => {
  it('AGENT.TOOL-8: a missing composition entry names its composition', async () => {
    const absentCompositionOf = await absentCompositionOfCore()

    expect(absentCompositionOf(new ObjectNotFoundError({ bucket, name: entryPath('home') }))).toBe('home')
    expect(absentCompositionOf(fromAnotherCopy({ bucket, name: entryPath('a.b') }))).toBe('a.b')
  })

  it('AGENT.TOOL-8: any other missing object is no missing composition', async () => {
    const absentCompositionOf = await absentCompositionOfCore()

    for (const error of [
      new ObjectNotFoundError({ bucket, name: headerPath('c1') }),
      new ObjectNotFoundError({ bucket: 'genoacms-public', name: entryPath('home') }),
      new PreconditionFailedError({ bucket, name: entryPath('home') }, 'object already exists')
    ]) expect(absentCompositionOf(error), error.message).toBeUndefined()
  })
})
