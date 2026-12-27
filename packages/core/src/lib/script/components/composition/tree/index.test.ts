import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CompositionEntry } from '../entry/types'

/**
 * Building the published tree from a composition entry.
 *
 * Two properties, both of which were wrong before P3:
 *
 * - **A dynamic node names the revision it was published against.** Resolving the newest revision
 *   at render time would make every published composition follow the latest commit, which is not a pin.
 * - **Links and storage resources are lists.** Their meta-schemas always said so and the editor
 *   always wrote arrays, but the builder cast the value to a single link — so `.isExternal` was read
 *   off an array, came back `undefined`, and every published link resolved to an empty URL.
 */

const entries: Record<string, { type: string, attributes?: Record<string, unknown> } | null> = {
  'entry-slotted': { type: 'prebuilt', attributes: { slot: { uid: 'slot', schema: { minItems: 2 } } } },
  'entry-dynamic': { type: 'dynamic' },
  'entry-prebuilt': { type: 'prebuilt' },
  'entry-unpublished': { type: 'dynamic' }
}
/**
 * What each component has last published, as the pointer record holds it.
 *
 * A third component is deliberately absent from this map: a component that has never been published
 * has no publication to pin, and that is the only case a node goes out unpinned now.
 */
const published: Record<string, string | undefined> = {
  'entry-dynamic': 'publication-new',
  'entry-prebuilt': 'publication-prebuilt'
}

vi.mock('#lib/script/components/componentHeader/io.server.js', () => ({
  getComponentHeader: async (reference: string) => entries[reference] ?? null
}))

/** A component whose header is gone and whose pointer does not validate. */
const HEADERLESS_CORRUPT = 'entry-headerless-corrupt'

vi.mock('#lib/script/components/publication/io.server.js', () => ({
  getPublishedComponent: async (reference: string) => {
    if (reference === HEADERLESS_CORRUPT) throw new Error(`Invalid publication record for component ${reference}`)
    const publicationId = published[reference]
    return publicationId === undefined ? null : { uid: reference, publicationId }
  }
}))

vi.mock('#lib/script/storage/storage.server.js', () => ({
  getPublicURL: async ({ bucket, name }: { bucket: string, name: string }) =>
    `https://storage.example/${bucket}/${name}`
}))

vi.mock('#lib/script/components/composition/composition.server.js', () => ({
  getCompositionEntry: async (name: string) => ({ previewURL: `https://site.example/${name}` })
}))

const databaseReads = vi.hoisted(() => [] as string[])

vi.mock('#lib/script/database/database.server.js', () => {
  const refuse = (operation: string) => async () => {
    databaseReads.push(operation)
    throw new Error(`database read: ${operation}`)
  }
  return {
    getCollectionReferences: () => { databaseReads.push('getCollectionReferences'); throw new Error('database read: getCollectionReferences') },
    getCollectionReference: refuse('getCollectionReference'),
    getCollection: refuse('getCollection'),
    getDocument: refuse('getDocument')
  }
})

const { compositionEntryToReadableTree } = await import('./index')

const compositionWith = (entryReference: string, data: Record<string, unknown> = {}): CompositionEntry => ({
  name: 'home',
  previewURL: '',
  contents: {
    rootNodeUid: 'node-1',
    nodes: {
      'node-1': { uid: 'node-1', entryReference, name: 'Hero', data }
    }
  },
  history: [],
  future: [],
  lastModified: ''
} as unknown as CompositionEntry)

const attribute = (type: string, value: unknown) => ({
  uid: 'a1', name: 'field', type, schema: undefined, value
})

beforeEach(() => {
  published['entry-dynamic'] = 'publication-new'
  published['entry-prebuilt'] = 'publication-prebuilt'
})

describe('pinning a publication', () => {
  it('pins a dynamic node to the newest publication at build time', async () => {
    const tree = await compositionEntryToReadableTree(compositionWith('entry-dynamic'))

    expect(tree.publicationId).toBe('publication-new')
  })

  it('names which component the publication belongs to', async () => {
    // A publication lives at `{uid}/{publicationId}`, so a pin without the uid is one nobody can resolve.
    const tree = await compositionEntryToReadableTree(compositionWith('entry-dynamic'))

    expect(tree.uid).toBe('entry-dynamic')
  })

  it('COMPONENTS.TREE-2: a node whose header is gone is prebuilt and unpinned even when its pointer is corrupt', async () => {
    const tree = await compositionEntryToReadableTree(compositionWith(HEADERLESS_CORRUPT))

    expect(tree.type).toBe('prebuilt')
    expect(tree).not.toHaveProperty('uid')
    expect(tree).not.toHaveProperty('publicationId')
  })

  it('COMPONENTS.TREE-2: carries uid and publicationId together or not at all', async () => {
    const dynamic = await compositionEntryToReadableTree(compositionWith('entry-dynamic'))
    const unpublished = await compositionEntryToReadableTree(compositionWith('entry-unpublished'))

    expect([dynamic.uid !== undefined, dynamic.publicationId !== undefined]).toEqual([true, true])
    expect([unpublished.uid !== undefined, unpublished.publicationId !== undefined]).toEqual([false, false])
  })

  it('COMPONENTS.TREE-2: keeps the pin the composition was built with, even after a newer publication exists', async () => {
    const before = await compositionEntryToReadableTree(compositionWith('entry-dynamic'))
    published['entry-dynamic'] = 'publication-newer'

    // A tree already built is a published document; nothing rereads the pointer for it. Rebuilding
    // is what moves the pin, and rebuilding is what republishing means.
    expect(before.publicationId).toBe('publication-new')
    expect((await compositionEntryToReadableTree(compositionWith('entry-dynamic'))).publicationId).toBe('publication-newer')
  })

  it('COMPONENTS.TREE-2: pins a prebuilt node too', async () => {
    // A prebuilt component's *code* is in the consuming
    // application, but its description is published and signed like any other — so it has a
    // publication, and a builder that still skipped it would leave the consumer calling the
    // component from an unsigned local assumption about its parameter order.
    const tree = await compositionEntryToReadableTree(compositionWith('entry-prebuilt'))

    expect(tree.publicationId).toBe('publication-prebuilt')
    expect(tree.uid).toBe('entry-prebuilt')
  })

  it('COMPONENTS.TREE-2: states the kind rather than leaving it to be inferred', async () => {
    // Both kinds are pinned now, so absence distinguishes nothing and the node has to say which it
    // is. It is what tells a consumer whether to expect code at the publication.
    const dynamic = await compositionEntryToReadableTree(compositionWith('entry-dynamic'))
    const prebuilt = await compositionEntryToReadableTree(compositionWith('entry-prebuilt'))

    expect(dynamic.type).toBe('dynamic')
    expect(prebuilt.type).toBe('prebuilt')
  })

  it('COMPONENTS.TREE-2: leaves a component that was never published unpinned, but still typed', async () => {
    const tree = await compositionEntryToReadableTree(compositionWith('entry-unpublished'))

    expect(tree.type).toBe('dynamic')
    expect('publicationId' in tree).toBe(false)
    expect('uid' in tree).toBe(false)
  })

  it('COMPONENTS.TREE-2: omits the key rather than writing undefined', async () => {
    // The tree is signed. Canonicalization drops an undefined member silently, so an explicit
    // `publicationId: undefined` would sign as though the key had never been written.
    const tree = await compositionEntryToReadableTree(compositionWith('entry-unpublished'))

    expect(Object.keys(tree)).toEqual(['component', 'type', 'data'])
  })

  it('carries no source code', async () => {
    const tree = await compositionEntryToReadableTree(compositionWith('entry-dynamic'))

    expect('componentCode' in tree).toBe(false)
  })
})

describe('resolving list-valued attributes', () => {
  it('COMPONENTS.TREE-3: resolves every link, in the order the author arranged them', async () => {
    const tree = await compositionEntryToReadableTree(compositionWith('entry-dynamic', {
      a1: attribute('link', [
        { isExternal: true, url: 'https://example.com' },
        { isExternal: false, compositionName: 'about' }
      ])
    }))

    expect(tree.data.field).toEqual(['https://example.com', 'https://site.example/about'])
  })

  it('COMPONENTS.TREE-3: resolves an empty link list to an empty list', async () => {
    // What an author who filled nothing in leaves behind. It used to be a single blank link, which
    // resolved to a published link pointing at ''.
    const tree = await compositionEntryToReadableTree(compositionWith('entry-dynamic', {
      a1: attribute('link', [])
    }))

    expect(tree.data.field).toEqual([])
  })

  it('COMPONENTS.TREE-5, COMPONENTS.TREE-3: references are in the tree as stored, and no document is read', async () => {
    const references = [{ collection: 'authors', id: 'a1' }, { collection: 'articles', id: 'b2' }]
    databaseReads.length = 0

    const tree = await compositionEntryToReadableTree(compositionWith('entry-dynamic', {
      a1: attribute('documentReference', structuredClone(references))
    }))

    expect(tree.data.field).toEqual(references)
    expect(databaseReads).toEqual([])
  })

  it('COMPONENTS.TREE-3: resolves every storage resource', async () => {
    const tree = await compositionEntryToReadableTree(compositionWith('entry-dynamic', {
      a1: attribute('storageResource', [
        { bucket: 'b', name: 'one.png' },
        { bucket: 'b', name: 'two.png' }
      ])
    }))

    expect(tree.data.field).toEqual([
      'https://storage.example/b/one.png',
      'https://storage.example/b/two.png'
    ])
  })
})

describe('building a composition', () => {
  const slottedComposition = (children: string[]): CompositionEntry => ({
    name: 'home',
    previewURL: '',
    contents: {
      rootNodeUid: 'root',
      nodes: {
        root: { uid: 'root', entryReference: 'entry-slotted', name: 'Slotted', data: { slot: { uid: 'slot', name: 'slot', type: 'components', value: children } } },
        ...Object.fromEntries(children.map(uid => [uid, { uid, entryReference: 'entry-prebuilt', name: 'Leaf', data: {} }]))
      }
    },
    history: [],
    future: [],
    lastModified: ''
  } as unknown as CompositionEntry)

  it('COMPONENTS.TREE-1: building a composition fails when a slot has fewer children than minItems', async () => {
    const raised = await compositionEntryToReadableTree(slottedComposition(['a'])).catch(error => error)

    expect(raised.code).toBe('compositions/slot-under-minimum')
    expect(raised.message).toBe('compositions/slot-under-minimum: root: slot needs at least 2 items')
    expect((await compositionEntryToReadableTree(slottedComposition(['a', 'b']))).data.slot).toHaveLength(2)
  })

  it('COMPONENTS.TREE-1: building a composition checks minItems on nested child nodes as well as the root', async () => {
    const nested = slottedComposition(['child', 'b'])
    nested.contents.nodes.a = { uid: 'a', entryReference: 'entry-prebuilt', name: 'Leaf', data: {} } as never
    nested.contents.nodes.child = {
      uid: 'child',
      entryReference: 'entry-slotted',
      name: 'Slotted',
      data: { slot: { uid: 'slot', name: 'slot', type: 'components', value: ['a'] } }
    } as never

    const raised = await compositionEntryToReadableTree(nested).catch(error => error)

    expect(raised.code).toBe('compositions/slot-under-minimum')
    expect(raised.message).toBe('compositions/slot-under-minimum: child: slot needs at least 2 items')
  })
})
