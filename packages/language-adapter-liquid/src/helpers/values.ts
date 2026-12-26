import { spend, spent, type Run } from './run.js'

export function present (value: unknown): unknown {
  return value === undefined || typeof value === 'function' ? null : value
}

export function isObject (value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function scalarText (value: unknown): string {
  if (typeof value === 'string') return value
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
}

export function * leaves (run: Run, list: unknown[]): Generator<unknown, void, undefined> {
  const entered = [{ list, at: 0 }]
  while (entered.length > 0) {
    const top = entered[entered.length - 1]
    if (top.at === top.list.length) {
      entered.pop()
      if (entered.length > 0) run.left.depth += 1
      continue
    }
    spend(run, 'fuel', 1)
    const item = top.list[top.at++]
    if (Array.isArray(item)) {
      spend(run, 'depth', 1)
      entered.push({ list: item, at: 0 })
    } else yield item
  }
}

export function shown (run: Run, value: unknown): string {
  if (!Array.isArray(value)) return spent(run, scalarText(value))
  let text = ''
  for (const leaf of leaves(run, value)) text += spent(run, scalarText(leaf))
  return text
}

export function textOf (run: Run, value: unknown): string {
  return Array.isArray(value) ? shown(run, value) : scalarText(value)
}

export function listOf (value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  return present(value) === null ? [] : [value]
}

export function numberOf (value: unknown): number {
  if (typeof value === 'number') return Number.isNaN(value) ? 0 : value
  if (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value.trim())) return 0
  return Number(value.trim())
}

export function codePoints (text: string): number {
  let count = 0
  for (let at = 0; at < text.length; at += unitsAt(text, at)) count += 1
  return count
}

export function unitsAt (text: string, at: number): number {
  return (text.codePointAt(at) ?? 0) > 0xffff ? 2 : 1
}

export function unitsOf (text: string, count: number): number {
  let at = 0
  for (let taken = 0; taken < count && at < text.length; taken++) at += unitsAt(text, at)
  return at
}

export function itemOf (list: unknown[], key: unknown): unknown {
  if (key === 'size') return list.length
  if (key === 'first') return list[0]
  if (key === 'last') return list[list.length - 1]
  if (typeof key !== 'number' || !Number.isInteger(key)) return null
  const at = key < 0 ? list.length + key : key
  return at >= 0 && at < list.length ? list[at] : null
}

// LIQUID.VALUE-2
export function member (run: Run, value: unknown, key: unknown): unknown {
  if (Array.isArray(value)) return present(itemOf(value, key))
  if (typeof value === 'string') return key === 'size' ? codePoints(value) : null
  if (!isObject(value) || run.children.has(value) || typeof key !== 'string') return null
  return Object.prototype.hasOwnProperty.call(value, key) ? present(value[key]) : null
}
