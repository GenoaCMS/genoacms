import { PASSTHROUGH_PARAMETER, type ComponentShape } from '@genoacms/internal/languageAdapter'
import type { Attribute } from '@genoacms/internal/attributes'
import type { GuardBudgets } from '@genoacms/internal/guards'
import { orderedAttributes } from '../signature.js'
import type { Content } from '../tree.js'
import { writeContent } from './content.js'
import { writeAll, type Writing } from './context.js'
import { literal, variable } from './literals.js'
import { givenNames, type GivenNames } from './usage.js'

const isMarkdown = (attribute: Attribute): boolean => attribute.type === 'markdown'

// LIQUID.VALUE-1, LIQUID.VALUE-2
const nilUnlessGiven = (parameter: string): string => `${parameter} = null`

const htmlParameter = (index: number): string => `h${index}`

const parameterOf = (attribute: Attribute | undefined, index: number): string => {
  if (attribute === undefined) return `_${index}`
  return isMarkdown(attribute) ? htmlParameter(index) : nilUnlessGiven(variable(attribute.name))
}

const parametersOf = ({ attributes, attributeOrder }: ComponentShape): string[] => [
  ...attributeOrder.map((reference, index) => parameterOf(attributes[reference], index)),
  '_fetch',
  '_none',
  'dom',
  nilUnlessGiven(variable(PASSTHROUGH_PARAMETER))
]

// LIQUID.OUTPUT-2
const formattableOf = (
  { attributes, attributeOrder }: ComponentShape, { assigned, looped }: GivenNames
): Map<string, string> =>
  new Map(attributeOrder.flatMap((reference, index): Array<[string, string]> => {
    const attribute = attributes[reference]
    if (attribute === undefined || !isMarkdown(attribute)) return []
    if (assigned.has(attribute.name) || looped.has(attribute.name)) return []
    return [[attribute.name, htmlParameter(index)]]
  }))

const slotsOf = (shape: ComponentShape): string[] =>
  orderedAttributes(shape)
    .filter(attribute => attribute.type === 'components')
    .map(attribute => `slot(run, ${variable(attribute.name)})`)

// LIQUID.VALUE-1
const plainTextsOf = (
  { attributes, attributeOrder }: ComponentShape, { read }: Writing, { assigned }: GivenNames
): string[] =>
  attributeOrder.flatMap((reference, index) => {
    const attribute = attributes[reference]
    if (attribute === undefined || !isMarkdown(attribute)) return []
    if (!read.has(attribute.name) && !assigned.has(attribute.name)) return []
    return [`let ${variable(attribute.name)} = plain(run, ${htmlParameter(index)})`]
  })

// LIQUID.TEMPLATE-3
const assignedOnly = (shape: ComponentShape, { assigned }: GivenNames): string[] => {
  const parameters = new Set(orderedAttributes(shape).map(attribute => attribute.name))
  return [...assigned].filter(name => !parameters.has(name)).map(name => `let ${variable(name)} = null`)
}

const ceilingsOf = ({ fuel, depth, allocation }: GuardBudgets): string =>
  `{ fuel: ${literal(fuel)}, depth: ${literal(depth)}, allocation: ${literal(allocation)} }`

export const writeComponent = (template: Content[], shape: ComponentShape, ceilings: GuardBudgets): string => {
  const names = givenNames(template)
  const writing: Writing = { formattable: formattableOf(shape, names), read: new Set(), count: 0 }
  const body = writeAll(template, { writing, sink: { kind: 'nodes', parent: 'run.root' } }, writeContent)

  return [
    `export default function (${parametersOf(shape).join(', ')}) {`,
    `const run = begin(dom, ${ceilingsOf(ceilings)})`,
    ...slotsOf(shape),
    ...plainTextsOf(shape, writing, names),
    ...assignedOnly(shape, names),
    ...body,
    'return finish(run)',
    '}'
  ].join('\n')
}
