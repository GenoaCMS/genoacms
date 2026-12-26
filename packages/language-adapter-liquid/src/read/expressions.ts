import {
  NodeTypes,
  type ComplexLiquidExpression,
  type LiquidArgument,
  type LiquidConditionalExpression,
  type LiquidFilter,
  type LiquidNamedArgument,
  type LiquidVariable,
  type LiquidVariableLookup
} from '@shopify/liquid-html-parser'
import { SYNTAX } from '../diagnostics.js'
import { OPERATORS } from '../rules.js'
import type { Blankness, Condition, Expression, Filter, Filtered, Literal, Operator } from '../tree.js'
import { deeper, refuse, type At } from './context.js'

export const NOTHING: Literal = { kind: 'literal', value: null }

const refused = (at: At, offset: number, found: string): Literal => {
  refuse(at, offset, found)
  return NOTHING
}

const readLookup = (node: LiquidVariableLookup, at: At): Expression => {
  const offset = node.position.start
  if (node.name === null) return refused(at, offset, SYNTAX.unnamedLookup)
  const members = deeper(at, () => node.lookups.map(member => readExpression(member, at)), node.lookups.length)
  return { kind: 'lookup', offset, name: node.name, members }
}

const numberOf = (written: string): number => Number(written.replaceAll('_', ''))

// LIQUID.VALUE-3, LIQUID.VALUE-4
export const readExpression = (node: ComplexLiquidExpression, at: At): Expression => {
  const offset = node.position.start
  switch (node.type) {
    case NodeTypes.VariableLookup: return readLookup(node, at)
    case NodeTypes.String: return { kind: 'literal', value: node.value }
    case NodeTypes.Number: return { kind: 'literal', value: numberOf(node.value) }
    case NodeTypes.Range: return refused(at, offset, SYNTAX.rangeOutsideLoop)
    case NodeTypes.BooleanExpression: return refused(at, offset, SYNTAX.comparisonOutsideCondition)
    case NodeTypes.LiquidLiteral:
      if (typeof node.value === 'string') return refused(at, offset, SYNTAX.blankness)
      return { kind: 'literal', value: node.value }
  }
}

const blanknessOf = (node: ComplexLiquidExpression): Blankness | undefined => {
  if (node.type !== NodeTypes.LiquidLiteral) return undefined
  return node.keyword === 'empty' || node.keyword === 'blank' ? node.keyword : undefined
}

export const readComparable = (node: ComplexLiquidExpression, at: At): Expression | Blankness =>
  blanknessOf(node) ?? readExpression(node, at)

const isEquality = (operator: Operator): boolean => operator === '==' || operator === '!='

const readComparison = (
  operator: Operator, left: ComplexLiquidExpression, right: ComplexLiquidExpression, at: At
): Condition => {
  const swapped = isEquality(operator) && blanknessOf(left) !== undefined && blanknessOf(right) === undefined
  const [subject, object] = swapped ? [right, left] : [left, right]
  return {
    kind: 'compare',
    operator,
    left: readExpression(subject, at),
    right: isEquality(operator) ? readComparable(object, at) : readExpression(object, at)
  }
}

export const readCondition = (node: LiquidConditionalExpression, at: At): Condition => {
  if (node.type === NodeTypes.LogicalExpression) {
    return deeper(at, () => ({
      kind: node.relation, left: readCondition(node.left, at), right: readCondition(node.right, at)
    }))
  }
  if (node.type !== NodeTypes.Comparison) return { kind: 'truthy', expression: readExpression(node, at) }

  const operator = OPERATORS.get(node.comparator)
  if (operator !== undefined) return readComparison(operator, node.left, node.right, at)
  refuse(at, node.position.start, SYNTAX.comparator)
  return { kind: 'truthy', expression: NOTHING }
}

const nameOffsetOf = (filter: LiquidFilter, source: string): number => {
  let at = source.indexOf('|', filter.position.start) + 1
  while (source[at]?.trim() === '') at += 1
  return at
}

const isNamed = (argument: LiquidArgument): argument is LiquidNamedArgument =>
  argument.type === NodeTypes.NamedArgument

const readFilter = (filter: LiquidFilter, at: At): Filter => {
  return {
    offset: nameOffsetOf(filter, at.reading.source),
    name: filter.name,
    positional: filter.args.flatMap(argument => isNamed(argument) ? [] : [readExpression(argument, at)]),
    named: filter.args.filter(isNamed).map(({ name, value }) => ({ name, value: readExpression(value, at) }))
  }
}

export const readFiltered = (variable: LiquidVariable, at: At): Filtered => ({
  expression: readExpression(variable.expression, at),
  filters: variable.filters.map(filter => readFilter(filter, at))
})
