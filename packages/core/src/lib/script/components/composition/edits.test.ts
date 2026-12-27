import { describe, it, expect } from 'vitest'
import { attribute, header, node } from '#lib/script/testing/components.js'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

const edits = async () => await importModule('#lib/script/components/composition/edits.js')
const names = async () => await importModule('#lib/script/components/composition/names.js')

const card = header('card', 'Card', [attribute.string('heading', 'heading', { minLength: 2 })])
const banner = header('banner', 'Banner', [])
const section = header('section', 'Section', [
  attribute.string('title', 'title'),
  attribute.components('children', 'children', ['Card', 'Section'], { maxItems: 3 })
])
const headers = new Map([[card.uid, card], [banner.uid, banner], [section.uid, section]])

/** root (Section) ─ children: [s1 (Section) ─ children: [s2 (Section) ─ children: [c2]], c1 (Card)] */
function contents (): Parsed {
  const nodes = [
    node('root', section, { children: ['s1', 'c1'] }),
    node('s1', section, { children: ['s2'] }),
    node('s2', section, { children: ['c2'] }),
    node('c1', card, { heading: 'first' }),
    node('c2', card, { heading: 'second' })
  ]
  return { nodes: Object.fromEntries(nodes.map(item => [item.uid, item])), rootNodeUid: 'root' }
}

const slotOf = (result: Parsed, uid: string): string[] => result.contents.nodes[uid].data.children.value

function expectRefusal (result: Parsed, code: string, message: string): void {
  expect(result).toMatchObject({ ok: false, code })
  expect(result.message.startsWith(message), result.message).toBe(true)
}

describe('adding a node', () => {
  it('AGENT.TOOL-10: a node is added at the position, of a published component the slot accepts', async () => {
    const { addNode } = await edits()
    const before = contents()

    const first = addNode(before, 'root', 'children', card, true, headers, 0)
    expect(first.ok).toBe(true)
    expect(slotOf(first, 'root')).toEqual([first.node, 's1', 'c1'])
    expect(first.contents.nodes[first.node]).toMatchObject({
      uid: first.node,
      entryReference: 'card',
      data: { heading: { uid: 'heading', name: 'heading', type: 'string', value: '' } }
    })
    expect(before).toEqual(contents())

    const last = addNode(contents(), 's2', 'children', card, true, headers)
    expect(slotOf(last, 's2')).toEqual(['c2', last.node])

    expectRefusal(addNode(contents(), 'missing', 'children', card, true, headers), 'compositions/no-such-node', 'compositions/no-such-node: missing')
    expectRefusal(addNode(contents(), 'root', 'title', card, true, headers), 'compositions/not-a-slot', 'compositions/not-a-slot: title')
    expectRefusal(addNode(contents(), 'root', 'children', card, false, headers), 'compositions/unpublished-component', 'compositions/unpublished-component: card')
    expectRefusal(addNode(contents(), 'root', 'children', banner, true, headers), 'compositions/not-accepted', 'compositions/not-accepted: Banner')

    const full = addNode(contents(), 'root', 'children', card, true, headers)
    expectRefusal(addNode(full.contents, 'root', 'children', card, true, headers), 'compositions/slot-full', 'compositions/slot-full: children')
  })
})

describe('moving a node', () => {
  it('AGENT.TOOL-12: a node moves between slots; the root, itself or a descendant is refused', async () => {
    const { moveNode } = await edits()

    const moved = moveNode(contents(), 'c2', 'root', 'children', headers, 0)
    expect(moved.ok).toBe(true)
    expect(slotOf(moved, 'root')).toEqual(['c2', 's1', 'c1'])
    expect(slotOf(moved, 's2')).toEqual([])

    const toEnd = moveNode(contents(), 'c1', 's2', 'children', headers)
    expect(slotOf(toEnd, 's2')).toEqual(['c2', 'c1'])
    expect(slotOf(toEnd, 'root')).toEqual(['s1'])

    expectRefusal(moveNode(contents(), 'root', 's1', 'children', headers), 'compositions/invalid-move', 'compositions/invalid-move: root')
    expectRefusal(moveNode(contents(), 's1', 's1', 'children', headers), 'compositions/invalid-move', 'compositions/invalid-move: s1')
    expectRefusal(moveNode(contents(), 's1', 's2', 'children', headers), 'compositions/invalid-move', 'compositions/invalid-move: s1')
    expectRefusal(moveNode(contents(), 'c1', 'missing', 'children', headers), 'compositions/no-such-node', 'compositions/no-such-node: missing')
    expectRefusal(moveNode(contents(), 'c1', 's1', 'title', headers), 'compositions/not-a-slot', 'compositions/not-a-slot: title')
  })
})

describe('removing a node', () => {
  it('AGENT.TOOL-13, COMPONENTS.COMPOSITION-4: removing a node removes every node below it, and the root cannot be removed', async () => {
    const { removeNode, applyNodeEdit } = await edits()

    const removed = removeNode(contents(), 's1')
    expect(removed.ok).toBe(true)
    expect(Object.keys(removed.contents.nodes).sort()).toEqual(['c1', 'root'])
    expect(slotOf(removed, 'root')).toEqual(['c1'])

    expectRefusal(removeNode(contents(), 'root'), 'compositions/invalid-move', 'compositions/invalid-move: root')

    const sent = structuredClone(contents().nodes.root)
    sent.data.children.value = ['c1']
    const edited = applyNodeEdit(contents(), sent, headers)
    expect(edited.ok).toBe(true)
    expect(Object.keys(edited.contents.nodes).sort()).toEqual(['c1', 'root'])
  })
})

describe('setting values', () => {
  const every = header('every', 'Every', [
    attribute.boolean('b', 'b'),
    attribute.number('n', 'n', { maximum: 10 }),
    attribute.string('s', 's', { minLength: 2 }),
    attribute.string('t', 't', {}, 'text'),
    attribute.string('m', 'm', {}, 'markdown'),
    attribute.link('l', 'l', { maxItems: 1 }),
    attribute.storageResource('sr', 'sr'),
    attribute.components('slot', 'slot')
  ])
  const everyHeaders = new Map([[every.uid, every]])
  const composition = (): Parsed => ({ nodes: { root: node('root', every) }, rootNodeUid: 'root' })

  const valid = {
    b: true,
    n: 10,
    s: 'ab',
    t: 'plain',
    m: '# heading',
    l: [{ isExternal: true, url: 'https://example.com' }],
    sr: [{ bucket: 'genoacms', name: 'a.png' }]
  }

  const invalid: Array<[string, unknown]> = [
    ['b', 'yes'],
    ['n', 'ten'],
    ['n', 11],
    ['s', 5],
    ['s', 'a'],
    ['t', 5],
    ['m', false],
    ['l', [{ isExternal: true, url: 'https://a.example' }, { isExternal: false, compositionName: 'home' }]],
    ['l', [{ isExternal: 'no' }]],
    ['sr', [{ bucket: 'genoacms' }]],
    ['sr', 'a.png']
  ]

  it('AGENT.TOOL-11: each value is checked against its attribute; a slot is not a value', async () => {
    const { setValues } = await edits()

    const set = setValues(composition(), 'root', valid, everyHeaders)
    expect(set.ok).toBe(true)
    for (const [key, value] of Object.entries(valid)) expect(set.contents.nodes.root.data[key].value).toEqual(value)

    for (const [key, value] of invalid) {
      const before = composition()
      expectRefusal(setValues(before, 'root', { [key]: value }, everyHeaders), 'compositions/invalid-value', `compositions/invalid-value: ${key}: `)
      expect(before).toEqual(composition())
    }

    expectRefusal(setValues(composition(), 'root', { slot: [] }, everyHeaders), 'compositions/slot-not-a-value', 'compositions/slot-not-a-value: slot')
  })
})

describe('editing a node', () => {
  it('COMPONENTS.COMPOSITION-4: a node edit takes only values, and tells content from structure', async () => {
    const { applyNodeEdit } = await edits()

    const injected = structuredClone(contents().nodes.c1)
    injected.name = 'Injected'
    injected.entryReference = 'banner'
    injected.data.heading.schema = { type: 'string', title: 'injected', description: '', required: false }
    injected.data.heading.name = 'injected'
    injected.data.heading.value = 'changed'
    const content = applyNodeEdit(contents(), injected, headers)
    expect(content).toMatchObject({ ok: true, content: true, structure: false })
    const stored = content.contents.nodes.c1
    expect(stored.entryReference).toBe('card')
    expect(stored.name).not.toBe('Injected')
    expect(stored.data.heading.value).toBe('changed')
    expect(stored.data.heading.name).toBe('heading')
    expect(stored.data.heading.schema?.title).not.toBe('injected')

    const reordered = structuredClone(contents().nodes.root)
    reordered.data.children.value = ['c1', 's1']
    const structure = applyNodeEdit(contents(), reordered, headers)
    expect(structure).toMatchObject({ ok: true, content: false, structure: true })
    expect(slotOf(structure, 'root')).toEqual(['c1', 's1'])

    const foreign = structuredClone(contents().nodes.root)
    foreign.data.children.value = ['s1', 'c1', 'c2']
    expectRefusal(applyNodeEdit(contents(), foreign, headers), 'compositions/invalid-slot', 'compositions/invalid-slot: children')
  })
})

describe('document references', () => {
  const reference = (collection: string, id: string) => ({ collection, id })
  const referencing = (constraints: Parsed = {}): Parsed =>
    header('refs', 'Refs', [attribute.string('heading', 'heading'), attribute.documentReference('r1', 'authors', constraints)])
  const compositionOf = (of: Parsed, stored: unknown): Parsed => ({ nodes: { root: node('root', of, { r1: stored }) }, rootNodeUid: 'root' })

  interface Edited { way: string, before: Parsed, result: Parsed }

  async function editBothWays (constraints: Parsed, stored: unknown, values: Parsed): Promise<{ edits: Edited[], untouched: Parsed }> {
    const { applyNodeEdit, setValues } = await edits()
    const of = referencing(constraints)
    const headersOf = new Map([[of.uid, of]])
    const edited = compositionOf(of, stored)
    const sent = structuredClone(edited.nodes.root)
    for (const [key, value] of Object.entries(values)) sent.data[key].value = value
    const set = compositionOf(of, stored)
    return {
      edits: [
        { way: 'applyNodeEdit', before: edited, result: applyNodeEdit(edited, sent, headersOf) },
        { way: 'setValues', before: set, result: setValues(set, 'root', values, headersOf) }
      ],
      untouched: compositionOf(of, stored)
    }
  }

  async function expectEachWay (constraints: Parsed, stored: unknown, values: Parsed, expected: Parsed): Promise<Edited[]> {
    const { edits: results, untouched } = await editBothWays(constraints, stored, values)
    for (const { way, before, result } of results) {
      expect(result, `${way} ${JSON.stringify(values)}`).toMatchObject(expected)
      if (expected.ok === false) expect(before, way).toEqual(untouched)
    }
    return results
  }

  const refusedWith = (problem: string): Parsed => ({ ok: false, code: 'compositions/invalid-value', message: `compositions/invalid-value: r1: ${problem}` })

  it('COMPONENTS.COMPOSITION-2: a new node holds an empty list for a document reference', async () => {
    const { newNode } = await edits()

    expect(newNode(referencing()).data.r1.value).toEqual([])
  })

  it('COMPONENTS.COMPOSITION-14: an unchanged value is kept without a check', async () => {
    const stored = [reference('gone', '1')]

    const results = await expectEachWay({ enum: ['a'], minItems: 2 }, stored, { r1: structuredClone(stored), heading: 'changed' }, { ok: true, addedReferences: [] })

    for (const { way, result } of results) {
      expect(result.contents.nodes.root.data.r1.value, way).toEqual(stored)
      expect(result.contents.nodes.root.data.heading.value, way).toBe('changed')
    }
  })

  it('COMPONENTS.COMPOSITION-14: a changed value must be references, each once', async () => {
    const refused: Array<[unknown, string]> = [
      ['x', 'must be a list'],
      [[{ collection: 'a' }], 'must be a { collection, id } object'],
      [[{ collection: 'a', id: '' }], 'must be a { collection, id } object'],
      [[{ collection: 'a', id: '1', extra: 1 }], 'must be a { collection, id } object'],
      [[reference('a', '1'), reference('a', '1')], 'a/1 is referenced twice']
    ]

    for (const [value, problem] of refused) await expectEachWay({}, [], { r1: value }, refusedWith(problem))
  })

  it('COMPONENTS.COMPOSITION-14: minItems is checked only when the value shrinks, maxItems only when it grows', async () => {
    const three = [reference('a', '1'), reference('a', '2'), reference('a', '3')]
    const five = [...three, reference('a', '4'), reference('a', '5')]

    await expectEachWay({ minItems: 2 }, three, { r1: [reference('a', '1')] }, refusedWith('must have at least 2 items'))
    await expectEachWay({ minItems: 2 }, [], { r1: [reference('a', '1')] }, { ok: true, addedReferences: [{ attributeUid: 'r1', collection: 'a', id: '1' }] })
    await expectEachWay({ maxItems: 3 }, three, { r1: [...three, reference('a', '4')] }, refusedWith('must have at most 3 items'))

    const removed = await expectEachWay({ maxItems: 3 }, five, { r1: five.slice(1) }, { ok: true, addedReferences: [] })
    for (const { way, result } of removed) expect(result.contents.nodes.root.data.r1.value, way).toEqual(five.slice(1))

    await expectEachWay({ maxItems: 3 }, five, { r1: [...five.slice(0, 4), reference('a', '9')] }, { ok: true, addedReferences: [{ attributeUid: 'r1', collection: 'a', id: '9' }] })
  })

  it('COMPONENTS.COMPOSITION-14: only a new reference must be accepted, and each carries its attribute', async () => {
    const stored = [reference('b', '1')]

    const accepted = await expectEachWay({ enum: ['a'] }, stored, { r1: [reference('b', '1'), reference('a', '2')] }, { ok: true })
    for (const { way, result } of accepted) expect(result.addedReferences, way).toEqual([{ attributeUid: 'r1', collection: 'a', id: '2' }])

    await expectEachWay({ enum: ['a'] }, stored, { r1: [reference('b', '1'), reference('c', '3')] }, refusedWith('c is not accepted'))
  })
})

describe('composition names', () => {
  it('COMPONENTS.COMPOSITION-11: names of one level are accepted, others refused', async () => {
    const { isCompositionName } = await names()

    for (const name of ['home', 'a b', 'ü', '..a', 'x'.repeat(200)]) expect(isCompositionName(name), name).toBe(true)
    for (const name of ['', '.', '..', 'a/b', 'a\\b', 'a\u0001', 'a\u007f', 'x'.repeat(201)]) expect(isCompositionName(name), JSON.stringify(name)).toBe(false)
  })
})

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NEW_CARD = '11111111-1111-4111-8111-111111111111'
const OTHER_CARD = '22222222-2222-4222-8222-222222222222'
const published = new Set([card.uid, banner.uid, section.uid])

const withSlot = (composition: Parsed, uid: string, children: string[]): Parsed => {
  const copy = structuredClone(composition)
  copy.nodes[uid].data.children.value = children
  return copy
}

const withNode = (composition: Parsed, parent: string, added: Parsed): Parsed => {
  const copy = structuredClone(composition)
  copy.nodes[added.uid] = added
  copy.nodes[parent].data.children.value.push(added.uid)
  return copy
}

describe('submitting whole composition contents', () => {
  it('COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19: precheckSubmittedContents rejects cycles, orphans, >200 added nodes, key mismatch, swapped entryReference, and non-UUID new uids', async () => {
    const { precheckSubmittedContents } = await edits()
    const stored = contents()
    const check = (submitted: unknown): Parsed => precheckSubmittedContents('root', stored.nodes, submitted)

    expect(check(contents())).toMatchObject({ ok: true, rootNodeUid: 'root', addedComponentUids: [] })

    const cyclic = withSlot(contents(), 's2', ['s1'])
    const orphaned = contents()
    orphaned.nodes[NEW_CARD] = node(NEW_CARD, card)
    const oversized = contents()
    for (let index = 0; index < 201; index++) {
      const uid = crypto.randomUUID()
      oversized.nodes[uid] = node(uid, card)
      oversized.nodes.root.data.children.value.push(uid)
    }
    const mismatched = contents()
    mismatched.nodes.c1.uid = 'c9'
    const swapped = contents()
    swapped.nodes.c1.entryReference = 'banner'
    const nonUuid = withNode(contents(), 'root', node('new-node', card))
    const foreignRoot = { ...contents(), rootNodeUid: 's1' }

    const invalid: Record<string, unknown> = { cyclic, orphaned, oversized, mismatched, swapped, nonUuid, foreignRoot, notAnObject: 'nodes', nullish: null }
    for (const [name, submitted] of Object.entries(invalid)) {
      expectRefusal(check(submitted), 'compositions/invalid-contents', 'compositions/invalid-contents')
      expect(check(submitted), name).toMatchObject({ ok: false, code: 'compositions/invalid-contents' })
    }
  })

  it('COMPONENTS.COMPOSITION-4, COMPONENTS.CATALOG-16: a new node may name a component whose identifier is not a UUID, and no other text', async () => {
    const { precheckSubmittedContents } = await edits()
    const naming = (entryReference: string): Parsed => precheckSubmittedContents('root', contents().nodes, withNode(contents(), 'root', { ...node(NEW_CARD, card), entryReference }))

    expect(naming('Hero_card-2')).toMatchObject({ ok: true, addedComponentUids: ['Hero_card-2'] })
    for (const other of ['../hero', '', 'a'.repeat(129), ...'@$:?\\é.% \n'].map(text => text.length === 1 ? `hero${text}` : text)) {
      const refused = naming(other)
      expect(refused, other).toMatchObject({ ok: false, code: 'compositions/invalid-contents' })
      expect(refused.message, other).toContain('component identifier')
    }
  })

  it('COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-10: applyCompositionContentsEdit allows unfinished default new nodes, skips tightened untouched slots, and separates structure from content', async () => {
    const { applyCompositionContentsEdit, precheckSubmittedContents, hydrateNode } = await edits()
    const legacy = contents()
    for (const uid of ['c3', 'c4', 'c5']) {
      legacy.nodes[uid] = node(uid, card, { heading: uid })
      legacy.nodes.s2.data.children.value.push(uid)
    }
    const apply = (submitted: Parsed): Parsed => {
      const checked = precheckSubmittedContents('root', legacy.nodes, submitted)
      expect(checked.ok, JSON.stringify(checked)).toBe(true)
      return applyCompositionContentsEdit(legacy, checked, headers, published)
    }

    const hydrated = hydrateNode(node(NEW_CARD, card), card)
    expect(hydrated.name).toBe('Card')
    expect(hydrated.data.heading.schema).toMatchObject({ type: 'string', minLength: 2 })

    const added = apply(withNode(legacy, 'root', node(NEW_CARD, card)))
    expect(added).toMatchObject({ ok: true, structure: true, content: false })
    expect(slotOf(added, 'root')).toEqual(['s1', 'c1', NEW_CARD])
    expect(added.changedNodeUids).toContain(NEW_CARD)
    expect([...added.changedNodeUids]).toEqual([...added.changedNodeUids].sort())

    const edited = withNode(legacy, 'root', node(NEW_CARD, card, { heading: 'Hello' }))
    expect(apply(edited)).toMatchObject({ ok: true, structure: true, content: true })

    const retyped = structuredClone(legacy)
    retyped.nodes.c1.data.heading.value = 'changed'
    expect(apply(retyped)).toMatchObject({ ok: true, structure: false, content: true, changedNodeUids: ['c1'] })

    const tooShort = withNode(legacy, 'root', node(NEW_CARD, card, { heading: 'x' }))
    expect(apply(tooShort)).toMatchObject({ ok: false, code: 'compositions/invalid-value' })

    const unchanged = apply(structuredClone(legacy))
    expect(unchanged).toMatchObject({ ok: true, structure: false, content: false, changedNodeUids: [] })
  })

  it('ACTIVITY.RECORD-1: a node moved to another slot of the same parent is among the changed nodes, and one that stays is not', async () => {
    const { applyCompositionContentsEdit, precheckSubmittedContents } = await edits()
    const columns = header('columns', 'Columns', [attribute.components('left', 'left'), attribute.components('right', 'right')])
    const composition = (left: string[], right: string[]): Parsed => ({
      nodes: Object.fromEntries([node('root', columns, { left, right }), node('c1', card, { heading: 'first' }), node('c2', card, { heading: 'second' })].map(item => [item.uid, item])),
      rootNodeUid: 'root'
    })
    const stored = composition(['c1', 'c2'], [])

    const moved = applyCompositionContentsEdit(stored, precheckSubmittedContents('root', stored.nodes, composition(['c2'], ['c1'])), new Map([...headers, [columns.uid, columns]]), published)

    expect(moved).toMatchObject({ ok: true, structure: true, content: false, changedNodeUids: ['c1', 'root'] })
  })

  it('COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-14: applyCompositionContentsEdit checks unpublished components, maxItems, and documentReference on new nodes', async () => {
    const { applyCompositionContentsEdit, precheckSubmittedContents } = await edits()
    const refs = header('refs', 'Refs', [attribute.documentReference('r1', 'authors')])
    const allHeaders = new Map([...headers, [refs.uid, refs]])
    const accepting = header('host', 'Host', [attribute.components('children', 'children', ['Card', 'Refs'], { maxItems: 3 })])
    allHeaders.set(accepting.uid, accepting)
    const everyone = new Set([...published, refs.uid, accepting.uid])
    const base: Parsed = { nodes: { root: node('root', accepting, { children: [] }) }, rootNodeUid: 'root' }
    const apply = (submitted: Parsed, allowed: ReadonlySet<string> = everyone): Parsed => {
      const checked = precheckSubmittedContents('root', base.nodes, submitted)
      return applyCompositionContentsEdit(base, checked, allHeaders, allowed)
    }

    const unpublished = withNode(base, 'root', node(NEW_CARD, card))
    expect(apply(unpublished, new Set([accepting.uid]))).toMatchObject({ ok: false, code: 'compositions/unpublished-component' })

    let full = base
    for (const uid of [NEW_CARD, OTHER_CARD, crypto.randomUUID(), crypto.randomUUID()]) full = withNode(full, 'root', node(uid, card))
    expect(apply(full)).toMatchObject({ ok: false, code: 'compositions/slot-full' })

    const referenced = withNode(base, 'root', node(NEW_CARD, refs, { r1: [{ collection: 'a', id: '1' }] }))
    expect(apply(referenced)).toMatchObject({
      ok: true,
      content: true,
      addedReferences: [{ attributeUid: 'r1', collection: 'a', id: '1' }]
    })
  })
})

describe('duplicating a node', () => {
  it('COMPONENTS.COMPOSITION-21: duplicateNode clones subtree with fresh UUIDs, rebuilds node metadata, and inserts right after source', async () => {
    const { duplicateNode } = await edits()
    const before = contents()

    const duplicated = duplicateNode(before, 's1', headers, published)

    expect(duplicated.ok).toBe(true)
    expect(slotOf(duplicated, 'root')).toEqual(['s1', duplicated.node, 'c1'])
    const clone = duplicated.contents.nodes[duplicated.node]
    expect(clone.name).toBe('Section')
    expect(clone.data.title.schema).toMatchObject({ type: 'string' })
    const [middle] = clone.data.children.value
    expect(middle).toMatch(UUID_PATTERN)
    expect(middle).not.toBe('s2')
    const [leaf] = duplicated.contents.nodes[middle].data.children.value
    expect(leaf).not.toBe('c2')
    expect(duplicated.contents.nodes[leaf].data.heading.value).toBe('second')
    expect(duplicated.contents.nodes[leaf].name).toBe('Card')
    expect(slotOf(duplicated, 's1')).toEqual(['s2'])
    expect(before).toEqual(contents())

    const elsewhere = duplicateNode(contents(), 'c1', headers, published, { parent: 's2', slot: 'children', position: 0 })
    expect(slotOf(elsewhere, 's2')).toEqual([elsewhere.node, 'c2'])
  })

  it('COMPONENTS.COMPOSITION-21: duplicateNode refuses root, partial target, missing node, full slot, or unpublished descendant', async () => {
    const { duplicateNode } = await edits()

    expectRefusal(duplicateNode(contents(), 'root', headers, published), 'compositions/invalid-move', 'compositions/invalid-move: root')
    expectRefusal(duplicateNode(contents(), 'c1', headers, published, { parent: 'root' } as never), 'compositions/invalid-move', 'compositions/invalid-move')
    expectRefusal(duplicateNode(contents(), 'c1', headers, published, { slot: 'children' } as never), 'compositions/invalid-move', 'compositions/invalid-move')
    expectRefusal(duplicateNode(contents(), 'missing', headers, published), 'compositions/no-such-node', 'compositions/no-such-node: missing')
    expectRefusal(duplicateNode(contents(), 's1', headers, new Set([section.uid])), 'compositions/unpublished-component', 'compositions/unpublished-component: card')

    const full = duplicateNode(contents(), 'c1', headers, published)
    expectRefusal(duplicateNode(full.contents, 'c1', headers, published), 'compositions/slot-full', 'compositions/slot-full: children')
  })
})

describe('pasting a subtree', () => {
  const snapshot = (): Parsed => ({
    version: 1,
    rootUid: 'a',
    nodes: {
      a: { uid: 'a', entryReference: 'section', data: { title: { value: 'pasted' }, children: { value: ['b'] }, gone: { value: 'dropped' } } },
      b: { uid: 'b', entryReference: 'card', data: {} }
    }
  })

  it('COMPONENTS.COMPOSITION-21: pasteSubtree validates structure, version, orphans, cycles, 200-node cap, and remaps UUIDs', async () => {
    const { pasteSubtree } = await edits()
    const paste = (shot: unknown, position?: number): Parsed => pasteSubtree(contents(), 'root', 'children', shot, headers, published, position)

    const pasted = paste(snapshot(), 0)
    expect(pasted.ok).toBe(true)
    expect(pasted.node).toMatch(UUID_PATTERN)
    expect(pasted.node).not.toBe('a')
    expect(slotOf(pasted, 'root')).toEqual([pasted.node, 's1', 'c1'])
    const root = pasted.contents.nodes[pasted.node]
    expect(root.data.title.value).toBe('pasted')
    expect(root.data.gone).toBeUndefined()
    const [child] = root.data.children.value
    expect(child).toMatch(UUID_PATTERN)
    expect(child).not.toBe('b')
    expect(pasted.contents.nodes[child].data.heading.value).toBe('')
    expect(pasted.contents.nodes.a).toBeUndefined()

    const wrongVersion = { ...snapshot(), version: 2 }
    const cyclic = snapshot()
    cyclic.nodes.b = { uid: 'b', entryReference: 'section', data: { children: { value: ['a'] } } }
    const orphaned = snapshot()
    orphaned.nodes.z = { uid: 'z', entryReference: 'card', data: {} }
    const doubled = snapshot()
    doubled.nodes.a.data.children.value = ['b', 'b']
    const oversized = snapshot()
    oversized.nodes.a.data.children.value = []
    for (let index = 0; index < 200; index++) {
      oversized.nodes[`n${index}`] = { uid: `n${index}`, entryReference: 'card', data: {} }
      oversized.nodes.a.data.children.value.push(`n${index}`)
    }
    for (const [name, bad] of Object.entries({ wrongVersion, cyclic, orphaned, doubled, oversized, nullish: null, text: 'x' })) {
      expect(paste(bad), name).toMatchObject({ ok: false, code: 'compositions/invalid-subtree' })
    }

    expect(pasteSubtree(contents(), 'root', 'children', snapshot(), headers, new Set([section.uid]))).toMatchObject({ ok: false, code: 'compositions/unpublished-component' })
    expect(paste(structuredClone(snapshot()), 99).ok).toBe(true)
  })
})
