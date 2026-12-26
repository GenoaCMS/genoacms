import { NodeTypes, type LiquidTag } from '@shopify/liquid-html-parser'
import { SYNTAX } from '../diagnostics.js'
import { COMMENT_TAGS } from '../rules.js'
import type { Blankness, Branch, Case, Choice, Condition, Expression, When } from '../tree.js'
import { requireBare } from './bare.js'
import { branchesOf, type ReadBranch } from './branches.js'
import { deeper, refuse, type At } from './context.js'
import { NOTHING, readComparable, readCondition, readExpression } from './expressions.js'
import { firstWritten, isBlank, segmentsOf, type Segment } from './segments.js'

export type ReadBody<Child> = (body: ReadBranch) => Child[]

export const refuseMarkup = (tag: { markup: unknown }, offset: number, at: At): void => {
  refuse(at, offset, SYNTAX.invalid(typeof tag.markup === 'string' ? tag.markup : ''))
}

const refuseBranch = (read: ReadBranch, at: At): void => {
  refuse(at, read.offset, SYNTAX.outOfPlace(read.branch.name ?? ''))
}

const readTest = (read: ReadBranch, markup: LiquidTag['markup'] | ReadBranch['branch']['markup'], at: At): Condition => {
  const node = typeof markup === 'string' || markup === null || Array.isArray(markup) ? undefined : markup
  switch (node?.type) {
    case NodeTypes.LogicalExpression:
    case NodeTypes.Comparison:
    case NodeTypes.VariableLookup:
    case NodeTypes.String:
    case NodeTypes.Number:
    case NodeTypes.LiquidLiteral:
    case NodeTypes.Range:
      return readCondition(node, at)
    default:
      refuseMarkup({ markup }, read.offset, at)
      return { kind: 'truthy', expression: NOTHING }
  }
}

// LIQUID.TEMPLATE-1
export const readChoice = <Child>(tag: LiquidTag, at: At, readBody: ReadBody<Child>): Choice<Child> => {
  const branches: Array<Branch<Child>> = []
  let hasElse = false

  for (const [index, read] of branchesOf(tag).entries()) {
    const { name } = read.branch
    if (hasElse || (index > 0 && name !== 'elsif' && name !== 'else')) refuseBranch(read, at)
    if (name === 'else') {
      requireBare(read.branch.blockStartPosition, 'else', at)
      hasElse = true
      branches.push({ children: readBody(read) })
      continue
    }
    const test = readTest(read, index === 0 ? tag.markup : read.branch.markup, at)
    const condition: Condition = index === 0 && tag.name === 'unless' ? { kind: 'not', condition: test } : test
    branches.push({ condition, children: readBody(read) })
  }

  return { kind: 'choice', branches }
}

const isRefusedBeforeWhen = (segment: Segment): boolean => {
  if (segment.kind === 'text') return !isBlank(segment.text)
  const { node } = segment
  if (node.type === NodeTypes.LiquidTag || node.type === NodeTypes.LiquidRawTag) return !COMMENT_TAGS.has(node.name)
  return node.type !== NodeTypes.HtmlComment
}

const offsetOfSegment = (segment: Segment): number =>
  segment.kind === 'node' ? segment.node.position.start : segment.offset + firstWritten(segment.text)

const refuseBeforeWhen = (read: ReadBranch, at: At): void => {
  const found = segmentsOf(at.reading.source, read.nodes, read.span).find(isRefusedBeforeWhen)
  if (found !== undefined) refuse(at, offsetOfSegment(found), SYNTAX.beforeWhen)
}

const readWhenValues = (read: ReadBranch, at: At): Array<Expression | Blankness> => {
  const { markup } = read.branch
  if (Array.isArray(markup)) return markup.map(value => readComparable(value, at))
  refuseMarkup(read.branch, read.offset, at)
  return []
}

const readSubject = (tag: LiquidTag, at: At): Expression => {
  const { markup } = tag
  if (typeof markup !== 'string' && markup !== null && !Array.isArray(markup)) {
    switch (markup.type) {
      case NodeTypes.VariableLookup:
      case NodeTypes.String:
      case NodeTypes.Number:
      case NodeTypes.LiquidLiteral:
      case NodeTypes.Range:
        return readExpression(markup, at)
    }
  }
  refuseMarkup(tag, tag.position.start, at)
  return NOTHING
}

// LIQUID.TEMPLATE-1
export const readCase = <Child>(tag: LiquidTag, at: At, readBody: ReadBody<Child>): Case<Child> => {
  const value = readSubject(tag, at)
  const [first, ...rest] = branchesOf(tag)
  const branches: Array<When<Child>> = []
  let otherwise: Child[] | undefined
  if (first !== undefined) refuseBeforeWhen(first, at)

  for (const read of rest) {
    const { name } = read.branch
    if (otherwise !== undefined || (name !== 'when' && name !== 'else')) refuseBranch(read, at)
    if (name === 'else') {
      requireBare(read.branch.blockStartPosition, 'else', at)
      otherwise = readBody(read)
      continue
    }
    const values = readWhenValues(read, at)
    branches.push({ values, children: readBody(read) })
  }

  return { kind: 'case', value, branches, otherwise: otherwise ?? [] }
}

export const nestedBody = <Child>(at: At, readBody: ReadBody<Child>): ReadBody<Child> =>
  read => deeper(at, () => readBody(read))
