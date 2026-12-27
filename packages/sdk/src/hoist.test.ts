import { describe, it, expect, vi, afterEach } from 'vitest'
import { JSDOM } from 'jsdom'
import { Verifier, UnreachableError, compositionTreePath, publicationPath, type Source } from './verify/client.js'
import type { JsonValue } from './verify/canonical.js'
import { hoistGenoa, defineRenderer } from './index.js'
import * as packageRoot from './index.js'
import * as keys from '../test/keyManifests.js'
import { dynamicNode, compositionOf } from '../test/compositions.js'
import { BRIDGE_URL, bridgeCallerNode } from '../test/bridgeComponent.js'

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
  attributes: { r: { uid: 'r', name: 'authors', schema: { title: 'Authors' } } },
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
    encoding: 'text', platformBound: true, compiledAt: 1_700_000_001_000,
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
  [compositionTreePath('home')]: keys.signedBySubordinate(current, 'genoacms.compositionTree.v1', tree),
  [publicationPath(UID, PUBLICATION_ID)]: keys.signedBySubordinate(current, 'genoacms.componentPublication.v1', publication),
  [publicationPath(UID, ELSEWHERE_ID)]: keys.signedBySubordinate(current, 'genoacms.componentPublication.v1', builtElsewhere)
})

const element = (name: string): Node => ({ nodeType: 1, nodeName: name, children: [] }) as unknown as Node

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('hoisting the SDK', () => {
  it('SDK.INIT-1, SDK.J-1b: hoisting verifies the key manifest before it answers', async () => {
    const { source, reads } = keys.recordingSource(bucket())

    const genoa = await hoistGenoa({ rootPublicKey: root.publicKey, storage: source, platforms: [ELSEWHERE_PLATFORM] })

    expect(genoa.verifier).toBeInstanceOf(Verifier)
    expect(reads).toEqual([keys.MANIFEST_PATH])
    expect(await genoa.verifier.registry()).toMatchObject({ valid: true, value: { sequence: 3, current: currentId } })
    expect(reads).toEqual([keys.MANIFEST_PATH])
    expect(await genoa.verifier.component({ uid: UID, publicationId: ELSEWHERE_ID, type: 'dynamic' }))
      .toMatchObject({ valid: true, value: { executable: { platform: ELSEWHERE_PLATFORM } } })
  }, SIGNING_MS)

  it('SDK.INIT-1: no export and no member of the hoist names a page', async () => {
    const { source } = keys.recordingSource(bucket())

    const genoa = await hoistGenoa({ rootPublicKey: root.publicKey, storage: source })
    const names = [
      ...Object.keys(packageRoot),
      ...Object.keys(genoa),
      ...Object.keys(genoa.verifier),
      ...Object.getOwnPropertyNames(Verifier.prototype)
    ]

    expect(names.filter(name => /page/i.test(name))).toEqual([])
  }, SIGNING_MS)

  it('SDK.INIT-1: a reading hoist rejects an absent, unreachable or refused manifest', async () => {
    const { [keys.MANIFEST_PATH]: _manifest, ...withoutManifest } = bucket()
    const absent = keys.recordingSource(withoutManifest).source
    const outage = new Error('storage-down')
    const unreachable: Source = { read: async () => { throw outage } }
    const served = keys.recordingSource(bucket()).source
    const forged = keys.recordingSource({
      ...bucket(),
      [keys.MANIFEST_PATH]: keys.signedByRoot(keys.rootKeypair(9), keys.MANIFEST_TYPE, manifest().payload)
    }).source

    const missing = await hoistGenoa({ rootPublicKey: root.publicKey, storage: absent }).catch((error: unknown) => error)
    const down = await hoistGenoa({ rootPublicKey: root.publicKey, storage: unreachable }).catch((error: unknown) => error)
    const refused = await hoistGenoa({ rootPublicKey: root.publicKey, storage: served, minimumRegistrySequence: 4 }).catch((error: unknown) => error)

    const wronglySigned = await hoistGenoa({ rootPublicKey: root.publicKey, storage: forged }).catch((error: unknown) => error)

    expect(wronglySigned).toBeInstanceOf(Error)
    expect((wronglySigned as Error).message).toBe('envelope-signature-invalid')
    expect(missing).toBeInstanceOf(UnreachableError)
    expect(missing).toMatchObject({ reason: 'registry-absent' })
    expect(down).toBe(outage)
    expect(refused).toBeInstanceOf(Error)
    expect(refused).not.toBeInstanceOf(UnreachableError)
    expect((refused as Error).message).toBe('registry-rollback: sequence 3 is below 4')
  }, SIGNING_MS)

  it('SDK.INIT-1, SDK.J-1b, SDK.RESOLVE-3: a hoisted SDK renders a composition with its documents', async () => {
    const { source } = keys.recordingSource(bucket())
    const ada = { name: 'Ada' }
    const requested: string[] = []
    const documents = { authors: async (id: string) => { requested.push(id); return ada } }
    let received: unknown[] = []
    const components = { Hero: (...args: unknown[]) => { received = args; return element('ARTICLE') } }

    const genoa = await hoistGenoa({ rootPublicKey: root.publicKey, storage: source, documents, components } as never) as any
    const composition = await genoa.composition('home')
    expect(composition).toMatchObject({ ok: true })
    expect(composition.root.values).toEqual({ authors: [ada] })
    expect(requested.splice(0)).toEqual(['1'])
    const rendered = await genoa.render(composition)

    expect(rendered.ok).toBe(true)
    expect(requested).toEqual([])
    expect(received).toEqual([{ authors: [ada] }])
    expect((received[0] as { authors: unknown[] }).authors[0]).toBe(ada)
  }, SIGNING_MS)

  it('SDK.INIT-1, SDK.J-1a: a reading hoist verifies the manifest before it answers', async () => {
    const { source } = keys.recordingSource(bucket())
    let delivered = false
    const slow: Source = {
      read: async path => {
        const text = await source.read(path)
        if (path === keys.MANIFEST_PATH) {
          await new Promise(resolve => setTimeout(resolve, 10))
          delivered = true
        }
        return text
      }
    }

    const genoa = await hoistGenoa({ rootPublicKey: root.publicKey, storage: slow }) as any

    expect(delivered).toBe(true)
    expect(typeof genoa.composition).toBe('function')
    expect(typeof genoa.render).toBe('function')
    expect(typeof genoa.view).toBe('function')
    expect(genoa.verifier).toBeInstanceOf(Verifier)
  }, SIGNING_MS)

  it('SDK.INIT-1, SDK.J-1c: a rendering hoist reads nothing and has no composition', async () => {
    const network = vi.fn()
    vi.stubGlobal('fetch', network)

    const genoa = await hoistGenoa({ components: { Hero: () => element('DIV') } } as never) as any

    expect(typeof genoa.render).toBe('function')
    expect(typeof genoa.view).toBe('function')
    expect(genoa).not.toHaveProperty('composition')
    expect(genoa).not.toHaveProperty('verifier')
    expect(network).not.toHaveBeenCalled()
  })

  it('SDK.INIT-1: half a configuration is refused', async () => {
    const { source } = keys.recordingSource(bucket())
    const message = 'rootPublicKey and storage are given together or not at all'

    for (const options of [{ storage: source }, { rootPublicKey: root.publicKey }]) {
      const failure = await hoistGenoa(options as never).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(TypeError)
      expect((failure as Error).message).toBe(message)
    }
  }, SIGNING_MS)

  it('SDK.INIT-1, SDK.PREVIEW-2: only a reading hoist has preview', async () => {
    const { source } = keys.recordingSource(bucket())

    const reading = await hoistGenoa({ rootPublicKey: root.publicKey, storage: source }) as any
    const rendering = await hoistGenoa({} as never) as any

    expect(typeof reading.ondraft).toBe('function')
    expect(typeof rendering.ondraft).toBe('function')
    expect(typeof reading.preview).toBe('function')
    expect(rendering).not.toHaveProperty('preview')
  }, SIGNING_MS)
})

describe('observing the selection after hoisting', () => {
  const ORIGIN = 'https://cms.example.com'
  const PROTOCOL = 'genoacms.preview.v1'

  it('SDK.INIT-1, SDK.PREVIEW-6: rendering hoist returns undefined from selectedNode and never calls onselection', async () => {
    const genoa = await hoistGenoa({} as never) as any
    const listener = vi.fn()

    expect(genoa.selectedNode('home')).toBeUndefined()
    const stop: () => void = genoa.onselection('home', listener)

    expect(() => { stop(); stop() }).not.toThrow()
    expect(listener).not.toHaveBeenCalled()
  })

  it('SDK.INIT-1, SDK.PREVIEW-6: onselection registered before preview receives highlights once opened', async () => {
    const { source } = keys.recordingSource(bucket())
    const framed = Object.assign(new EventTarget(), { parent: { postMessage: vi.fn() }, postMessage: vi.fn() })
    vi.stubGlobal('window', framed)
    const genoa = await hoistGenoa({ rootPublicKey: root.publicKey, storage: source } as never) as any
    const listener = vi.fn()
    genoa.onselection('home', listener)
    genoa.preview({ origin: ORIGIN })

    const data = { protocol: PROTOCOL, kind: 'highlight', composition: 'home', nodeUid: 'n1' }
    framed.dispatchEvent(Object.assign(new Event('message'), { data, origin: ORIGIN, source: framed.parent }))

    expect(listener.mock.calls.map(([nodeUid]) => nodeUid)).toEqual(['n1'])
    expect(genoa.selectedNode('home')).toBe('n1')
  }, SIGNING_MS)
})

describe('grants to components written in the CMS', () => {
  const newDocument = (): Document => new JSDOM('<!doctype html><body></body>').window.document
  const answering = () => vi.fn(async (_url: string, _init?: unknown) => ({}))
  const hoisted = async (options: Record<string, unknown> = {}) => await hoistGenoa(options as never) as any

  it('SDK.INIT-2, SDK.RENDER-2: a dynamic component has no network unless granted', async () => {
    const caller = await bridgeCallerNode()
    const network = answering()
    vi.stubGlobal('fetch', network)
    vi.stubGlobal('document', newDocument())

    for (const grants of [undefined, { fetch: false }]) {
      const genoa = await hoisted(grants === undefined ? {} : { grants })

      expect(await genoa.render(compositionOf(caller)))
        .toMatchObject({ ok: false, reason: expect.stringContaining('NoNetwork') })
    }
    expect(network).not.toHaveBeenCalled()
  })

  it('SDK.INIT-2: fetch true grants the environment\'s fetch, and a function grants itself', async () => {
    const caller = await bridgeCallerNode()
    const environment = answering()
    const granted = answering()
    vi.stubGlobal('fetch', environment)
    vi.stubGlobal('document', newDocument())

    const open = await hoisted({ grants: { fetch: true } })
    expect(await open.render(compositionOf(caller))).toMatchObject({ ok: true, failures: [] })
    expect(environment).toHaveBeenCalledTimes(1)
    expect(environment.mock.calls[0][0]).toBe(BRIDGE_URL)

    const routed = await hoisted({ grants: { fetch: granted } })
    expect(await routed.render(compositionOf(caller))).toMatchObject({ ok: true, failures: [] })
    expect(granted).toHaveBeenCalledTimes(1)
    expect(granted.mock.calls[0][0]).toBe(BRIDGE_URL)
    expect(environment).toHaveBeenCalledTimes(1)
  })

  it('SDK.INIT-2, SDK.RENDER-2: a granted document owns the rendered nodes', async () => {
    vi.stubGlobal('document', newDocument())
    const granted = newDocument()
    const genoa = await hoisted({
      grants: { document: granted },
      loader: async () => ({
        default: (_net: unknown, _bridge: unknown, dom: { element: (tag: string) => Element }) => dom.element('div')
      })
    })

    const rendered = await genoa.render(compositionOf(dynamicNode('Box')))

    expect(rendered).toMatchObject({ ok: true })
    expect(rendered.value.ownerDocument).toBe(granted)
  })

  it('SDK.INIT-2: a passthrough of one call is shallow-merged over the hoisted one', async () => {
    const hoistedPassthrough = { a: 1, b: 1, c: { x: 1, y: 1 } }
    const original = structuredClone(hoistedPassthrough)
    const received: unknown[] = []
    const genoa = await hoisted({
      grants: { passthrough: hoistedPassthrough },
      loader: async () => ({ default: (...args: unknown[]) => { received.push(args.at(-1)); return element('DIV') } })
    })
    const composition = compositionOf(dynamicNode('Box'))

    await genoa.render(composition, { passthrough: { b: 2, c: { x: 2 } } })
    await genoa.render(composition)

    expect(received).toHaveLength(2)
    expect(received[0]).toEqual({ a: 1, b: 2, c: { x: 2 } })
    expect(received[1]).toBe(hoistedPassthrough)
    expect(hoistedPassthrough).toEqual(original)
  })
})

describe('other runtimes at the hoist', () => {
  const WEB = 'web-esmodule'
  const WASM_ID = 'publication-wasm'

  const wasmPublication = {
    uid: UID,
    publicationId: WASM_ID,
    publisherId: 'user-1',
    publishedAt: 1_700_000_000_000,
    note: 'released',
    type: 'dynamic',
    name: 'Canvas',
    attributes: {},
    attributeOrder: [],
    executables: [{
      platform: 'wasm',
      executableCode: 'AGFzbQEAAAA=',
      encoding: 'base64',
      platformBound: false,
      compiledAt: 1_700_000_001_000,
      ceilings: { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 }
    }]
  } as JsonValue

  const wasmBucket = (): Record<string, unknown> => ({
    ...bucket(),
    [publicationPath(UID, WASM_ID)]: keys.signedBySubordinate(current, 'genoacms.componentPublication.v1', wasmPublication),
    [compositionTreePath('pixels')]: keys.signedBySubordinate(current, 'genoacms.compositionTree.v1', {
      component: 'Canvas', type: 'dynamic', uid: UID, publicationId: WASM_ID, data: {}
    } as JsonValue)
  })

  const reading = async (options: Record<string, unknown>) =>
    await hoistGenoa({ rootPublicKey: root.publicKey, storage: keys.recordingSource(wasmBucket()).source, ...options } as never) as any

  const canvas = (_node: unknown, { document }: { document: Document }): Element => document.createElement('canvas')

  const renderer = () => defineRenderer({
    components: {}, mount: () => {}, runtimes: { wasm: 'PixelCanvas' }, mountRuntime: () => {}
  } as never)

  const read = { ok: true, root: { executable: { platform: 'wasm' } } }
  const unread = {
    ok: false,
    kind: 'refused',
    reason: `publication-unsupported-platform: this SDK runs ${WEB}, and this publication was built for wasm`
  }

  const readsAs = async (options: () => Record<string, unknown>, expected: object) => {
    const genoa = await reading(options())

    expect(await genoa.composition('pixels')).toMatchObject(expected)
  }

  it.each([
    { name: 'none', options: () => ({}), expected: unread },
    { name: 'an entry for web-esmodule', options: () => ({ runtimes: { [WEB]: canvas } }), expected: unread },
    { name: 'one that is undefined', options: () => ({ runtimes: { wasm: undefined } }), expected: unread },
    { name: 'platforms given', options: () => ({ platforms: [WEB, 'wasm'] }), expected: read }
  ])('SDK.INIT-1, SDK.RESOLVE-5: the platforms follow the runtimes: $name', async ({ options, expected }) => {
    await readsAs(options, expected)
  }, SIGNING_MS)

  it.fails.each([
    { name: 'wasm', options: () => ({ runtimes: { wasm: canvas } }), expected: read },
    { name: "a renderer's", options: () => ({ components: renderer() }), expected: read }
  ])('SDK.INIT-1, SDK.RESOLVE-5: the platforms follow the runtimes: $name', async ({ options, expected }) => {
    await readsAs(options, expected)
  }, SIGNING_MS)

  it.fails('SDK.RENDER-4: runtimes beside a renderer', async () => {
    const hoisting = hoistGenoa({ components: renderer(), runtimes: { wasm: canvas } } as never)

    const failure = await hoisting.catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(TypeError)
    expect((failure as Error).message).toBe('a renderer brings its own runtimes')
  })

  it.fails('SDK.INIT-1: a hoist for rendering alone runs what a server read', async () => {
    const server = await reading({ platforms: [WEB, 'wasm'] })
    const sent = JSON.parse(JSON.stringify(await server.composition('pixels')))
    const document = new JSDOM('<!doctype html><body></body>').window.document
    const browser = await hoistGenoa({ runtimes: { wasm: canvas }, grants: { document } } as never) as any

    const rendered = await browser.render(sent)

    expect(rendered).toMatchObject({ ok: true, failures: [] })
    expect(rendered.value.nodeName).toBe('CANVAS')
  }, SIGNING_MS)
})
