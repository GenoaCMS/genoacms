import { describe, it, expect, vi } from 'vitest'
import { JSDOM } from 'jsdom'
import { UnreachableError, compositionTreePath, publicationPath, keyFilePath, type Source } from './verify/client.js'
import type { JsonValue } from './verify/canonical.js'
import { hoistGenoa } from './index.js'
import * as keys from '../test/keyManifests.js'

/** SDK.RESOLVE-4: reading a composition by name into one result of plain data. */

const SIGNING_MS = 60_000
const COMPOSITION = 'home'
const PUBLICATION_ID = 'publication-1'
const root = keys.rootKeypair(1)
const current = keys.subordinateKeypair(2)
const currentId = keys.keyIdOf(current.publicKey)

const manifest = () => keys.signedManifest(root, {
  sequence: 3,
  current: currentId,
  keys: [keys.entryOf(current, { createdAt: 1 })]
} as JsonValue)

const publication = (uid: string, name: string, props: Array<[string, string]>, over: Record<string, unknown> = {}) => ({
  uid,
  publicationId: PUBLICATION_ID,
  publisherId: 'user-1',
  publishedAt: 1_700_000_000_000,
  note: 'released',
  type: 'prebuilt',
  name,
  attributes: Object.fromEntries(props.map(([prop, title]) => [prop, { uid: prop, name: prop, schema: { title } }])),
  attributeOrder: props.map(([prop]) => prop),
  ...over
})

const GALLERY = publication('gallery', 'Gallery', [['title', 'Title'], ['authors', 'Authors'], ['start', 'Start'], ['end', 'End']])
const CARD = publication('card', 'Card', [['label', 'Label']])
const BADGE = publication('badge', 'Badge', [['text', 'Text']], {
  type: 'dynamic',
  executables: [{
    platform: 'web-esmodule',
    executableCode: 'export default function component () {}',
    encoding: 'text', platformBound: true, compiledAt: 1_700_000_001_000,
    ceilings: { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 }
  }]
})

const node = (of: { uid: string, name: string, type: string }, data: Record<string, unknown>) =>
  ({ component: of.name, type: of.type, uid: of.uid, publicationId: PUBLICATION_ID, data })

const reference = (id: string) => ({ collection: 'authors', id })

const TREE = node(GALLERY, {
  Title: 'Voyage',
  Authors: [reference('a1'), reference('a2')],
  Start: [node(CARD, { Label: 'one' }), node(BADGE, { Text: 'new' })],
  End: [node(CARD, { Label: 'two' })]
})

const signed = (type: string, payload: unknown) => keys.signedBySubordinate(current, type, payload as JsonValue)
const signedPublication = (of: { uid: string }) => signed('genoacms.componentPublication.v1', of)

const bucket = (): Record<string, unknown> => ({
  [keys.MANIFEST_PATH]: manifest(),
  [keys.keyFilePathOf(currentId)]: keys.keyFileOf(current),
  [compositionTreePath(COMPOSITION)]: signed('genoacms.compositionTree.v1', TREE),
  [publicationPath('gallery', PUBLICATION_ID)]: signedPublication(GALLERY),
  [publicationPath('card', PUBLICATION_ID)]: signedPublication(CARD),
  [publicationPath('badge', PUBLICATION_ID)]: signedPublication(BADGE)
})

const author = (id: string) => ({ id, name: `author ${id}`, component: 'Card', values: [], slots: [] })
const authors = async (id: string) => author(id)

const tampered = (envelope: unknown): unknown => {
  const { payload, ...rest } = envelope as { payload: Record<string, unknown> }
  return { ...rest, payload: { ...payload, note: 'tampered' } }
}

const reading = async (storage: Source, documents: Record<string, (id: string) => Promise<unknown>> = { authors }) =>
  await hoistGenoa({ rootPublicKey: root.publicKey, storage, documents }) as any

/** A `Source` over the bucket that answers `failing` for one path. */
const failingAt = (path: string, failing: () => string): Source => {
  const { source } = keys.recordingSource(bucket())
  return { read: async asked => asked === path ? failing() : await source.read(asked) }
}

const throwing = (error: unknown) => (): never => { throw error }

const failed = (kind: string, reason: string) => ({ ok: false, name: COMPOSITION, kind, reason })

/** Prebuilt components building plain DOM in `host`, recording what `authors` they were given. */
const domComponents = (host: Document, seen: unknown[]) => {
  const element = (tag: string, ...children: Array<Node | string>): Element => {
    const built = host.createElement(tag)
    built.append(...children)
    return built
  }
  return {
    Gallery: (props: { title: string, authors: Array<{ name: string }>, start: Node[], end: Node[] }) => {
      seen.push(props.authors)
      const names = props.authors.map(one => one.name).join(', ')
      return element('section', element('h1', props.title), element('p', names), ...props.start, ...props.end)
    },
    Card: (props: { label: string }) => element('article', props.label)
  }
}

const badgeLoader = async () => ({
  default: (
    text: string, _net: unknown, _bridge: unknown,
    dom: { element: (tag: string) => Element, text: (value: string) => Text }
  ) => {
    const badge = dom.element('b')
    badge.appendChild(dom.text(text))
    return badge
  }
})

const MARKUP = '<section><h1>Voyage</h1><p>author a1, author a2</p><article>one</article><b>new</b><article>two</article></section>'

describe('reading a composition by name', () => {
  it('SDK.RESOLVE-4, SDK.RESOLVE-1, SDK.J-1c: a composition is plain data that renders after a JSON round trip', async () => {
    const genoa = await reading(keys.recordingSource(bucket()).source)

    const composition = await genoa.composition(COMPOSITION)
    const received = JSON.parse(JSON.stringify(composition))

    expect(composition).toMatchObject({ ok: true, name: COMPOSITION, root: { slots: ['start', 'end'] } })
    expect(received).toEqual(composition)

    const host = new JSDOM('<!doctype html><body></body>').window.document
    const seen: unknown[] = []
    const renderer = await hoistGenoa({
      components: domComponents(host, seen), grants: { document: host }, loader: badgeLoader
    } as never) as any
    const original = await renderer.render(composition)
    const restored = await renderer.render(received)

    expect(original).toMatchObject({ ok: true, failures: [] })
    expect(restored).toMatchObject({ ok: true, failures: [] })
    expect((original.value as Element).outerHTML).toBe(MARKUP)
    expect((restored.value as Element).outerHTML).toBe(MARKUP)
    expect(seen).toEqual([[author('a1'), author('a2')], [author('a1'), author('a2')]])
  }, SIGNING_MS)

  it('SDK.RESOLVE-4, SDK.J-1e: an unpublished name is absent', async () => {
    const served = bucket()
    delete served[compositionTreePath(COMPOSITION)]
    const genoa = await reading(keys.recordingSource(served).source)

    expect(await genoa.composition(COMPOSITION)).toEqual(failed('absent', "composition-absent: nothing is published as 'home'"))
  }, SIGNING_MS)

  it('SDK.RESOLVE-4: a failed composition carries the name asked for', async () => {
    const served = bucket()
    delete served[compositionTreePath(COMPOSITION)]
    const genoa = await reading(keys.recordingSource(served).source)

    const absent = await genoa.composition(COMPOSITION)
    served[compositionTreePath(COMPOSITION)] = tampered(signed('genoacms.compositionTree.v1', TREE))
    const refused = await genoa.composition(COMPOSITION)

    expect(absent).toMatchObject({ ok: false, name: COMPOSITION })
    expect(refused).toMatchObject({ ok: false, name: COMPOSITION })
  }, SIGNING_MS)

  it('SDK.RESOLVE-4, SDK.READ-2, SDK.J-1e: a tree or publication that does not verify is refused', async () => {
    for (const path of [compositionTreePath(COMPOSITION), publicationPath('card', PUBLICATION_ID)]) {
      const served = bucket()
      served[path] = tampered(served[path])
      const genoa = await reading(keys.recordingSource(served).source)

      expect(await genoa.composition(COMPOSITION)).toEqual(failed('refused', 'envelope-signature-invalid'))
    }
  }, SIGNING_MS)

  it('SDK.RESOLVE-4, SDK.J-1e: storage that signals an outage is unreachable', async () => {
    const tree = compositionTreePath(COMPOSITION)
    const card = publicationPath('card', PUBLICATION_ID)
    const outage = (path: string) => throwing(new UnreachableError('fetch-failed', `${path}: HTTP 503`))
    const cases: Array<[Source, string]> = [
      [failingAt(tree, outage(tree)), `fetch-failed: ${tree}: HTTP 503`],
      [failingAt(card, outage(card)), `fetch-failed: ${card}: HTTP 503`],
      [failingAt(tree, () => '<html>'), `not-json: ${tree} is not JSON`]
    ]

    for (const [source, reason] of cases) {
      const genoa = await reading(source)

      expect(await genoa.composition(COMPOSITION)).toEqual(failed('unreachable', reason))
    }
  }, SIGNING_MS)

  it('SDK.RESOLVE-4, SDK.RESOLVE-3, SDK.J-1e: a resolver that signals an outage is unreachable', async () => {
    const failing = async (id: string) => {
      if (id === 'a1') throw new UnreachableError('database-down', 'no route')
      return author(id)
    }
    const genoa = await reading(keys.recordingSource(bucket()).source, { authors: failing })

    expect(await genoa.composition(COMPOSITION))
      .toEqual(failed('unreachable', 'resolver-failed: authors/a1: database-down: no route'))
  }, SIGNING_MS)

  it('SDK.RESOLVE-4, SDK.RESOLVE-3, SDK.J-1e: an unrecognised error rejects the read', async () => {
    const bug = new TypeError('resolver bug')
    const broken = await reading(keys.recordingSource(bucket()).source, { authors: async () => { throw bug } })

    await expect(broken.composition(COMPOSITION)).rejects.toBe(bug)

    const fault = new Error('source bug')
    const faulty = await reading(failingAt(compositionTreePath(COMPOSITION), throwing(fault)))

    await expect(faulty.composition(COMPOSITION)).rejects.toBe(fault)
  }, SIGNING_MS)

  it('SDK.RESOLVE-4: a key file that cannot be read is unreachable', async () => {
    const path = keyFilePath(currentId)
    const outage = new UnreachableError('fetch-failed', `${path}: HTTP 503`)
    const genoa = await reading(failingAt(path, throwing(outage)))

    expect(await genoa.composition(COMPOSITION)).toEqual(failed('unreachable', `fetch-failed: ${path}: HTTP 503`))
  }, SIGNING_MS)

  it('SDK.RESOLVE-4, SDK.READ-4: a manifest that cannot be read again is unreachable', async () => {
    const outage = new UnreachableError('fetch-failed', `${keys.MANIFEST_PATH}: HTTP 503`)
    const { source } = keys.recordingSource(bucket())
    let down = false
    const genoa = await reading({
      read: async path => {
        if (down && path === keys.MANIFEST_PATH) throw outage
        return await source.read(path)
      }
    })

    down = true
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 })
    try {
      expect(await genoa.composition(COMPOSITION))
        .toEqual(failed('unreachable', `fetch-failed: ${keys.MANIFEST_PATH}: HTTP 503`))
    } finally {
      vi.useRealTimers()
    }
  }, SIGNING_MS)

  it('SDK.RESOLVE-3, SDK.RESOLVE-4: a resolver that throws at once is treated as one that rejects', async () => {
    const outage = throwing(new UnreachableError('database-down', 'no route'))
    const down = await reading(keys.recordingSource(bucket()).source, { authors: outage })

    expect(await down.composition(COMPOSITION))
      .toEqual(failed('unreachable', 'resolver-failed: authors/a1: database-down: no route'))

    const bug = new TypeError('resolver bug')
    const broken = await reading(keys.recordingSource(bucket()).source, { authors: throwing(bug) })

    await expect(broken.composition(COMPOSITION)).rejects.toBe(bug)
  }, SIGNING_MS)
})
