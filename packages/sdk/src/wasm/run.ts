import { RunFailure } from '../execute/failure.js'
import type { NodeFailure } from '../execute/render.js'
import type { ResolvedNode, ResolvedPrebuiltNode, ResolvedDynamicNode } from '../execute/resolve.js'
import { runModule, componentThrew } from './module.js'
import { writtenValues, type WritableValue } from './values.js'

// SDK.RENDER-5

const WASM = 'wasm'

/** A prebuilt component of a site, below a module: given its props, it answers bytes. */
type WasmComponent = (props: Record<string, unknown>) => Uint8Array

interface Run {
  components: Readonly<Record<string, WasmComponent>>
  passthrough: Uint8Array
  onfailure?: (failure: NodeFailure) => void
}

const isBytes = (value: unknown): value is Uint8Array =>
  Object.prototype.toString.call(value) === '[object Uint8Array]'

// SDK.RENDER-5
const childResult = async (node: ResolvedNode, run: Run): Promise<Uint8Array | undefined> => {
  try {
    return await runNode(node, run)
  } catch (error) {
    if (!(error instanceof RunFailure)) throw error
    run.onfailure?.({ component: node.component, reason: error.message })
    return undefined
  }
}

const childResults = async (slot: unknown, run: Run): Promise<Uint8Array[]> => {
  const results: Uint8Array[] = []
  for (const child of slot as readonly ResolvedNode[]) {
    const result = await childResult(child, run)
    if (result !== undefined) results.push(result)
  }
  return results
}

const suppliedComponent = (name: string, components: Run['components']): WasmComponent => {
  if (!Object.hasOwn(components, name)) throw new RunFailure(`component-not-supplied: '${name}'`)
  return components[name]
}

const propsWithResults = async (node: ResolvedPrebuiltNode, run: Run): Promise<Record<string, unknown>> => {
  const props: Record<string, unknown> = { ...node.values }
  for (const prop of node.slots) props[prop] = await childResults(node.values[prop], run)
  return props
}

const bytesFrom = (component: WasmComponent, props: Record<string, unknown>, name: string): Uint8Array => {
  let result: unknown
  try {
    result = component(props)
  } catch (error) {
    throw new RunFailure(componentThrew(error))
  }
  if (!isBytes(result)) throw new RunFailure(`component-returned-no-bytes: '${name}'`)
  return result
}

const runPrebuilt = async (node: ResolvedPrebuiltNode, run: Run): Promise<Uint8Array> => {
  const component = suppliedComponent(node.name, run.components)
  return bytesFrom(component, await propsWithResults(node, run), node.name)
}

const valuesWithResults = async (node: ResolvedDynamicNode, run: Run): Promise<WritableValue[]> => {
  const values = [...node.values] as WritableValue[]
  for (const index of node.slots) values[index] = await childResults(node.values[index], run)
  return values
}

const runDynamic = async (node: ResolvedDynamicNode, run: Run): Promise<Uint8Array> => {
  const { platform } = node.executable
  if (platform !== WASM) throw new RunFailure(`unsupported-platform: ${platform}`)
  const values = await valuesWithResults(node, run)
  return await runModule(node, writtenValues(values, run.passthrough))
}

// SDK.RENDER-5
const runNode = async (node: ResolvedNode, run: Run): Promise<Uint8Array> =>
  node.type === 'prebuilt' ? await runPrebuilt(node, run) : await runDynamic(node, run)

export { runNode }
export type { Run, WasmComponent }
