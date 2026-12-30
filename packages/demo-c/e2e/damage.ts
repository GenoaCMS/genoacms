import type { JsonValue } from '../../sdk/src/verify/canonical'

type Random = () => number

function randomOf (seed: number): Random {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

const below = (random: Random, limit: number): number => Math.floor(random() * limit)

const pick = <T>(random: Random, from: readonly T[]): T => from[below(random, from.length)]

const EDGE_NUMBERS = [
  0, -0, 1, -1, 0.1, 100, 1e20, 1e21, 1e-6, 1e-7, -1.5e-9, 5e-324, 1.7976931348623157e308,
  9007199254740991, -9007199254740991, 4294967296, 123456789.125
]

const CHARACTERS = [
  'a', 'B', '1', ' ', '"', '\\', '/', '\b', '\f', '\n', '\r', '\t', '\u0000', '\u0001', '\u001f', '\u007f',
  'é', 'ß', '€', '\u2028', '\u2029', '\ud7ff', '\ue000', '\ufb33', '\ufeff', '\uffff', '😀', '𝄞', '\u{10000}', '\u{10ffff}'
]

const stringOf = (random: Random): string => Array.from({ length: below(random, 8) }, () => pick(random, CHARACTERS)).join('')

const doubleOf = (random: Random): number => {
  const view = new DataView(new ArrayBuffer(8))
  view.setUint32(0, below(random, 4294967296))
  view.setUint32(4, below(random, 4294967296))
  const value = view.getFloat64(0)
  return Number.isFinite(value) ? value : below(random, 1000)
}

const numberOf = (random: Random): number =>
  pick(random, [() => pick(random, EDGE_NUMBERS), () => doubleOf(random), () => below(random, 100000) - 50000])()

function valueOf (random: Random, depth = 0): JsonValue {
  const scalars = [() => null, () => random() < 0.5, () => numberOf(random), () => stringOf(random)]
  const containers = [
    () => Array.from({ length: below(random, 5) }, () => valueOf(random, depth + 1)),
    () => Object.fromEntries(Array.from({ length: below(random, 6) }, () => [stringOf(random), valueOf(random, depth + 1)]))
  ]
  return pick(random, depth < 4 ? [...scalars, ...containers, ...containers] : scalars)()
}

function damaged (random: Random, text: Buffer): Buffer {
  const at = below(random, text.length)
  const length = 1 + below(random, 16)
  const span = text.subarray(at, at + length)
  return pick(random, [
    () => Buffer.concat([text.subarray(0, at), Buffer.from(Array.from(span, () => below(random, 256))), text.subarray(at + span.length)]),
    () => Buffer.concat([text.subarray(0, at), text.subarray(at + length)]),
    () => Buffer.concat([text.subarray(0, at), span, span, text.subarray(at + span.length)])
  ])()
}

export { randomOf, valueOf, damaged }
export type { Random }
