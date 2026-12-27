import type { AttributeType } from '@genoacms/internal/attributes'

interface DocumentReference { collection: string, id: string }

type ValueType = AttributeType | 'passthrough'
type Value = boolean | number | string | readonly string[] | readonly DocumentReference[] | readonly Uint8Array[] | Uint8Array

interface Written { type: ValueType, value: Value }

const joined = (parts: readonly Uint8Array[]): Uint8Array => {
  const whole = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let at = 0
  for (const part of parts) {
    whole.set(part, at)
    at += part.length
  }
  return whole
}

const u32 = (value: number): Uint8Array => {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value, true)
  return bytes
}

const f64 = (value: number): Uint8Array => {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setFloat64(0, value, true)
  return bytes
}

const sized = (bytes: Uint8Array): Uint8Array => joined([u32(bytes.length), bytes])

const text = (value: string): Uint8Array => sized(new TextEncoder().encode(value))

const list = <Item>(items: readonly Item[], write: (item: Item) => Uint8Array): Uint8Array =>
  joined([u32(items.length), ...items.map(write)])

const reference = ({ collection, id }: DocumentReference): Uint8Array => joined([text(collection), text(id)])

const encodeValue = (type: ValueType, value: Value): Uint8Array => {
  switch (type) {
    case 'boolean': return new Uint8Array([value === true ? 1 : 0])
    case 'number': return f64(value as number)
    case 'string':
    case 'text':
    case 'markdown':
      return text(value as string)
    case 'link':
    case 'storageResource':
      return list(value as readonly string[], text)
    case 'documentReference': return list(value as readonly DocumentReference[], reference)
    case 'components': return list(value as readonly Uint8Array[], sized)
    case 'passthrough': return sized(value as Uint8Array)
  }
}

const encodeValues = (values: readonly Written[], passthrough: Uint8Array = new Uint8Array(0)): Uint8Array =>
  joined([...values.map(({ type, value }) => encodeValue(type, value)), encodeValue('passthrough', passthrough)])

type Outcome = { stopped: false, result: Uint8Array } | { stopped: true, exhausted: number }

interface ModuleExports {
  memory: WebAssembly.Memory
  input: (size: number) => number
  run: () => number
  output: () => number
  exhausted: WebAssembly.Global
}

interface ModuleInstance {
  load: (values: Uint8Array) => void
  run: () => Outcome
  call: (values: Uint8Array) => Outcome
  pages: () => number
}

const PAGE_BYTES = 65_536

const viewOf = (memory: WebAssembly.Memory, address: number, length: number): Uint8Array => {
  const start = address >>> 0
  if (start + length > memory.buffer.byteLength) throw new Error(`refused: ${length} bytes at ${start} lie outside the memory`)
  return new Uint8Array(memory.buffer, start, length)
}

const load = (exports: ModuleExports, values: Uint8Array): void => {
  const address = exports.input(values.length)
  viewOf(exports.memory, address, values.length).set(values)
}

const resultOf = (exports: ModuleExports, length: number): Uint8Array =>
  length === 0 ? new Uint8Array(0) : viewOf(exports.memory, exports.output(), length).slice()

const stoppedBy = (exports: ModuleExports, error: unknown): Outcome => {
  if (!(error instanceof WebAssembly.RuntimeError)) throw error
  return { stopped: true, exhausted: exports.exhausted.value as number }
}

const run = (exports: ModuleExports): Outcome => {
  try {
    return { stopped: false, result: resultOf(exports, exports.run() >>> 0) }
  } catch (error) {
    return stoppedBy(exports, error)
  }
}

const call = (exports: ModuleExports, values: Uint8Array): Outcome => {
  try {
    load(exports, values)
  } catch (error) {
    return stoppedBy(exports, error)
  }
  return run(exports)
}

const instantiate = async (code: Uint8Array): Promise<ModuleInstance> => {
  const { instance } = await WebAssembly.instantiate(new Uint8Array(code), {})
  const exports = instance.exports as unknown as ModuleExports
  return {
    load: values => load(exports, values),
    run: () => run(exports),
    call: values => call(exports, values),
    pages: () => exports.memory.buffer.byteLength / PAGE_BYTES
  }
}

export { encodeValue, encodeValues, instantiate }
export type { DocumentReference, ModuleInstance, Outcome, Value, ValueType, Written }
