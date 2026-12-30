import { mount, unmount } from 'svelte'
import {
  defineRenderer, type ComponentRenderer, type NodeFailure, type ResolvedNode, type ResolvedPrebuiltNode,
  type RuntimeProps, type Unmount
} from '@genoacms/sdk'
import Mounted from './Mounted.svelte'
import type { SvelteComponent, SvelteView } from './context.js'

const failureOf = (node: ResolvedNode, error: unknown): NodeFailure =>
  ({ component: node.component, reason: `component-threw: ${String(error)}` })

// SDK.FRAMEWORK-1
const mountWith = (
  component: SvelteComponent, given: object, node: ResolvedNode, host: Element, view: SvelteView
): Unmount | undefined => {
  const onerror = (error: unknown): void => { view.report(failureOf(node, error)) }
  try {
    const mounted = mount(Mounted, { target: host, props: { component, given, view, onerror } })
    return () => { void unmount(mounted) }
  } catch (error) {
    onerror(error)
  }
}

const mountInto = (
  component: SvelteComponent, node: ResolvedPrebuiltNode, host: Element, view: SvelteView
): Unmount | undefined =>
  mountWith(component, node.values, node, host, view)

const mountRuntime = (
  component: SvelteComponent, props: RuntimeProps, host: Element, view: SvelteView
): Unmount | undefined =>
  mountWith(component, props, props.node, host, view)

/**
 * A site's Svelte components, by publication name, as a renderer of `hoistGenoa`. `runtimes` are the components
 * that show the builds of other platforms, by platform.
 */
const svelte = (
  components: Record<string, SvelteComponent>, { runtimes }: { runtimes?: Record<string, SvelteComponent> } = {}
): ComponentRenderer<SvelteComponent> =>
  defineRenderer({ components, runtimes, mount: mountInto, mountRuntime })

export { svelte }
