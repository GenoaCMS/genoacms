import { present } from './values.js'

interface Items { length: number, item: (at: number) => unknown }

interface Forloop {
  index: number
  index0: number
  rindex: number
  rindex0: number
  first: boolean
  last: boolean
  length: number
  parentloop: Forloop | null
}

// LIQUID.VALUE-4
export function listItems (value: unknown): Items {
  const list = Array.isArray(value) ? value : []
  return { length: list.length, item: at => present(list[at]) }
}

export function rangeItems (from: unknown, to: unknown): Items {
  const first = boundOf(from)
  return { length: Math.max(0, boundOf(to) - first + 1), item: at => first + at }
}

export function boundOf (value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0
}

export function countOf (value: unknown): number {
  return typeof value === 'number' && value > 0 ? Math.floor(value) : 0
}

export function slice (items: Items, offset: unknown, limit: unknown, reversed: boolean): Items {
  const skipped = Math.min(countOf(offset), items.length)
  const length = Math.min(countOf(limit), items.length - skipped)
  return { length, item: at => items.item(skipped + (reversed ? length - 1 - at : at)) }
}

export function forloopOf (length: number, at: number, parentloop: Forloop | null): Forloop {
  return {
    index: at + 1,
    index0: at,
    rindex: length - at,
    rindex0: length - at - 1,
    first: at === 0,
    last: at === length - 1,
    length,
    parentloop
  }
}
