import { type Run } from './run.js'
import { present } from './values.js'

// LIQUID.FILTER-5
export function isMissing (value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0
  return value === false || value === '' || present(value) === null
}

export function defaulted (_run: Run, value: unknown, fallback: unknown, allowFalse?: unknown): unknown {
  if (value === false && allowFalse === true) return value
  return isMissing(value) ? fallback : value
}
