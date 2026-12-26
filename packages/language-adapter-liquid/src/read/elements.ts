import {
  NodeTypes,
  VOID_ELEMENTS,
  type HtmlElement,
  type HtmlRawNode,
  type HtmlSelfClosingElement,
  type HtmlVoidElement,
  type LiquidHtmlNode
} from '@shopify/liquid-html-parser'
import { fault, SYNTAX } from '../diagnostics.js'
import { UNBUILDABLE_ELEMENTS } from '../rules.js'
import type { AttributeContent, Content } from '../tree.js'
import { readAttributes } from './attributes.js'
import { deeper, refuse, type At } from './context.js'
import { readContent } from './content.js'
import { untrimmed } from './segments.js'

type ElementNode = HtmlElement | HtmlVoidElement | HtmlSelfClosingElement | HtmlRawNode

// LIQUID.TEMPLATE-2
const ELEMENT_NAME = /^[A-Za-z][A-Za-z0-9-]*$/

const VOID_NAMES: ReadonlySet<string> = new Set(VOID_ELEMENTS)

const nameOf = (node: ElementNode): string | undefined => {
  if (typeof node.name === 'string') return node.name
  const [only, ...others] = node.name
  return others.length === 0 && only?.type === NodeTypes.TextNode ? only.value : undefined
}

const nameEndOf = (node: ElementNode): number => {
  if (typeof node.name === 'string') return node.blockStartPosition.start + 1 + node.name.length
  return node.name.at(-1)?.position.end ?? node.blockStartPosition.start + 1
}

const tagEndOf = (node: ElementNode, at: At): number => {
  const bracket = node.blockStartPosition.end - 1
  if (node.type !== NodeTypes.HtmlSelfClosingElement && node.type !== NodeTypes.HtmlVoidElement) return bracket
  return at.reading.source[bracket - 1] === '/' ? bracket - 1 : bracket
}

const readTagAttributes = (node: ElementNode, at: At): AttributeContent[] => {
  const span = untrimmed(nameEndOf(node), tagEndOf(node, at))
  return readAttributes(node.attributes, span, { ...at, tag: { isMalformed: false } })
}

const isUnclosed = (node: HtmlElement): boolean =>
  node.blockEndPosition.start === node.blockEndPosition.end

const readChildren = (node: ElementNode, at: At): Content[] => {
  if (node.type !== NodeTypes.HtmlElement) return []
  if (isUnclosed(node)) refuse(at, node.position.start, SYNTAX.unclosedElement)
  const span = untrimmed(node.blockStartPosition.end, node.blockEndPosition.start)
  return deeper(at, () => readContent(node.children, span, { ...at, place: 'content' }))
}

const checkName = (node: ElementNode, at: At): string => {
  const offset = node.position.start
  const name = nameOf(node)
  if (name === undefined || !ELEMENT_NAME.test(name)) refuse(at, offset, SYNTAX.elementName)
  return name?.toLowerCase() ?? ''
}

const readBuildable = (node: ElementNode, at: At): Content[] => {
  const offset = node.position.start
  const name = checkName(node, at)
  // LIQUID.TEMPLATE-4
  if (UNBUILDABLE_ELEMENTS.has(name) || node.type === NodeTypes.HtmlRawNode) {
    at.reading.faults.push(fault(offset, 'unsupported-element', name))
    return []
  }
  if (node.type === NodeTypes.HtmlSelfClosingElement && !VOID_NAMES.has(name)) refuse(at, offset, SYNTAX.selfClosed)
  return [{ kind: 'element', offset, name, attributes: readTagAttributes(node, at), children: readChildren(node, at) }]
}

const readInContent = (node: ElementNode, at: At): Content[] => {
  if (at.place === 'capture') refuse(at, node.position.start, SYNTAX.elementInCapture)
  return readBuildable(node, at)
}

// LIQUID.TEMPLATE-2
export const readElement = (node: LiquidHtmlNode, at: At): Content[] => {
  const offset = node.position.start
  switch (node.type) {
    case NodeTypes.HtmlElement:
    case NodeTypes.HtmlVoidElement:
    case NodeTypes.HtmlSelfClosingElement:
    case NodeTypes.HtmlRawNode:
      return readInContent(node, at)
    case NodeTypes.HtmlComment:
      if (!at.reading.source.slice(offset, node.position.end).endsWith('-->')) refuse(at, offset, SYNTAX.unclosedComment)
      return []
    case NodeTypes.HtmlDanglingMarkerClose: refuse(at, offset, SYNTAX.strayClosingTag); return []
    case NodeTypes.HtmlDoctype: refuse(at, offset, SYNTAX.doctype); return []
    case NodeTypes.YAMLFrontmatter: refuse(at, offset, SYNTAX.frontMatter); return []
    default: refuse(at, offset, SYNTAX.unreadable); return []
  }
}
