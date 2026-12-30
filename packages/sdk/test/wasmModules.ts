import { dynamicNode } from './compositions.js'

/** WebAssembly modules written as bytes (WASM.MODULE-1), and nodes that carry them. */
interface HandModule {
  input?: number
  run?: number | 'out-of-fuel' | 'claims-fuel' | 'stops'
  output?: number | 'stops'
  without?: 'run'
  importing?: boolean
  startTraps?: boolean
  unreadable?: boolean
}

const I32 = 0x7f
const END = 0x0b
const UNREACHABLE = 0x00

const unsigned = (value: number): number[] =>
  value < 0x80 ? [value] : [(value & 0x7f) | 0x80, ...unsigned(value >>> 7)]

const signed = (value: number): number[] => {
  const low = value & 0x7f
  const rest = value >> 7
  const done = (rest === 0 && (low & 0x40) === 0) || (rest === -1 && (low & 0x40) !== 0)
  return done ? [low] : [low | 0x80, ...signed(rest)]
}

const vector = (items: number[][]): number[] => [...unsigned(items.length), ...items.flat()]
const name = (text: string): number[] => [...unsigned(text.length), ...[...text].map(one => one.charCodeAt(0))]
const section = (id: number, content: number[]): number[] => [id, ...unsigned(content.length), ...content]
const body = (instructions: number[]): number[] => [...unsigned(instructions.length + 2), 0, ...instructions, END]
const constant = (value: number): number[] => [0x41, ...signed(value)]
const claimed = [...constant(1), 0x24, 0]
const RUNS = { 'out-of-fuel': [...claimed, UNREACHABLE], 'claims-fuel': [...claimed, ...constant(4)], stops: [UNREACHABLE] }
const instructionsOf = (answer: number | keyof typeof RUNS): number[] => typeof answer === 'number' ? constant(answer) : RUNS[answer]
const COUNTER = [I32, 1, ...constant(0), END]
const VECTOR = [0x7b, 0, 0xfd, 0x0c, ...new Array<number>(16).fill(0), END]

const handModule = ({ input = 0, run = 0, output = 0, without, importing = false, startTraps = false, unreadable = false }: HandModule = {}): Uint8Array => {
  const first = importing ? 1 : 0
  const types = [[0x60, 1, I32, 1, I32], [0x60, 0, 1, I32], [0x60, 0, 0]]
  const exported = [
    [...name('memory'), 2, 0],
    [...name('input'), 0, first],
    ...(without === 'run' ? [] : [[...name('run'), 0, first + 1]]),
    [...name('output'), 0, first + 2],
    [...name('exhausted'), 3, 0]
  ]
  return new Uint8Array([
    0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, vector(types)),
    ...(importing ? section(2, vector([[...name('env'), ...name('now'), 0, 1]])) : []),
    ...section(3, vector([[0], [1], [1], ...(startTraps ? [[2]] : [])])),
    ...section(5, vector([[1, 1, 1]])),
    ...section(6, vector([unreadable ? VECTOR : COUNTER])),
    ...section(7, vector(exported)),
    ...(startTraps ? section(8, [first + 3]) : []),
    ...section(10, vector([
      body(constant(input)),
      body(instructionsOf(run)),
      body(instructionsOf(output)),
      ...(startTraps ? [body([UNREACHABLE])] : [])
    ]))
  ])
}

const base64Of = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64')

const DEFAULT_CEILINGS = { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 2_000_000 }

interface WasmNode {
  name?: string
  values?: unknown[]
  slots?: number[]
  ceilings?: typeof DEFAULT_CEILINGS
  publicationId?: string
  uid?: string
}

let published = 0

const wasmNode = (
  executableCode: string,
  { name = 'Wasm', values = [], slots = [], ceilings = DEFAULT_CEILINGS, uid, publicationId }: WasmNode = {}
) => {
  published += 1
  return {
    ...dynamicNode(name, values, slots),
    uid: uid ?? `wasm-${published}`,
    publicationId: publicationId ?? `wasm-publication-${published}`,
    executable: {
      platform: 'wasm',
      executableCode,
      encoding: 'base64' as const,
      platformBound: false,
      compiledAt: 0,
      ceilings
    }
  }
}

export { handModule, base64Of, wasmNode, DEFAULT_CEILINGS }
