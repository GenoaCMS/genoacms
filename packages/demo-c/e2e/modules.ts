interface Module { length?: number, address?: number, without?: string, imports?: boolean, exhausted?: 'i32' | 'i64', starts?: 'trapping' }

const I32 = 0x7f
const I64 = 0x7e

const leb = (value: number): number[] => {
  const low = value & 0x7f
  const rest = value >> 7
  const done = (rest === 0 && (low & 0x40) === 0) || (rest === -1 && (low & 0x40) !== 0)
  return done ? [low] : [low | 0x80, ...leb(rest)]
}

const section = (id: number, entries: number[][]): number[] => {
  const content = [entries.length, ...entries.flat()]
  return [id, ...leb(content.length), ...content]
}

const named = (name: string): number[] => [name.length, ...Buffer.from(name)]

const exported = (name: string, kind: number, index: number): number[] => [...named(name), kind, index]

const bodyOf = (instructions: number[]): number[] => [instructions.length + 2, 0x00, ...instructions, 0x0b]

const constant = (value: number): number[] => bodyOf([0x41, ...leb(value)])

const TRAP = bodyOf([0x00])

const exportsOf = (without: string | undefined): number[][] => [
  { name: 'memory', kind: 2, index: 0 },
  { name: 'input', kind: 0, index: 0 },
  { name: 'run', kind: 0, index: 1 },
  { name: 'output', kind: 0, index: 2 },
  { name: 'exhausted', kind: 3, index: 0 }
].filter(({ name }) => name !== without).map(({ name, kind, index }) => exported(name, kind, index))

const globalOf = (type: 'i32' | 'i64'): number[] => type === 'i32' ? [I32, 0x01, 0x41, 0x00, 0x0b] : [I64, 0x01, 0x42, 0x00, 0x0b]

// WASM.MODULE-1
const moduleOf = ({ length = 0, address = 0, without, imports = false, exhausted = 'i32', starts }: Module): Uint8Array => new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  ...section(1, [[0x60, 1, I32, 1, I32], [0x60, 0, 1, I32], [0x60, 0, 0]]),
  ...(imports ? section(2, [[...named('env'), ...named('g'), 0x03, I32, 0x00]]) : []),
  ...section(3, [[0], [1], [1], [2]]),
  ...section(5, [[0x00, 0x01]]),
  ...section(6, [globalOf(exhausted)]),
  ...section(7, exportsOf(without)),
  ...(starts === undefined ? [] : [8, 1, 3]),
  ...section(10, [constant(0), constant(length), constant(address), TRAP])
])

export { moduleOf }
