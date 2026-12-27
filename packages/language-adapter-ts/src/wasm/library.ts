import type { AttributeType } from '@genoacms/internal/attributes'
import type { ComponentShape, CompilationRequest } from '@genoacms/internal/languageAdapter'
import { orderedAttributes } from '../emit.js'

type Ceilings = CompilationRequest['ceilings']

// WASM.MODULE-2
const readerOf = (type: AttributeType): string => {
  switch (type) {
    case 'boolean': return '__readBoolean()'
    case 'number': return '__readNumber()'
    case 'string':
    case 'text':
    case 'markdown':
      return '__readString()'
    case 'link':
    case 'storageResource':
      return '__readStrings()'
    case 'documentReference': return '__readReferences()'
    case 'components': return '__readChildren()'
  }
}

const moduleSource = (shape: ComponentShape): string => {
  const values = [...orderedAttributes(shape).map(attribute => readerOf(attribute.type)), '__readBytes()']
  return `import component from './component'

export { __input as input, __output as output, __exhausted as exhausted, __enter, __exit }

export function run (): i32 {
  __begin()
  return __keep(component(${values.join(', ')}))
}
`
}

// WASM.MODULE-1, WASM.MODULE-3
const librarySource = ({ fuel, depth }: Ceilings): string => `export class DocumentReference {
  constructor (public collection: string, public id: string) {}
}

@lazy let __fuel: u64 = ${fuel}
@lazy let __depth: u64 = 0
@lazy export let __exhausted: i32 = 0

@lazy let __values: Uint8Array | null = null
@lazy let __cursor: u32 = 0
@lazy let __result: Uint8Array | null = null

export function __abort (message: string | null, fileName: string | null, line: u32, column: u32): void {
  unreachable()
}

function __stop (reason: i32): void {
  __exhausted = reason
  unreachable()
}

export function __spend (): void {
  if (__fuel == 0) __stop(1)
  __fuel--
}

export function __enter (): void {
  __spend()
  if (__depth >= <u64>${depth}) __stop(2)
  __depth++
}

export function __exit (): void {
  __depth--
}

export function __begin (): void {
  __fuel = ${fuel}
  __depth = 0
  __exhausted = 0
  __cursor = 0
  __result = null
}

export function __input (size: i32): i32 {
  __result = null
  __values = new Uint8Array(size)
  return <i32>__values!.dataStart
}

export function __keep (result: Uint8Array): i32 {
  __result = result
  return result.length
}

export function __output (): i32 {
  return <i32>__result!.dataStart
}

function __take (length: u32): usize {
  const values = __values!
  if (length > <u32>values.length - __cursor) unreachable()
  const at = values.dataStart + __cursor
  __cursor += length
  return at
}

function __readLength (): u32 {
  return load<u32>(__take(4))
}

export function __readBoolean (): bool {
  return load<u8>(__take(1)) != 0
}

export function __readNumber (): f64 {
  return load<f64>(__take(8))
}

export function __readString (): string {
  const length = __readLength()
  return String.UTF8.decodeUnsafe(__take(length), length)
}

export function __readBytes (): Uint8Array {
  const length = __readLength()
  const at = __take(length)
  const bytes = new Uint8Array(length)
  memory.copy(bytes.dataStart, at, length)
  return bytes
}

export function __readStrings (): string[] {
  const count = __readLength()
  const items = new Array<string>()
  for (let i: u32 = 0; i < count; i++) items.push(__readString())
  return items
}

export function __readReferences (): DocumentReference[] {
  const count = __readLength()
  const items = new Array<DocumentReference>()
  for (let i: u32 = 0; i < count; i++) {
    const collection = __readString()
    items.push(new DocumentReference(collection, __readString()))
  }
  return items
}

export function __readChildren (): Uint8Array[] {
  const count = __readLength()
  const items = new Array<Uint8Array>()
  for (let i: u32 = 0; i < count; i++) items.push(__readBytes())
  return items
}
`

export { librarySource, moduleSource }
export type { Ceilings }
