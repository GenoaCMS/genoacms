import type { Blankness, Branch, Case, Choice, Expression, When } from '../tree.js'
import { fresh, writeAll, type At, type WriteChild } from './context.js'
import { writeBlankness, writeCondition, writeExpression } from './expressions.js'

const writeBranch = <Child>(
  { condition, children }: Branch<Child>, label: string, at: At, writeChild: WriteChild<Child>
): string[] => {
  const body = writeAll(children, at, writeChild)
  if (condition === undefined) return body
  return [`if (${writeCondition(condition, at)}) {`, ...body, `break ${label}`, '}']
}

// LIQUID.TEMPLATE-1
export const writeChoice = <Child>({ branches }: Choice<Child>, at: At, writeChild: WriteChild<Child>): string[] => {
  const label = fresh(at, 'c')
  return [`${label}: {`, ...branches.flatMap(branch => writeBranch(branch, label, at, writeChild)), '}']
}

const isBlankness = (value: Expression | Blankness): value is Blankness => typeof value === 'string'

const writeMatch = (subject: string, values: Array<Expression | Blankness>, at: At): string => {
  const compared = values.flatMap(value => isBlankness(value) ? [] : [writeExpression(value, at)])
  const tests = values.filter(isBlankness).map(blankness => writeBlankness(blankness, subject))
  return [`equalsAny(${subject}, [${compared.join(', ')}])`, ...tests].join(' || ')
}

const writeWhen = <Child>(
  { values, children }: When<Child>, subject: string, matched: string, at: At, writeChild: WriteChild<Child>
): string[] => {
  const condition = writeMatch(subject, values, at)
  const body = writeAll(children, at, writeChild)
  return [`if (${condition}) {`, `${matched} = true`, ...body, '}']
}

// LIQUID.TEMPLATE-1
export const writeCase = <Child>(node: Case<Child>, at: At, writeChild: WriteChild<Child>): string[] => {
  const subject = fresh(at, 'v')
  const matched = fresh(at, 'm')
  return [
    `const ${subject} = ${writeExpression(node.value, at)}`,
    `let ${matched} = false`,
    ...node.branches.flatMap(branch => writeWhen(branch, subject, matched, at, writeChild)),
    `if (!${matched}) {`,
    ...writeAll(node.otherwise, at, writeChild),
    '}'
  ]
}
