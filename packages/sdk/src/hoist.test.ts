import { describe, it, expect } from 'vitest'
import { Verifier, UnreachableError, pageTreePath, publicationPath, type Source } from './verify/client.js'
import type { JsonValue } from './verify/canonical.js'
import type { ReadablePageNode } from './verify/pageTree.js'
import type { RenderOptions, Rendered } from './execute/render.js'
import type { Resolved } from './execute/resolve.js'
import * as keys from '../test/keyManifests.js'

interface HoistOptions {
  rootPublicKey: Uint8Array
  storage: Source
  documents?: Record<string, (id: string) => Promise<unknown>>
  platforms?: readonly string[]
  minimumRegistrySequence?: number
}
interface Genoa {
  verifier: Verifier
  pageTree: (name: string) => ReturnType<Verifier['pageTree']>
  resolve: (tree: ReadablePageNode) => Promise<Resolved>
  render: (tree: ReadablePageNode, options?: RenderOptions) => Promise<Rendered>
}

const HOIST_MODULE = './index.js'
const hoistGenoa = async (options: HoistOptions): Promise<Genoa> =>
  await ((await import(/* @vite-ignore */ HOIST_MODULE)) as { hoistGenoa: (options: HoistOptions) => Promise<Genoa> }).hoistGenoa(options)

const SIGNING_MS = 60_000
const root = keys.rootKeypair(1)
const current = keys.subordinateKeypair(2)
const currentId = keys.keyIdOf(current.publicKey)
const UID = 'component-1'
const PUBLICATION_ID = 'publication-1'
const ELSEWHERE_ID = 'publication-elsewhere'
const ELSEWHERE_PLATFORM = 'android-dex'

const manifest = () => keys.signedManifest(root, {
  sequence: 3,
  current: currentId,
  keys: [keys.entryOf(current, { createdAt: 1 })]
} as JsonValue)

const publication = {
  uid: UID,
  publicationId: PUBLICATION_ID,
  publisherId: 'user-1',
  publishedAt: 1_700_000_000_000,
  note: 'released',
  type: 'prebuilt',
  name: 'Hero',
  attributes: { r: { uid: 'r', schema: { title: 'Authors' } } },
  attributeOrder: ['r']
} as JsonValue

const builtElsewhere = {
  uid: UID,
  publicationId: ELSEWHERE_ID,
  publisherId: 'user-1',
  publishedAt: 1_700_000_000_000,
  note: 'released',
  type: 'dynamic',
  name: 'Hero',
  attributes: {},
  attributeOrder: [],
  executables: [{
    platform: ELSEWHERE_PLATFORM,
    executableCode: 'export default function component () { return 1 }',
    compiledAt: 1_700_000_001_000,
    ceilings: { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 }
  }]
} as JsonValue

const tree = {
  component: 'Hero',
  type: 'prebuilt',
  uid: UID,
  publicationId: PUBLICATION_ID,
  data: { Authors: [{ collection: 'authors', id: '1' }] }
} as JsonValue

const bucket = (): Record<string, unknown> => ({
  [keys.MANIFEST_PATH]: manifest(),
  [keys.keyFilePathOf(currentId)]: keys.keyFileOf(current),
  [pageTreePath('home')]: keys.signedBySubordinate(current, 'genoacms.pageTree.v1', tree),
  [publicationPath(UID, PUBLICATION_ID)]: keys.signedBySubordinate(current, 'genoacms.componentPublication.v1', publication),
  [publicationPath(UID, ELSEWHERE_ID)]: keys.signedBySubordinate(current, 'genoacms.componentPublication.v1', builtElsewhere)
})

const element = (name: string): Node => ({ nodeType: 1, nodeName: name, children: [] }) as unknown as Node

describe('hoisting the SDK', () => {
  it.fails('INI-1: hoisting verifies the key manifest before it answers', async () => {
    const { source, reads } = keys.recordingSource(bucket())

    const genoa = await hoistGenoa({ rootPublicKey: root.publicKey, storage: source, platforms: [ELSEWHERE_PLATFORM] })

    expect(genoa.verifier).toBeInstanceOf(Verifier)
    expect(reads).toEqual([keys.MANIFEST_PATH])
    expect(await genoa.verifier.registry()).toMatchObject({ valid: true, value: { sequence: 3, current: currentId } })
    expect(reads).toEqual([keys.MANIFEST_PATH])
    expect(await genoa.verifier.component({ uid: UID, publicationId: ELSEWHERE_ID, type: 'dynamic' }))
      .toMatchObject({ valid: true, value: { executable: { platform: ELSEWHERE_PLATFORM } } })
  }, SIGNING_MS)

  it.fails('INI-1: hoisting rejects an absent, unreachable or refused manifest', async () => {
    const { [keys.MANIFEST_PATH]: _manifest, ...withoutManifest } = bucket()
    const absent = keys.recordingSource(withoutManifest).source
    const outage = new Error('storage-down')
    const unreachable: Source = { read: async () => { throw outage } }
    const served = keys.recordingSource(bucket()).source

    const missing = await hoistGenoa({ rootPublicKey: root.publicKey, storage: absent }).catch((error: unknown) => error)
    const down = await hoistGenoa({ rootPublicKey: root.publicKey, storage: unreachable }).catch((error: unknown) => error)
    const refused = await hoistGenoa({ rootPublicKey: root.publicKey, storage: served, minimumRegistrySequence: 4 }).catch((error: unknown) => error)

    expect(missing).toBeInstanceOf(UnreachableError)
    expect(missing).toMatchObject({ reason: 'registry-absent' })
    expect(down).toBe(outage)
    expect(refused).toBeInstanceOf(Error)
    expect(refused).not.toBeInstanceOf(UnreachableError)
    expect((refused as Error).message).toBe('registry-rollback: sequence 3 is below 4')
  }, SIGNING_MS)

  it.fails('INI-1, FJ1b, RSL-3: a hoisted SDK renders a page with its documents', async () => {
    const { source } = keys.recordingSource(bucket())
    const ada = { name: 'Ada' }
    const requested: string[] = []
    const documents = { authors: async (id: string) => { requested.push(id); return ada } }
    let received: unknown[] = []

    const genoa = await hoistGenoa({ rootPublicKey: root.publicKey, storage: source, documents })
    const verdict = await genoa.pageTree('home')
    expect(verdict).toMatchObject({ valid: true })
    const page = (verdict as { valid: true, value: ReadablePageNode }).value
    const resolved = await genoa.resolve(page)
    expect(resolved.ok).toBe(true)
    expect((resolved as { ok: true, value: { values: unknown[] } }).value.values).toEqual([[ada]])
    expect(requested.splice(0)).toEqual(['1'])
    const rendered = await genoa.render(page, {
      components: { Hero: (...values: unknown[]) => { received = values; return element('ARTICLE') } }
    })

    expect(rendered.ok).toBe(true)
    expect(requested).toEqual(['1'])
    expect(received).toEqual([[ada]])
    expect((received[0] as unknown[])[0]).toBe(ada)
  }, SIGNING_MS)
})
