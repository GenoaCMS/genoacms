import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import { fault, type Located } from '../diagnostics.js'
import { CHILD_FILTERS } from '../rules.js'
import { orderedAttributes } from '../signature.js'
import { argumentsOf, type Content, type Expression, type Filtered, type Lookup } from '../tree.js'
import { flowOf, type Domain, type FactsOf } from './flow.js'
import { isFilterName } from './filters.js'
import { walkTemplate, type Scope } from './walk.js'

type Child = 'child'

const isSize = (member: Expression): boolean => member.kind === 'literal' && member.value === 'size'

// LIQUID.OUTPUT-3
const CHILDREN: Domain<Child> = {
  key: fact => fact,
  member: (fact, [member, ...deeper]) =>
    deeper.length === 0 && (member === undefined || !isSize(member)) ? fact : undefined,
  filter: (fact, filter) => CHILD_FILTERS.get(filter) === 'keeps' ? fact : undefined,
  argument: () => undefined,
  capture: () => undefined
}

interface Held { faults: Located[], lookup?: Lookup }

type Holds = (expression: Expression, scope: Scope) => Lookup | undefined

const holding = (factsOf: FactsOf<Child>): Holds => (expression, scope) =>
  expression.kind === 'lookup' && factsOf(expression, scope).length > 0 ? expression : undefined

const misplaced = ({ name }: Lookup, offset: number): Located => fault(offset, 'misplaced-child', name)

const filterThrough = ({ expression, filters }: Filtered, scope: Scope, holds: Holds): Held => {
  const faults: Located[] = []
  let lookup = holds(expression, scope)

  for (const filter of filters) {
    if (!isFilterName(filter.name)) return { faults }
    for (const argument of argumentsOf(filter)) {
      const given = holds(argument, scope)
      if (given !== undefined) faults.push(misplaced(given, given.offset))
    }
    const effect = CHILD_FILTERS.get(filter.name)
    if (lookup !== undefined && effect === undefined) faults.push(misplaced(lookup, lookup.offset))
    if (effect !== 'keeps') lookup = undefined
  }

  return { faults, lookup }
}

export const checkChildren = (template: Content[], shape: ComponentShape): Located[] => {
  const slots = orderedAttributes(shape).filter(attribute => attribute.type === 'components')
  const seeds = new Map<string, Child>(slots.map(attribute => [attribute.name, 'child']))
  const holds = holding(flowOf(template, CHILDREN, seeds))
  const faults: Located[] = []

  walkTemplate(template, {
    output: ({ value }, scope) => {
      const through = filterThrough(value, scope, holds)
      faults.push(...through.faults)
      const isText = scope.inValue || scope.capture !== undefined
      if (isText && through.lookup !== undefined) faults.push(misplaced(through.lookup, through.lookup.offset))
    },
    assign: ({ value }, scope) => { faults.push(...filterThrough(value, scope, holds).faults) }
  })
  return faults
}
