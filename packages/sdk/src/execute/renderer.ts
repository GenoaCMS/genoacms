import type { ResolvedNode, ResolvedPrebuiltNode, ResolvedDynamicNode } from './resolve.js'
import type { NodeFailure, Rendered } from './render.js'

const RENDERER = Symbol.for('genoacms.renderer')

/** Removes what one `mount` call added. */
type Unmount = () => void

/** What a runtime's component is given as its props (SDK.RENDER-4). */
interface RuntimeProps {
  node: ResolvedDynamicNode
  passthrough: Record<string, unknown>
  onfailure: (failure: NodeFailure) => void
}

/** How a framework takes part in rendering: its components, and the functions that mount them. */
interface ComponentRenderer<C = unknown> {
  /** By publication name. */
  components: Readonly<Record<string, C>>
  /**
   * Puts `component` into `host`, with the node's `values` as its props. The node's slots are the
   * renderer's to render, through `view`.
   */
  mount (component: C, node: ResolvedPrebuiltNode, host: Element, view: CompositionView<C>): Unmount | void
  /** By platform: the components that show a build the SDK does not run itself. */
  runtimes?: Readonly<Record<string, C>>
  /** Puts a runtime's `component` into `host`, with `props` as its props. */
  mountRuntime? (component: C, props: RuntimeProps, host: Element, view: CompositionView<C>): Unmount | void
}

/** What a renderer asks the SDK for while it renders a composition. */
interface CompositionView<C = unknown> {
  componentFor: (node: ResolvedPrebuiltNode) => C
  render: (node: ResolvedNode) => Promise<Rendered>
  report: (failure: NodeFailure) => void
}

/** A composition a framework can render in its own tree, or why it cannot. */
type Viewed<C = unknown> =
  | { ok: true, root: ResolvedNode, view: CompositionView<C> }
  | { ok: false, reason: string }

/** Marks a definition as a renderer, so that `components` is not read as a record of functions. */
const defineRenderer = <C>(definition: ComponentRenderer<C>): ComponentRenderer<C> => {
  // SDK.RENDER-3
  if (definition.runtimes !== undefined && definition.mountRuntime === undefined) {
    throw new TypeError('runtimes need mountRuntime')
  }
  return Object.freeze({ ...definition, [RENDERER]: true })
}

const isRenderer = (components: unknown): components is ComponentRenderer =>
  typeof components === 'object' && components !== null &&
  (components as { [RENDERER]?: unknown })[RENDERER] === true

const platformsWhere = (
  runtimes: Readonly<Record<string, unknown>>, registers: (runtime: unknown) => boolean
): string[] =>
  Object.keys(runtimes).filter(platform => registers(runtimes[platform]))

// SDK.RENDER-4, SDK.INIT-1
const registeredRuntimes = (components: unknown, runtimes: Readonly<Record<string, unknown>> = {}): string[] =>
  isRenderer(components)
    ? platformsWhere(components.runtimes ?? {}, runtime => runtime !== undefined)
    : platformsWhere(runtimes, runtime => typeof runtime === 'function')

export { defineRenderer, isRenderer, registeredRuntimes }
export type { ComponentRenderer, RuntimeProps, CompositionView, Viewed, Unmount }
