import type { GuardCeilings } from '@genoacms/internal/guards'
import { fromBase64 } from '../verify/envelope.js'
import { RunFailure } from '../execute/failure.js'
import type { ResolvedDynamicNode } from '../execute/resolve.js'

// SDK.RENDER-5, WASM.MODULE-1, WASM.MODULE-3

// WASM.MODULE-1
interface ModuleExports {
  memory: WebAssembly.Memory
  input: (size: number) => number
  run: () => number
  output: () => number
  exhausted: WebAssembly.Global
}

const REQUIRED_EXPORTS: ReadonlyArray<[keyof ModuleExports, WebAssembly.ImportExportKind]> = [
  ['memory', 'memory'],
  ['input', 'function'],
  ['run', 'function'],
  ['output', 'function'],
  ['exhausted', 'global']
]

// WASM.MODULE-3
const GUARDS = new Map<unknown, { guard: string, ceiling: keyof GuardCeilings }>([
  [1, { guard: 'fuel', ceiling: 'maxFuel' }],
  [2, { guard: 'depth', ceiling: 'maxDepth' }]
])

const compilations = new Map<string, Promise<WebAssembly.Module>>()

const componentThrew = (error: unknown): string => `component-threw: ${String(error)}`

const decoded = (code: string): Uint8Array<ArrayBuffer> => {
  const bytes = fromBase64(code)
  if (bytes === undefined) throw new TypeError('the build is not base64')
  return bytes as Uint8Array<ArrayBuffer>
}

const requireNoImport = (module: WebAssembly.Module): void => {
  const [imported] = WebAssembly.Module.imports(module)
  if (imported !== undefined) throw new TypeError(`the module imports ${imported.module}.${imported.name}`)
}

const requireExports = (module: WebAssembly.Module): void => {
  const exported = WebAssembly.Module.exports(module)
  const lacked = REQUIRED_EXPORTS.find(([name, kind]) => !exported.some(one => one.name === name && one.kind === kind))
  if (lacked !== undefined) throw new TypeError(`the module exports no ${lacked[1]} '${lacked[0]}'`)
}

const compiled = async (code: string): Promise<WebAssembly.Module> => {
  const module = await WebAssembly.compile(decoded(code))
  requireNoImport(module)
  requireExports(module)
  return module
}

const compiledOnce = async ({ uid, publicationId, executable }: ResolvedDynamicNode): Promise<WebAssembly.Module> => {
  const key = `${uid}/${publicationId}`
  const known = compilations.get(key)
  if (known !== undefined) return await known

  const compiling = compiled(executable.executableCode)
  compilations.set(key, compiling)
  compiling.catch(() => compilations.delete(key))
  return await compiling
}

const moduleFor = async (node: ResolvedDynamicNode): Promise<WebAssembly.Module> => {
  try {
    return await compiledOnce(node)
  } catch (error) {
    throw new RunFailure(`module-evaluation-failed: ${String(error)}`)
  }
}

const instanceOf = async (module: WebAssembly.Module): Promise<ModuleExports> => {
  try {
    const instance = await WebAssembly.instantiate(module)
    return instance.exports as unknown as ModuleExports
  } catch (error) {
    throw new RunFailure(componentThrew(error))
  }
}

const regionOf = (memory: WebAssembly.Memory, address: number, length: number): Uint8Array => {
  if (address + length > memory.buffer.byteLength) {
    throw new RangeError(`${length} bytes at ${address} are outside the memory`)
  }
  return new Uint8Array(memory.buffer, address, length)
}

const giveValues = ({ memory, input }: ModuleExports, values: Uint8Array): void => {
  const address = input(values.length) >>> 0
  regionOf(memory, address, values.length).set(values)
}

const resultOf = ({ memory, run, output }: ModuleExports): Uint8Array => {
  const length = run() >>> 0
  if (length === 0) return new Uint8Array(0)
  return regionOf(memory, output() >>> 0, length).slice()
}

const readable = ({ exhausted }: ModuleExports): unknown => {
  try {
    return exhausted.value
  } catch {
    return undefined
  }
}

const isTrap = (error: unknown): boolean => error instanceof WebAssembly.RuntimeError

// WASM.MODULE-3
const stopReason = (error: unknown, exports: ModuleExports, ceilings: GuardCeilings): string => {
  const reached = isTrap(error) ? GUARDS.get(readable(exports)) : undefined
  return reached === undefined
    ? componentThrew(error)
    : `guard-exhausted: ${reached.guard} (limit ${ceilings[reached.ceiling]})`
}

// SDK.RENDER-5
const runModule = async (node: ResolvedDynamicNode, values: Uint8Array): Promise<Uint8Array> => {
  const exports = await instanceOf(await moduleFor(node))
  try {
    giveValues(exports, values)
    return resultOf(exports)
  } catch (error) {
    throw new RunFailure(stopReason(error, exports, node.executable.ceilings))
  }
}

export { runModule, componentThrew }
