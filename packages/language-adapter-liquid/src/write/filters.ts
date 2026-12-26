import type { FilterName } from '../check/filters.js'
import { argumentsOf, type Filter, type Filtered } from '../tree.js'
import { fresh, type At } from './context.js'
import { writeExpression } from './expressions.js'

// LIQUID.FILTER-2, LIQUID.FILTER-4
const HELPERS_OF: Partial<Record<FilterName, string>> = {
  upcase: 'upcased',
  append: 'appended',
  replace: 'replaced',
  truncate: 'truncated',
  reverse: 'reversedList',
  size: 'sizeOf',
  last: 'lastOf',
  join: 'joined',
  sort: 'sorted'
}

export class UnwrittenFilter extends Error {
  constructor (readonly filter: Filter) {
    super(`The filter "${filter.name}" is not supported yet.`)
  }
}

const helperOf = (filter: Filter): string => {
  const helper = HELPERS_OF[filter.name as FilterName]
  if (helper === undefined) throw new UnwrittenFilter(filter)
  return helper
}

const writeFilter = (filter: Filter, value: string, at: At): string => {
  const given = argumentsOf(filter).map(argument => writeExpression(argument, at))
  return `${value} = ${helperOf(filter)}(${['run', value, ...given].join(', ')})`
}

export const writeFiltered = ({ expression, filters }: Filtered, at: At): { lines: string[], result: string } => {
  const read = writeExpression(expression, at)
  if (filters.length === 0) return { lines: [], result: read }

  const value = fresh(at, 'v')
  const applied = filters.map(filter => writeFilter(filter, value, at))
  return { lines: [`let ${value} = ${read}`, ...applied], result: value }
}
