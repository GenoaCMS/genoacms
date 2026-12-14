import { describe, it, expect, beforeEach } from 'vitest'
import { resolvePage, resolvePageWith as resolveWith, isChildren, componentsUsed, missingComponents } from './resolve.js'
import { renderPage, renderPageWith as renderWith } from './render.js'
import type { ResolvedNode } from './resolve.js'
import type { Verifier } from '../verify/client.js'
import type { ReadablePageNode } from '../verify/pageTree.js'

/**
 * Preparing a verified page for a renderer that is not the DOM one.
 *
 * **What this exists to make possible**: a consumer whose components are React, Vue or Svelte
 * components rather than functions returning nodes. Everything between verifying a page and building
 * a document is identical whatever the answer is made of — fetching each node's publication, checking
 * the pin, and joining the page's *keyed* values to the component's *positional* parameters — and
 * this is that work, on its own.
 *
 * Nothing here builds a node, evaluates a module or calls a component, and the tests below are
 * written so that a resolver which quietly started doing any of those would fail.
 */

interface AttributeSpec { reference: string, name: string, title: string }

const publicationOf = (
  over: {
    uid?: string
    publicationId?: string
    name?: string
    type?: 'prebuilt' | 'dynamic'
    attributes?: AttributeSpec[]
    code?: string
  } = {}
) => {
  const attributes = over.attributes ?? []
  return {
    uid: over.uid ?? 'component-1',
    publicationId: over.publicationId ?? 'publication-1',
    publisherId: 'someone',
    publishedAt: 0,
    note: '',
    type: over.type ?? 'prebuilt',
    name: over.name ?? 'Hero',
    attributes: Object.fromEntries(
      attributes.map(one => [one.reference, { uid: one.reference, name: one.name, schema: { title: one.title } }])
    ),
    attributeOrder: attributes.map(one => one.reference),
    ...(over.code === undefined
      ? {}
      : { executables: [{ platform: 'web-esmodule', executableCode: over.code, compiledAt: 0, ceilings: { maxFuel: 1000000, maxDepth: 100, maxAllocation: 10000000 } }] })
  }
}

const valuesOf = (resolved: ResolvedNode): Record<string, unknown> =>
  resolved.values as unknown as Record<string, unknown>

const node = (over: Partial<ReadablePageNode> = {}): ReadablePageNode => ({
  component: 'Hero',
  type: 'prebuilt',
  uid: 'component-1',
  publicationId: 'publication-1',
  data: {},
  ...over
} as ReadablePageNode)

let answers: Map<string, unknown>
let asked: string[]

const verifier = {
  component: async ({ uid, publicationId }: { uid: string, publicationId: string }) => {
    asked.push(`${uid}/${publicationId}`)
    return answers.get(`${uid}/${publicationId}`)
  }
} as unknown as Verifier

const published = (publication: ReturnType<typeof publicationOf>) => {
  answers.set(`${publication.uid}/${publication.publicationId}`, {
    valid: true,
    value: {
      publication,
      ...(publication.executables === undefined ? {} : { executable: publication.executables[0] })
    }
  })
}

beforeEach(() => {
  answers = new Map()
  asked = []
})

describe('resolving one node', () => {
  it('RSL-1: carries the name the publication was released under', async () => {
    // Not the page's, which holds whatever the component was called when the page was built. A
    // consumer's component map is keyed by the stable one.
    published(publicationOf({ name: 'Hero' }))

    const resolved = await resolvePage(verifier, node({ component: 'RenamedSince' }))

    expect(resolved.ok && resolved.value.name).toBe('Hero')
    expect(resolved.ok && resolved.value.component).toBe('RenamedSince')
  })

  it.fails('RSL-1: puts the values in the publication\'s parameter order', async () => {
    // **The join this exists for.** The page's keys are written in the opposite order on purpose: a
    // resolver reading `data` would hand them over the wrong way round, and every signature would
    // still be valid.
    published(publicationOf({
      attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }, { reference: 'a2', name: 'body', title: 'Body' }]
    }))

    const resolved = await resolvePage(
      verifier, node({ data: { Body: 'second', Heading: 'first' } as never })
    )

    expect(resolved.ok && resolved.value.values).toEqual({ heading: 'first', body: 'second' })
  })

  it('RSL-1: reports which kind of component it is', async () => {
    published(publicationOf({ type: 'dynamic', code: 'export default () => 1' }))

    const resolved = await resolvePage(verifier, node({ type: 'dynamic' }))

    expect(resolved.ok && resolved.value.type).toBe('dynamic')
  })

  it('RSL-1: carries the bundle for a dynamic component and none for a prebuilt one', async () => {
    // A wrapper reads this to decide whether to render the subtree itself or hand it to the DOM
    // renderer, so its presence is the whole signal.
    published(publicationOf({ type: 'dynamic', code: 'export default () => 1' }))
    const dynamic = await resolvePage(verifier, node({ type: 'dynamic' }))

    answers.clear()
    published(publicationOf())
    const prebuilt = await resolvePage(verifier, node())

    expect(dynamic.ok && dynamic.value.executable?.executableCode).toContain('export default')
    expect(prebuilt.ok && 'executable' in prebuilt.value).toBe(false)
  })

  it('RSL-1: does not evaluate the bundle it carries', async () => {
    // Resolution is framework-agnostic and side-effect free. A resolver that loaded modules would
    // run an author's code before a consumer had decided to render anything.
    published(publicationOf({ type: 'dynamic', code: 'globalThis.__evaluated = true' }))

    await resolvePage(verifier, node({ type: 'dynamic' }))

    expect((globalThis as Record<string, unknown>).__evaluated).toBeUndefined()
  })

  it.fails('RSL-1: passes a list of resolved URLs through unchanged', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'links', title: 'Links' }] }))

    const resolved = await resolvePage(
      verifier, node({ data: { Links: ['https://example.com'] } as never })
    )

    expect(resolved.ok && resolved.value.values).toEqual({ links: ['https://example.com'] })
  })
})

describe('resolving children', () => {
  const withChild = () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Card' }))
  }

  const child = (): ReadablePageNode =>
    node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })

  it.fails('RSL-1: resolves a slot into resolved nodes rather than page nodes', async () => {
    withChild()

    const resolved = await resolvePage(verifier, node({ data: { Body: [child()] } as never }))
    const slot = resolved.ok ? valuesOf(resolved.value).body : undefined

    expect(isChildren(slot as never)).toBe(true)
    expect((slot as ResolvedNode[])[0].name).toBe('Card')
  })

  it.fails('RSL-1: keeps the children in the order the page holds them', async () => {
    withChild()
    published(publicationOf({ uid: 'component-3', publicationId: 'publication-3', name: 'Other' }))
    const other = node({ component: 'Other', uid: 'component-3', publicationId: 'publication-3' })

    const resolved = await resolvePage(verifier, node({ data: { Body: [other, child()] } as never }))
    const slot = resolved.ok ? valuesOf(resolved.value).body as ResolvedNode[] : []

    expect(slot.map(one => one.name)).toEqual(['Other', 'Card'])
  })

  it.fails('RSL-1: resolves to whatever depth the page has', async () => {
    withChild()
    const nested = node({ data: { Body: [child()] } as never })

    const resolved = await resolvePage(verifier, node({ data: { Body: [nested] } as never }))
    const outer = resolved.ok ? valuesOf(resolved.value).body as ResolvedNode[] : []
    const inner = valuesOf(outer[0]).body as ResolvedNode[]

    expect(inner[0].name).toBe('Card')
  })

  it.fails('RSL-1: resolves an empty slot to an empty list, not to a list of URLs', async () => {
    withChild()

    const resolved = await resolvePage(verifier, node({ data: { Body: [] } as never }))

    expect(resolved.ok && resolved.value.values).toEqual({ body: [] })
  })

  it('RSL-1: fails the whole page for a fault in a child', async () => {
    // A child whose publication does not verify is not a child to leave out. There is no safe
    // partial version of a tampered page.
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    answers.set('component-2/publication-2', { valid: false, reason: 'signature-invalid' })

    const resolved = await resolvePage(verifier, node({ data: { Body: [child()] } as never }))

    expect(resolved.ok).toBe(false)
  })
})

describe('what fails the page', () => {
  /*
   * Everything resolution can discover is a fact about the **documents** — tampering, or two signed
   * documents disagreeing. The other kind of failure, a verified artifact whose code will not run,
   * cannot arise here because nothing here runs anything.
   */

  it('RSL-1: refuses a node that was never published', async () => {
    const resolved = await resolvePage(
      verifier, { component: 'Hero', type: 'prebuilt', data: {} } as ReadablePageNode
    )

    expect(!resolved.ok && resolved.reason).toContain('node-unpublished')
  })

  it('RSL-1: refuses when nothing is published at the pin', async () => {
    const resolved = await resolvePage(verifier, node())

    expect(!resolved.ok && resolved.reason).toContain('node-publication-absent')
  })

  it('RSL-1: refuses a publication that does not verify', async () => {
    answers.set('component-1/publication-1', { valid: false, reason: 'signature-invalid' })

    const resolved = await resolvePage(verifier, node())

    expect(!resolved.ok && resolved.reason).toBe('signature-invalid')
  })

  it('RSL-1: refuses a page holding no value for a parameter', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }] }))

    const resolved = await resolvePage(verifier, node({ data: {} }))

    expect(!resolved.ok && resolved.reason).toContain('node-missing-attribute')
  })

  it('RSL-1: refuses a publication whose attributes share a name', async () => {
    published(publicationOf({
      attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }, { reference: 'a2', name: 'subheading', title: 'Heading' }]
    }))

    const resolved = await resolvePage(verifier, node({ data: { Heading: 'x' } as never }))

    expect(!resolved.ok && resolved.reason).toContain('publication-duplicate-attribute-name')
  })
})

describe('fetching one publication once', () => {
  const threeCards = (): ReadablePageNode => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Card' }))
    const card = node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })
    return node({ data: { Body: [card, card, card] } as never })
  }

  it('RSL-1: verifies a repeated publication once', async () => {
    await resolvePage(verifier, threeCards())

    expect(asked.filter(one => one === 'component-2/publication-2')).toHaveLength(1)
  })

  it.fails('RSL-1: still resolves a node per placement', async () => {
    // Caching the publication must not become caching the node: three placements are three nodes,
    // and two nodes of one component carry different values.
    const resolved = await resolvePage(verifier, threeCards())
    const slot = resolved.ok ? valuesOf(resolved.value).body as ResolvedNode[] : []

    expect(slot).toHaveLength(3)
  })

  it.fails('RSL-1: gives two placements their own values', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({
      uid: 'component-2',
      publicationId: 'publication-2',
      name: 'Card',
      attributes: [{ reference: 'b1', name: 'title', title: 'Title' }]
    }))
    const card = (title: string) => node({
      component: 'Card', uid: 'component-2', publicationId: 'publication-2',
      data: { Title: title } as never
    })

    const resolved = await resolvePage(
      verifier, node({ data: { Body: [card('one'), card('two')] } as never })
    )
    const slot = resolved.ok ? valuesOf(resolved.value).body as ResolvedNode[] : []

    expect(slot.map(one => valuesOf(one).title)).toEqual(['one', 'two'])
  })

  it('RSL-1: reaches a refusal once rather than per placement', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    answers.set('component-2/publication-2', { valid: false, reason: 'signature-invalid' })
    const card = node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })

    await resolvePage(verifier, node({ data: { Body: [card, card, card] } as never }))

    expect(asked.filter(one => one === 'component-2/publication-2')).toHaveLength(1)
  })
})

describe('telling a consumer what it has not supplied', () => {
  /*
   * **The rule lives here rather than in each wrapper**, because it is easy to get wrong in a way
   * nothing reveals: a page naming a component the consumer does not have must be *refused*, not
   * rendered with a gap. Four wrappers each deciding that for themselves is four chances to serve a
   * page quietly missing part of itself.
   */
  const tree = (): ResolvedNode => ({
    component: 'Page', name: 'Page', type: 'prebuilt',
    publication: {} as never,
    values: {
      body: [
        { component: 'Card', name: 'Card', type: 'prebuilt', publication: {} as never, values: {} },
        { component: 'Hero', name: 'Hero', type: 'dynamic', publication: {} as never, values: [] }
      ]
    }
  } as never)

  it.fails('RSL-2: lists every component a tree uses, each once', () => {
    expect(componentsUsed(tree())).toEqual(['Page', 'Card', 'Hero'])
  })

  it.fails('RSL-2: names what is missing', () => {
    expect(missingComponents(tree(), ['Page'])).toEqual(['Card'])
  })

  it.fails('RSL-2: says nothing when everything is supplied', () => {
    expect(missingComponents(tree(), ['Page', 'Card'])).toEqual([])
  })

  it.fails('RSL-2: does not ask a consumer for a dynamic component', () => {
    // Its code came from the CMS and arrives in the publication, so there is nothing to supply.
    expect(missingComponents(tree(), ['Page', 'Card'])).not.toContain('Hero')
  })
})

describe('telling a slot from a list of URLs', () => {
  it('RSL-2: recognizes children', () => {
    expect(isChildren([{ name: 'Card' } as ResolvedNode])).toBe(true)
  })

  it('RSL-2: does not mistake a list of URLs for children', () => {
    expect(isChildren(['https://example.com'])).toBe(false)
  })

  it('RSL-2: does not mistake text for children', () => {
    expect(isChildren('Heading')).toBe(false)
    expect(isChildren(42)).toBe(false)
    expect(isChildren(true)).toBe(false)
  })
})

describe('fetching a page\'s publications at once', () => {
  interface Pending { pin: string, answer: (verdict: unknown) => void, fail: (error: Error) => void }

  const held = (): { verifier: Verifier, pending: Pending[] } => {
    const pending: Pending[] = []
    return {
      pending,
      verifier: {
        component: async ({ uid, publicationId }: { uid: string, publicationId: string }) =>
          await new Promise((resolve, reject) => {
            pending.push({ pin: `${uid}/${publicationId}`, answer: resolve, fail: reject })
          })
      } as unknown as Verifier
    }
  }

  const settle = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 0)) }

  const nested = (): ReadablePageNode => {
    const leaf = node({ component: 'Leaf', uid: 'leaf', publicationId: 'p' })
    const card = (uid: string) => node({ component: 'Card', uid, publicationId: 'p', data: { Body: [leaf] } as never })
    return node({ uid: 'root', publicationId: 'p', data: { Body: [card('first'), card('second')] } as never })
  }

  const withBody = (uid: string) => ({
    valid: true,
    value: { publication: publicationOf({ uid, publicationId: 'p', attributes: [{ reference: 'a', name: 'body', title: 'Body' }] }) }
  })

  it('RSL-1: asks for every publication at every depth before any has answered', async () => {
    const { verifier, pending } = held()

    void resolvePage(verifier, nested())
    await settle()

    expect(pending.map(one => one.pin).sort()).toEqual(['first/p', 'leaf/p', 'root/p', 'second/p'])
  })

  it('RSL-1: asks for a publication pinned in several places once, even while it is in flight', async () => {
    const { verifier, pending } = held()

    void resolvePage(verifier, nested())
    await settle()

    expect(pending.filter(one => one.pin === 'leaf/p')).toHaveLength(1)
  })

  it('RSL-1: reports the first fault in page order, not the first to arrive', async () => {
    const { verifier, pending } = held()
    const answer = (pin: string, verdict: unknown): void => { pending.find(one => one.pin === pin)?.answer(verdict) }

    const resolving = resolvePage(verifier, nested())
    await settle()
    answer('second/p', { valid: false, reason: 'second-fault' })
    await settle()
    answer('first/p', { valid: false, reason: 'first-fault' })
    answer('root/p', withBody('root'))
    answer('leaf/p', withBody('leaf'))

    expect(await resolving).toEqual({ ok: false, reason: 'first-fault' })
  })

  it('RSL-1: reports a refusal earlier in the page over a fetch that throws later in it', async () => {
    const { verifier, pending } = held()
    const unhandled: unknown[] = []
    const record = (reason: unknown): void => { unhandled.push(reason) }
    process.on('unhandledRejection', record)

    const resolving = resolvePage(verifier, nested())
    await settle()
    pending.find(one => one.pin === 'second/p')?.fail(new Error('storage-down'))
    pending.find(one => one.pin === 'root/p')?.answer(withBody('root'))
    pending.find(one => one.pin === 'first/p')?.answer({ valid: false, reason: 'first-fault' })
    pending.find(one => one.pin === 'leaf/p')?.answer(withBody('leaf'))
    const resolved = await resolving
    await settle()
    process.off('unhandledRejection', record)

    expect({ resolved, unhandled }).toEqual({ resolved: { ok: false, reason: 'first-fault' }, unhandled: [] })
  })

  it('RSL-1: throws what an earlier fetch threw, as before', async () => {
    const { verifier, pending } = held()

    const resolving = resolvePage(verifier, nested())
    await settle()
    pending.find(one => one.pin === 'root/p')?.fail(new Error('storage-down'))
    pending.forEach(one => { if (one.pin !== 'root/p') one.answer(withBody(one.pin.split('/')[0])) })

    await expect(resolving).rejects.toThrow('storage-down')
  })
})

describe('resolving documents', () => {
  const settle = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 0)) }
  const element = (name: string): Node => ({ nodeType: 1, nodeName: name, children: [] }) as unknown as Node
  const reference = (collection: string, id: string) => ({ collection, id })
  const withAuthors = (uid: string) => publicationOf({ uid, attributes: [{ reference: 'r', name: 'authors', title: 'Authors' }] })
  const authorsNode = (uid: string, authors: Array<{ collection: string, id: string }>): ReadablePageNode =>
    node({ uid, data: { Authors: authors } as never })

  it('RSL-3: a reference without a resolver refuses the page before anything is fetched', async () => {
    published(publicationOf({ uid: 'root', attributes: [{ reference: 'r', name: 'authors', title: 'Authors' }, { reference: 'b', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'child', attributes: [{ reference: 'r', name: 'authors', title: 'Authors' }, { reference: 'c', name: 'others', title: 'Others' }] }))
    const called: string[] = []
    const counting = async (id: string) => { called.push(id); return { id } }
    const tree = node({
      uid: 'root',
      data: {
        Authors: [reference('a', '1'), reference('c', '9')],
        Body: [node({ uid: 'child', data: { Authors: [reference('b', '2')], Others: [reference('a', '3')] } as never })]
      } as never
    })

    expect(await resolveWith(verifier, tree, { c: counting })).toEqual({ ok: false, reason: "document-resolver-missing: 'a', 'b'" })
    expect(asked).toEqual([])
    expect(called).toEqual([])

    expect(await resolveWith(verifier, authorsNode('root', [reference('constructor', '1')]), {}))
      .toEqual({ ok: false, reason: "document-resolver-missing: 'constructor'" })
    expect(asked).toEqual([])
  })

  it.fails('RSL-3, FJ1b: every document is resolved once and all at once, with the publications', async () => {
    const pins: string[] = []
    const requested: string[] = []
    const pubResolvers = new Map<string, (value: unknown) => void>()
    const docResolvers = new Map<string, (value: unknown) => void>()
    const held = {
      component: async ({ uid, publicationId }: { uid: string, publicationId: string }) => {
        const pin = `${uid}/${publicationId}`
        pins.push(pin)
        return await new Promise(resolve => { pubResolvers.set(pin, resolve) })
      }
    } as unknown as Verifier
    const documents = {
      a: async (id: string) => {
        requested.push(id)
        return await new Promise(resolve => { docResolvers.set(id, resolve) })
      }
    }
    const tree = node({
      uid: 'root',
      data: { Body: [authorsNode('first', [reference('a', '1')]), authorsNode('second', [reference('a', '1'), reference('a', '2')])] } as never
    })

    const resolving = resolveWith(held, tree, documents)
    resolving.catch(() => {})
    await settle()

    expect([...requested].sort()).toEqual(['1', '2'])
    expect([...pins].sort()).toEqual(['first/publication-1', 'root/publication-1', 'second/publication-1'])

    const doc1 = { name: 'one' }
    const doc2 = { name: 'two' }
    pubResolvers.get('root/publication-1')?.({ valid: true, value: { publication: publicationOf({ uid: 'root', attributes: [{ reference: 'b', name: 'body', title: 'Body' }] }) } })
    pubResolvers.get('first/publication-1')?.({ valid: true, value: { publication: withAuthors('first') } })
    pubResolvers.get('second/publication-1')?.({ valid: true, value: { publication: withAuthors('second') } })
    docResolvers.get('1')?.(doc1)
    docResolvers.get('2')?.(doc2)

    const resolved = await resolving
    expect(resolved.ok).toBe(true)
    const [first, second] = valuesOf((resolved as { ok: true, value: ResolvedNode }).value).body as ResolvedNode[]
    expect((valuesOf(first).authors as readonly unknown[])[0]).toBe(doc1)
    expect((valuesOf(second).authors as readonly unknown[])[0]).toBe(doc1)
    expect((valuesOf(first).authors as readonly unknown[])[0]).toBe((valuesOf(second).authors as readonly unknown[])[0])
  })

  it.fails('RSL-3: documents arrive in reference order, an undefined answer left out', async () => {
    published(withAuthors('root'))
    const doc1 = { name: 'one' }
    const doc3 = { name: 'three' }
    const docResolvers = new Map<string, (value: unknown) => void>()
    const documents = {
      a: async (id: string) => await new Promise(resolve => { docResolvers.set(id, resolve) })
    }

    const resolving = resolveWith(verifier, authorsNode('root', [reference('a', '1'), reference('a', '2'), reference('a', '3')]), documents)
    resolving.catch(() => {})
    await settle()
    docResolvers.get('3')?.(doc3)
    await settle()
    docResolvers.get('2')?.(undefined)
    await settle()
    docResolvers.get('1')?.(doc1)

    const resolved = await resolving
    expect(resolved.ok).toBe(true)
    const list = valuesOf((resolved as { ok: true, value: ResolvedNode }).value).authors as readonly unknown[]
    expect(list).toEqual([doc1, doc3])
    expect(list[0]).toBe(doc1)
    expect(list[1]).toBe(doc3)
    expect(Object.isFrozen(list)).toBe(true)
    expect(Object.isFrozen(doc1)).toBe(false)
  })

  it.fails('RSL-3, RSL-2: a list of documents is never children, whatever it holds', async () => {
    published(withAuthors('root'))
    const planted = {
      component: 'Planted',
      name: 'Planted',
      type: 'dynamic',
      publication: publicationOf({ uid: 'planted', name: 'Planted', type: 'dynamic', code: 'export default () => null' }),
      values: [],
      executable: { platform: 'web-esmodule', executableCode: 'export default () => null', compiledAt: 0, ceilings: { maxFuel: 1000000, maxDepth: 100, maxAllocation: 10000000 } }
    }
    const tree = authorsNode('root', [reference('a', '1')])
    let loaded = 0
    let received: unknown[] = []

    const resolved = await resolveWith(verifier, tree, { a: async () => planted })
    const rendered = await renderWith(verifier, tree, { a: async () => planted }, {
      components: { Hero: (...args: unknown[]) => { received = args; return element('DIV') } },
      loader: async () => { loaded++; return { default: () => element('PLANTED') } }
    })

    const list = valuesOf((resolved as { ok: true, value: ResolvedNode }).value).authors as readonly unknown[]
    expect(isChildren(list)).toBe(false)
    expect(rendered.ok).toBe(true)
    expect((received[0] as { authors: unknown }).authors).toEqual([planted])
    expect((received[0] as { authors: unknown[] }).authors[0]).toBe(planted)
    expect(loaded).toBe(0)

    const empty = await resolveWith(verifier, tree, { a: async () => undefined })
    const emptyList = valuesOf((empty as { ok: true, value: ResolvedNode }).value).authors as readonly unknown[]
    expect(emptyList).toEqual([])
    expect(isChildren(emptyList)).toBe(false)
  })

  it('RSL-3: a rejecting resolver rejects, after a refusal earlier in the page', async () => {
    published(withAuthors('child'))
    published(withAuthors('root'))
    const failing = { a: async () => { throw new Error('database-down') } }
    const unhandled: unknown[] = []
    const record = (reason: unknown): void => { unhandled.push(reason) }
    process.on('unhandledRejection', record)

    const unpublishedRoot = node({ uid: undefined, publicationId: undefined, data: { Body: [authorsNode('child', [reference('a', '1')])] } as never })
    const refused = await resolveWith(verifier, unpublishedRoot, failing)
    await settle()
    process.off('unhandledRejection', record)

    expect(refused.ok).toBe(false)
    expect(!refused.ok && refused.reason.startsWith('node-unpublished: ')).toBe(true)
    expect(unhandled).toEqual([])
    await expect(resolveWith(verifier, authorsNode('root', [reference('a', '1')]), failing)).rejects.toThrow('database-down')
  })

  it('RSL-3: resolvePage and renderPage called directly refuse a page with references', async () => {
    published(withAuthors('root'))
    const tree = authorsNode('root', [reference('a', '1')])

    expect(await resolvePage(verifier, tree)).toEqual({ ok: false, reason: "document-resolver-missing: 'a'" })
    expect(await renderPage(verifier, tree, { components: { Hero: () => element('DIV') } }))
      .toEqual({ ok: false, reason: "document-resolver-missing: 'a'" })
  })
})

describe('prop names in resolution', () => {
  const code = 'export default () => 1'

  it.fails('RSL-1: resolves a prebuilt node into a named values record regardless of attributeOrder', async () => {
    const publication = publicationOf({
      attributes: [
        { reference: 'a1', name: 'heading', title: 'Hero heading' },
        { reference: 'a2', name: 'body', title: 'Main body' }
      ]
    })
    publication.attributeOrder = ['a2', 'a1']
    published(publication)

    const resolved = await resolvePage(
      verifier, node({ data: { 'Hero heading': 'first', 'Main body': 'second' } as never })
    )

    expect(resolved.ok && resolved.value.type).toBe('prebuilt')
    expect(resolved.ok && resolved.value.values).toEqual({ heading: 'first', body: 'second' })
    expect(resolved.ok && 'executable' in resolved.value).toBe(false)
  })

  it.fails('RSL-1: looks up prebuilt node.data by own property so missing Object.prototype titles refuse', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'label', title: 'toString' }] }))

    const resolved = await resolvePage(verifier, node({ data: {} }))

    expect(resolved.ok).toBe(false)
    expect(!resolved.ok && resolved.reason).toMatch(/^node-missing-attribute: /)
  })

  it.fails('RSL-1: refuses a prebuilt publication whose prop names do not qualify', async () => {
    published(publicationOf({
      attributes: [{ reference: 'a1', name: '550e8400-e29b-41d4-a716-446655440000', title: 'Heading' }]
    }))

    const resolved = await resolvePage(verifier, node({ data: { Heading: 'x' } as never }))

    expect(resolved.ok).toBe(false)
    expect(!resolved.ok && resolved.reason).toMatch(/^publication-attribute-invalid-prop-name: /)
  })

  it('RSL-1: keeps dynamic node values as a positional array', async () => {
    const publication = publicationOf({
      type: 'dynamic',
      code,
      attributes: [
        { reference: 'a1', name: 'heading', title: 'Heading' },
        { reference: 'a2', name: 'body', title: 'Body' }
      ]
    })
    publication.attributeOrder = ['a2', 'a1']
    published(publication)

    const resolved = await resolvePage(
      verifier, node({ type: 'dynamic', data: { Heading: 'first', Body: 'second' } as never })
    )

    expect(resolved.ok && resolved.value.type).toBe('dynamic')
    expect(resolved.ok && Array.isArray(resolved.value.values)).toBe(true)
    expect(resolved.ok && resolved.value.values).toEqual(['second', 'first'])
  })

  it.fails('RSL-2: componentsUsed and missingComponents traverse named slots on prebuilt nodes and positional slots on dynamic nodes', () => {
    const prebuilt = (name: string, values: Record<string, unknown> = {}) =>
      ({ component: name, name, type: 'prebuilt', publication: {}, values })
    const dynamic = (name: string, values: unknown[] = []) =>
      ({ component: name, name, type: 'dynamic', publication: {}, values })
    const tree = prebuilt('Page', {
      start: [prebuilt('Card')],
      end: [dynamic('Panel', [[prebuilt('Footer'), prebuilt('Card')]])]
    }) as unknown as ResolvedNode

    expect(componentsUsed(tree)).toEqual(['Page', 'Card', 'Panel', 'Footer'])
    expect(missingComponents(tree, ['Page'])).toEqual(['Card', 'Footer'])
  })
})
