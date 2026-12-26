import { PASSTHROUGH_PARAMETER } from '@genoacms/internal/languageAdapter'
import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import type { Attribute } from '@genoacms/internal/attributes'
import { unboundedNumber, unboundedPassthrough, type Located } from '../diagnostics.js'
import { orderedAttributes } from '../signature.js'
import type { Content, Expression } from '../tree.js'
import { flowOf, type Domain } from './flow.js'
import { walkTemplate } from './walk.js'

type Limit = 'minimum' | 'maximum'

type Source =
  | { kind: 'passthrough' }
  | { kind: 'number', name: string, filtered: boolean }

const filtered = (source: Source): Source =>
  source.kind === 'number' ? { ...source, filtered: true } : source

// LIQUID.ADAPTER-6
const SOURCES: Domain<Source> = {
  key: source => source.kind === 'number' ? JSON.stringify([source.name, source.filtered]) : source.kind,
  member: (source, members) => source.kind === 'passthrough' || members.length === 0 ? source : undefined,
  filter: filtered,
  argument: filtered,
  capture: filtered
}

type Limits = ReadonlyMap<string, ReadonlySet<Limit>>

const LIMITS: readonly Limit[] = ['minimum', 'maximum']

const limitsOf = (attribute: Attribute): ReadonlySet<Limit> =>
  new Set(LIMITS.filter(limit => Object.hasOwn(attribute.schema, limit)))

const seedsOf = (numbers: Attribute[]): Map<string, Source> => new Map<string, Source>([
  [PASSTHROUGH_PARAMETER, { kind: 'passthrough' }],
  ...numbers.map(({ name }): [string, Source] => [name, { kind: 'number', name, filtered: false }])
])

const missingFor = (sources: Source[], side: Limit, limits: Limits, offset: number): Located[] => {
  const missing = new Map<string, Located>()
  for (const source of sources) {
    if (source.kind !== 'number') continue
    for (const limit of source.filtered ? LIMITS : [side]) {
      if (limits.get(source.name)?.has(limit) === true) continue
      missing.set(JSON.stringify([source.name, limit]), unboundedNumber(offset, source.name, limit))
    }
  }
  return [...missing.values()]
}

const faultsOf = (sources: Source[], side: Limit, limits: Limits, offset: number): Located[] => [
  ...sources.some(source => source.kind === 'passthrough') ? [unboundedPassthrough(offset)] : [],
  ...missingFor(sources, side, limits, offset)
]

export const checkBounds = (template: Content[], shape: ComponentShape): Located[] => {
  const numbers = orderedAttributes(shape).filter(attribute => attribute.type === 'number')
  const limits = new Map(numbers.map(attribute => [attribute.name, limitsOf(attribute)]))
  const factsOf = flowOf(template, SOURCES, seedsOf(numbers))
  const faults: Located[] = []

  walkTemplate(template, {
    loop: ({ items }, scope) => {
      if ('kind' in items) return
      const bounds: Array<[Expression, Limit]> = [[items.from, 'minimum'], [items.to, 'maximum']]
      for (const [bound, side] of bounds) {
        if (bound.kind !== 'lookup') continue
        faults.push(...faultsOf(factsOf(bound, scope), side, limits, bound.offset))
      }
    }
  })
  return faults
}
