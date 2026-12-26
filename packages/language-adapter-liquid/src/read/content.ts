import {
  NodeTypes,
  type LiquidHtmlNode,
  type LiquidRawTag,
  type LiquidTag,
  type LiquidVariableOutput
} from '@shopify/liquid-html-parser'
import { decodeHTML, decodeHTMLAttribute } from 'entities'
import { fault, SYNTAX } from '../diagnostics.js'
import { COMMENT_TAGS, SUPPORTED_TAGS } from '../rules.js'
import type { Content } from '../tree.js'
import { requireBareEnd, requireBareTags } from './bare.js'
import { nestedBody, readCase, readChoice, refuseMarkup, type ReadBody } from './blocks.js'
import { bodySpanOf, type ReadBranch } from './branches.js'
import { deeper, refuse, type At, type Place } from './context.js'
import { readElement } from './elements.js'
import { readFiltered } from './expressions.js'
import { readLoop } from './loop.js'
import { segmentsOf, type Segment, type Span } from './segments.js'
import { readAssign, readCapture } from './variables.js'

type TagReader = (tag: LiquidTag, at: At) => Content[]

const inBody = (at: At): ReadBody<Content> =>
  nestedBody(at, ({ nodes, span }: ReadBranch) => readContent(nodes, span, at))

// LIQUID.TEMPLATE-1
const readFor: TagReader = (tag, at) =>
  readLoop(tag, at, inBody({ ...at, inLoop: true }), inBody(at))

const readJump = (kind: 'break' | 'continue'): TagReader => (tag, at) => {
  const offset = tag.position.start
  if (!at.inLoop) refuse(at, offset, SYNTAX.outOfPlace(kind))
  if (tag.markup !== '') refuseMarkup(tag, offset, at)
  return [{ kind }]
}

const outsideValue = (read: TagReader): TagReader => (tag, at) => {
  if (at.place !== 'value') return read(tag, at)
  refuse(at, tag.position.start, SYNTAX.inValue(String(tag.name)))
  return []
}

const readCaptured: TagReader = (tag, at) =>
  readCapture(tag, at, (nodes, span) => deeper(at, () => readContent(nodes, span, { ...at, place: 'capture' })))

const outOfPlace: TagReader = (tag, at) => {
  refuse(at, tag.position.start, SYNTAX.outOfPlace(String(tag.name)))
  return []
}

const TAG_READERS: ReadonlyMap<string, TagReader> = new Map<string, TagReader>([
  ['if', (tag, at) => [readChoice(tag, at, inBody(at))]],
  ['unless', (tag, at) => [readChoice(tag, at, inBody(at))]],
  ['case', (tag, at) => [readCase(tag, at, inBody(at))]],
  ['for', readFor],
  ['break', readJump('break')],
  ['continue', readJump('continue')],
  ['assign', outsideValue(readAssign)],
  ['capture', outsideValue(readCaptured)],
  ['elsif', outOfPlace],
  ['else', outOfPlace],
  ['when', outOfPlace],
  ['#', () => []]
])

// LIQUID.ADAPTER-4
export const refuseTag = (tag: LiquidTag | LiquidRawTag, at: At): void => {
  const name = String(tag.name)
  const offset = tag.position.start
  if (name === '') refuse(at, offset, SYNTAX.invalid(''))
  else if (SUPPORTED_TAGS.has(name)) refuse(at, offset, SYNTAX.outOfPlace(name))
  else at.reading.faults.push(fault(offset, 'unsupported-tag', name))
}

const readTag = (tag: LiquidTag, at: At): Content[] => {
  const read = TAG_READERS.get(String(tag.name))
  if (read !== undefined) {
    requireBareEnd(tag, at)
    return read(tag, at)
  }
  refuseTag(tag, at)
  return []
}

const readRawTag = (tag: LiquidRawTag, at: At): Content[] => {
  if (!SUPPORTED_TAGS.has(tag.name)) {
    refuseTag(tag, at)
    return []
  }
  requireBareTags(tag, at)
  if (COMMENT_TAGS.has(tag.name)) return []
  const [body] = segmentsOf(at.reading.source, [], bodySpanOf(tag))
  return body?.kind === 'text' ? [{ kind: 'text', text: body.text }] : []
}

const readOutput = (node: LiquidVariableOutput, at: At): Content[] => {
  const offset = node.position.start
  if (typeof node.markup === 'string') {
    refuseMarkup(node, offset, at)
    return []
  }
  return [{ kind: 'output', offset, value: readFiltered(node.markup, at) }]
}

const readNode = (node: LiquidHtmlNode, at: At): Content[] => {
  switch (node.type) {
    case NodeTypes.LiquidVariableOutput: return readOutput(node, at)
    case NodeTypes.LiquidTag: return readTag(node, at)
    case NodeTypes.LiquidRawTag: return readRawTag(node, at)
    default: return readElement(node, at)
  }
}

// LIQUID.OUTPUT-3, LIQUID.OUTPUT-5
const decode = (text: string, place: Place): string =>
  place === 'value' ? decodeHTMLAttribute(text) : decodeHTML(text)

const readSegment = (segment: Segment, at: At): Content[] =>
  segment.kind === 'node'
    ? readNode(segment.node, at)
    : [{ kind: 'text', text: decode(segment.text, at.place) }]

const joinTexts = (contents: Content[]): Content[] => {
  const joined: Content[] = []
  for (const content of contents) {
    const last = joined.at(-1)
    if (content.kind === 'text' && last?.kind === 'text') {
      joined[joined.length - 1] = { kind: 'text', text: last.text + content.text }
    } else joined.push(content)
  }
  return joined
}

export const readContent = (nodes: readonly LiquidHtmlNode[], span: Span, at: At): Content[] =>
  joinTexts(segmentsOf(at.reading.source, nodes, span).flatMap(segment => readSegment(segment, at)))
