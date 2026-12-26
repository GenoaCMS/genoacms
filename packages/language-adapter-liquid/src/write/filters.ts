import type { FilterName } from '../check/filters.js'
import { argumentsOf, type Filter, type Filtered } from '../tree.js'
import { fresh, type At } from './context.js'
import { writeExpression } from './expressions.js'

// LIQUID.FILTER-2, LIQUID.FILTER-3, LIQUID.FILTER-4, LIQUID.FILTER-5, LIQUID.FILTER-6
const HELPERS_OF: Record<FilterName, string> = {
  append: 'appended',
  prepend: 'prepended',
  capitalize: 'capitalized',
  downcase: 'downcased',
  upcase: 'upcased',
  strip: 'stripped',
  replace: 'replaced',
  remove: 'removed',
  slice: 'sliced',
  split: 'splitText',
  truncate: 'truncated',
  truncatewords: 'truncatedWords',
  url_encode: 'urlEncoded',
  plus: 'added',
  minus: 'subtracted',
  times: 'multiplied',
  divided_by: 'divided',
  modulo: 'moduloOf',
  round: 'rounded',
  floor: 'floored',
  ceil: 'ceiled',
  abs: 'absolute',
  at_least: 'atLeast',
  at_most: 'atMost',
  size: 'sizeOf',
  first: 'firstOf',
  last: 'lastOf',
  join: 'joined',
  reverse: 'reversedList',
  uniq: 'uniqueList',
  sort: 'sorted',
  map: 'mapped',
  where: 'filteredBy',
  default: 'defaulted',
  date: 'dated'
}

const writeFilter = (filter: Filter, value: string, at: At): string => {
  const given = argumentsOf(filter).map(argument => writeExpression(argument, at))
  return `${value} = ${HELPERS_OF[filter.name as FilterName]}(${['run', value, ...given].join(', ')})`
}

export const writeFiltered = ({ expression, filters }: Filtered, at: At): { lines: string[], result: string } => {
  const read = writeExpression(expression, at)
  if (filters.length === 0) return { lines: [], result: read }

  const value = fresh(at, 'v')
  const applied = filters.map(filter => writeFilter(filter, value, at))
  return { lines: [`let ${value} = ${read}`, ...applied], result: value }
}
