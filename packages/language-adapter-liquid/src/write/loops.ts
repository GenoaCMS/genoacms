import { LOOP_VARIABLE } from '../rules.js'
import type { Content, Loop } from '../tree.js'
import { fresh, writeAll, type At, type WriteChild } from './context.js'
import { writeExpression } from './expressions.js'
import { variable } from './literals.js'

const writeItems = ({ items }: Loop, at: At): string => {
  if ('kind' in items) return `listItems(${writeExpression(items, at)})`
  return `rangeItems(${writeExpression(items.from, at)}, ${writeExpression(items.to, at)})`
}

// LIQUID.VALUE-4
const writeSlice = (loop: Loop, at: At): string => {
  const offset = loop.skip === undefined ? '0' : writeExpression(loop.skip, at)
  const limit = loop.limit === undefined ? 'Infinity' : writeExpression(loop.limit, at)
  return `slice(${writeItems(loop, at)}, ${offset}, ${limit}, ${String(loop.reversed)})`
}

const writeTurns = (loop: Loop, items: string, at: At, writeChild: WriteChild<Content>): string[] => {
  const index = fresh(at, 'i')
  const forloop = fresh(at, LOOP_VARIABLE)
  return [
    `for (let ${index} = 0; ${index} < ${items}.length; ${index}++) {`,
    "spend(run, 'fuel', 1)",
    `const ${forloop} = forloopOf(${items}.length, ${index}, ${at.forloop ?? 'null'})`,
    `let ${variable(loop.variable)} = ${items}.item(${index})`,
    ...writeAll(loop.children, { ...at, forloop }, writeChild),
    '}'
  ]
}

export const writeLoop = (loop: Loop, at: At, writeChild: WriteChild<Content>): string[] => {
  const items = fresh(at, 'l')
  return [
    `const ${items} = ${writeSlice(loop, at)}`,
    ...writeTurns(loop, items, at, writeChild),
    `if (${items}.length === 0) {`,
    ...writeAll(loop.otherwise, at, writeChild),
    '}'
  ]
}
