import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { ComponentNode, CompositionContents } from '#lib/script/components/composition/entry/types.js'
import { summarizeNode } from '#lib/script/components/composition/summary.js'

type Contents = CompositionContents
type Node = ComponentNode

interface OutlineSlot { uid: string, title: string, children: OutlineNode[] }
interface OutlineNode { uid: string, name: string, summary: string, slots: OutlineSlot[] }

/** COMPONENTS.COMPOSITION-23: a node's component name, read from its header because a stored node carries none. */
const nameOf = (node: Node, schemas: Record<string, ComponentHeader>): string => schemas[node.entryReference]?.name ?? node.name

const slotsOf = (node: Node): Array<Node['data'][string]> => Object.values(node.data).filter(data => data.type === 'components')

/** COMPONENTS.COMPOSITION-23: the composition as nested nodes with their subtitles; a node is visited once. */
function outlineOf (contents: Contents, schemas: Record<string, ComponentHeader>, uid: string = contents.rootNodeUid, visited: Set<string> = new Set()): OutlineNode | undefined {
  const node = Object.hasOwn(contents.nodes, uid) ? contents.nodes[uid] : undefined
  if (node === undefined || visited.has(uid)) return undefined
  visited.add(uid)
  const slots = slotsOf(node).map(slot => ({
    uid: slot.uid,
    title: slot.name,
    children: (slot.value as string[]).flatMap(child => outlineOf(contents, schemas, child, visited) ?? [])
  }))
  return { uid, name: nameOf(node, schemas), summary: summarizeNode(node, schemas[node.entryReference]?.attributeOrder), slots }
}

const matches = (node: OutlineNode, query: string): boolean =>
  `${node.name} ${node.summary}`.toLowerCase().includes(query)

/** COMPONENTS.COMPOSITION-23: the nodes that match, with the ancestors that lead to them. */
function filterOutline (node: OutlineNode, query: string): OutlineNode | undefined {
  const needle = query.trim().toLowerCase()
  if (needle === '') return node
  if (matches(node, needle)) return node
  const slots = node.slots.map(slot => ({ ...slot, children: slot.children.flatMap(child => filterOutline(child, needle) ?? []) }))
  return slots.some(slot => slot.children.length > 0) ? { ...node, slots } : undefined
}

interface Holder { parent: string, slot: string, index: number }

/** COMPONENTS.COMPOSITION-21: the slot a node sits in. */
function holderOf (contents: Contents, uid: string): Holder | undefined {
  for (const node of Object.values(contents.nodes)) {
    for (const slot of slotsOf(node)) {
      const index = (slot.value as string[]).indexOf(uid)
      if (index !== -1) return { parent: node.uid, slot: slot.uid, index }
    }
  }
  return undefined
}

export { outlineOf, filterOutline, holderOf, slotsOf, nameOf }
export type { OutlineNode, OutlineSlot, Holder }
