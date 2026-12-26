import {
  NodeTypes,
  type AttrDoubleQuoted,
  type AttrEmpty,
  type AttrSingleQuoted,
  type AttrUnquoted,
  type LiquidHtmlNode,
  type LiquidTag
} from '@shopify/liquid-html-parser'
import { SYNTAX } from '../diagnostics.js'
import { COMMENT_TAGS, SUPPORTED_TAGS } from '../rules.js'
import type { AttributeContent } from '../tree.js'
import { requireBareEnd, requireBareTags } from './bare.js'
import { nestedBody, readCase, readChoice, type ReadBody } from './blocks.js'
import type { ReadBranch } from './branches.js'
import { refuse, refuseInTag, type At } from './context.js'
import { readContent, refuseTag } from './content.js'
import { firstWritten, isBlank, segmentsOf, untrimmed, type Segment, type Span } from './segments.js'

// LIQUID.TEMPLATE-2
const ATTRIBUTE_NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/

type WrittenAttribute = AttrDoubleQuoted | AttrSingleQuoted | AttrUnquoted | AttrEmpty

const writtenName = (node: WrittenAttribute): string | undefined => {
  const [only, ...others] = node.name
  if (others.length > 0 || only?.type !== NodeTypes.TextNode) return undefined
  return ATTRIBUTE_NAME.test(only.value) ? only.value : undefined
}

const readAttribute = (node: WrittenAttribute, at: At): AttributeContent[] => {
  const offset = node.position.start
  const name = writtenName(node)
  if (name === undefined) {
    refuseInTag(at, offset, SYNTAX.attributeName)
    return []
  }
  const value = 'attributePosition' in node
    ? readContent(node.value, untrimmed(node.attributePosition.start, node.attributePosition.end), { ...at, place: 'value' })
    : []
  return [{ kind: 'attribute', offset, name: name.toLowerCase(), value }]
}

const inAttributes = (at: At): ReadBody<AttributeContent> =>
  nestedBody(at, ({ nodes, span }: ReadBranch) => readAttributes(nodes, span, at))

// LIQUID.OUTPUT-3
type AroundReader = (tag: LiquidTag, at: At) => AttributeContent

const AROUND_ATTRIBUTES: ReadonlyMap<string, AroundReader> = new Map<string, AroundReader>([
  ['if', (tag: LiquidTag, at: At) => readChoice(tag, at, inAttributes(at))],
  ['unless', (tag: LiquidTag, at: At) => readChoice(tag, at, inAttributes(at))],
  ['case', (tag: LiquidTag, at: At) => readCase(tag, at, inAttributes(at))]
])

const readAttributeTag = (tag: LiquidTag, at: At): AttributeContent[] => {
  const name = String(tag.name)
  const read = AROUND_ATTRIBUTES.get(name)
  if (read !== undefined) {
    requireBareEnd(tag, at)
    return [read(tag, at)]
  }
  if (COMMENT_TAGS.has(name)) return []
  if (SUPPORTED_TAGS.has(name)) refuse(at, tag.position.start, SYNTAX.aroundAttributes(name))
  else refuseTag(tag, at)
  return []
}

const isAttribute = (node: LiquidHtmlNode): node is WrittenAttribute =>
  node.type === NodeTypes.AttrDoubleQuoted || node.type === NodeTypes.AttrSingleQuoted ||
  node.type === NodeTypes.AttrUnquoted || node.type === NodeTypes.AttrEmpty

const readBetween = (node: LiquidHtmlNode, at: At): AttributeContent[] => {
  if (isAttribute(node)) return readAttribute(node, at)
  if (node.type === NodeTypes.LiquidTag) return readAttributeTag(node, at)
  if (node.type === NodeTypes.LiquidRawTag && COMMENT_TAGS.has(node.name)) {
    requireBareTags(node, at)
    return []
  }
  refuseInTag(at, node.position.start, SYNTAX.computedAttribute)
  return []
}

const refuseText = (segment: Segment & { kind: 'text' }, at: At): void => {
  if (!isBlank(segment.text)) refuseInTag(at, segment.offset + firstWritten(segment.text), SYNTAX.inTag)
}

// LIQUID.TEMPLATE-2
const refuseJoined = (nodes: readonly LiquidHtmlNode[], at: At): void => {
  nodes.forEach((node, index) => {
    const next = nodes[index + 1]
    if (node.type !== NodeTypes.AttrUnquoted || next?.position.start !== node.position.end) return
    refuseInTag(at, next.position.start, SYNTAX.joinedAttribute)
  })
}

export const readAttributes = (nodes: readonly LiquidHtmlNode[], span: Span, at: At): AttributeContent[] => {
  refuseJoined(nodes, at)
  return segmentsOf(at.reading.source, nodes, span).flatMap(segment => {
    if (segment.kind === 'node') return readBetween(segment.node, at)
    refuseText(segment, at)
    return []
  })
}
