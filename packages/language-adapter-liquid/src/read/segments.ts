import { NodeTypes, type LiquidHtmlNode } from '@shopify/liquid-html-parser'

export interface Span { start: number, end: number, trimStart: boolean, trimEnd: boolean }

export type Segment =
  | { kind: 'text', offset: number, text: string }
  | { kind: 'node', node: LiquidHtmlNode }

const WHITE_SPACE: ReadonlySet<string> = new Set([' ', '\t', '\n', '\v', '\f', '\r'])

export const untrimmed = (start: number, end: number): Span =>
  ({ start, end, trimStart: false, trimEnd: false })

export const isBlank = (text: string): boolean => {
  for (const character of text) if (!WHITE_SPACE.has(character)) return false
  return true
}

export const firstWritten = (text: string): number => {
  let at = 0
  while (at < text.length && WHITE_SPACE.has(text[at])) at += 1
  return at
}

const endOfWritten = (text: string): number => {
  let at = text.length
  while (at > 0 && WHITE_SPACE.has(text[at - 1])) at -= 1
  return at
}

// LIQUID.OUTPUT-5
const textSegment = (source: string, span: Span): Segment[] => {
  const written = source.slice(span.start, span.end)
  const from = span.trimStart ? firstWritten(written) : 0
  const to = span.trimEnd ? endOfWritten(written) : written.length
  if (to <= from) return []
  return [{ kind: 'text', offset: span.start + from, text: written.slice(from, to) }]
}

const dashBefore = (node: LiquidHtmlNode): boolean =>
  'whitespaceStart' in node && node.whitespaceStart === '-'

const dashAfter = (node: LiquidHtmlNode): boolean => {
  if ('delimiterWhitespaceEnd' in node && node.delimiterWhitespaceEnd !== undefined) {
    return node.delimiterWhitespaceEnd === '-'
  }
  return 'whitespaceEnd' in node && node.whitespaceEnd === '-'
}

export const segmentsOf = (source: string, children: readonly LiquidHtmlNode[], span: Span): Segment[] => {
  const segments: Segment[] = []
  let { start, trimStart } = span

  for (const node of children) {
    if (node.type === NodeTypes.TextNode) continue
    segments.push(...textSegment(source, { start, end: node.position.start, trimStart, trimEnd: dashBefore(node) }))
    segments.push({ kind: 'node', node })
    start = node.position.end
    trimStart = dashAfter(node)
  }

  segments.push(...textSegment(source, { start, end: span.end, trimStart, trimEnd: span.trimEnd }))
  return segments
}
