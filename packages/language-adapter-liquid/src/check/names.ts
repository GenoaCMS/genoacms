import { PASSTHROUGH_PARAMETER } from '@genoacms/internal/languageAdapter'
import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import { fault, type Located } from '../diagnostics.js'
import { LOOP_VARIABLE, RESERVED_VARIABLES } from '../rules.js'
import { orderedAttributes } from '../signature.js'
import type { Content, Lookup } from '../tree.js'
import { eachLookup, loopNaming, walkTemplate, type Scope } from './walk.js'

const isKnown = ({ name }: Lookup, assigned: ReadonlySet<string>, scope: Scope): boolean =>
  assigned.has(name) ||
  loopNaming(scope, name) !== undefined ||
  (name === LOOP_VARIABLE && scope.loops.length > 0)

// LIQUID.TEMPLATE-3
export const checkNames = (template: Content[], shape: ComponentShape): Located[] => {
  const faults: Located[] = []
  const known = new Set([PASSTHROUGH_PARAMETER, ...orderedAttributes(shape).map(attribute => attribute.name)])

  const requireFree = (name: string, offset: number): boolean => {
    if (!RESERVED_VARIABLES.has(name)) return true
    faults.push(fault(offset, 'reserved-variable', name))
    return false
  }
  const give = ({ name, offset }: { name: string, offset: number }, scope: Scope): void => {
    if (requireFree(name, offset) && loopNaming(scope, name) === undefined) known.add(name)
  }

  walkTemplate(template, {
    expression: (expression, scope) => eachLookup(expression, lookup => {
      if (!isKnown(lookup, known, scope)) faults.push(fault(lookup.offset, 'unknown-variable', lookup.name))
    }),
    assign: give,
    capture: give,
    loop: loop => { requireFree(loop.variable, loop.offset) }
  })
  return faults
}
