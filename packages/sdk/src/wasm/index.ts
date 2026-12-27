/**
 * Running a component built for the platform `wasm`.
 *
 * A site imports this only when it has such components: `@genoacms/sdk` does not load it.
 */

import { runNode, type Run, type WasmComponent } from './run.js'
import type { ResolvedNode } from '../execute/resolve.js'

// SDK.RENDER-5

/** What `runWasm` may be given. */
interface RunWasmOptions {
  /** The site's prebuilt components that stand below a module, by publication name. */
  components?: Run['components']
  /** Bytes every module of the run is given, empty when absent. */
  passthrough?: Uint8Array
  /** Told of each node below that was left out. */
  onfailure?: Run['onfailure']
}

/**
 * Runs the `wasm` build of `node` and everything below it, the children first, and answers its bytes.
 *
 * Rejects with an `Error` whose message is the reason when `node` itself fails. A node below that fails is left
 * out of its slot and given to `onfailure`.
 */
const runWasm = async (
  node: ResolvedNode, { components = {}, passthrough = new Uint8Array(0), onfailure }: RunWasmOptions = {}
): Promise<Uint8Array> =>
  await runNode(node, { components, passthrough, onfailure })

export { runWasm }
export type { RunWasmOptions, WasmComponent }
