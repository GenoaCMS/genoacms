import { spend, type Run } from './run.js'
import { isObject, present } from './values.js'

// LIQUID.VALUE-3
export function truthy (value: unknown): boolean {
  return value !== false && present(value) !== null
}

export function equals (left: unknown, right: unknown): boolean {
  if (present(left) === null) return present(right) === null
  const kind = typeof left
  return (kind === 'string' || kind === 'number' || kind === 'boolean') && left === right
}

export function equalsAny (value: unknown, others: unknown[]): boolean {
  return others.some(other => equals(value, other))
}

export function areComparable (left: unknown, right: unknown): boolean {
  return typeof left === typeof right && (typeof left === 'number' || typeof left === 'string')
}

export function compare (left: unknown, right: unknown): number {
  if (!areComparable(left, right)) return NaN
  if ((left as number) < (right as number)) return -1
  if ((left as number) > (right as number)) return 1
  return left === right ? 0 : NaN
}

export function contains (run: Run, whole: unknown, part: unknown): boolean {
  if (typeof whole === 'string') return typeof part === 'string' && whole.includes(part)
  if (!Array.isArray(whole)) return false
  for (let at = 0; at < whole.length; at++) {
    spend(run, 'fuel', 1)
    if (equals(whole[at], part)) return true
  }
  return false
}

export function isEmpty (run: Run, value: unknown): boolean {
  if (typeof value === 'string' || Array.isArray(value)) return value.length === 0
  if (!isObject(value) || run.children.has(value)) return false
  return Object.prototype.toString.call(value) !== '[object Date]' && Object.getOwnPropertyNames(value).length === 0
}

export function isBlank (run: Run, value: unknown): boolean {
  if (value === false || present(value) === null) return true
  return typeof value === 'string' ? value.trim() === '' : isEmpty(run, value)
}
