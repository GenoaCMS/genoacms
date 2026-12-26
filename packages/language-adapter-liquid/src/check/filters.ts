import { fault, type Located } from '../diagnostics.js'
import type { Content, Expression, Filter } from '../tree.js'
import { walkTemplate } from './walk.js'

export interface FilterRule { required: number, optional?: number, named?: readonly string[] }

const takes = (required: number, optional = 0, named: readonly string[] = []): FilterRule =>
  ({ required, optional, named })

export type FilterName =
  | 'append' | 'prepend' | 'capitalize' | 'downcase' | 'upcase' | 'strip' | 'replace' | 'remove'
  | 'slice' | 'split' | 'truncate' | 'truncatewords' | 'url_encode'
  | 'plus' | 'minus' | 'times' | 'divided_by' | 'modulo' | 'round' | 'floor' | 'ceil' | 'abs'
  | 'at_least' | 'at_most'
  | 'size' | 'first' | 'last' | 'join' | 'reverse' | 'uniq' | 'sort' | 'map' | 'where'
  | 'default' | 'date'

// LIQUID.FILTER-1
export const FILTERS: Record<FilterName, FilterRule> = {
  append: takes(1),
  prepend: takes(1),
  capitalize: takes(0),
  downcase: takes(0),
  upcase: takes(0),
  strip: takes(0),
  replace: takes(2),
  remove: takes(1),
  slice: takes(1, 1),
  split: takes(1),
  truncate: takes(1, 1),
  truncatewords: takes(1, 1),
  url_encode: takes(0),
  plus: takes(1),
  minus: takes(1),
  times: takes(1),
  divided_by: takes(1),
  modulo: takes(1),
  round: takes(0, 1),
  floor: takes(0),
  ceil: takes(0),
  abs: takes(0),
  at_least: takes(1),
  at_most: takes(1),
  size: takes(0),
  first: takes(0),
  last: takes(0),
  join: takes(0, 1),
  reverse: takes(0),
  uniq: takes(0),
  sort: takes(0, 1),
  map: takes(1),
  where: takes(1, 1),
  default: takes(1, 0, ['allow_false']),
  date: takes(1)
}

export const isFilterName = (name: string): name is FilterName => Object.hasOwn(FILTERS, name)

// LIQUID.FILTER-6
const DATE_DIRECTIVES: ReadonlyMap<string, 'number' | 'other'> = new Map([
  ...[...'YymdejHIMS'].map(letter => [letter, 'number'] as const),
  ...[...'pAaBb%'].map(letter => [letter, 'other'] as const)
])

const isDateFormat = (format: string): boolean => {
  for (let at = format.indexOf('%'); at !== -1; at = format.indexOf('%', at + 1)) {
    const unpadded = format[at + 1] === '-'
    at += unpadded ? 2 : 1
    const kind = DATE_DIRECTIVES.get(format[at] ?? '')
    if (kind === undefined || (unpadded && kind !== 'number')) return false
  }
  return true
}

const writtenOf = (format: Expression): string =>
  format.kind === 'lookup' ? format.name : String(format.value)

const isSupportedFormat = (format: Expression): boolean =>
  format.kind === 'literal' && typeof format.value === 'string' && isDateFormat(format.value)

const isEachOnce = (names: string[]): boolean => new Set(names).size === names.length

const takesNames = (allowed: readonly string[], names: string[]): boolean =>
  isEachOnce(names) && names.every(name => allowed.includes(name))

const takesArguments = ({ required, optional = 0, named = [] }: FilterRule, filter: Filter): boolean =>
  filter.positional.length >= required &&
  filter.positional.length <= required + optional &&
  takesNames(named, filter.named.map(argument => argument.name))

const faultsOf = (filter: Filter): Located[] => {
  const { name, offset } = filter
  if (!isFilterName(name)) return [fault(offset, 'unknown-filter', name)]
  if (!takesArguments(FILTERS[name], filter)) return [fault(offset, 'filter-arguments', name)]
  const [format] = filter.positional
  if (name !== 'date' || isSupportedFormat(format)) return []
  return [fault(offset, 'date-format', writtenOf(format))]
}

export const checkFilters = (template: Content[]): Located[] => {
  const faults: Located[] = []
  walkTemplate(template, {
    filtered: ({ filters }) => { for (const filter of filters) faults.push(...faultsOf(filter)) }
  })
  return faults
}
