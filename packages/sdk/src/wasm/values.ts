import type { DocumentReference } from '../verify/compositionTree.js'

// SDK.RENDER-5, WASM.MODULE-2

type Item = string | DocumentReference | Uint8Array

type WritableValue = boolean | number | string | readonly Item[]

const UTF8 = new TextEncoder()

const uint32 = (value: number): Uint8Array => {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value, true)
  return bytes
}

const float64 = (value: number): Uint8Array => {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setFloat64(0, value, true)
  return bytes
}

const sized = (bytes: Uint8Array): Uint8Array[] => [uint32(bytes.length), bytes]

const text = (value: string): Uint8Array[] => sized(UTF8.encode(value))

const itemChunks = (item: Item): Uint8Array[] => {
  if (typeof item === 'string') return text(item)
  if ('collection' in item) return [...text(item.collection), ...text(item.id)]
  return sized(item)
}

const valueChunks = (value: WritableValue): Uint8Array[] => {
  if (typeof value === 'boolean') return [Uint8Array.of(value ? 1 : 0)]
  if (typeof value === 'number') return [float64(value)]
  if (typeof value === 'string') return text(value)
  return [uint32(value.length), ...value.flatMap(itemChunks)]
}

const concatenated = (chunks: readonly Uint8Array[]): Uint8Array => {
  const bytes = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.length, 0))
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.length
  }
  return bytes
}

// WASM.MODULE-2
const writtenValues = (values: readonly WritableValue[], passthrough: Uint8Array): Uint8Array =>
  concatenated([...values.flatMap(valueChunks), ...sized(passthrough)])

export { writtenValues }
export type { WritableValue }
