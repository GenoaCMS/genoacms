import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import canonicalize from 'canonicalize'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).spyableProviders)

interface BuildRecordModule {
  contentsDigest: (contents: Parsed) => string
  readBuildRecord: (name: string) => Promise<{ contentsDigest: string } | null>
  compositionBuildRecordPath: (name: string) => string
}

const load = async (): Promise<BuildRecordModule> =>
  await importModule<BuildRecordModule>('#lib/script/components/composition/buildRecord.server.js')

const recordPath = (name: string): string => `.genoacms/compositions/builds/${name}`

const text = (uid: string, value: string): Parsed => ({ uid, name: 'heading', type: 'string', value })
const slot = (uid: string, children: string[]): Parsed => ({ uid, name: 'children', type: 'components', value: children })

const contentsOf = ({ root = 'root', heading = 'first', order = ['a', 'b'] } = {}): Parsed => ({
  rootNodeUid: root,
  nodes: {
    root: { uid: 'root', entryReference: 'section', data: { s: slot('s', order) } },
    a: { uid: 'a', entryReference: 'card', data: { h: text('h', heading) } },
    b: { uid: 'b', entryReference: 'card', data: { h: text('h', 'other') } }
  }
})

const withNamesAndSchemas = (contents: Parsed): Parsed => ({
  ...contents,
  nodes: Object.fromEntries(Object.entries(contents.nodes as Record<string, Parsed>).map(([uid, node]) => [uid, {
    ...node,
    name: `name of ${uid}`,
    data: Object.fromEntries(Object.entries(node.data as Record<string, Parsed>)
      .map(([key, data]) => [key, { ...data, schema: { title: data.name } }]))
  }]))
})

const hexDigestOfJCS = (form: Parsed): string =>
  createHash('sha256').update(canonicalize(form) as string, 'utf8').digest('hex')

beforeEach(() => { memory.clear() })
afterEach(() => { vi.restoreAllMocks() })

describe('the digest of a composition\'s contents', () => {
  it('COMPONENTS.PREVIEW-5: the digest is of the contents in their stored form', async () => {
    const { contentsDigest } = await load()

    const digest = contentsDigest(withNamesAndSchemas(contentsOf()))

    expect(digest).toBe(hexDigestOfJCS(contentsOf()))
  })

  it('COMPONENTS.PREVIEW-5: a change of any value changes the digest', async () => {
    const { contentsDigest } = await load()

    const digests = [
      contentsOf(), contentsOf({ heading: 'second' }), contentsOf({ order: ['b', 'a'] }), contentsOf({ root: 'a' })
    ].map(contentsDigest)

    expect(new Set(digests).size).toBe(4)
  })
})

describe('the build record', () => {
  it('COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-5: a record that cannot be used is no record', async () => {
    const { readBuildRecord } = await load()
    memory.set(recordPath('unparsed'), 'not json')
    memory.set(recordPath('empty'), '{}')
    memory.set(recordPath('short'), '{ "contentsDigest": "ABC" }')

    for (const name of ['unparsed', 'empty', 'short']) expect(await readBuildRecord(name), name).toBeNull()
  })

  it('COMPONENTS.COMPOSITION-11, COMPONENTS.PREVIEW-5: a composition name is appended to the path as given', async () => {
    const { compositionBuildRecordPath } = await load()

    const paths = ['..home', 'home.', 'a b'].map(compositionBuildRecordPath)

    expect(paths).toEqual(['.genoacms/compositions/builds/..home', '.genoacms/compositions/builds/home.', '.genoacms/compositions/builds/a b'])
  })

  it('COMPONENTS.PREVIEW-5: a failure to read the record propagates', async () => {
    const { readBuildRecord } = await load()
    const outage = new Error('storage/unavailable')
    vi.spyOn(memoryProviders, 'getObject').mockRejectedValue(outage)

    await expect(readBuildRecord('home')).rejects.toBe(outage)
  })
})
