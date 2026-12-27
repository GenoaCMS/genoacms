import { describe, it, expect, beforeEach } from 'vitest'
import { resolveTree, componentsUsed, missingComponents } from './resolve.js'
import { renderResolved } from './render.js'
import { renderTree, dynamicNode, prebuiltNode, builtFor } from '../../test/compositions.js'
import type { ResolvedNode } from './resolve.js'
import type { Verifier } from '../verify/client.js'
import type { ReadableCompositionNode } from '../verify/compositionTree.js'

/**
 * Preparing a verified composition for a renderer that is not the DOM one.
 *
 * **What this exists to make possible**: a consumer whose components are React, Vue or Svelte
 * components rather than functions returning nodes. Everything between verifying a composition and building
 * a document is identical whatever the answer is made of — fetching each node's publication, checking
 * the pin, and joining the composition's *keyed* values to the component's *positional* parameters — and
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
      : { executables: [{ platform: 'web-esmodule', executableCode: over.code, encoding: 'text', platformBound: true, compiledAt: 0, ceilings: { maxFuel: 1000000, maxDepth: 100, maxAllocation: 10000000 } }] })
  }
}

const valuesOf = (resolved: ResolvedNode): Record<string, unknown> =>
  resolved.values as unknown as Record<string, unknown>

const slotsOf = (resolved: unknown): unknown => (resolved as { slots?: unknown }).slots

/** Resolves a tree without documents. */
const resolveAlone = async (from: Verifier, tree: ReadableCompositionNode) => await resolveTree(from, tree, {})

const node = (over: Partial<ReadableCompositionNode> = {}): ReadableCompositionNode => ({
  component: 'Hero',
  type: 'prebuilt',
  uid: 'component-1',
  publicationId: 'publication-1',
  data: {},
  ...over
} as ReadableCompositionNode)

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
  it('SDK.RESOLVE-1: carries the name the publication was released under', async () => {
    // Not the composition's, which holds whatever the component was called when the composition was built. A
    // consumer's component map is keyed by the stable one.
    published(publicationOf({ name: 'Hero' }))

    const resolved = await resolveAlone(verifier, node({ component: 'RenamedSince' }))

    expect(resolved.ok && resolved.value.name).toBe('Hero')
    expect(resolved.ok && resolved.value.component).toBe('RenamedSince')
  })

  it('SDK.RESOLVE-1: puts the values in the publication\'s parameter order', async () => {
    // **The join this exists for.** The composition's keys are written in the opposite order on purpose: a
    // resolver reading `data` would hand them over the wrong way round, and every signature would
    // still be valid.
    published(publicationOf({
      attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }, { reference: 'a2', name: 'body', title: 'Body' }]
    }))

    const resolved = await resolveAlone(
      verifier, node({ data: { Body: 'second', Heading: 'first' } as never })
    )

    expect(resolved.ok && resolved.value.values).toEqual({ heading: 'first', body: 'second' })
  })

  it('SDK.RESOLVE-1: reports which kind of component it is', async () => {
    published(publicationOf({ type: 'dynamic', code: 'export default () => 1' }))

    const resolved = await resolveAlone(verifier, node({ type: 'dynamic' }))

    expect(resolved.ok && resolved.value.type).toBe('dynamic')
  })

  it('SDK.RESOLVE-1: carries the bundle for a dynamic component and none for a prebuilt one', async () => {
    // A wrapper reads this to decide whether to render the subtree itself or hand it to the DOM
    // renderer, so its presence is the whole signal.
    published(publicationOf({ type: 'dynamic', code: 'export default () => 1' }))
    const dynamic = await resolveAlone(verifier, node({ type: 'dynamic' }))

    answers.clear()
    published(publicationOf())
    const prebuilt = await resolveAlone(verifier, node())

    expect(dynamic.ok && dynamic.value.executable?.executableCode).toContain('export default')
    expect(prebuilt.ok && 'executable' in prebuilt.value).toBe(false)
  })

  it('SDK.RESOLVE-1: does not evaluate the bundle it carries', async () => {
    // Resolution is framework-agnostic and side-effect free. A resolver that loaded modules would
    // run an author's code before a consumer had decided to render anything.
    published(publicationOf({ type: 'dynamic', code: 'globalThis.__evaluated = true' }))

    await resolveAlone(verifier, node({ type: 'dynamic' }))

    expect((globalThis as Record<string, unknown>).__evaluated).toBeUndefined()
  })

  it('SDK.RESOLVE-1: passes a list of resolved URLs through unchanged', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'links', title: 'Links' }] }))

    const resolved = await resolveAlone(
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

  const child = (): ReadableCompositionNode =>
    node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })

  it('SDK.RESOLVE-1: resolves a slot into resolved nodes rather than composition nodes', async () => {
    withChild()

    const resolved = await resolveAlone(verifier, node({ data: { Body: [child()] } as never }))
    const slot = resolved.ok ? valuesOf(resolved.value).body : undefined

    expect(resolved.ok && slotsOf(resolved.value)).toEqual(['body'])
    expect((slot as ResolvedNode[])[0].name).toBe('Card')
  })

  it('SDK.RESOLVE-1: keeps the children in the order the composition holds them', async () => {
    withChild()
    published(publicationOf({ uid: 'component-3', publicationId: 'publication-3', name: 'Other' }))
    const other = node({ component: 'Other', uid: 'component-3', publicationId: 'publication-3' })

    const resolved = await resolveAlone(verifier, node({ data: { Body: [other, child()] } as never }))
    const slot = resolved.ok ? valuesOf(resolved.value).body as ResolvedNode[] : []

    expect(slot.map(one => one.name)).toEqual(['Other', 'Card'])
  })

  it('SDK.RESOLVE-1: resolves to whatever depth the composition has', async () => {
    withChild()
    const nested = node({ data: { Body: [child()] } as never })

    const resolved = await resolveAlone(verifier, node({ data: { Body: [nested] } as never }))
    const outer = resolved.ok ? valuesOf(resolved.value).body as ResolvedNode[] : []
    const inner = valuesOf(outer[0]).body as ResolvedNode[]

    expect(inner[0].name).toBe('Card')
  })

  it('SDK.RESOLVE-1: resolves an empty slot to an empty list, not to a list of URLs', async () => {
    withChild()

    const resolved = await resolveAlone(verifier, node({ data: { Body: [] } as never }))

    expect(resolved.ok && resolved.value.values).toEqual({ body: [] })
  })

  it('SDK.RESOLVE-1: fails the whole composition for a fault in a child', async () => {
    // A child whose publication does not verify is not a child to leave out. There is no safe
    // partial version of a tampered composition.
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    answers.set('component-2/publication-2', { valid: false, reason: 'signature-invalid' })

    const resolved = await resolveAlone(verifier, node({ data: { Body: [child()] } as never }))

    expect(resolved.ok).toBe(false)
  })
})

describe('what fails the composition', () => {
  /*
   * Everything resolution can discover is a fact about the **documents** — tampering, or two signed
   * documents disagreeing. The other kind of failure, a verified artifact whose code will not run,
   * cannot arise here because nothing here runs anything.
   */

  it('SDK.RESOLVE-1: refuses a node that was never published', async () => {
    const resolved = await resolveAlone(
      verifier, { component: 'Hero', type: 'prebuilt', data: {} } as ReadableCompositionNode
    )

    expect(!resolved.ok && resolved.reason).toContain('node-unpublished')
  })

  it('SDK.RESOLVE-1: refuses when nothing is published at the pin', async () => {
    const resolved = await resolveAlone(verifier, node())

    expect(!resolved.ok && resolved.reason).toContain('node-publication-absent')
  })

  it('SDK.RESOLVE-1: refuses a publication that does not verify', async () => {
    answers.set('component-1/publication-1', { valid: false, reason: 'signature-invalid' })

    const resolved = await resolveAlone(verifier, node())

    expect(!resolved.ok && resolved.reason).toBe('signature-invalid')
  })

  it('SDK.RESOLVE-1: refuses a composition holding no value for a parameter', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }] }))

    const resolved = await resolveAlone(verifier, node({ data: {} }))

    expect(!resolved.ok && resolved.reason).toContain('node-missing-attribute')
  })

  it('SDK.RESOLVE-1: refuses a publication whose attributes share a name', async () => {
    published(publicationOf({
      attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }, { reference: 'a2', name: 'subheading', title: 'Heading' }]
    }))

    const resolved = await resolveAlone(verifier, node({ data: { Heading: 'x' } as never }))

    expect(!resolved.ok && resolved.reason).toContain('publication-duplicate-attribute-name')
  })
})

describe('fetching one publication once', () => {
  const threeCards = (): ReadableCompositionNode => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Card' }))
    const card = node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })
    return node({ data: { Body: [card, card, card] } as never })
  }

  it('SDK.RESOLVE-1: verifies a repeated publication once', async () => {
    await resolveAlone(verifier, threeCards())

    expect(asked.filter(one => one === 'component-2/publication-2')).toHaveLength(1)
  })

  it('SDK.RESOLVE-1: still resolves a node per placement', async () => {
    // Caching the publication must not become caching the node: three placements are three nodes,
    // and two nodes of one component carry different values.
    const resolved = await resolveAlone(verifier, threeCards())
    const slot = resolved.ok ? valuesOf(resolved.value).body as ResolvedNode[] : []

    expect(slot).toHaveLength(3)
  })

  it('SDK.RESOLVE-1: gives two placements their own values', async () => {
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

    const resolved = await resolveAlone(
      verifier, node({ data: { Body: [card('one'), card('two')] } as never })
    )
    const slot = resolved.ok ? valuesOf(resolved.value).body as ResolvedNode[] : []

    expect(slot.map(one => valuesOf(one).title)).toEqual(['one', 'two'])
  })

  it('SDK.RESOLVE-1: reaches a refusal once rather than per placement', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    answers.set('component-2/publication-2', { valid: false, reason: 'signature-invalid' })
    const card = node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })

    await resolveAlone(verifier, node({ data: { Body: [card, card, card] } as never }))

    expect(asked.filter(one => one === 'component-2/publication-2')).toHaveLength(1)
  })
})

describe('telling a consumer what it has not supplied', () => {
  /*
   * **The rule lives here rather than in each wrapper**, because it is easy to get wrong in a way
   * nothing reveals: a composition naming a component the consumer does not have must be *refused*, not
   * rendered with a gap. Four wrappers each deciding that for themselves is four chances to serve a
   * composition quietly missing part of itself.
   */
  const identity = (name: string) => ({ component: name, name, uid: name, publicationId: 'p' })
  const tree = (): ResolvedNode => ({
    ...identity('Page'), type: 'prebuilt', slots: ['body'],
    values: {
      body: [
        { ...identity('Card'), type: 'prebuilt', slots: [], values: {} },
        { ...identity('Hero'), type: 'dynamic', slots: [], values: [] }
      ]
    }
  } as never)

  it('SDK.RESOLVE-2: lists every component a tree uses, each once', () => {
    expect(componentsUsed(tree())).toEqual(['Page', 'Card', 'Hero'])
  })

  it('SDK.RESOLVE-2: names what is missing', () => {
    expect(missingComponents(tree(), ['Page'])).toEqual(['Card'])
  })

  it('SDK.RESOLVE-2: says nothing when everything is supplied', () => {
    expect(missingComponents(tree(), ['Page', 'Card'])).toEqual([])
  })

  it('SDK.RESOLVE-2: does not ask a consumer for a dynamic component', () => {
    // Its code came from the CMS and arrives in the publication, so there is nothing to supply.
    expect(missingComponents(tree(), ['Page', 'Card'])).not.toContain('Hero')
  })
})

describe('telling a slot from a list of URLs', () => {
  const slotsHolding = async (value: unknown): Promise<unknown> => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Card' }))

    const resolved = await resolveAlone(verifier, node({ data: { Body: value } as never }))

    return resolved.ok ? slotsOf(resolved.value) : resolved
  }

  it('SDK.RESOLVE-2: recognizes children', async () => {
    const card = node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })

    expect(await slotsHolding([card])).toEqual(['body'])
  })

  it('SDK.RESOLVE-2: does not mistake a list of URLs for children', async () => {
    expect(await slotsHolding(['https://example.com'])).toEqual([])
  })

  it('SDK.RESOLVE-2: does not mistake text for children', async () => {
    for (const value of ['Heading', 42, true]) expect(await slotsHolding(value)).toEqual([])
  })
})

describe('fetching a composition\'s publications at once', () => {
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

  const nested = (): ReadableCompositionNode => {
    const leaf = node({ component: 'Leaf', uid: 'leaf', publicationId: 'p' })
    const card = (uid: string) => node({ component: 'Card', uid, publicationId: 'p', data: { Body: [leaf] } as never })
    return node({ uid: 'root', publicationId: 'p', data: { Body: [card('first'), card('second')] } as never })
  }

  const withBody = (uid: string) => ({
    valid: true,
    value: { publication: publicationOf({ uid, publicationId: 'p', attributes: [{ reference: 'a', name: 'body', title: 'Body' }] }) }
  })

  it('SDK.RESOLVE-1: asks for every publication at every depth before any has answered', async () => {
    const { verifier, pending } = held()

    resolveAlone(verifier, nested()).catch(() => {})
    await settle()

    expect(pending.map(one => one.pin).sort()).toEqual(['first/p', 'leaf/p', 'root/p', 'second/p'])
  })

  it('SDK.RESOLVE-1: asks for a publication pinned in several places once, even while it is in flight', async () => {
    const { verifier, pending } = held()

    resolveAlone(verifier, nested()).catch(() => {})
    await settle()

    expect(pending.filter(one => one.pin === 'leaf/p')).toHaveLength(1)
  })

  it('SDK.RESOLVE-1: reports the first fault in composition order, not the first to arrive', async () => {
    const { verifier, pending } = held()
    const answer = (pin: string, verdict: unknown): void => { pending.find(one => one.pin === pin)?.answer(verdict) }

    const resolving = resolveAlone(verifier, nested())
    resolving.catch(() => {})
    await settle()
    answer('second/p', { valid: false, reason: 'second-fault' })
    await settle()
    answer('first/p', { valid: false, reason: 'first-fault' })
    answer('root/p', withBody('root'))
    answer('leaf/p', withBody('leaf'))

    expect(await resolving).toEqual({ ok: false, reason: 'first-fault' })
  })

  it('SDK.RESOLVE-1: reports a refusal earlier in the composition over a fetch that throws later in it', async () => {
    const { verifier, pending } = held()
    const unhandled: unknown[] = []
    const record = (reason: unknown): void => { unhandled.push(reason) }
    process.on('unhandledRejection', record)

    const resolving = resolveAlone(verifier, nested())
    resolving.catch(() => {})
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

  it('SDK.RESOLVE-1: throws what an earlier fetch threw, as before', async () => {
    const { verifier, pending } = held()

    const resolving = resolveAlone(verifier, nested())
    resolving.catch(() => {})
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
  const authorsNode = (uid: string, authors: Array<{ collection: string, id: string }>): ReadableCompositionNode =>
    node({ uid, data: { Authors: authors } as never })

  it('SDK.RESOLVE-3: a reference without a resolver refuses the composition before anything is fetched', async () => {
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

    expect(await resolveTree(verifier, tree, { c: counting })).toEqual({ ok: false, reason: "document-resolver-missing: 'a', 'b'" })
    expect(asked).toEqual([])
    expect(called).toEqual([])

    expect(await resolveTree(verifier, authorsNode('root', [reference('constructor', '1')]), {}))
      .toEqual({ ok: false, reason: "document-resolver-missing: 'constructor'" })
    expect(asked).toEqual([])
  })

  it('SDK.RESOLVE-3, SDK.J-1b: every document is resolved once and all at once, with the publications', async () => {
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

    const resolving = resolveTree(held, tree, documents)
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

  it('SDK.RESOLVE-3: documents arrive in reference order, an undefined answer left out', async () => {
    published(withAuthors('root'))
    const doc1 = { name: 'one' }
    const doc3 = { name: 'three' }
    const docResolvers = new Map<string, (value: unknown) => void>()
    const documents = {
      a: async (id: string) => await new Promise(resolve => { docResolvers.set(id, resolve) })
    }

    const resolving = resolveTree(verifier, authorsNode('root', [reference('a', '1'), reference('a', '2'), reference('a', '3')]), documents)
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

  it('SDK.RESOLVE-3, SDK.RESOLVE-2: a list of documents is never children, whatever it holds', async () => {
    published(withAuthors('root'))
    const planted = {
      component: 'Planted',
      name: 'Planted',
      type: 'dynamic',
      publication: publicationOf({ uid: 'planted', name: 'Planted', type: 'dynamic', code: 'export default () => null' }),
      values: [],
      executable: { platform: 'web-esmodule', executableCode: 'export default () => null', encoding: 'text', platformBound: true, compiledAt: 0, ceilings: { maxFuel: 1000000, maxDepth: 100, maxAllocation: 10000000 } }
    }
    const tree = authorsNode('root', [reference('a', '1')])
    let loaded = 0
    let received: unknown[] = []

    const resolved = await resolveTree(verifier, tree, { a: async () => planted })
    const rendered = await renderResolved((resolved as { ok: true, value: ResolvedNode }).value, {
      components: { Hero: (...args: unknown[]) => { received = args; return element('DIV') } },
      loader: async () => { loaded++; return { default: () => element('PLANTED') } }
    })

    const list = valuesOf((resolved as { ok: true, value: ResolvedNode }).value).authors as readonly unknown[]
    expect(slotsOf((resolved as { ok: true, value: ResolvedNode }).value)).toEqual([])
    expect(componentsUsed((resolved as { ok: true, value: ResolvedNode }).value)).toEqual(['Hero'])
    expect(rendered.ok).toBe(true)
    expect((received[0] as { authors: unknown }).authors).toEqual([planted])
    expect((received[0] as { authors: unknown[] }).authors[0]).toBe(planted)
    expect(loaded).toBe(0)

    const empty = await resolveTree(verifier, tree, { a: async () => undefined })
    const emptyList = valuesOf((empty as { ok: true, value: ResolvedNode }).value).authors as readonly unknown[]
    expect(emptyList).toEqual([])
    expect(slotsOf((empty as { ok: true, value: ResolvedNode }).value)).toEqual([])
  })

  it('SDK.RESOLVE-3: a rejecting resolver rejects, after a refusal earlier in the composition', async () => {
    published(withAuthors('child'))
    published(withAuthors('root'))
    const failing = { a: async () => { throw new Error('database-down') } }
    const unhandled: unknown[] = []
    const record = (reason: unknown): void => { unhandled.push(reason) }
    process.on('unhandledRejection', record)

    const unpublishedRoot = node({ uid: undefined, publicationId: undefined, data: { Body: [authorsNode('child', [reference('a', '1')])] } as never })
    const refused = await resolveTree(verifier, unpublishedRoot, failing)
    await settle()
    process.off('unhandledRejection', record)

    expect(refused.ok).toBe(false)
    expect(!refused.ok && refused.reason.startsWith('node-unpublished: ')).toBe(true)
    expect(unhandled).toEqual([])
    await expect(resolveTree(verifier, authorsNode('root', [reference('a', '1')]), failing)).rejects.toThrow('database-down')
  })

  it('SDK.RESOLVE-3: resolveTree and renderTree without documents refuse a composition with references', async () => {
    published(withAuthors('root'))
    const tree = authorsNode('root', [reference('a', '1')])

    expect(await resolveAlone(verifier, tree)).toEqual({ ok: false, reason: "document-resolver-missing: 'a'" })
    expect(await renderTree(verifier, tree, { components: { Hero: () => element('DIV') } }))
      .toEqual({ ok: false, reason: "document-resolver-missing: 'a'" })
  })
})

describe('prop names in resolution', () => {
  const code = 'export default () => 1'

  it('SDK.RESOLVE-1: resolves a prebuilt node into a named values record regardless of attributeOrder', async () => {
    const publication = publicationOf({
      attributes: [
        { reference: 'a1', name: 'heading', title: 'Hero heading' },
        { reference: 'a2', name: 'body', title: 'Main body' }
      ]
    })
    publication.attributeOrder = ['a2', 'a1']
    published(publication)

    const resolved = await resolveAlone(
      verifier, node({ data: { 'Hero heading': 'first', 'Main body': 'second' } as never })
    )

    expect(resolved.ok && resolved.value.type).toBe('prebuilt')
    expect(resolved.ok && resolved.value.values).toEqual({ heading: 'first', body: 'second' })
    expect(resolved.ok && 'executable' in resolved.value).toBe(false)
  })

  it('SDK.RESOLVE-1: looks up prebuilt node.data by own property so missing Object.prototype titles refuse', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'label', title: 'toString' }] }))

    const resolved = await resolveAlone(verifier, node({ data: {} }))

    expect(resolved.ok).toBe(false)
    expect(!resolved.ok && resolved.reason).toMatch(/^node-missing-attribute: /)
  })

  it('SDK.RESOLVE-1: refuses a prebuilt publication whose prop names do not qualify', async () => {
    published(publicationOf({
      attributes: [{ reference: 'a1', name: '550e8400-e29b-41d4-a716-446655440000', title: 'Heading' }]
    }))

    const resolved = await resolveAlone(verifier, node({ data: { Heading: 'x' } as never }))

    expect(resolved.ok).toBe(false)
    expect(!resolved.ok && resolved.reason).toMatch(/^publication-attribute-invalid-prop-name: /)
  })

  it('SDK.RESOLVE-1: keeps dynamic node values as a positional array', async () => {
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

    const resolved = await resolveAlone(
      verifier, node({ type: 'dynamic', data: { Heading: 'first', Body: 'second' } as never })
    )

    expect(resolved.ok && resolved.value.type).toBe('dynamic')
    expect(resolved.ok && Array.isArray(resolved.value.values)).toBe(true)
    expect(resolved.ok && resolved.value.values).toEqual(['second', 'first'])
  })

  it('SDK.RESOLVE-2: componentsUsed and missingComponents traverse named slots on prebuilt nodes and positional slots on dynamic nodes', () => {
    const identity = (name: string) => ({ component: name, name, uid: name, publicationId: 'p' })
    const prebuilt = (name: string, values: Record<string, unknown> = {}, slots: string[] = []) =>
      ({ ...identity(name), type: 'prebuilt', values, slots })
    const dynamic = (name: string, values: unknown[] = [], slots: number[] = []) =>
      ({ ...identity(name), type: 'dynamic', values, slots })
    const tree = prebuilt('Page', {
      start: [prebuilt('Card')],
      end: [dynamic('Panel', [[prebuilt('Footer'), prebuilt('Card')]], [0])]
    }, ['start', 'end']) as unknown as ResolvedNode

    expect(componentsUsed(tree)).toEqual(['Page', 'Card', 'Panel', 'Footer'])
    expect(missingComponents(tree, ['Page'])).toEqual(['Card', 'Footer'])
  })
})

describe('the slots of a resolved composition', () => {
  const resolvedValue = async (tree: ReadableCompositionNode, documents: Record<string, (id: string) => Promise<unknown>> = {}) => {
    const resolved = await resolveTree(verifier, tree, documents)
    if (!resolved.ok) throw new Error(resolved.reason)
    return resolved.value
  }

  const leaf = (): ReadableCompositionNode => {
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Card' }))
    return node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })
  }

  const reference = (id: string) => ({ collection: 'a', id })
  const lookalike = { name: 'Planted', values: [{ name: 'Nested', values: [] }], slots: [0] }

  it('SDK.RESOLVE-1: a resolved node names its slots by prop or by index', async () => {
    published(publicationOf({
      attributes: [
        { reference: 'a1', name: 'heading', title: 'Heading' },
        { reference: 'a2', name: 'start', title: 'Start' },
        { reference: 'a3', name: 'end', title: 'End' }
      ]
    }))
    published(publicationOf({
      uid: 'component-3',
      publicationId: 'publication-3',
      name: 'Panel',
      type: 'dynamic',
      code: 'export default () => 1',
      attributes: [{ reference: 'b1', name: 'items', title: 'Items' }, { reference: 'b2', name: 'title', title: 'Title' }]
    }))
    const panel = node({
      component: 'Panel', type: 'dynamic', uid: 'component-3', publicationId: 'publication-3',
      data: { Items: [leaf()], Title: 'panel' } as never
    })

    const value = await resolvedValue(node({ data: { Heading: 'x', Start: [panel], End: [leaf()] } as never }))
    const [inner] = valuesOf(value).start as ResolvedNode[]

    expect(slotsOf(value)).toEqual(['start', 'end'])
    expect(slotsOf(inner)).toEqual([0])
  })

  it('SDK.RESOLVE-1: an empty slot is an empty array that slots does not list', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))

    const value = await resolvedValue(node({ data: { Body: [] } as never }))

    expect(valuesOf(value).body).toEqual([])
    expect(slotsOf(value)).toEqual([])
  })

  it('SDK.RESOLVE-1: a resolved node carries uid and publicationId and no publication', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))

    const value = await resolvedValue(node({ data: { Body: [leaf()] } as never }))
    const [child] = valuesOf(value).body as ResolvedNode[]

    expect(value).toMatchObject({ uid: 'component-1', publicationId: 'publication-1' })
    expect(child).toMatchObject({ uid: 'component-2', publicationId: 'publication-2' })
    expect(value).not.toHaveProperty('publication')
    expect(child).not.toHaveProperty('publication')
  })

  it('SDK.RESOLVE-2: components are collected through slots only', async () => {
    published(publicationOf({
      attributes: [{ reference: 'a1', name: 'authors', title: 'Authors' }, { reference: 'a2', name: 'body', title: 'Body' }]
    }))
    const tree = node({ data: { Authors: [reference('1')], Body: [leaf()] } as never })

    const value = await resolvedValue(tree, { a: async () => lookalike })

    expect(componentsUsed(value)).toEqual(['Hero', 'Card'])
    expect(missingComponents(value, ['Hero'])).toEqual(['Card'])
  })

  it('SDK.RESOLVE-3: a document list is never a slot', async () => {
    published(publicationOf({
      attributes: [{ reference: 'a1', name: 'authors', title: 'Authors' }, { reference: 'a2', name: 'editors', title: 'Editors' }]
    }))
    const tree = node({ data: { Authors: [], Editors: [reference('1')] } as never })

    const value = await resolvedValue(tree, { a: async () => lookalike })

    expect(valuesOf(value).authors).toEqual([])
    expect(valuesOf(value).editors).toEqual([lookalike])
    expect(slotsOf(value)).toEqual([])
  })
})

describe('the node uid of a draft', () => {
  it('SDK.RESOLVE-1: nodeUid is copied verbatim from the readable node and omitted when absent', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Leaf' }))
    const leaf = node({ component: 'Leaf', uid: 'component-2', publicationId: 'publication-2', nodeUid: 'leaf-uid' } as never)
    const tree = node({ nodeUid: 'root-uid', data: { Body: [leaf, node({ component: 'Leaf', uid: 'component-2', publicationId: 'publication-2' })] } as never })

    const resolved = await resolveAlone(verifier, tree)

    expect(resolved.ok && (resolved.value as { nodeUid?: string }).nodeUid).toBe('root-uid')
    const [first, second] = (resolved.ok ? (valuesOf(resolved.value).body as Array<Record<string, unknown>>) : [])
    expect(first.nodeUid).toBe('leaf-uid')
    expect('nodeUid' in second).toBe(false)

    const bare = await resolveAlone(verifier, node({ component: 'Leaf', uid: 'component-2', publicationId: 'publication-2' }))
    expect(bare.ok && 'nodeUid' in bare.value).toBe(false)
  })
})

describe('which build a node gets', () => {
  const WEB = 'web-esmodule'
  const BOTH_ORDERS = [[WEB, 'wasm'], ['wasm', WEB]]
  const CEILINGS = { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 }

  const webBuild = { platform: WEB, executableCode: 'web', encoding: 'text', platformBound: true, compiledAt: 0, ceilings: CEILINGS }
  const wasmBuild = { platform: 'wasm', executableCode: 'AA==', encoding: 'base64', platformBound: false, compiledAt: 0, ceilings: CEILINGS }

  type Kind = 'web' | 'wasm' | 'frame' | 'both'
  type Publication = ReturnType<typeof publicationOf> & { executables?: Array<typeof webBuild> }

  const BODY = { reference: 'b', name: 'body', title: 'Body' }
  const RELATED = { reference: 'r', name: 'related', title: 'Related' }

  const releaseOf = (uid: string, attributes: AttributeSpec[], executables?: Array<typeof webBuild>): Publication => ({
    ...publicationOf({ uid, publicationId: 'p', type: executables === undefined ? 'prebuilt' : 'dynamic', name: uid, attributes }),
    ...(executables === undefined ? {} : { executables })
  })

  const BUILDS: Record<Kind, Array<typeof webBuild> | undefined> = {
    web: [webBuild], wasm: [wasmBuild], frame: undefined, both: [webBuild, wasmBuild]
  }

  const resolveFor = resolveTree as unknown as (
    from: Verifier, tree: ReadableCompositionNode, documents: Record<string, (id: string) => Promise<unknown>>,
    platforms: readonly string[]
  ) => ReturnType<typeof resolveTree>

  const answerTo = (publication: Publication, platforms: readonly string[]): unknown => {
    if (publication.executables === undefined) return { valid: true, value: { publication } }
    const executable = platforms
      .map(platform => publication.executables?.find(one => one.platform === platform))
      .find(one => one !== undefined)
    if (executable !== undefined) return { valid: true, value: { publication, executable } }
    const built = publication.executables.map(one => one.platform).join(', ')
    return {
      valid: false,
      reason: `publication-unsupported-platform: this SDK runs ${platforms.join(', ')}, and this publication was built for ${built}`
    }
  }

  const releases = new Map<string, Publication>()

  const release = (publication: Publication): void => { releases.set(`${publication.uid}/p`, publication) }

  const verifierFor = (platforms: readonly string[]): Verifier => ({
    component: async ({ uid, publicationId }: { uid: string, publicationId: string }) => {
      const key = `${uid}/${publicationId}`
      asked.push(key)
      return answerTo(releases.get(key) as Publication, platforms)
    }
  } as unknown as Verifier)

  beforeEach(() => {
    releases.clear()
    for (const kind of ['web', 'wasm', 'frame'] as const) release(releaseOf(kind, [BODY], BUILDS[kind]))
    release(releaseOf('both', [], BUILDS.both))
  })

  const pinned = (uid: string, data: Record<string, unknown> = {}): ReadableCompositionNode =>
    node({ component: uid, uid, publicationId: 'p', type: releases.get(`${uid}/p`)?.type ?? 'dynamic', data: data as never })

  const holding = (uid: string, ...children: ReadableCompositionNode[]): ReadableCompositionNode =>
    pinned(uid, { Body: children })

  const childrenIn = (resolved: ResolvedNode): ResolvedNode[] =>
    (resolved.type === 'prebuilt' ? resolved.values.body : resolved.values[0]) as ResolvedNode[]

  const valueOf = (resolved: Awaited<ReturnType<typeof resolveTree>>): ResolvedNode => {
    if (!resolved.ok) throw new Error(resolved.reason)
    return resolved.value
  }

  const ABOVE: Array<{ label: string, above: Kind[], same?: string }> = [
    { label: 'nothing above', above: [] },
    { label: 'a prebuilt above', above: ['frame'] },
    { label: 'under web', above: ['web'], same: WEB },
    { label: 'under wasm', above: ['wasm'], same: 'wasm' },
    { label: 'a prebuilt under web', above: ['web', 'frame'], same: WEB },
    { label: 'a prebuilt under wasm', above: ['wasm', 'frame'], same: 'wasm' }
  ]

  const builds = ABOVE.flatMap(row => BOTH_ORDERS.map(platforms => ({
    ...row,
    name: `${row.label}, asked ${platforms.join(' then ')}`,
    platforms,
    expected: row.same ?? platforms[0]
  })))

  const chosenByTheVerifier = (row: typeof builds[number]): boolean => row.expected === row.platforms[0]

  const chosenBuild = async ({ above, platforms }: typeof builds[number]): Promise<unknown> => {
    const tree = above.reduceRight((child, kind) => holding(kind, child), pinned('both'))
    let resolved = valueOf(await resolveFor(verifierFor(platforms), tree, {}, platforms))
    above.forEach(() => { resolved = childrenIn(resolved)[0] })
    return resolved.executable
  }

  const buildOf = (platform: string): unknown => platform === WEB ? webBuild : wasmBuild

  it.each(builds.filter(chosenByTheVerifier))('SDK.RESOLVE-5: which build a node gets: $name', async row => {
    expect(await chosenBuild(row)).toEqual(buildOf(row.expected))
  })

  it.each(builds.filter(row => !chosenByTheVerifier(row)))('SDK.RESOLVE-5: which build a node gets: $name', async row => {
    expect(await chosenBuild(row)).toEqual(buildOf(row.expected))
  })

  it('SDK.RESOLVE-5: under another platform a node gets a build that is not bound to its own', async () => {
    const platforms = [WEB, 'wasm']

    const underWeb = childrenIn(valueOf(await resolveFor(verifierFor(platforms), holding('web', pinned('wasm', { Body: [] })), {}, platforms)))

    expect(underWeb.map(child => child.executable)).toEqual([wasmBuild])
  })

  it('SDK.RESOLVE-5: one publication gives two nodes different builds', async () => {
    const platforms = [WEB, 'wasm']
    const tree = holding('frame', holding('web', pinned('both')), holding('wasm', pinned('both')))

    const [underWeb, underWasm] = childrenIn(valueOf(await resolveFor(verifierFor(platforms), tree, {}, platforms)))

    expect(childrenIn(underWeb)[0].executable).toEqual(webBuild)
    expect(childrenIn(underWasm)[0].executable).toEqual(wasmBuild)
    expect(asked.filter(key => key === 'both/p')).toHaveLength(1)
  })

  const noBuild = async (platforms: string[], tree: () => ReadableCompositionNode) =>
    await resolveFor(verifierFor(platforms), tree(), {}, platforms)

  const refusal = (runs: string, built: string): unknown => ({
    ok: false,
    reason: `publication-unsupported-platform: this SDK runs ${runs}, and this publication was built for ${built}`
  })

  it.each([
    { name: 'web under wasm', platforms: [WEB, 'wasm'], tree: () => holding('wasm', pinned('web', { Body: [] })), runs: 'wasm', built: WEB }
  ])('SDK.RESOLVE-5, SDK.RESOLVE-1: no build for a node: $name', async ({ platforms, tree, runs, built }) => {
    expect(await noBuild(platforms, tree)).toEqual(refusal(runs, built))
  })

  it.each([
    { name: 'wasm without a runtime for it', platforms: [WEB], tree: () => holding('wasm'), runs: WEB, built: 'wasm' }
  ])('SDK.RESOLVE-5, SDK.RESOLVE-1: no build for a node: $name', async ({ platforms, tree, runs, built }) => {
    expect(await noBuild(platforms, tree)).toEqual(refusal(runs, built))
  })

  const reference = (collection: string) => ({ collection, id: '1' })

  it('SDK.RESOLVE-5, SDK.RESOLVE-3: references stay under another platform', async () => {
    const platforms = [WEB, 'wasm']
    release(releaseOf('wasm', [RELATED, BODY], [wasmBuild]))
    release(releaseOf('frame', [RELATED]))
    const tree = pinned('wasm', { Related: [reference('posts')], Body: [pinned('frame', { Related: [reference('authors')] })] })

    const root = valueOf(await resolveFor(verifierFor(platforms), tree, {}, platforms))
    const [related, body] = root.values as unknown as [unknown[], ResolvedNode[]]
    const below = (body[0].values as unknown as { related: unknown[] }).related

    expect(related).toEqual([reference('posts')])
    expect(below).toEqual([reference('authors')])
    expect([Object.isFrozen(related), Object.isFrozen(below)]).toEqual([true, true])
  })

  const referringWebs = (): ReadableCompositionNode => {
    release(releaseOf('web', [RELATED, BODY], [webBuild]))
    release(releaseOf('other', [RELATED], [webBuild]))
    return pinned('web', { Related: [reference('unknown')], Body: [pinned('other', { Related: [reference('authors')] })] })
  }

  const missingFunction = async (platforms: string[]) => {
    const requested: string[] = []
    const documents = { authors: async (id: string) => { requested.push(id); return { id } } }
    const resolved = await resolveFor(verifierFor(platforms), referringWebs(), documents, platforms)
    return { resolved, requested }
  }

  const MISSING = { ok: false, reason: "document-resolver-missing: 'unknown'" }

  it('SDK.RESOLVE-3: a missing function is refused before any is called, with more platforms', async () => {
    const { resolved, requested } = await missingFunction([WEB, 'wasm'])

    expect(resolved).toEqual(MISSING)
    expect(requested).toEqual([])
  })

  it('SDK.RESOLVE-3: with web-esmodule alone the refusal comes before any request', async () => {
    const { resolved } = await missingFunction([WEB])

    expect(resolved).toEqual(MISSING)
    expect(asked).toEqual([])
  })

  it('SDK.RESOLVE-1: the first fault in composition order, with more platforms', async () => {
    const platforms = [WEB, 'wasm']
    const pending = new Map<string, (verdict: unknown) => void>()
    const held = {
      component: async ({ uid }: { uid: string }) =>
        await new Promise(resolve => { pending.set(uid, resolve) })
    } as unknown as Verifier
    const settle = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 0)) }
    const tree = holding('web', pinned('first', {}), pinned('second', {}))

    const resolving = resolveFor(held, tree, {}, platforms)
    resolving.catch(() => {})
    await settle()
    pending.get('web')?.(answerTo(releases.get('web/p') as Publication, platforms))
    await settle()
    pending.get('second')?.({ valid: false, reason: 'second-fault' })
    await settle()
    pending.get('first')?.({ valid: false, reason: 'first-fault' })

    expect(await resolving).toEqual({ ok: false, reason: 'first-fault' })
  })

  it('SDK.RESOLVE-2: components below another platform are not missing', () => {
    const under = prebuiltNode('Under')
    const module = builtFor(dynamicNode('Module', [[under]], [0]), 'wasm')
    const root = dynamicNode('Root', [[module, prebuiltNode('Beside')]], [0]) as unknown as ResolvedNode

    expect(missingComponents(root, [])).toEqual(['Beside'])
    expect(componentsUsed(root)).toEqual(['Root', 'Module', 'Under', 'Beside'])
  })
})
