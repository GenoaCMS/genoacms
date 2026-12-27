import { describe, it, expect } from 'vitest'
import { readCompositionTree, walkTree, pinnedPublications } from './compositionTree.js'
import type { ReadableCompositionNode } from './compositionTree.js'

/**
 * Reading a verified payload as a composition tree.
 *
 * Everything here happens **after** a signature has been checked. That is the point of it: a
 * signature attests to the bytes and not to their shape, so whoever holds the signing key can sign a
 * malformed tree, and a renderer must not be the thing that discovers it.
 */

const node = (over: Partial<ReadableCompositionNode> = {}): unknown => ({
  component: 'Hero',
  type: 'dynamic',
  uid: 'component-1',
  publicationId: 'publication-1',
  data: {},
  ...over
})

const read = (candidate: unknown) => readCompositionTree(candidate as never)

describe('reading a tree', () => {
  it('SDK.READ-2: reads a node and the publication it pins', () => {
    const result = read(node())

    expect(result).toEqual({
      ok: true,
      value: {
        component: 'Hero',
        type: 'dynamic',
        uid: 'component-1',
        publicationId: 'publication-1',
        data: {}
      }
    })
  })

  it('SDK.READ-2: reads a prebuilt node, which pins a publication of its own', () => {
    // A prebuilt component's *code* stays in the consuming
    // application, but its description is published and signed like any other — so it carries a pin,
    // and a reader that dropped it would leave the consumer calling the component from an unsigned
    // local assumption about its parameter order.
    const result = read(node({ type: 'prebuilt', component: 'Card' }))

    expect(result).toMatchObject({
      ok: true,
      value: { type: 'prebuilt', uid: 'component-1', publicationId: 'publication-1' }
    })
  })

  it('SDK.READ-2: reads a node for a component that was never published', () => {
    const result = read({ component: 'Card', type: 'prebuilt', data: {} })

    expect(result.ok && 'publicationId' in result.value).toBe(false)
    expect(result.ok && 'uid' in result.value).toBe(false)
  })

  it('SDK.READ-2: refuses a node pinned by halves', () => {
    // A publication is at `{uid}/{publicationId}`; either alone is a pin nobody can resolve.
    expect(read({ component: 'Hero', type: 'dynamic', publicationId: 'publication-1', data: {} }))
      .toEqual({ ok: false, reason: 'node-half-pinned' })
    expect(read({ component: 'Hero', type: 'dynamic', uid: 'component-1', data: {} }))
      .toEqual({ ok: false, reason: 'node-half-pinned' })
  })

  it('SDK.READ-2: reads scalar attributes as themselves', () => {
    const result = read(node({ data: { on: true, count: 3, heading: 'hello' } as never }))

    expect(result.ok && result.value.data).toEqual({ on: true, count: 3, heading: 'hello' })
  })

  it('SDK.READ-2: reads a list of URLs', () => {
    const result = read(node({ data: { links: ['https://example.com', '/about'] } as never }))

    expect(result.ok && result.value.data.links).toEqual(['https://example.com', '/about'])
  })

  it('SDK.READ-2: reads a slot as nested nodes', () => {
    const result = read(node({ data: { body: [node({ component: 'Card' })] } as never }))

    expect(result.ok && (result.value.data.body as ReadableCompositionNode[])[0].component).toBe('Card')
  })

  it('SDK.READ-2: reads an empty list without having to know which kind it is', () => {
    // No links and no children look identical, and both render as nothing.
    expect(read(node({ data: { body: [] } as never }).ok)).toBeTruthy()
  })
})

describe('refusing a tree a renderer would have to guess about', () => {
  it.each([
    ['a payload that is not an object', 'a string', 'node-not-an-object'],
    ['a node with no component', { data: {} }, 'node-missing-component'],
    ['a node whose component is empty', { component: '', data: {} }, 'node-missing-component'],
    ['a node with no data', { component: 'Hero', type: 'dynamic' }, 'node-missing-data'],
    // Absence no longer means prebuilt, so it cannot be defaulted either way — see `readNode`.
    ['a node that does not say which kind it is', { component: 'Hero', data: {} }, 'node-unknown-type'],
    ['a node claiming a kind nobody publishes', { component: 'Hero', type: 'native', data: {} }, 'node-unknown-type']
  ])('SDK.READ-2: refuses %s', (_why, candidate, reason) => {
    expect(read(candidate)).toEqual({ ok: false, reason })
  })

  it('SDK.READ-2: refuses a publicationId that is present but not a string', () => {
    // It would otherwise reach the publication lookup as something that is neither a pin nor an
    // absent one.
    expect(read(node({ publicationId: 7 as never })))
      .toEqual({ ok: false, reason: 'node-publication-id-not-a-string' })
  })

  it('SDK.READ-2: refuses a malformed node nested inside a slot, naming where it was', () => {
    const result = read(node({ data: { body: [{ data: {} }] } as never }))

    expect(result.ok).toBe(false)
    expect(!result.ok && result.reason).toContain("at 'body'")
  })

  it('SDK.READ-2: does not mistake a string attribute for a failure', () => {
    // The reason a result is discriminated rather than "the value, or a string explaining it": these
    // are perfectly ordinary headings.
    for (const heading of ['node-not-an-object', 'node-missing-data']) {
      expect(read(node({ data: { heading } as never }))).toMatchObject({ ok: true })
    }
  })
})

describe('walking a tree', () => {
  const tree = {
    component: 'Page',
    type: 'dynamic',
    uid: 'uid-composition',
    publicationId: 'publication-composition',
    data: {
      body: [
        { component: 'Hero', type: 'dynamic', uid: 'uid-hero', publicationId: 'publication-hero', data: {} },
        { component: 'Card', type: 'prebuilt', uid: 'uid-card', publicationId: 'publication-card', data: {} },
        { component: 'Unpublished', type: 'prebuilt', data: { links: ['https://example.com'] } }
      ]
    }
  } as ReadableCompositionNode

  it('SDK.READ-3: yields every node, parents before children', () => {
    expect([...walkTree(tree)].map(n => n.component))
      .toEqual(['Page', 'Hero', 'Card', 'Unpublished'])
  })

  it('SDK.READ-3: does not mistake a list of URLs for nodes', () => {
    expect([...walkTree(tree)].every(n => typeof n.component === 'string')).toBe(true)
  })

  it('SDK.READ-3: lists the publications the composition pinned, of both kinds', () => {
    // The prebuilt node is listed. It used to contribute nothing, and a consumer that still skipped
    // it would never fetch the signed description it is now supposed to call the component by.
    // The unpublished node contributes nothing, because there is no publication to name.
    expect(pinnedPublications(tree)).toEqual([
      { uid: 'uid-composition', publicationId: 'publication-composition', type: 'dynamic' },
      { uid: 'uid-hero', publicationId: 'publication-hero', type: 'dynamic' },
      { uid: 'uid-card', publicationId: 'publication-card', type: 'prebuilt' }
    ])
  })
})

describe('references in a tree', () => {
  it('SDK.READ-3: reads a list of references', () => {
    const references = [{ collection: 'a', id: '1' }]
    const result = read(node({ data: { authors: references } as never }))

    expect(result).toMatchObject({ ok: true })
    const tree = (result as { ok: true, value: ReadableCompositionNode }).value
    expect(tree.data.authors).toEqual(references)
    expect([...walkTree(tree)].map(each => each.component)).toEqual(['Hero'])
    expect(pinnedPublications(tree)).toEqual([{ uid: 'component-1', publicationId: 'publication-1', type: 'dynamic' }])
  })

  it('SDK.READ-3: refuses a reference with an empty member, or an array mixing kinds', () => {
    const refused = [
      [{ collection: '', id: '1' }],
      [{ collection: 'a', id: '1', x: 1 }],
      [{ collection: 'a', id: '1' }, 'https://example.com']
    ]

    for (const authors of refused) {
      const result = read(node({ data: { authors } as never }))
      expect(result.ok, JSON.stringify(authors)).toBe(false)
      expect(!result.ok && result.reason.endsWith(" (at 'authors')"), JSON.stringify(result)).toBe(true)
    }
  })
})

describe('the node uid', () => {
  it('SDK.READ-2: readCompositionTree refuses nodeUid while draft readNode accepts non-empty nodeUid', async () => {
    const { readNode } = await import('./compositionTree.js')
    const readDraftNode = (candidate: unknown) => (readNode as any)(candidate, { allowNodeUid: true })

    expect(read(node())).toMatchObject({ ok: true })
    expect(read(node({ nodeUid: 'n-1' } as never))).toMatchObject({ ok: false, reason: expect.stringContaining('node-uid-unexpected') })

    expect(readDraftNode(node())).toMatchObject({ ok: true })
    expect(readDraftNode(node({ nodeUid: 'n-1' } as never))).toMatchObject({ ok: true, value: { nodeUid: 'n-1' } })
    expect(readDraftNode(node({ nodeUid: '' } as never))).toMatchObject({ ok: false, reason: expect.stringContaining('node-uid-invalid') })
    expect(readDraftNode(node({ nodeUid: 123 } as never))).toMatchObject({ ok: false, reason: expect.stringContaining('node-uid-invalid') })
  })
})
