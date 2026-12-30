import { createApp, defineComponent, h, type Component } from 'vue'
import {
  defineRenderer, type ComponentRenderer, type NodeFailure, type ResolvedNode, type ResolvedPrebuiltNode,
  type RuntimeProps, type Unmount
} from '@genoacms/sdk'
import { provideView, type VueView } from './context.js'

const failureOf = (node: ResolvedNode, error: unknown): NodeFailure =>
  ({ component: node.component, reason: `component-threw: ${String(error)}` })

const rootOf = (component: Component, given: Record<string, unknown>, view: VueView): Component =>
  defineComponent({
    name: 'GenoaMounted',
    setup () {
      provideView(view)
      return () => h(component, given)
    }
  })

// SDK.FRAMEWORK-1
const mountWith = (
  component: Component, given: Record<string, unknown>, node: ResolvedNode, host: Element, view: VueView
): Unmount => {
  const app = createApp(rootOf(component, given, view))
  app.config.errorHandler = error => { view.report(failureOf(node, error)) }
  app.mount(host)
  return () => { app.unmount() }
}

const mountInto = (
  component: Component, node: ResolvedPrebuiltNode, host: Element, view: VueView
): Unmount =>
  mountWith(component, node.values, node, host, view)

const mountRuntime = (component: Component, props: RuntimeProps, host: Element, view: VueView): Unmount =>
  mountWith(component, { ...props }, props.node, host, view)

/**
 * A site's Vue components, by publication name, as a renderer of `hoistGenoa`. `runtimes` are the components
 * that show the builds of other platforms, by platform.
 */
const vue = (
  components: Record<string, Component>, { runtimes }: { runtimes?: Record<string, Component> } = {}
): ComponentRenderer<Component> =>
  defineRenderer({ components, runtimes, mount: mountInto, mountRuntime })

export { vue }
