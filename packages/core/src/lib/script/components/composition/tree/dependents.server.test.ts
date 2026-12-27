import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ReadableCompositionNode } from './types'
import { CompositionEditError } from '../edits'

/**
 * Answering what a component deletion would break.
 *
 * Two things are built on the same scan: the **warning** a confirmation shows, and the **refusal**
 * that stops the deletion whichever surface it came from.
 *
 * The break was once accepted and answered by informing. Using the CMS showed that was not enough: a
 * warning belongs to a surface, there are four ways to delete a component, and the one without a
 * warning is the one that silently breaks a site. So the rule moved below all four and the warning
 * became the explanation rather than the protection.
 *
 * The case that carries this file is the **unreadable** one, and the two halves answer it
 * differently on purpose. A tree that does not verify is a composition nobody can answer for, so the
 * confirmation names it — but it is also a composition that is *already* not being served, so it does not
 * block. Every other assertion here would pass if such a composition were silently dropped from both.
 */

const node = (over: Partial<ReadableCompositionNode> = {}): ReadableCompositionNode => ({
  component: 'Hero',
  type: 'dynamic',
  uid: 'component-1',
  publicationId: 'publication-1',
  data: {},
  ...over
} as ReadableCompositionNode)

/** Composition name to the tree stored for it. `null` means published-but-empty is impossible; see below. */
let trees: Record<string, ReadableCompositionNode | null>
/** Compositions whose stored tree does not verify. `getReadableCompositionTree` throws for these. */
let unverifiable: Set<string>
/** Composition name to the draft entry stored for it; an `Error` is a draft that cannot be read. */
let drafts: Record<string, unknown>

vi.mock('./io.server', () => ({
  compositionReadableTreePath: '.genoacms/compositions/readables',
  getReadableCompositionTree: async (name: string) => {
    if (unverifiable.has(name)) throw new Error(`compositions/tree-unverifiable: ${name}`)
    return trees[name] ?? null
  }
}))

vi.mock('#lib/script/storage/storage.server.js', () => ({
  defaultBucketId: 'bucket',
  fullyQualifiedNameToFilename: (name: string) => name.split('/').pop() as string,
  listWholeDirectory: async ({ name }: { name: string }) => {
    if (name.includes('entries')) return { files: Object.keys(drafts).map(composition => ({ name: `.genoacms/compositions/entries/${composition}` })) }
    listedAs = name
    return { files: Object.keys(trees).map(composition => ({ name: `.genoacms/compositions/readables/${composition}` })) }
  },
  getInternalObjectFlatted: async (path: string) => {
    const stored = drafts[path.split('/').pop() as string]
    if (stored instanceof Error) throw stored
    return stored
  }
}))

/** Captured so the trailing slash can be asserted — see the test that does. */
let listedAs = ''

const { listCompositionsPinning, requireNoPublishedDependents, requireNoLinkingCompositions, ComponentInUseError, isComponentInUse } =
  await import('./dependents.server')

beforeEach(() => {
  unverifiable = new Set()
  drafts = {}
  listedAs = ''
  trees = {
    home: node({ data: { body: [node({ uid: 'component-2' })] } as never }),
    about: node({ uid: 'component-9' }),
    unpublished: null
  }
})

describe('finding the compositions a deletion would break', () => {
  it('COMPONENTS.CATALOG-10: names a composition that pins the component', async () => {
    const { compositions } = await listCompositionsPinning('component-1')

    expect(compositions.map(composition => composition.name)).toEqual(['home'])
  })

  it('COMPONENTS.CATALOG-10: says nothing about a composition that pins a different component', async () => {
    const { compositions } = await listCompositionsPinning('component-9')

    expect(compositions.map(composition => composition.name)).toEqual(['about'])
  })

  it('COMPONENTS.CATALOG-10: counts every node that pins it, not every composition', async () => {
    // One component may be placed in a composition more than once, and an author deciding whether to delete
    // is better served by how much of the composition goes than by how many compositions are touched.
    trees.home = node({ data: { body: [node(), node()] } as never })

    const { compositions } = await listCompositionsPinning('component-1')

    expect(compositions[0]).toEqual({ name: 'home', nodes: 3 })
  })

  it('COMPONENTS.CATALOG-10: finds a pin nested deep inside a slot', async () => {
    // The pin that matters is rarely the root's. A scan that read only the top node would report
    // nothing for most real compositions and would look like it worked.
    trees.home = node({
      uid: 'component-9',
      data: { body: [node({ uid: 'component-8', data: { body: [node()] } as never })] } as never
    })

    const { compositions } = await listCompositionsPinning('component-1')

    expect(compositions).toEqual([{ name: 'home', nodes: 1 }])
  })

  it('COMPONENTS.CATALOG-10: does not mistake a list of URLs for nested nodes', async () => {
    trees.home = node({ data: { links: ['https://example.com'], body: [node()] } as never })

    expect((await listCompositionsPinning('component-1')).compositions).toEqual([{ name: 'home', nodes: 2 }])
  })

  it('COMPONENTS.CATALOG-10, COMPONENTS.TREE-5: does not mistake a list of document references for nested nodes', async () => {
    trees.home = node({ data: { authors: [{ collection: 'authors', id: '1' }], body: [node()] } as never })

    expect((await listCompositionsPinning('component-1')).compositions).toEqual([{ name: 'home', nodes: 2 }])
  })

  it('ignores a composition that was never published', async () => {
    // It has no tree, so it is serving nothing that could break.
    const { compositions } = await listCompositionsPinning('component-1')

    expect(compositions.map(composition => composition.name)).not.toContain('unpublished')
  })

  it('COMPONENTS.CATALOG-10: matches on the uid rather than the name', async () => {
    // A name is a label an author may reuse or change. Matching on it would warn about a different
    // component that happens to share one, and miss this one published under an old one.
    trees.home = node({ component: 'Renamed', uid: 'component-1' })
    trees.about = node({ component: 'Hero', uid: 'component-7' })

    expect((await listCompositionsPinning('component-1')).compositions.map(composition => composition.name)).toEqual(['home'])
  })

  it('COMPONENTS.CATALOG-10: reports nothing for a component no composition uses', async () => {
    expect(await listCompositionsPinning('component-never-used')).toEqual({ compositions: [], unreadable: [] })
  })
})

describe('a composition that cannot be answered for', () => {
  it('is reported rather than skipped', async () => {
    // **The case the file exists for.** A tree that does not verify is not a composition depending on
    // nothing; it is a composition nobody can say anything about, and silently omitting it would tell an
    // author the deletion is safe on the strength of a document that could not be read.
    unverifiable.add('about')

    const { unreadable } = await listCompositionsPinning('component-1')

    expect(unreadable).toEqual(['about'])
  })

  it('COMPONENTS.CATALOG-10: does not stop the scan', async () => {
    // One composition in that state must not cost the answer about all the others.
    unverifiable.add('about')

    const { compositions } = await listCompositionsPinning('component-1')

    expect(compositions.map(composition => composition.name)).toEqual(['home'])
  })

  it('COMPONENTS.CATALOG-10: is kept out of the compositions that definitely pin it', async () => {
    unverifiable.add('home')

    const { compositions, unreadable } = await listCompositionsPinning('component-1')

    expect(compositions).toEqual([])
    expect(unreadable).toEqual(['home'])
  })
})

describe('listing the published compositions', () => {
  it('asks storage for a directory, with the trailing slash that makes it one', async () => {
    // Without it the listing comes back empty rather than failing, and an empty listing here reads
    // as "no composition depends on this component" — the one answer this must never invent.
    await listCompositionsPinning('component-1')

    expect(listedAs.endsWith('/')).toBe(true)
  })
})

describe('refusing to break a published composition', () => {
  /*
   * **The break was once accepted; using the CMS showed why that was wrong.** A warning belongs to a
   * surface, and four things delete a component — two dialogs and two bulk selections. The one
   * without a warning is the one that silently breaks a site, so the rule moved below all four.
   */

  it('COMPONENTS.CATALOG-9: refuses a component a published composition is built on', async () => {
    await expect(requireNoPublishedDependents('component-1'))
      .rejects.toBeInstanceOf(ComponentInUseError)
  })

  it('COMPONENTS.CATALOG-9: names the compositions, so an author knows what to go and change', async () => {
    // "This component is in use" is not something anyone can act on.
    await expect(requireNoPublishedDependents('component-1')).rejects.toThrow(/home/)
  })

  it('permits a component no published composition uses', async () => {
    await expect(requireNoPublishedDependents('component-never-used')).resolves.toBeUndefined()
  })

  it('permits a component only an unpublished composition uses', async () => {
    // A draft naming it is not being served, so nothing breaks. The composition editor is what stops such a
    // composition being built afterwards.
    trees.unpublished = null

    await expect(requireNoPublishedDependents('component-never-used')).resolves.toBeUndefined()
  })

  it('COMPONENTS.CATALOG-10: does not block on a composition whose tree cannot be read', async () => {
    /*
     * **Deliberate, and the opposite of what the confirmation does.** A tree that fails verification
     * is already not being served — this CMS refuses to return it and a consumer refuses to render
     * it — so a component it pins is not holding up a working composition. Blocking would let one corrupt
     * document freeze component deletion across the instance, with no way out but deleting compositions
     * blind. The dialog still shows it, because uncertainty is worth seeing and is not worth
     * stopping someone with.
     */
    trees.orphan = node({ uid: 'component-never-used' })
    unverifiable.add('orphan')

    await expect(requireNoPublishedDependents('component-never-used')).resolves.toBeUndefined()
  })
})

describe('recognizing the refusal at a route', () => {
  /*
   * **By name, not by `instanceof`.** A route and a library reached through different module graphs
   * can hold different copies of one class, and `instanceof` then answers `false` for the very error
   * it was written to catch — silently, and reading as an unrelated server error. That is not
   * hypothetical: the first version of this used `instanceof`, the refusal reached the browser as a
   * 500, and the end-to-end test that expected a reported refusal found no message at all.
   */

  it('recognizes the refusal', async () => {
    const raised = await requireNoPublishedDependents('component-1').catch(error => error)

    expect(isComponentInUse(raised)).toBe(true)
  })

  it('recognizes a copy of the class from another module graph', () => {
    // What `instanceof` cannot do, expressed as the thing that broke: an error carrying the same
    // name from a separately loaded copy of this module.
    const fromElsewhere = Object.assign(new Error('components/in-use: …'), {
      name: 'ComponentInUseError'
    })

    expect(isComponentInUse(fromElsewhere)).toBe(true)
  })

  it('does not swallow an unrelated failure', () => {
    // A storage outage must reach the route as an error rather than as a polite refusal, or a
    // deletion that never happened would be reported as one the author can fix by editing compositions.
    expect(isComponentInUse(new Error('storage unreachable'))).toBe(false)
    expect(isComponentInUse('components/in-use')).toBe(false)
    expect(isComponentInUse(undefined)).toBe(false)
  })

  it('is what the class it names actually produces', () => {
    // Guards against the name drifting away from the class it is meant to match.
    expect(isComponentInUse(new ComponentInUseError([{ name: 'home', nodes: 1 }]))).toBe(true)
  })
})

const draft = (nodes: Record<string, unknown>, rest: Record<string, unknown> = {}) =>
  ({ name: 'draft', contents: { rootNodeUid: 'root', nodes }, history: [], future: [], ...rest })

const draftNode = (entryReference: string, data: Record<string, unknown> = {}) => ({ uid: 'n', entryReference, data })

const linkTo = (compositionName: string) => ({ l: { uid: 'l', type: 'link', value: [{ isExternal: false, compositionName }] } })

describe('the draft entries a deletion would break', () => {
  it('COMPONENTS.CATALOG-9, COMPONENTS.CATALOG-10: deleting a component referenced only by a current draft composition is refused while unreadable drafts report under unreadable without blocking', async () => {
    drafts = { sketch: draft({ root: draftNode('c1') }), broken: new Error('not flatted') }

    await expect(requireNoPublishedDependents('c1')).rejects.toThrow(/^components\/in-use:.*sketch/)
    await expect(requireNoPublishedDependents('c2')).resolves.toBeUndefined()
    expect(await listCompositionsPinning('c2')).toEqual({ compositions: [], unreadable: ['broken'] })
  })

  it('COMPONENTS.CATALOG-10: a draft entry is reported with the count of its current nodes that reference the component', async () => {
    drafts = { sketch: draft({ root: draftNode('c1'), other: draftNode('c1'), third: draftNode('c3') }) }

    expect((await listCompositionsPinning('c1')).compositions).toEqual([{ name: 'sketch', nodes: 2 }])
  })

  it('COMPONENTS.CATALOG-10: a composition with a published tree and a draft is reported once, under its name', async () => {
    drafts = { home: draft({ root: draftNode('component-1'), second: draftNode('component-1') }) }

    expect((await listCompositionsPinning('component-1')).compositions).toEqual([{ name: 'home', nodes: 2 }])
  })

  it('COMPONENTS.CATALOG-10: the history and future of a draft entry are not inspected', async () => {
    const older = [{ kind: 'N', path: ['nodes', 'gone'], rhs: draftNode('c1') }]
    drafts = { sketch: draft({ root: draftNode('c2') }, { history: [older], future: [older] }) }

    expect((await listCompositionsPinning('c1')).compositions).toEqual([])
  })

  it('COMPONENTS.CATALOG-10: an entry without readable contents is unreadable', async () => {
    drafts = { odd: { name: 'odd' }, empty: undefined }

    expect((await listCompositionsPinning('c1')).unreadable).toEqual(['odd', 'empty'])
  })

  it('COMPONENTS.CATALOG-10, COMPONENTS.COMPOSITION-8: a draft entry with a null node or null attribute is treated as unreadable without crashing', async () => {
    drafts = {
      nullNode: draft({ root: null }),
      nullAttr: draft({ root: draftNode('c1', { broken: null }) })
    }

    expect(await listCompositionsPinning('c1')).toEqual({ compositions: [], unreadable: ['nullNode', 'nullAttr'] })
    await expect(requireNoLinkingCompositions('about')).resolves.toBeUndefined()
  })
})

describe('refusing to delete a composition another draft links to', () => {
  it('COMPONENTS.COMPOSITION-8: refuses a composition an internal link of another composition points to, naming the compositions', async () => {
    drafts = { home: draft({ root: draftNode('c1', linkTo('about')) }), news: draft({ root: draftNode('c1', linkTo('about')) }) }

    const raised = await requireNoLinkingCompositions('about').catch(error => error)

    expect(raised).toBeInstanceOf(CompositionEditError)
    expect(raised.code).toBe('compositions/in-use')
    expect(raised.message).toBe('compositions/in-use: linked by home, news')
  })

  it('COMPONENTS.COMPOSITION-8: a composition linking to itself and the siblings of its batch do not block it', async () => {
    drafts = {
      about: draft({ root: draftNode('c1', linkTo('about')) }),
      home: draft({ root: draftNode('c1', linkTo('about')) })
    }

    await expect(requireNoLinkingCompositions('about', new Set(['about', 'home']))).resolves.toBeUndefined()
    delete drafts.home
    await expect(requireNoLinkingCompositions('about')).resolves.toBeUndefined()
  })

  it('COMPONENTS.COMPOSITION-8: an external link, a link to another composition, the undo stacks and an unreadable entry do not block', async () => {
    const older = [{ kind: 'N', path: ['nodes', 'x'], rhs: draftNode('c1', linkTo('about')) }]
    drafts = {
      external: draft({ root: draftNode('c1', { l: { uid: 'l', type: 'link', value: [{ isExternal: true, url: 'about', compositionName: 'about' }] } }) }),
      other: draft({ root: draftNode('c1', linkTo('elsewhere')) }),
      undone: draft({ root: draftNode('c1') }, { history: [older], future: [older] }),
      broken: new Error('not flatted')
    }

    await expect(requireNoLinkingCompositions('about')).resolves.toBeUndefined()
  })
})
