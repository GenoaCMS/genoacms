import { describe, it, expect } from 'vitest'
import { importModule } from '#lib/script/testing/requests.js'

interface Reference { collection: string, id: string }

const listOrder = async () => await importModule('#lib/script/components/composition/listOrder.js')
const reference = (collection: string, id: string): Reference => ({ collection, id })
const keyOf = ({ collection, id }: Reference): string => JSON.stringify([collection, id])

describe('merging a picker selection', () => {
  it('COMPONENTS.COMPOSITION-16, COMPONENTS.COMPOSITION-22: mergeOrderedSelection preserves interleaved order, deduplicates, and appends new selections', async () => {
    const { mergeOrderedSelection } = await listOrder()
    const existing = [reference('A', '1'), reference('B', '1'), reference('A', '2')]
    const managed = (item: Reference): boolean => item.collection === 'A'

    expect(mergeOrderedSelection(existing, [reference('A', '2'), reference('A', '3')], keyOf, managed))
      .toEqual([reference('B', '1'), reference('A', '2'), reference('A', '3')])
    expect(mergeOrderedSelection(existing, [reference('A', '1'), reference('A', '2'), reference('A', '3')], keyOf, managed))
      .toEqual([reference('A', '1'), reference('B', '1'), reference('A', '2'), reference('A', '3')])
    expect(mergeOrderedSelection(existing, [reference('A', '3'), reference('A', '3')], keyOf, managed))
      .toEqual([reference('B', '1'), reference('A', '3')])
  })

  it('COMPONENTS.COMPOSITION-22: mergeOrderedSelection keeps still-selected items in place and appends new ones when every item is managed', async () => {
    const { mergeOrderedSelection } = await listOrder()
    const files = [{ bucket: 'b', name: '1.png' }, { bucket: 'b', name: '2.png' }]
    const fileKey = (item: { bucket: string, name: string }): string => JSON.stringify([item.bucket, item.name])

    expect(mergeOrderedSelection(files, [files[1], files[0], { bucket: 'b', name: '3.png' }], fileKey))
      .toEqual([files[0], files[1], { bucket: 'b', name: '3.png' }])
    expect(mergeOrderedSelection(files, [files[1]], fileKey)).toEqual([files[1]])
    expect(mergeOrderedSelection(files, [{ bucket: 'c', name: '1.png' }], fileKey)).toEqual([{ bucket: 'c', name: '1.png' }])
  })
})
