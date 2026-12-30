import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderResolved } from './render.js'
import { hoistGenoa } from '../index.js'
import { renderTree, prebuiltNode, dynamicNode, builtFor, compositionOf } from '../../test/compositions.js'
import { handModule, base64Of, wasmNode, DEFAULT_CEILINGS } from '../../test/wasmModules.js'
import { bridgeCallerNode } from '../../test/bridgeComponent.js'
import type { Verifier } from '../verify/client.js'
import type { ReadableCompositionNode } from '../verify/compositionTree.js'
import { JSDOM } from 'jsdom'

/**
 * Rendering a verified tree.
 *
 * Everything here starts from a tree a verifier has already accepted. What is left is the second
 * signature — each node's publication — and what happens when the code inside a verified one turns
 * out to be wrong.
 *
 * **The property these are organized around is the failure split.** A fault in the *documents* fails
 * the whole composition, because the plausible tampering leaves something that looks entirely ordinary and
 * rendering the rest would be rendering whatever was written to the bucket. A fault in the *code*
 * fails one node, because an author's bug is not grounds for failing a request. Nearly half of what
 * follows exists to pin down which side of that line each fault falls on, since a renderer that got
 * it backwards would look correct on every composition where nothing is wrong.
 *
 * No DOM is used. The SDK builds no nodes — components do — so a node here is anything shaped like
 * one, which is also exactly what the renderer checks for and why it checks that way.
 */

/** Something a renderer will accept as a node, without a document to make one. */
const element = (name: string, children: unknown[] = []): Node =>
  ({ nodeType: 1, nodeName: name, children }) as unknown as Node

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

const node = (over: Partial<ReadableCompositionNode> = {}): ReadableCompositionNode => ({
  component: 'Hero',
  type: 'prebuilt',
  uid: 'component-1',
  publicationId: 'publication-1',
  data: {},
  ...over
} as ReadableCompositionNode)

/** What the verifier answers for each pin, and how many times it was asked. */
let answers: Map<string, unknown>
let asked: string[]

const verifier = {
  component: async ({ uid, publicationId }: { uid: string, publicationId: string }) => {
    const key = `${uid}/${publicationId}`
    asked.push(key)
    return answers.get(key)
  }
} as unknown as Verifier

/** Publishes a prebuilt component that a consumer supplies under `name`. */
const published = (publication: ReturnType<typeof publicationOf>) => {
  answers.set(`${publication.uid}/${publication.publicationId}`, { valid: true, value: {
    publication,
    ...(publication.executables === undefined ? {} : { executable: publication.executables[0] })
  } })
}

beforeEach(() => {
  answers = new Map()
  asked = []
})

describe('rendering a node', () => {
  it('SDK.RENDER-1: returns what the consumer\'s component built', async () => {
    published(publicationOf())
    const hero = element('SECTION')

    const rendered = await renderTree(verifier, node(), { components: { Hero: () => hero } })

    expect(rendered.ok && rendered.value).toBe(hero)
  })

  it('SDK.RENDER-1: resolves a prebuilt component by the name the publication carries', async () => {
    // Not by the node's, which holds whatever the component was called when the *composition* was built. A
    // publication is immutable, so the name it was released under is the stable one — renaming a
    // component between publishing it and building a composition makes the two differ legitimately.
    published(publicationOf({ name: 'Hero' }))

    const rendered = await renderTree(
      verifier,
      node({ component: 'RenamedSincePublication' }),
      { components: { Hero: () => element('SECTION') } }
    )

    expect(rendered.ok).toBe(true)
  })

  it('SDK.RENDER-1: reports an empty list of failures when nothing went wrong', async () => {
    published(publicationOf())

    const rendered = await renderTree(verifier, node(), { components: { Hero: () => element('DIV') } })

    expect(rendered.ok && rendered.failures).toEqual([])
  })
})

describe('passing values to parameters', () => {
  it('SDK.RENDER-1: passes them in the publication\'s order, not the composition\'s', async () => {
    // **The property the resolution seam exists for.** A component's attributes are positional and a node's data is
    // keyed, so the order has to come from the signed publication. Written with the composition's keys in
    // the opposite order, so a renderer reading `data` would pass them the wrong way round and this
    // would fail.
    published(publicationOf({
      attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }, { reference: 'a2', name: 'body', title: 'Body' }]
    }))
    let received: unknown[] = []

    await renderTree(
      verifier,
      node({ data: { Body: 'second', Heading: 'first' } as never }),
      { components: { Hero: (...args: unknown[]) => { received = args; return element('DIV') } } }
    )

    expect(received).toEqual([{ heading: 'first', body: 'second' }])
  })

  it('SDK.RENDER-1: looks a value up by the attribute\'s name and finds it through the uid', async () => {
    // The join this whole path rests on: the order is uids, the composition's keys are names, and the
    // publication's attributes are what connects them.
    published(publicationOf({ attributes: [{ reference: 'ref-9f2c', name: 'heading', title: 'Heading' }] }))
    let received: unknown[] = []

    await renderTree(
      verifier,
      node({ data: { Heading: 'Welcome' } as never }),
      { components: { Hero: (...args: unknown[]) => { received = args; return element('DIV') } } }
    )

    // A prebuilt component is the consumer's own code and receives its attributes and nothing else.
    expect(received).toEqual([{ heading: 'Welcome' }])
  })

  it('SDK.RENDER-1: passes a list of resolved URLs through as it stands', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'links', title: 'Links' }] }))
    let received: unknown[] = []

    await renderTree(
      verifier,
      node({ data: { Links: ['https://example.com'] } as never }),
      { components: { Hero: (...args: unknown[]) => { received = args; return element('DIV') } } }
    )

    expect(received).toEqual([{ links: ['https://example.com'] }])
  })

  it('SDK.RENDER-1: refuses a composition holding no value for a parameter', async () => {
    // The composition and the publication it pinned were written from one description, so a gap means one
    // of the two has been changed since. Calling anyway would leave the parameter undefined with
    // nothing to say which of the two documents is wrong.
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }] }))

    const rendered = await renderTree(verifier, node({ data: {} }), {
      components: { Hero: () => element('DIV') }
    })

    expect(rendered.ok).toBe(false)
    expect(!rendered.ok && rendered.reason).toContain('node-missing-attribute')
  })

  it('SDK.RENDER-1: refuses a publication whose attributes share a name', async () => {
    // The CMS refuses to save one, but publications are immutable and a composition pins one — a release
    // made before that rule existed is still out there and still verifies. The composition would store one
    // value where two belong.
    published(publicationOf({
      attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }, { reference: 'a2', name: 'subheading', title: 'Heading' }]
    }))

    const rendered = await renderTree(verifier, node({ data: { Heading: 'x' } as never }), {
      components: { Hero: () => element('DIV') }
    })

    expect(!rendered.ok && rendered.reason).toContain('publication-duplicate-attribute-name')
  })

  it('SDK.RENDER-1: refuses an order naming an attribute the publication does not describe', async () => {
    const publication = publicationOf({ attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }] })
    publication.attributeOrder = ['a1', 'a2']
    published(publication)

    const rendered = await renderTree(verifier, node({ data: { Heading: 'x' } as never }), {
      components: { Hero: () => element('DIV') }
    })

    expect(!rendered.ok && rendered.reason).toContain('publication-unknown-attribute')
  })
})

describe('slots', () => {
  const withChild = () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({
      uid: 'component-2', publicationId: 'publication-2', name: 'Card'
    }))
  }

  const parent = (...children: ReadableCompositionNode[]): ReadableCompositionNode =>
    node({ data: { Body: children } as never })

  const child = (): ReadableCompositionNode =>
    node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })

  it('SDK.RENDER-1: hands a component its children already rendered', async () => {
    withChild()
    const card = element('ARTICLE')
    let received: unknown[] = []

    await renderTree(verifier, parent(child()), {
      components: {
        Hero: (...args: unknown[]) => { received = args; return element('SECTION') },
        Card: () => card
      }
    })

    expect(received).toEqual([{ body: [card] }])
  })

  it('SDK.RENDER-1: keeps the children in the order the composition holds them', async () => {
    withChild()
    let made = 0
    let received: Node[] = []

    await renderTree(verifier, parent(child(), child(), child()), {
      components: {
        Hero: ({ body }: { body: Node[] }) => { received = body; return element('SECTION') },
        // Numbered as they are built, so the assertion below is about the order the slot arrives in
        // rather than about three interchangeable nodes.
        Card: () => element(`CARD-${made++}`)
      }
    })

    expect(received.map(one => one.nodeName)).toEqual(['CARD-0', 'CARD-1', 'CARD-2'])
  })

  it('SDK.RENDER-1: calls a parent only after every child beneath it', async () => {
    withChild()
    const order: string[] = []

    await renderTree(verifier, parent(child()), {
      components: {
        Hero: () => { order.push('parent'); return element('SECTION') },
        Card: () => { order.push('child'); return element('ARTICLE') }
      }
    })

    expect(order).toEqual(['child', 'parent'])
  })

  it('SDK.RENDER-1: does not mistake an empty slot for a list of URLs', async () => {
    withChild()
    let received: unknown[] = []

    await renderTree(verifier, parent(), {
      components: { Hero: (...args: unknown[]) => { received = args; return element('SECTION') } }
    })

    expect(received).toEqual([{ body: [] }])
  })
})

describe('a fault in the documents fails the composition', () => {
  /*
   * Every one of these is either tampering or a consumer that is not configured for this composition, and
   * the plausible tampering leaves a document that looks entirely ordinary. Rendering the rest would
   * be rendering whatever was written to the bucket, minus the part that gave it away.
   */

  it('SDK.RENDER-1: refuses when a publication does not verify', async () => {
    answers.set('component-1/publication-1', { valid: false, reason: 'signature-invalid' })

    const rendered = await renderTree(verifier, node(), { components: { Hero: () => element('DIV') } })

    expect(!rendered.ok && rendered.reason).toBe('signature-invalid')
  })

  it('SDK.RENDER-1: refuses when nothing is published at the pin', async () => {
    const rendered = await renderTree(verifier, node(), { components: { Hero: () => element('DIV') } })

    expect(!rendered.ok && rendered.reason).toContain('node-publication-absent')
  })

  it('SDK.RENDER-1: refuses a node that was never published', async () => {
    const rendered = await renderTree(
      verifier,
      { component: 'Hero', type: 'prebuilt', data: {} } as ReadableCompositionNode,
      { components: { Hero: () => element('DIV') } }
    )

    expect(!rendered.ok && rendered.reason).toContain('node-unpublished')
  })

  it('SDK.RENDER-1: refuses when the consumer supplied no component of that name', async () => {
    // A consumer that has not been given the components this composition is built from. Not a fault in the
    // composition, and every other node of that component would fail identically.
    published(publicationOf())

    const rendered = await renderTree(verifier, node(), { components: {} })

    expect(!rendered.ok && rendered.reason).toContain('component-not-supplied')
  })

  it('SDK.RENDER-1: refuses when what the consumer supplied is not callable', async () => {
    published(publicationOf())

    const rendered = await renderTree(verifier, node(), {
      components: { Hero: 'a string' as never }
    })

    expect(!rendered.ok && rendered.reason).toContain('component-not-a-function')
  })

  it('SDK.RENDER-1: fails the whole composition for a fault in a child, not just that child', async () => {
    // **The test that keeps the split honest in the direction that matters.** Containing this would
    // serve a composition with the tampered node quietly missing from it.
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    answers.set('component-2/publication-2', { valid: false, reason: 'signature-invalid' })

    const rendered = await renderTree(
      verifier,
      node({ data: { Body: [node({ uid: 'component-2', publicationId: 'publication-2' })] } as never }),
      { components: { Hero: () => element('SECTION') } }
    )

    expect(rendered.ok).toBe(false)
  })
})

describe('a fault in the code fails one node', () => {
  const parentOf = (...children: ReadableCompositionNode[]): ReadableCompositionNode => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    return node({ data: { Body: children } as never })
  }

  const broken = (name: string, publicationId: string): ReadableCompositionNode => {
    published(publicationOf({ uid: 'component-2', publicationId, name }))
    return node({ component: name, uid: 'component-2', publicationId })
  }

  it('SDK.RENDER-1: leaves a child out when its component throws, and renders the rest', async () => {
    const tree = parentOf(broken('Bad', 'publication-2'))
    let received: unknown[] = []

    const rendered = await renderTree(verifier, tree, {
      components: {
        Hero: (...args: unknown[]) => { received = args; return element('SECTION') },
        Bad: () => { throw new Error('author bug') }
      }
    })

    expect(rendered.ok).toBe(true)
    expect(received).toEqual([{ body: [] }])
  })

  it('SDK.RENDER-1: reports the node that failed and the reason', async () => {
    const tree = parentOf(broken('Bad', 'publication-2'))

    const rendered = await renderTree(verifier, tree, {
      components: {
        Hero: () => element('SECTION'),
        Bad: () => { throw new Error('author bug') }
      }
    })

    expect(rendered.ok && rendered.failures).toEqual([
      { component: 'Bad', reason: expect.stringContaining('component-threw') }
    ])
  })

  it('SDK.RENDER-1: invents nothing in the failed child\'s place', async () => {
    // A stand-in would put something on the page that no component produced, which is worse than a
    // gap: it is content nobody signed.
    const tree = parentOf(broken('Bad', 'publication-2'), broken('Bad', 'publication-2'))
    let received: Node[] = []

    await renderTree(verifier, tree, {
      components: {
        Hero: ({ body }: { body: Node[] }) => { received = body; return element('SECTION') },
        Bad: () => { throw new Error('author bug') }
      }
    })

    expect(received).toEqual([])
  })

  it('SDK.RENDER-1: refuses a component that returns something other than a node', async () => {
    published(publicationOf())

    const rendered = await renderTree(verifier, node(), {
      components: { Hero: () => 'a string of HTML' }
    })

    expect(!rendered.ok && rendered.reason).toContain('component-returned-not-a-node')
  })

  it('SDK.RENDER-1: fails the composition when it is the root whose code will not run', async () => {
    // The one place the two rules meet: containing a root failure would leave nothing to return.
    published(publicationOf())

    const rendered = await renderTree(verifier, node(), {
      components: { Hero: () => { throw new Error('author bug') } }
    })

    expect(rendered.ok).toBe(false)
    expect(!rendered.ok && rendered.reason).toContain('component-threw')
  })
})

describe('a component stopped by its own guard', () => {
  /*
   * A budget running out is not an author's bug, and a consumer deciding whether a composition is worth
   * showing wants to know which of the two it met.
   *
   *     composition ──┬── Hero          renders
   *            └── Runaway       guard-exhausted: fuel (limit 1000)   ← contained here
   *            composition still renders
   */
  const tripped = (guard: string, limit: number) =>
    Object.assign(new Error(`over its ${guard} budget`), { name: 'GuardExhausted', guard, limit })

  const parentOf = (...children: ReadableCompositionNode[]): ReadableCompositionNode => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    return node({ data: { Body: children } as never })
  }

  const runaway = (): ReadableCompositionNode => {
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Runaway' }))
    return node({ component: 'Runaway', uid: 'component-2', publicationId: 'publication-2' })
  }

  it('SDK.RENDER-1: renders the composition around it', async () => {
    const rendered = await renderTree(verifier, parentOf(runaway()), {
      components: {
        Hero: () => element('SECTION'),
        Runaway: () => { throw tripped('fuel', 1_000) }
      }
    })

    expect(rendered.ok).toBe(true)
  })

  it('SDK.RENDER-1: names the guard that stopped it, and the limit it reached', async () => {
    const rendered = await renderTree(verifier, parentOf(runaway()), {
      components: {
        Hero: () => element('SECTION'),
        Runaway: () => { throw tripped('allocation', 250) }
      }
    })

    expect(rendered.ok && rendered.failures).toEqual([
      { component: 'Runaway', reason: 'guard-exhausted: allocation (limit 250)' }
    ])
  })

  it('SDK.RENDER-1: does not report it as an author bug', async () => {
    const rendered = await renderTree(verifier, parentOf(runaway()), {
      components: {
        Hero: () => element('SECTION'),
        Runaway: () => { throw tripped('depth', 100) }
      }
    })

    expect(rendered.ok && rendered.failures[0].reason).not.toContain('component-threw')
  })

  it('SDK.RENDER-1: accepts a trip thrown in another realm', async () => {
    // The case `instanceof` gets wrong: a consumer running components in a worker gets an error
    // whose constructor is a different object.
    const foreign = { name: 'GuardExhausted', guard: 'fuel', limit: 1_000, message: 'over budget' }

    const rendered = await renderTree(verifier, parentOf(runaway()), {
      components: {
        Hero: () => element('SECTION'),
        Runaway: () => { throw foreign }
      }
    })

    expect(rendered.ok && rendered.failures[0].reason).toContain('guard-exhausted: fuel')
  })

  it('SDK.RENDER-1: still reports an ordinary throw as an author bug', async () => {
    const rendered = await renderTree(verifier, parentOf(runaway()), {
      components: {
        Hero: () => element('SECTION'),
        Runaway: () => { throw new Error('author bug') }
      }
    })

    expect(rendered.ok && rendered.failures[0].reason).toContain('component-threw')
  })

  it('SDK.RENDER-1: does not take a component at its word about having been guarded', async () => {
    // A component's own code can throw an error wearing the name. Without the family being checked
    // too, an author could report their bug as a bound doing its job.
    const rendered = await renderTree(verifier, parentOf(runaway()), {
      components: {
        Hero: () => element('SECTION'),
        Runaway: () => { throw Object.assign(new Error('nice try'), { name: 'GuardExhausted' }) }
      }
    })

    expect(rendered.ok && rendered.failures[0].reason).toContain('component-threw')
  })

  it('SDK.RENDER-1: fails the composition when the root is the one that tripped', async () => {
    // The failure split's one meeting point, unchanged by the guards: containing a root failure
    // would leave nothing to return.
    published(publicationOf())

    const rendered = await renderTree(verifier, node(), {
      components: { Hero: () => { throw tripped('fuel', 1_000) } }
    })

    expect(rendered.ok).toBe(false)
    expect(!rendered.ok && rendered.reason).toContain('guard-exhausted: fuel')
  })
})

describe('what a dynamic component is handed in its slot', () => {
  /*
   * The bypass arriving through a slot rather than a global: a prebuilt child is the consuming
   * application's own node, built from the page's document, and `ownerDocument.defaultView` on it is
   * `window`. It is adopted into the inert document before a dynamic parent ever sees it.
   */
  const page = () => new JSDOM('<!doctype html><body></body>').window.document

  it('SDK.RENDER-2: hands over a prebuilt child that leads nowhere', async () => {
    const host = page()
    published(publicationOf({
      type: 'dynamic', code: 'ignored', attributes: [{ reference: 'a1', name: 'body', title: 'Body' }]
    }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Leaf' }))
    let received: Node[] = []

    await renderTree(
      verifier,
      node({
        type: 'dynamic',
        data: {
          Body: [node({ component: 'Leaf', uid: 'component-2', publicationId: 'publication-2' })]
        } as never
      }),
      {
        document: host,
        components: { Leaf: () => host.createElement('span') },
        loader: async () => ({
          default: (children: Node[]) => { received = children; return host.createElement('div') }
        })
      }
    )

    expect(received).toHaveLength(1)
    expect(received[0].ownerDocument?.defaultView).toBeNull()
  })
})

describe('what the renderer hands back', () => {
  const page = () => new JSDOM('<!doctype html><body></body>').window.document

  it('SDK.RENDER-1: returns a tree belonging to the page, not to the inert document', async () => {
    // A consumer receives a node it can insert. Leaving it in the inert document would work by
    // accident, because appending adopts — but the renderer states that it places the tree.
    const host = page()
    published(publicationOf({ type: 'dynamic', code: 'ignored' }))

    const rendered = await renderTree(verifier, node({ type: 'dynamic' }), {
      document: host,
      // Attributes first, then the reserved four in the order the compiler emits them.
      loader: async () => ({
        default: (
          _net: unknown, _bridge: unknown, dom: { element: (t: string) => Element }
        ) => dom.element('div')
      })
    })

    expect(rendered.ok && rendered.value.ownerDocument).toBe(host)
  })

  it('SDK.RENDER-1: leaves a prebuilt component children where that component built them', async () => {
    // Adoption is for untrusted code holding a node. A prebuilt component is the consuming
    // application's own, and moving its nodes between documents is not the renderer's business.
    const host = page()
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Leaf' }))
    let received: Node[] = []

    await renderTree(
      verifier,
      node({
        data: {
          Body: [node({ component: 'Leaf', uid: 'component-2', publicationId: 'publication-2' })]
        } as never
      }),
      {
        document: host,
        components: {
          Hero: ({ body }: { body: Node[] }) => { received = body; return host.createElement('div') },
          Leaf: () => host.createElement('span')
        }
      }
    )

    expect(received[0].ownerDocument).toBe(host)
  })
})

describe('a dynamic component', () => {
  const dynamic = (code: string) => {
    published(publicationOf({ type: 'dynamic', code }))
    return node({ type: 'dynamic' })
  }

  it('SDK.RENDER-2: runs the entry function out of its published bundle', async () => {
    const built = element('SECTION')
    const tree = dynamic('ignored')

    const rendered = await renderTree(verifier, tree, {
      loader: async () => ({ default: () => built })
    })

    expect(rendered.ok && rendered.value).toBe(built)
  })

  it('SDK.RENDER-2: is not given to a prebuilt component, whose code the consumer already owns', async () => {
    // The boundary of the channel. A prebuilt component is this application's own function and can
    // close over anything it needs, so handing it a capability object would add an argument its
    // author never declared and shift nothing into place.
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }] }))
    let received: unknown[] = []

    await renderTree(
      verifier,
      node({ data: { Heading: 'Welcome' } as never }),
      {
        passthrough: { locale: {} },
        components: { Hero: (...args: unknown[]) => { received = args; return element('DIV') } }
      }
    )

    expect(received).toEqual([{ heading: 'Welcome' }])
  })

  it('SDK.RENDER-2: receives what the consumer supplied, after its attributes', async () => {
    const locale = { format: (value: string) => value }
    published(publicationOf({
      type: 'dynamic',
      code: 'ignored',
      attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }]
    }))
    let received: unknown[] = []

    await renderTree(
      verifier,
      node({ type: 'dynamic', data: { Heading: 'Welcome' } as never }),
      {
        passthrough: { locale },
        loader: async () => ({ default: (...values: unknown[]) => { received = values; return element('DIV') } })
      }
    )

    // Attributes, then the DOM facade, then what the consumer supplied.
    expect(received.at(-1)).toEqual({ locale })
    expect(received.slice(0, 1)).toEqual(['Welcome'])
  })

  it('SDK.RENDER-2: gives every component the same object, not a copy each', async () => {
    // By reference, so a capability holding state is one capability. Building it per invocation
    // would make that silently impossible and is the obvious way to write this wrongly.
    const supplied = { shared: {} }
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({
      uid: 'component-2',
      publicationId: 'publication-2',
      name: 'Card',
      type: 'dynamic',
      code: 'ignored'
    }))
    const card = node({
      component: 'Card',
      type: 'dynamic',
      uid: 'component-2',
      publicationId: 'publication-2'
    })
    const seen: unknown[] = []

    await renderTree(verifier, node({ data: { Body: [card, card] } as never }), {
      passthrough: supplied,
      components: { Hero: () => element('SECTION') },
      loader: async () => ({
        default: (...values: unknown[]) => { seen.push(values.at(-1)); return element('ARTICLE') }
      })
    })

    expect(seen).toHaveLength(2)
    for (const one of seen) expect(one).toBe(supplied)
  })

  it('SDK.RENDER-2: is called with its values in order, like any other component', async () => {
    published(publicationOf({
      type: 'dynamic',
      code: 'ignored',
      attributes: [{ reference: 'a1', name: 'heading', title: 'Heading' }]
    }))
    let received: unknown[] = []

    await renderTree(
      verifier,
      node({ type: 'dynamic', data: { Heading: 'Welcome' } as never }),
      { loader: async () => ({ default: (...values: unknown[]) => { received = values; return element('DIV') } }) }
    )

    // The reserved parameters follow the attributes, which are addressed by position, in the order
    // the compiler emits them: the raw network call, the bridge built from it inside the artifact,
    // the DOM facade, and last what the application chose to provide.
    expect(received).toHaveLength(5)
    expect(received[0]).toBe('Welcome')
    expect(received[1]).toBeUndefined()
    // Left undefined on purpose, so the component's own default builds the bridge that carries the
    // signed allowlist.
    expect(received[2]).toBeUndefined()
    expect(Object.keys(received[3] as object).sort()).toEqual(['element', 'fragment', 'text'])
    expect(received[4]).toEqual({})
  })

  it('SDK.RENDER-2: does not consult the prebuilt map for a component that published code', async () => {
    const tree = dynamic('ignored')

    const rendered = await renderTree(verifier, tree, {
      loader: async () => ({ default: () => element('FROM-BUNDLE') }),
      components: { Hero: () => element('FROM-MAP') }
    })

    expect(rendered.ok && rendered.value.nodeName).toBe('FROM-BUNDLE')
  })

  it('SDK.RENDER-2: contains a bundle that will not evaluate to the node that used it', async () => {
    // A verified artifact that is simply wrong. Its signature is fine; its code is not.
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', type: 'dynamic', code: 'throw new Error("boom")' }))

    const rendered = await renderTree(
      verifier,
      node({ data: { Body: [node({ type: 'dynamic', uid: 'component-2', publicationId: 'publication-2' })] } as never }),
      { components: { Hero: () => element('SECTION') } }
    )

    expect(rendered.ok).toBe(true)
    expect(rendered.ok && rendered.failures[0].reason).toContain('module-evaluation-failed')
  })

  it('SDK.RENDER-2: contains a bundle with no default export', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', type: 'dynamic', code: 'ignored' }))

    const rendered = await renderTree(
      verifier,
      node({ data: { Body: [node({ type: 'dynamic', uid: 'component-2', publicationId: 'publication-2' })] } as never }),
      {
        components: { Hero: () => element('SECTION') },
        loader: async () => ({ named: () => element('DIV') })
      }
    )

    expect(rendered.ok && rendered.failures[0].reason).toContain('executable-missing-export')
  })
})

describe('resolving one publication once', () => {
  /*
   * A composition placing one card twenty times pins one publication twenty times. Verifying it each time
   * would be twenty signature checks for one answer, and evaluating its bundle each time would
   * produce twenty modules — each with its own copy of whatever module state the author wrote.
   */

  const threeCards = (): ReadableCompositionNode => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'Card' }))
    const card = node({ component: 'Card', uid: 'component-2', publicationId: 'publication-2' })
    return node({ data: { Body: [card, card, card] } as never })
  }

  it('SDK.RENDER-1: verifies a repeated publication once', async () => {
    await renderTree(verifier, threeCards(), {
      components: { Hero: () => element('SECTION'), Card: () => element('ARTICLE') }
    })

    expect(asked.filter(one => one === 'component-2/publication-2')).toHaveLength(1)
  })

  it('SDK.RENDER-1: evaluates a repeated bundle once', async () => {
    published(publicationOf({ attributes: [{ reference: 'a1', name: 'body', title: 'Body' }] }))
    published(publicationOf({
      uid: 'component-2', publicationId: 'publication-2', type: 'dynamic', code: 'ignored'
    }))
    const card = node({ component: 'Card', type: 'dynamic', uid: 'component-2', publicationId: 'publication-2' })
    let evaluated = 0

    await renderTree(verifier, node({ data: { Body: [card, card, card] } as never }), {
      components: { Hero: () => element('SECTION') },
      loader: async () => { evaluated += 1; return { default: () => element('ARTICLE') } }
    })

    expect(evaluated).toBe(1)
  })

  it('SDK.RENDER-1: still calls the component once per node', async () => {
    // Resolving once must not turn into rendering once — three placements are three nodes.
    let calls = 0

    await renderTree(verifier, threeCards(), {
      components: { Hero: () => element('SECTION'), Card: () => { calls += 1; return element('ARTICLE') } }
    })

    expect(calls).toBe(3)
  })

  it('SDK.RENDER-1: remembers nothing between two renders', async () => {
    const tree = threeCards()

    await renderTree(verifier, tree, {
      components: { Hero: () => element('SECTION'), Card: () => element('ARTICLE') }
    })
    await renderTree(verifier, tree, {
      components: { Hero: () => element('SECTION'), Card: () => element('ARTICLE') }
    })

    expect(asked.filter(one => one === 'component-2/publication-2')).toHaveLength(2)
  })
})

describe('what each kind of component is called with', () => {
  it('SDK.RENDER-1: calls a prebuilt component with one named props object, including multiple slots', async () => {
    published(publicationOf({
      attributes: [
        { reference: 'a1', name: 'heading', title: 'Heading' },
        { reference: 'a2', name: 'start', title: 'Start' },
        { reference: 'a3', name: 'end', title: 'End' }
      ]
    }))
    published(publicationOf({ uid: 'component-2', publicationId: 'publication-2', name: 'First' }))
    published(publicationOf({ uid: 'component-3', publicationId: 'publication-3', name: 'Second' }))
    const first = element('ARTICLE')
    const second = element('ASIDE')
    const given: unknown[][] = []
    const leaves: unknown[][] = []

    const rendered = await renderTree(
      verifier,
      node({
        data: {
          Heading: 'Welcome',
          Start: [node({ component: 'First', uid: 'component-2', publicationId: 'publication-2' })],
          End: [node({ component: 'Second', uid: 'component-3', publicationId: 'publication-3' })]
        } as never
      }),
      {
        components: {
          Hero: (...args: unknown[]) => { given.push(args); return element('SECTION') },
          First: (...args: unknown[]) => { leaves.push(args); return first },
          Second: (...args: unknown[]) => { leaves.push(args); return second }
        }
      }
    )

    expect(rendered.ok).toBe(true)
    expect(given).toEqual([[{ heading: 'Welcome', start: [first], end: [second] }]])
    expect(leaves).toEqual([[{}], [{}]])
  })

  it('SDK.RENDER-1: calls a dynamic component positionally with its values and reserved arguments', async () => {
    published(publicationOf({
      type: 'dynamic',
      code: 'ignored',
      attributes: [
        { reference: 'a1', name: 'heading', title: 'Heading' },
        { reference: 'a2', name: 'body', title: 'Body' }
      ]
    }))
    const net = async () => undefined
    const passthrough = { locale: 'en' }
    let received: unknown[] = []

    await renderTree(
      verifier,
      node({ type: 'dynamic', data: { Body: 'second', Heading: 'first' } as never }),
      {
        fetch: net,
        passthrough,
        loader: async () => ({ default: (...args: unknown[]) => { received = args; return element('DIV') } })
      }
    )

    expect(received).toHaveLength(6)
    expect(received.slice(0, 4)).toEqual(['first', 'second', net, undefined])
    expect(Object.keys(received[4] as object).sort()).toEqual(['element', 'fragment', 'text'])
    expect(received[5]).toBe(passthrough)
  })
})

describe('rendering a composition of plain data', () => {
  const hoisted = async (components: Record<string, unknown>) => await hoistGenoa({ components } as never) as any

  it('SDK.RENDER-1: a failed composition renders nothing and answers its reason', async () => {
    const reason = "composition-absent: nothing is published as 'home'"
    const genoa = await hoisted({})

    const rendered = await genoa.render({ ok: false, name: 'home', kind: 'absent', reason })

    expect(rendered).toEqual({ ok: false, reason })
  })

  it('SDK.RENDER-1: onfailure receives each node fault', async () => {
    const genoa = await hoisted({
      Hero: () => element('SECTION'),
      Bad: () => { throw new Error('author bug') }
    })
    const root = prebuiltNode('Hero', { body: [prebuiltNode('Bad')] }, ['body'])
    const onfailure = vi.fn()

    const rendered = await genoa.render(compositionOf(root), { onfailure })

    const failure = { component: 'Bad', reason: 'component-threw: Error: author bug' }
    expect(rendered).toMatchObject({ ok: true })
    expect(rendered.failures).toEqual([failure])
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith(failure)
  })
})

describe('rendering a resolved node outside a hoist', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('SDK.RENDER-1, SDK.RENDER-2: renderResolved grants no network unless given a fetch', async () => {
    const network = vi.fn(async () => ({}))
    const caller = await bridgeCallerNode()
    vi.stubGlobal('fetch', network)

    const rendered = await renderResolved(caller as never)

    expect(rendered).toMatchObject({ ok: false, reason: expect.stringContaining('NoNetwork') })
    expect(network).not.toHaveBeenCalled()
  })
})

describe('marking a rendered node for selection', () => {
  const page = () => new JSDOM('<!doctype html><body></body>').window.document

  it('SDK.RENDER-1, SDK.PREVIEW-5: data-genoa-node is set directly on the rendered Element without a wrapper', async () => {
    const host = page()
    const hero = host.createElement('section')
    published(publicationOf())

    const marked = await renderTree(verifier, node({ nodeUid: 'hero-1' } as never), { document: host, components: { Hero: () => hero } })

    expect(marked.ok && marked.value).toBe(hero)
    expect(hero.getAttribute('data-genoa-node')).toBe('hero-1')
    expect(hero.parentElement).toBeNull()
    expect(host.querySelectorAll('div')).toHaveLength(0)
  })

  it('SDK.RENDER-1: no attribute is added when nodeUid is absent', async () => {
    const host = page()
    const hero = host.createElement('section')
    published(publicationOf())

    const unmarked = await renderTree(verifier, node(), { document: host, components: { Hero: () => hero } })

    expect(unmarked.ok && unmarked.value).toBe(hero)
    expect(hero.hasAttribute('data-genoa-node')).toBe(false)
  })

  it('SDK.RENDER-1: a result that is not an Element is returned as it stands', async () => {
    const text = page().createTextNode('plain')
    published(publicationOf())

    const rendered = await renderTree(verifier, node({ nodeUid: 'hero-1' } as never), { components: { Hero: () => text } })

    expect(rendered.ok && rendered.value).toBe(text)
  })
})

describe('other runtimes', () => {
  const RUN = '../wasm/index.js'
  const page = (): Document => new JSDOM('<!doctype html><body></body>').window.document

  interface Given {
    document: Document
    passthrough: Record<string, unknown>
    onfailure: (failure: { component: string, reason: string }) => void
  }

  const module = (name = 'Wasm', values: unknown[] = [], slots: number[] = []) =>
    builtFor(dynamicNode(name, values, slots), 'wasm')

  const canvas = () => vi.fn((_node: unknown, { document }: Given): unknown => document.createElement('canvas'))

  const sectionLoader = async () => ({
    default: (children: Node[], _net: unknown, _bridge: unknown, dom: { element: (tag: string) => Element }) => {
      const section = dom.element('section')
      section.append(...children)
      return section
    }
  })

  const holder = (document: Document) => ({ body }: { body: Node[] }) => {
    const section = document.createElement('section')
    section.append(...body)
    return section
  }

  const held = (...children: unknown[]) => prebuiltNode('Holder', { body: children }, ['body'])

  const hoisted = async (options: Record<string, unknown>) => await hoistGenoa(options as never) as any

  const markupOf = (document: Document, node: Node): string => {
    const box = document.createElement('div')
    box.append(node.cloneNode(true))
    return box.innerHTML
  }

  const rendered = async (root: unknown, options: Record<string, unknown>) =>
    await renderResolved(root as never, options as never) as { ok: boolean, value: Node, failures: unknown[], reason?: string }

  it.each([
    { name: 'as the root', root: () => module(), calledWith: () => module(), markup: '<canvas></canvas>' },
    { name: 'under a prebuilt', root: () => held(module()), calledWith: () => module(), markup: '<section><canvas></canvas></section>' },
    { name: 'under a web', root: () => dynamicNode('Web', [[module()]], [0]), calledWith: () => module(), markup: '<section><canvas></canvas></section>' },
    {
      name: 'with wasm below',
      root: () => module('Outer', [[module(), prebuiltNode('Score')]], [0]),
      calledWith: () => module('Outer', [[module(), prebuiltNode('Score')]], [0]),
      markup: '<canvas></canvas>'
    }
  ])('SDK.RENDER-4: a runtime gets the resolved node, and its answer stands in the tree: $name', async ({ root, calledWith, markup }) => {
    const document = page()
    const runtime = canvas()

    const result = await rendered(root(), { document, loader: sectionLoader, components: { Holder: holder(document) }, runtimes: { wasm: runtime } })

    expect(result).toMatchObject({ ok: true, failures: [] })
    expect(runtime).toHaveBeenCalledTimes(1)
    expect(runtime.mock.calls[0][0]).toEqual(calledWith())
    expect(markupOf(document, result.value)).toBe(markup)
  })

  it('SDK.RENDER-4: what a runtime is given', async () => {
    const granted = page()
    const failure = { component: 'Below', reason: 'component-threw: Error: below' }
    const given: Given[] = []
    const onfailure = vi.fn()
    const genoa = await hoisted({
      grants: { document: granted, passthrough: { a: 1, b: 1 } },
      runtimes: {
        wasm: (_node: unknown, context: Given) => {
          given.push(context)
          context.onfailure(failure)
          return context.document.createElement('canvas')
        }
      }
    })

    const result = await genoa.render(compositionOf(module()), { passthrough: { b: 2 }, onfailure })

    expect(given).toHaveLength(1)
    expect(given[0].document).toBe(granted)
    expect(given[0].passthrough).toEqual({ a: 1, b: 2 })
    expect(result.failures).toEqual([failure])
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith(failure)
  })

  it.each([
    { name: 'it throws', runtime: () => { throw new Error('broken') }, reason: 'component-threw: Error: broken' },
    { name: 'it rejects', runtime: async () => { throw new Error('broken') }, reason: 'component-threw: Error: broken' },
    { name: 'it answers a text', runtime: () => 'pixels', reason: "component-returned-not-a-node: 'Wasm' returned string" }
  ])('SDK.RENDER-4: a runtime that fails leaves the node out: $name', async ({ runtime, reason }) => {
    const document = page()
    const components = { Holder: holder(document), Card: () => document.createElement('article') }

    const result = await rendered(held(module(), prebuiltNode('Card')), { document, components, runtimes: { wasm: runtime } })

    expect(result).toMatchObject({ ok: true })
    expect(result.failures).toEqual([{ component: 'Wasm', reason }])
    expect(markupOf(document, result.value)).toBe('<section><article></article></section>')
  })

  it('SDK.RENDER-4: without a document a runtime is not called', async () => {
    const runtime = canvas()

    const result = await rendered(module(), { runtimes: { wasm: runtime } })

    expect(result).toEqual({ ok: false, reason: 'no-document: a component of another platform needs a document' })
    expect(runtime).not.toHaveBeenCalled()
  })

  const inherited = vi.fn()

  it.each([
    { name: 'none', runtimes: undefined },
    { name: 'a text in its place', runtimes: { wasm: 'PixelCanvas' } },
    { name: 'an inherited property', runtimes: Object.create({ wasm: inherited }) as object }
  ])('SDK.RENDER-4: nothing registered: $name', async ({ runtimes }) => {
    const component = vi.fn()
    const loader = vi.fn(sectionLoader)
    vi.stubGlobal('document', page())
    const genoa = await hoisted({ components: { Holder: component }, loader, runtimes })
    const composition = compositionOf(held(module()))
    const refused = { ok: false, reason: 'runtime-not-registered: wasm' }

    const result = await genoa.render(composition)
    const viewed = genoa.view(composition)
    vi.unstubAllGlobals()

    expect(result).toEqual(refused)
    expect(viewed).toEqual(refused)
    expect([component, loader, inherited].map(one => one.mock.calls.length)).toEqual([0, 0, 0])
  })

  it('SDK.RENDER-4, SDK.PREVIEW-5: what a runtime renders carries the node', async () => {
    const result = await rendered({ ...module(), nodeUid: 'wasm-1' }, { document: page(), runtimes: { wasm: canvas() } })

    expect(result).toMatchObject({ ok: true })
    expect((result.value as Element).tagName).toBe('CANVAS')
    expect((result.value as Element).getAttribute('data-genoa-node')).toBe('wasm-1')
  })

  it('SDK.RENDER-1: a prebuilt component below another platform is not asked for', async () => {
    const root = module('Wasm', [[prebuiltNode('Score')]], [0])

    const result = await rendered(root, { document: page(), runtimes: { wasm: canvas() } })

    expect(result).toMatchObject({ ok: true, failures: [] })
  })

  it('SDK.RENDER-1, SDK.RENDER-5: the reason of a run is reported as it is', async () => {
    const { runWasm } = await import(/* @vite-ignore */ RUN) as { runWasm: (node: unknown) => Promise<Uint8Array> }
    const document = page()
    const spent = wasmNode(base64Of(handModule({ run: 'out-of-fuel' })), { ceilings: { ...DEFAULT_CEILINGS, maxFuel: 1000 } })
    const runtimes = { wasm: async (node: unknown) => { await runWasm(node); return document.createElement('canvas') } }

    const result = await rendered(held(spent), { document, components: { Holder: holder(document) }, runtimes })

    expect(result.failures).toEqual([{ component: 'Wasm', reason: 'guard-exhausted: fuel (limit 1000)' }])
  })
})
