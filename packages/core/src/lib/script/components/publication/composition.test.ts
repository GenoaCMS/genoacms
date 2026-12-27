import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Which components a composition may be composed from.
 *
 * A composition is built against a component's shape, and a shape nobody has published is one no
 * consumer can verify — so a composition composed from it names a publication that does not exist. The
 * refusal belongs where the choice is made rather than where the composition is rendered.
 *
 * Its own file rather than a block inside `index.test.ts`, because the two need opposite stubs: that
 * file publishes **one** component and stands in a single publication record for it, while this one
 * needs a catalog whose members differ in whether they have been published at all.
 *
 * The case that carries the file is the **mixed** one. A test over a fully published catalog passes
 * whether the filter is applied or deleted, and so does one over a fully unpublished catalog — only
 * a catalog holding both can tell the two apart.
 */

const BUILDS = [{ platform: 'web-esmodule', platformBound: true }, { platform: 'wasm', platformBound: false }]

const catalog = [
  { uid: 'published-prebuilt', type: 'prebuilt', name: 'Card' },
  { uid: 'never-published', type: 'dynamic', name: 'Draft' },
  { uid: 'published-dynamic', type: 'dynamic', name: 'Hero' },
  { uid: 'both', type: 'dynamic', name: 'Both' },
  { uid: 'old', type: 'dynamic', name: 'Old' },
  { uid: 'frame', type: 'prebuilt', name: 'Frame' },
  { uid: 'damaged', type: 'dynamic', name: 'Damaged' },
  { uid: 'unreadable', type: 'dynamic', name: 'Unreadable' }
]

const failures: Record<string, string> = {
  damaged: 'Invalid publication record for component damaged',
  unreadable: 'storage offline'
}
const pointersRead: string[] = []

let publishedUids = new Set<string>()

vi.mock('../componentHeader/io.server', () => ({
  getComponentHeader: async (uid: string) => catalog.find(header => header.uid === uid) ?? null,
  listComponentHeaderReferences: async () => catalog.map(header => header.uid),
  listOrCreateComponentHeaderList: async () => catalog
}))

vi.mock('./io.server', () => ({
  uploadPublishedHeader: async () => {},
  uploadPublishedExecutable: async () => {},
  uploadPublishedComponent: async () => {},
  deleteComponentPublications: async () => {},
  getPublishedComponent: async (uid: string) => {
    pointersRead.push(uid)
    if (Object.hasOwn(failures, uid)) throw new Error(failures[uid])
    if (!publishedUids.has(uid)) return null
    return { uid, publicationId: `publication-${uid}`, ...(uid === 'both' ? { builds: BUILDS } : {}) }
  },
  listPublishedComponentUids: async () => {
    listings++
    return publishedUids
  }
}))

/** Counted, because the whole point of the listing is that it replaces a read per component. */
let listings = 0

const { listComposableComponentHeaders } = await import('./index')

const namesOf = async (): Promise<string[]> =>
  (await listComposableComponentHeaders()).map(header => header.uid)

beforeEach(() => {
  publishedUids = new Set(['published-prebuilt', 'published-dynamic'])
  listings = 0
  pointersRead.length = 0
})

describe('listing what a composition may be composed from', () => {
  it('COMPONENTS.PUBLICATION-7: offers a component that has been published', async () => {
    expect(await namesOf()).toContain('published-dynamic')
  })

  it('COMPONENTS.PUBLICATION-7: withholds a component that has never been published', async () => {
    expect(await namesOf()).not.toContain('never-published')
  })

  it('COMPONENTS.PUBLICATION-7: does not dispatch on the kind', async () => {
    // Both kinds publish, so both compose. A filter that let prebuilt components through unpublished
    // would be the old behavior wearing the new name, and every other assertion here would still pass.
    expect(await namesOf()).toEqual(['published-prebuilt', 'published-dynamic'])
  })

  it('COMPONENTS.PUBLICATION-7: keeps the catalog order', async () => {
    // The picker renders them in the order given, so reordering here reorders what an author sees.
    publishedUids.add('never-published')

    expect(await namesOf()).toEqual(['published-prebuilt', 'never-published', 'published-dynamic'])
  })

  it('COMPONENTS.PUBLICATION-7: offers nothing when nothing has been published', async () => {
    // The ordinary state of a fresh instance, and what the editor states rather than showing blank.
    publishedUids.clear()

    expect(await namesOf()).toEqual([])
  })

  it('asks storage once, however large the catalog', async () => {
    // A read per component would grow with the catalog, on the path an author waits on every time
    // the composition editor loads. One listing answers the whole question, because the pointer filenames
    // are the uids.
    await listComposableComponentHeaders()

    expect(listings).toBe(1)
  })

  it('returns headers, not publication records', async () => {
    // The picker needs the shape to build a node from, and the pointer record holds none. Reading
    // the publication directory instead would list what is published and not what it looks like.
    const [first] = await listComposableComponentHeaders()

    expect(first).toMatchObject({ uid: 'published-prebuilt', name: 'Card', type: 'prebuilt' })
  })
})

describe('the builds of what a composition may be composed from', () => {
  const FIVE = ['both', 'old', 'frame', 'damaged', 'unreadable']
  const listed = async (uid: string) => {
    publishedUids = new Set(FIVE)
    const components: Array<{ uid: string, publication?: { builds?: unknown } }> = await listComposableComponentHeaders()
    expect(components.map(component => component.uid)).toEqual(FIVE)
    return components.find(component => component.uid === uid)
  }

  it.fails.each([
    { name: 'both', uid: 'both', publication: { builds: BUILDS } },
    { name: 'old', uid: 'old', publication: {} }
  ])('COMPONENTS.PUBLICATION-7: each dynamic component comes with its builds: $name', async ({ uid, publication }) => {
    expect((await listed(uid))?.publication).toStrictEqual(publication)
  })

  it.each([
    { name: 'frame', uid: 'frame' },
    { name: 'a damaged pointer', uid: 'damaged' },
    { name: 'a pointer that cannot be read', uid: 'unreadable' }
  ])('COMPONENTS.PUBLICATION-7: each dynamic component comes with its builds: $name', async ({ uid }) => {
    expect(await listed(uid)).not.toHaveProperty('publication')
  })

  it('COMPONENTS.PUBLICATION-7: the pointer of a prebuilt component is not read', async () => {
    publishedUids = new Set(['frame'])

    await listComposableComponentHeaders()

    expect(pointersRead).not.toContain('frame')
  })
})
