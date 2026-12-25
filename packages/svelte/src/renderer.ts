import { mount, unmount } from 'svelte'
import {
  defineRenderer, type ComponentRenderer, type NodeFailure, type ResolvedPrebuiltNode, type Unmount
} from '@genoacms/sdk'
import Mounted from './Mounted.svelte'
import type { SvelteComponent, SvelteView } from './context.js'

const failureOf = (node: ResolvedPrebuiltNode, error: unknown): NodeFailure =>
  ({ component: node.component, reason: `component-threw: ${String(error)}` })

// SDK.FRAMEWORK-1
const mountInto = (
  component: SvelteComponent, node: ResolvedPrebuiltNode, host: Element, view: SvelteView
): Unmount | undefined => {
  const onerror = (error: unknown): void => { view.report(failureOf(node, error)) }
  try {
    const mounted = mount(Mounted, { target: host, props: { component, node, view, onerror } })
    return () => { void unmount(mounted) }
  } catch (error) {
    onerror(error)
  }
}

/** A site's Svelte components, by publication name, as a renderer of `hoistGenoa`. */
const svelte = (components: Record<string, SvelteComponent>): ComponentRenderer<SvelteComponent> =>
  defineRenderer({ components, mount: mountInto })

export { svelte }
