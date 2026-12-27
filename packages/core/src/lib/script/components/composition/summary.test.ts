import { describe, it, expect } from 'vitest'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

const summary = async () => await importModule('#lib/script/components/composition/summary.js')

const data = (type: string, value: unknown, uid = type): Parsed => ({ uid, name: uid, type, value })
const nodeOf = (uid: string, attributes: Record<string, Parsed>, entryReference = 'work'): Parsed => ({ uid, entryReference, data: attributes })

describe('summarizing a node', () => {
  it('COMPONENTS.COMPOSITION-23: summarizeNode follows string > text/markdown > documentReference > uid prefix and truncates to 48 chars including ellipsis', async () => {
    const { summarizeNode } = await summary()
    const reference = data('documentReference', [{ collection: 'projects', id: 'acme' }, { collection: 'projects', id: 'other' }])

    expect(summarizeNode(nodeOf('abcdef123', { t: data('string', '  Build faster  ', 't'), x: data('text', 'ignored', 'x'), r: reference }))).toBe('Build faster')
    expect(summarizeNode(nodeOf('abcdef123', { t: data('string', '   ', 't'), x: data('markdown', '# Heading\n\n**bold** and [link](https://a.example)\n', 'x'), r: reference })))
      .toBe('Heading bold and link')
    expect(summarizeNode(nodeOf('abcdef123', { x: data('text', '', 'x'), r: reference }))).toBe('projects/acme')
    expect(summarizeNode(nodeOf('abcdef123', { r: data('documentReference', []), b: data('boolean', true, 'b') }))).toBe('#abcde')
    expect(summarizeNode(nodeOf('abcdef123', {}))).toBe('#abcde')

    const long = summarizeNode(nodeOf('abcdef123', { t: data('string', 'x'.repeat(60), 't') }))
    expect(long).toBe(`${'x'.repeat(47)}…`)
    expect(long).toHaveLength(48)
    expect(summarizeNode(nodeOf('abcdef123', { t: data('string', 'y'.repeat(48), 't') }))).toBe('y'.repeat(48))
  })

  it('COMPONENTS.COMPOSITION-23: summarizeNode orders attributes by the header attributeOrder', async () => {
    const { summarizeNode } = await summary()
    const attributes = { a: data('string', 'first-in-data', 'a'), b: data('string', 'first-in-header', 'b') }

    expect(summarizeNode(nodeOf('abcdef123', attributes), ['b', 'a'])).toBe('first-in-header')
    expect(summarizeNode(nodeOf('abcdef123', attributes), ['a', 'b'])).toBe('first-in-data')
  })

  it('COMPONENTS.COMPOSITION-23: stripMarkdown removes syntax and collapses whitespace', async () => {
    const { stripMarkdown } = await summary()

    expect(stripMarkdown('# Title\n\n*emphasis*   and `code`')).toBe('Title emphasis and code')
    expect(stripMarkdown('![alt](https://a.example/i.png) text')).not.toContain('https://')
  })
})

describe('locating a node', () => {
  const tree = (): Parsed => ({
    rootNodeUid: 'root',
    nodes: {
      root: nodeOf('root', { children: data('components', ['mid'], 'children') }),
      mid: nodeOf('mid', { children: data('components', ['leaf'], 'children') }),
      leaf: nodeOf('leaf', {})
    }
  })

  it('COMPONENTS.COMPOSITION-23: pathToNode returns ancestor chain from root to target', async () => {
    const { pathToNode } = await summary()

    expect(pathToNode(tree(), 'leaf').map((item: Parsed) => item.uid)).toEqual(['root', 'mid', 'leaf'])
    expect(pathToNode(tree(), 'root').map((item: Parsed) => item.uid)).toEqual(['root'])
    expect(pathToNode(tree(), 'unknown')).toEqual([])
  })

  it('COMPONENTS.COMPOSITION-21: extractSubtreeSnapshot copies a node and its descendants as a version 1 snapshot', async () => {
    const { extractSubtreeSnapshot } = await summary()

    const snapshot = extractSubtreeSnapshot(tree(), 'mid')

    expect(snapshot).toMatchObject({ version: 1, rootUid: 'mid' })
    expect(Object.keys(snapshot.nodes).sort()).toEqual(['leaf', 'mid'])
    expect(snapshot.nodes.mid).toMatchObject({ uid: 'mid', entryReference: 'work', data: { children: { value: ['leaf'] } } })
    expect(extractSubtreeSnapshot(tree(), 'unknown')).toBeUndefined()
  })
})
