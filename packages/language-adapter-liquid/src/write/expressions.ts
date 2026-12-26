import { LOOP_VARIABLE } from '../rules.js'
import type { Blankness, Condition, Expression, Lookup, Operator } from '../tree.js'
import type { At } from './context.js'
import { literal, variable } from './literals.js'

const writeName = (name: string, at: At): string => {
  if (name === LOOP_VARIABLE && at.forloop !== undefined) return at.forloop
  at.writing.read.add(name)
  return variable(name)
}

// LIQUID.VALUE-2
const writeLookup = ({ name, members }: Lookup, at: At): string =>
  members.reduce<string>(
    (value, member) => `member(run, ${value}, ${writeExpression(member, at)})`,
    writeName(name, at)
  )

export const writeExpression = (expression: Expression, at: At): string =>
  expression.kind === 'literal' ? literal(expression.value) : writeLookup(expression, at)

type Comparison = (left: string, right: string) => string

// LIQUID.VALUE-3
const COMPARISONS: Record<Operator, Comparison> = {
  '==': (left, right) => `equals(${left}, ${right})`,
  '!=': (left, right) => `!equals(${left}, ${right})`,
  '<': (left, right) => `compare(${left}, ${right}) < 0`,
  '>': (left, right) => `compare(${left}, ${right}) > 0`,
  '<=': (left, right) => `compare(${left}, ${right}) <= 0`,
  '>=': (left, right) => `compare(${left}, ${right}) >= 0`,
  contains: (left, right) => `contains(run, ${left}, ${right})`
}

export const writeBlankness = (blankness: Blankness, value: string): string =>
  `${blankness === 'empty' ? 'isEmpty' : 'isBlank'}(run, ${value})`

const writeComparison = (condition: Condition & { kind: 'compare' }, at: At): string => {
  const { operator, right } = condition
  const left = writeExpression(condition.left, at)
  if (typeof right !== 'string') return COMPARISONS[operator](left, writeExpression(right, at))
  const negation = operator === '!=' ? '!' : ''
  return `${negation}${writeBlankness(right, left)}`
}

export const writeCondition = (condition: Condition, at: At): string => {
  switch (condition.kind) {
    case 'and': return `(${writeCondition(condition.left, at)} && ${writeCondition(condition.right, at)})`
    case 'or': return `(${writeCondition(condition.left, at)} || ${writeCondition(condition.right, at)})`
    case 'not': return `!(${writeCondition(condition.condition, at)})`
    case 'truthy': return `truthy(${writeExpression(condition.expression, at)})`
    case 'compare': return writeComparison(condition, at)
  }
}
