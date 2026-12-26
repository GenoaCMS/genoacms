import { spend, spent, type Run } from './run.js'
import { codePoints, listOf, member, present, scalarText, textOf } from './values.js'
import { compare, equals, truthy } from './conditions.js'

// LIQUID.FILTER-4
export function reversedList (run: Run, value: unknown): unknown[] {
  const list = listOf(value)
  spend(run, 'fuel', list.length)
  spend(run, 'allocation', list.length)
  return list.slice().reverse()
}

export function sizeOf (_run: Run, value: unknown): number {
  if (Array.isArray(value)) return value.length
  return typeof value === 'string' ? codePoints(value) : 0
}

export function itemRead (run: Run, list: unknown[], at: number): unknown {
  if (list.length === 0) return null
  spend(run, 'fuel', 1)
  return present(list[at])
}

export function lastOf (run: Run, value: unknown): unknown {
  const list = listOf(value)
  return itemRead(run, list, list.length - 1)
}

export function itemText (run: Run, item: unknown): string {
  if (!Array.isArray(item)) return spent(run, scalarText(item))
  spend(run, 'depth', 1)
  const text = textOf(run, item)
  run.left.depth += 1
  return text
}

export function joined (run: Run, value: unknown, between: unknown = ' '): string {
  const list = listOf(value)
  const separator = textOf(run, between)
  let text = ''
  for (let at = 0; at < list.length; at++) {
    spend(run, 'fuel', 1)
    if (at > 0) text += spent(run, separator)
    text += itemText(run, list[at])
  }
  return text
}

export function keyOf (run: Run, key: unknown): string | number {
  return typeof key === 'number' ? key : textOf(run, key)
}

export function rankOf (value: unknown): number {
  if (typeof value === 'number' && !Number.isNaN(value)) return 0
  return typeof value === 'string' ? 1 : 2
}

export function order (left: unknown, right: unknown): number {
  return rankOf(left) - rankOf(right) || compare(left, right) || 0
}

export function sorted (run: Run, value: unknown, key?: unknown): unknown[] {
  const list = listOf(value)
  spend(run, 'fuel', list.length === 0 ? 0 : list.length * list.length.toString(2).length)
  spend(run, 'allocation', list.length)
  const name = key === undefined ? undefined : keyOf(run, key)
  return list
    .map(item => ({ item, by: name === undefined ? item : member(run, item, name) }))
    .sort((left, right) => order(left.by, right.by))
    .map(entry => entry.item)
}

export function firstOf (run: Run, value: unknown): unknown {
  return itemRead(run, listOf(value), 0)
}

export function repeats (seen: Set<unknown>, item: unknown): boolean {
  if (!equals(item, item)) return false
  if (seen.has(item)) return true
  seen.add(item)
  return false
}

export function keptOf (run: Run, list: unknown[], keeps: (item: unknown) => boolean): unknown[] {
  spend(run, 'fuel', list.length)
  const kept = []
  for (let at = 0; at < list.length; at++) {
    const item = present(list[at])
    if (!keeps(item)) continue
    spend(run, 'allocation', 1)
    kept.push(item)
  }
  return kept
}

export function uniqueList (run: Run, value: unknown): unknown[] {
  const seen = new Set()
  return keptOf(run, listOf(value), item => !repeats(seen, item))
}

export function mapped (run: Run, value: unknown, key: unknown): unknown[] {
  const list = listOf(value)
  const name = keyOf(run, key)
  spend(run, 'fuel', list.length)
  spend(run, 'allocation', list.length)
  const members = []
  for (let at = 0; at < list.length; at++) members.push(member(run, list[at], name))
  return members
}

export function filteredBy (run: Run, value: unknown, key: unknown, wanted?: unknown): unknown[] {
  const name = keyOf(run, key)
  const matches = wanted === undefined ? truthy : (found: unknown) => equals(found, wanted)
  return keptOf(run, listOf(value), item => matches(member(run, item, name)))
}
