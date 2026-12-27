import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { CompositionContents } from '#lib/script/components/composition/entry/types.js'
import type { EditResult } from './edits'
import {
  SLOT, web, wasm, both, old, never, frame, split,
  fitHeaders, fitPublications, tree, contentsOf, doesNotFit, publishAgain,
  type Publications, type Tree
} from '#lib/script/testing/fitComponents.js'

interface Placement { node?: string, component: ComponentHeader, above?: ComponentHeader }
interface Misfit { ok: false, code: string, message: string, node?: string }
type Headers = Map<string, ComponentHeader>

interface Fit {
  placedAnew: (before: CompositionContents, after: CompositionContents) => ReadonlySet<string>
  placementsOf: (contents: CompositionContents, headers: Headers, placed?: ReadonlySet<string>) => Placement[]
  placementUnder: (contents: CompositionContents, headers: Headers, parent: string, component: ComponentHeader) => Placement | undefined
  misfitOf: (placements: readonly Placement[], publications: Publications) => Misfit | undefined
  fitting: <R extends EditResult>(before: CompositionContents, result: R, headers: Headers, publications: Publications | undefined) => R | Misfit
}

const fitModule = async (): Promise<Fit> => {
  const path = './fit'
  return await import(/* @vite-ignore */ path)
}

const judged = async (root: Tree, publications = fitPublications(), placed?: string[]): Promise<Misfit | undefined> => {
  const { placementsOf, misfitOf } = await fitModule()
  const placements = placementsOf(contentsOf(root), fitHeaders(), placed === undefined ? undefined : new Set(placed))
  return misfitOf(placements, publications)
}

const under = (above: ComponentHeader | undefined, component: ComponentHeader): Tree =>
  above === undefined ? tree('child', component) : tree('above', above, [tree('child', component)])

const PLATFORM_MISSING: Record<string, string> = { 'web under wasm': 'wasm', 'web under both': 'wasm' }

const PAIRS = [undefined, web, wasm, both, frame].flatMap(above => [web, wasm, both, frame].map(component => {
  const key = `${component.name} under ${above?.name ?? 'nothing'}`
  return { child: component.name, above: above?.name ?? 'nothing', outcome: key in PLATFORM_MISSING ? 'is refused' : 'fits', key, upper: above, component }
}))

const boundTo = (above: string, component: string): Publications => new Map([
  [web.uid, { builds: [{ platform: above, platformBound: true }] }],
  [wasm.uid, { builds: [{ platform: component, platformBound: true }] }]
])

describe('which component fits under which', () => {
  it.each(PAIRS)('COMPONENTS.COMPOSITION-25: $child under $above $outcome', async ({ upper, component, key, above, child }) => {
    const misfit = await judged(under(upper, component))

    if (!(key in PLATFORM_MISSING)) {
      expect(misfit).toBeUndefined()
      return
    }
    expect(misfit).toMatchObject({ ok: false, code: 'compositions/does-not-fit', message: doesNotFit(child, above, PLATFORM_MISSING[key]) })
  })

  it('COMPONENTS.COMPOSITION-25: a build bound to a platform fits under the same one', async () => {
    const pair = tree('above', web, [tree('child', wasm)])

    const same = await judged(pair, boundTo('second', 'second'))
    const other = await judged(pair, boundTo('third', 'second'))

    expect(same).toBeUndefined()
    expect(other).toMatchObject({ code: 'compositions/does-not-fit', message: doesNotFit('wasm', 'web', 'third') })
  })

  it('COMPONENTS.COMPOSITION-25: prebuilt nodes between are looked through', async () => {
    const misfit = await judged(tree('a', wasm, [tree('b', frame, [tree('c', frame, [tree('d', web)])])]))

    expect(misfit).toMatchObject({ message: doesNotFit('web', 'wasm'), node: 'd' })
  })

  it.each([
    { name: 'old as the root', root: tree('a', old), placed: undefined },
    { name: 'old under web', root: tree('a', web, [tree('b', old)]), placed: ['b'] },
    { name: 'web under old', root: tree('a', old, [tree('b', web)]), placed: ['b'] },
    { name: 'frame under old', root: tree('a', old, [tree('b', frame)]), placed: undefined }
  ])('COMPONENTS.COMPOSITION-25: a component to publish again is refused on either side: $name', async ({ root, placed }) => {
    const misfit = await judged(root, fitPublications(), placed)

    expect(misfit).toMatchObject({ ok: false, code: 'components/publish-again', message: publishAgain('old') })
  })

  it('COMPONENTS.COMPOSITION-25: a prebuilt component is never judged by its pointer', async () => {
    const { placementsOf, placementUnder, misfitOf } = await fitModule()
    const asRoot = contentsOf(tree('a', frame))
    const below = contentsOf(tree('a', wasm, [tree('b', frame)]))

    const placements = [...placementsOf(asRoot, fitHeaders()), ...placementsOf(below, fitHeaders())]

    expect(fitPublications().has(frame.uid)).toBe(true)
    expect(placements.filter(placement => placement.component.uid === frame.uid)).toEqual([])
    expect(placementUnder(below, fitHeaders(), 'a', frame)).toBeUndefined()
    expect(misfitOf(placements, fitPublications())).toBeUndefined()
  })

  it('COMPONENTS.COMPOSITION-25: one never published is not judged, and counts as nothing above', async () => {
    const unpublished = await judged(tree('a', wasm, [tree('b', never)]))
    const belowIt = await judged(tree('a', wasm, [tree('b', never, [tree('c', web)])]))

    expect(unpublished).toBeUndefined()
    expect(belowIt).toBeUndefined()
  })

  it.each([
    { name: 'placementsOf', nearest: async (fit: Fit, contents: CompositionContents, headers: Headers) => fit.placementsOf(contents, headers).at(-1)?.above },
    { name: 'placementUnder', nearest: async (fit: Fit, contents: CompositionContents, headers: Headers) => fit.placementUnder(contents, headers, 'b', web)?.above }
  ])('COMPONENTS.COMPOSITION-25: below a node without a header there is nothing above: $name', async ({ nearest }) => {
    const contents = contentsOf(tree('a', wasm, [tree('b', frame, [tree('c', web)])]))
    const headers = fitHeaders()
    expect(await nearest(await fitModule(), contents, headers)).toBe(wasm)

    headers.delete(frame.uid)

    expect(await nearest(await fitModule(), contents, headers)).toBeUndefined()
  })

  it('COMPONENTS.COMPOSITION-25: a slot that names no node is passed over, whatever it names', async () => {
    const contents = contentsOf(tree('a', wasm, [tree('b', web)]))
    contents.nodes.a.data[SLOT].value = ['toString', '__proto__', 'gone', 'b']
    const { placementsOf, misfitOf } = await fitModule()

    expect(misfitOf(placementsOf(contents, fitHeaders()), fitPublications())).toMatchObject({ node: 'b' })
  })

  it('COMPONENTS.COMPOSITION-25: of two components to publish again, the lower one is named first', async () => {
    const publications = new Map([...fitPublications(), [web.uid, {}]])

    expect(await judged(tree('a', web, [tree('b', old)]), publications, ['b'])).toMatchObject({ message: publishAgain('old'), node: 'b' })
  })

  it('COMPONENTS.COMPOSITION-25: the first refusal is the first one depth first', async () => {
    const { placementsOf, misfitOf } = await fitModule()
    const contents = contentsOf(tree('root', split, [tree('holder', frame, [tree('deep', web)])], [tree('shallow', web)]))
    const stored = { ...contents, nodes: Object.fromEntries(Object.entries(contents.nodes).reverse()) }

    const misfit = misfitOf(placementsOf(stored, fitHeaders()), fitPublications())

    expect(misfit).toMatchObject({ message: doesNotFit('web', 'split'), node: 'deep' })
  })
})

const beforeEdit = (): Tree => tree('root', frame, [
  tree('one', frame, [tree('moved', web), tree('kept', web)]),
  tree('two', split)
])

const rearranged = (first: Tree[], second: Tree[], other: Tree[] = []): Tree =>
  tree('root', frame, [tree('one', frame, first), tree('two', split, second, other)])

const withValue = (contents: CompositionContents): CompositionContents => {
  const copy = structuredClone(contents)
  copy.nodes.kept.data.title = { uid: 'title', name: 'title', type: 'string', value: 'changed' } as CompositionContents['nodes'][string]['data'][string]
  return copy
}

const moved = tree('moved', web)
const kept = tree('kept', web)

describe('what an edit places anew', () => {
  it.each([
    { name: 'added', before: beforeEdit(), after: contentsOf(rearranged([moved, kept, tree('new', web)], [])), expected: ['new'] },
    { name: 'moved to another node', before: beforeEdit(), after: contentsOf(rearranged([kept], [moved])), expected: ['moved'] },
    { name: 'moved to another slot of the same node', before: rearranged([], [moved]), after: contentsOf(rearranged([], [], [moved])), expected: [] },
    { name: 'reordered', before: beforeEdit(), after: contentsOf(rearranged([kept, moved], [])), expected: [] },
    { name: 'removed', before: beforeEdit(), after: contentsOf(rearranged([kept], [])), expected: [] },
    { name: 'a changed value', before: beforeEdit(), after: withValue(contentsOf(beforeEdit())), expected: [] }
  ])('COMPONENTS.COMPOSITION-25: placed anew is what was added, or stands under another node: $name', async ({ before, after, expected }) => {
    const { placedAnew } = await fitModule()

    expect([...placedAnew(contentsOf(before), after)]).toEqual(expected)
  })

  it('COMPONENTS.COMPOSITION-25: only what was placed anew is judged, with all below it', async () => {
    const { fitting } = await fitModule()
    const holder = tree('holder', frame, [tree('held', web)])
    const misfit = tree('one', wasm, [tree('elsewhere', web)])
    const before = contentsOf(tree('root', frame, [misfit, tree('two', wasm), holder]))
    const after = contentsOf(tree('root', frame, [misfit, tree('two', wasm, [holder])]))
    const unmoved = { ok: true as const, contents: before }

    expect(fitting(before, { ok: true, contents: after }, fitHeaders(), fitPublications()))
      .toMatchObject({ ok: false, message: doesNotFit('web', 'wasm'), node: 'held' })
    expect(fitting(before, unmoved, fitHeaders(), fitPublications())).toBe(unmoved)
  })
})

const COMPONENTS = [web, wasm, both, old, never, frame]

interface Shape { component: ComponentHeader, children: Shape[] }

const shapes = (depth: number): fc.Arbitrary<Shape> => fc.record({
  component: fc.constantFrom(...COMPONENTS),
  children: depth === 0 ? fc.constant<Shape[]>([]) : fc.array(shapes(depth - 1), { maxLength: 3 })
})

const treeOf = ({ component, children }: Shape, uid = 'n'): Tree =>
  tree(uid, component, children.map((child, index) => treeOf(child, `${uid}.${index}`)))

const matches = (above: ComponentHeader, component: ComponentHeader, publications: Publications): string | undefined => {
  const builds = publications.get(component.uid)?.builds ?? []
  const missing = publications.get(above.uid)?.builds?.find(required =>
    !builds.some(build => build.platform === required.platform || !build.platformBound))
  return missing === undefined ? undefined : doesNotFit(component.name, above.name, missing.platform)
}

const ownRefusal = (component: ComponentHeader, above: ComponentHeader | undefined, publications: Publications): string | undefined => {
  if (component.type !== 'dynamic' || !publications.has(component.uid)) return undefined
  if (publications.get(component.uid)?.builds === undefined) return publishAgain(component.name)
  if (above === undefined || !publications.has(above.uid)) return undefined
  if (publications.get(above.uid)?.builds === undefined) return publishAgain(above.name)
  return matches(above, component, publications)
}

const directReading = ({ of, children }: Tree, publications: Publications, above?: ComponentHeader): string | undefined => {
  const own = ownRefusal(of, above, publications)
  if (own !== undefined) return own
  const nearest = of.type === 'dynamic' ? of : above
  for (const child of children) {
    const refusal = directReading(child, publications, nearest)
    if (refusal !== undefined) return refusal
  }
  return undefined
}

describe('the rule over any tree', () => {
  it('COMPONENTS.COMPOSITION-25: a node fits exactly when every build above it is matched', async () => {
    const { placementsOf, misfitOf } = await fitModule()
    const publications = fitPublications()

    fc.assert(fc.property(shapes(3), shape => {
      const root = treeOf(shape)
      const misfit = misfitOf(placementsOf(contentsOf(root), fitHeaders()), publications)

      expect(misfit?.message).toBe(directReading(root, publications))
    }))
  })
})
