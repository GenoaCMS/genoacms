import { describe, it, expect } from 'vitest'
import { attribute, header, node } from '#lib/script/testing/components.js'
import { acceptingSlots, rowTarget, siblingTarget, slotTarget, zoneOf, type DragScene } from './treeDrag.js'
import { SLOT, web, wasm, frame, fitHeaders, fitPublications, contentsOf, tree as branch } from '#lib/script/testing/fitComponents.js'

const MAIN = 'main-uid'
const ASIDE = 'aside-uid'
const ONE = 'one-uid'
const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [
  attribute.components(MAIN, 'Main'),
  attribute.components(ASIDE, 'Aside', ['Work'])
])
const box = header('1c6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Box', [attribute.components(ONE, 'One', undefined, { maxItems: 1 })])
const work = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Work', [])

const scene = (dragged: string): DragScene => ({
  dragged,
  headers: new Map([section, box, work].map(item => [item.uid, item])) as unknown as DragScene['headers'],
  contents: {
    rootNodeUid: 'root',
    nodes: {
      root: node('root', section, { [MAIN]: ['w1', 'w2', 'w3', 'box', 'inner'], [ASIDE]: [] }),
      w1: node('w1', work, {}),
      w2: node('w2', work, {}),
      w3: node('w3', work, {}),
      box: node('box', box, { [ONE]: ['held'] }),
      held: node('held', work, {}),
      inner: node('inner', section, { [MAIN]: [], [ASIDE]: [] })
    }
  } as unknown as DragScene['contents']
})

const main = (position: number): object => ({ parentUid: 'root', slotUid: MAIN, position })

describe('outline drop targets', () => {
  it('COMPONENTS.COMPOSITION-23: the pointer picks before, into or after, and only into on the root', () => {
    expect([zoneOf(1, 40, false), zoneOf(20, 40, false), zoneOf(39, 40, false), zoneOf(1, 40, true)]).toEqual(['before', 'into', 'after', 'into'])
  })

  it('COMPONENTS.COMPOSITION-23: before and after count positions without the dragged node', () => {
    expect(siblingTarget(scene('w1'), 'w3', 'before')).toEqual(main(1))
    expect(siblingTarget(scene('w1'), 'w3', 'after')).toEqual(main(2))
    expect(siblingTarget(scene('w3'), 'w1', 'before')).toEqual(main(0))
    expect(siblingTarget(scene('w3'), 'w1', 'after')).toEqual(main(1))
    expect(siblingTarget(scene('held'), 'w2', 'before')).toEqual(main(1))
  })

  it('COMPONENTS.COMPOSITION-23: a drop that would leave the outline as it is offers no target', () => {
    expect(siblingTarget(scene('w1'), 'w1', 'after')).toBeUndefined()
    expect(siblingTarget(scene('w1'), 'w2', 'before')).toBeUndefined()
  })

  it('COMPONENTS.COMPOSITION-23: into takes the only accepting slot and leaves several to the slot targets', () => {
    expect(rowTarget(scene('held'), 'root', 'into')).toBeUndefined()
    expect(acceptingSlots(scene('held'), 'inner').map(slot => slot.title)).toEqual(['Main', 'Aside'])
    expect(rowTarget(scene('held'), 'inner', 'into')).toBeUndefined()
    expect(acceptingSlots(scene('box'), 'inner').map(slot => slot.title)).toEqual(['Main'])
    expect(rowTarget(scene('box'), 'inner', 'into')).toEqual({ parentUid: 'inner', slotUid: MAIN, position: 0 })
    expect(slotTarget(scene('w1'), 'inner', ASIDE)).toEqual({ parentUid: 'inner', slotUid: ASIDE, position: 0 })
  })

  it('COMPONENTS.COMPOSITION-23: cycles, the root, unaccepted components and full slots are refused', () => {
    expect(slotTarget(scene('inner'), 'inner', MAIN)).toBeUndefined()
    expect(siblingTarget(scene('box'), 'held', 'before')).toBeUndefined()
    expect(rowTarget(scene('root'), 'inner', 'into')).toBeUndefined()
    expect(siblingTarget(scene('w1'), 'root', 'before')).toBeUndefined()
    expect(slotTarget(scene('box'), 'root', ASIDE)).toBeUndefined()
    expect(slotTarget(scene('w1'), 'box', ONE)).toBeUndefined()
    expect(siblingTarget(scene('w1'), 'held', 'after')).toBeUndefined()
  })
})

describe('outline drop targets and what fits', () => {
  it.fails('COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-25: a place where the node does not fit is not offered', () => {
    const contents = contentsOf(branch('root', frame, [
      branch('dragged', web),
      branch('w', wasm, [branch('f', frame)]),
      branch('h', web, [branch('g', frame)])
    ]))
    const judging = { dragged: 'dragged', headers: fitHeaders(), contents, publications: fitPublications() }

    for (const uid of ['w', 'f']) {
      expect(slotTarget(judging, uid, SLOT), uid).toBeUndefined()
      expect(acceptingSlots(judging, uid), uid).toEqual([])
      expect(rowTarget(judging, uid, 'into'), uid).toBeUndefined()
    }
    for (const zone of ['before', 'after'] as const) {
      expect(siblingTarget(judging, 'f', zone), zone).toBeUndefined()
      expect(rowTarget(judging, 'f', zone), zone).toBeUndefined()
    }
    for (const uid of ['h', 'g']) {
      expect(slotTarget(judging, uid, SLOT), uid).toEqual({ parentUid: uid, slotUid: SLOT, position: uid === 'h' ? 1 : 0 })
      expect(acceptingSlots(judging, uid), uid).toHaveLength(1)
      expect(rowTarget(judging, uid, 'into'), uid).toBeDefined()
    }
    expect(siblingTarget(judging, 'g', 'before')).toEqual({ parentUid: 'h', slotUid: SLOT, position: 0 })
  })
})
