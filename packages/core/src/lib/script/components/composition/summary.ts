import type { AttributeValue } from '#lib/script/components/componentHeader/attribute/types.js'
import type { ComponentNode, CompositionContents } from './entry/types'
import { snapshotOfSubtree, type SubtreeSnapshot } from './edits'

const MAX_SUMMARY_LENGTH = 48
const UID_PREFIX_LENGTH = 5

type Node = ComponentNode<boolean>
type Contents = CompositionContents<boolean>

const MARKDOWN_RULES: Array<[RegExp, string]> = [
  [/!\[([^\]]*)\]\([^)]*\)/g, '$1'],
  [/\[([^\]]*)\]\([^)]*\)/g, '$1'],
  [/```[a-z]*/gi, ' '],
  [/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, ''],
  [/[*_~`]/g, ''],
  [/\s+/g, ' ']
]

/** COMPONENTS.COMPOSITION-23 */
function stripMarkdown (text: string): string {
  return MARKDOWN_RULES.reduce((current, [pattern, replacement]) => current.replace(pattern, replacement), text).trim()
}

const truncated = (text: string): string =>
  text.length > MAX_SUMMARY_LENGTH ? `${text.slice(0, MAX_SUMMARY_LENGTH - 1)}…` : text

function orderedAttributes (node: Node, attributeOrder?: string[]): Array<Node['data'][string]> {
  const attributes = Object.values(node.data)
  if (attributeOrder === undefined) return attributes
  const rank = (uid: string): number => {
    const index = attributeOrder.indexOf(uid)
    return index === -1 ? attributeOrder.length : index
  }
  return [...attributes].sort((left, right) => rank(left.uid) - rank(right.uid))
}

const textOf = (value: AttributeValue | undefined): string => typeof value === 'string' ? value : ''

function firstText (attributes: Array<Node['data'][string]>, types: string[], read: (text: string) => string): string | undefined {
  for (const attribute of attributes.filter(item => types.includes(item.type))) {
    const text = read(textOf(attribute.value))
    if (text !== '') return text
  }
  return undefined
}

function firstReference (attributes: Array<Node['data'][string]>): string | undefined {
  for (const attribute of attributes.filter(item => item.type === 'documentReference')) {
    const [first] = attribute.value as Array<{ collection: string, id: string }>
    if (first !== undefined) return `${first.collection}/${first.id}`
  }
  return undefined
}

/** COMPONENTS.COMPOSITION-23: the subtitle that tells nodes of one component apart. */
function summarizeNode (node: Node, attributeOrder?: string[]): string {
  const attributes = orderedAttributes(node, attributeOrder)
  const summary = firstText(attributes, ['string'], text => text.trim()) ??
    firstText(attributes, ['text', 'markdown'], stripMarkdown) ??
    firstReference(attributes) ??
    `#${node.uid.slice(0, UID_PREFIX_LENGTH)}`
  return truncated(summary)
}

const childrenOf = (node: Node): string[] =>
  Object.values(node.data).filter(data => data.type === 'components').flatMap(data => data.value as string[])

function pathBelow (contents: Contents, uid: string, target: string, visited: Set<string>): Node[] {
  const node = contents.nodes[uid]
  if (node === undefined || visited.has(uid)) return []
  visited.add(uid)
  if (uid === target) return [node]
  for (const child of childrenOf(node)) {
    const below = pathBelow(contents, child, target, visited)
    if (below.length > 0) return [node, ...below]
  }
  return []
}

/** COMPONENTS.COMPOSITION-23: the nodes from the root to `targetUid`, or none when it is not in the tree. */
function pathToNode (contents: Contents, targetUid: string): Node[] {
  return pathBelow(contents, contents.rootNodeUid, targetUid, new Set())
}

/** COMPONENTS.COMPOSITION-21 */
function extractSubtreeSnapshot (contents: Contents, rootUid: string): SubtreeSnapshot | undefined {
  return contents.nodes[rootUid] === undefined ? undefined : snapshotOfSubtree(contents, rootUid)
}

export { stripMarkdown, summarizeNode, pathToNode, extractSubtreeSnapshot, MAX_SUMMARY_LENGTH }
