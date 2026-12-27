import type { ResolvedNode, ResolvedPrebuiltNode } from './resolve.js'
import type { NodeFailure, Rendered } from './render.js'

const RENDERER = Symbol.for('genoacms.renderer')

/** Removes what one `mount` call added. */
type Unmount = () => void

/** How a framework takes part in rendering: its components, and one function that mounts them. */
interface ComponentRenderer<C = unknown> {
  /** By publication name. */
  components: Readonly<Record<string, C>>
  /**
   * Puts `component` into `host`, with the node's `values` as its props. The node's slots are the
   * renderer's to render, through `view`.
   */
  mount (component: C, node: ResolvedPrebuiltNode, host: Element, view: CompositionView<C>): Unmount | void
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
const defineRenderer = <C>(definition: ComponentRenderer<C>): ComponentRenderer<C> =>
  Object.freeze({ ...definition, [RENDERER]: true })

const isRenderer = (components: unknown): components is ComponentRenderer =>
  typeof components === 'object' && components !== null &&
  (components as { [RENDERER]?: unknown })[RENDERER] === true

export { defineRenderer, isRenderer }
export type { ComponentRenderer, CompositionView, Viewed, Unmount }
