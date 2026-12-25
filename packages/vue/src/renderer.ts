import { createApp, defineComponent, h, type Component } from 'vue'
import {
  defineRenderer, type ComponentRenderer, type NodeFailure, type ResolvedPrebuiltNode, type Unmount
} from '@genoacms/sdk'
import { provideView, type VueView } from './context.js'

const failureOf = (node: ResolvedPrebuiltNode, error: unknown): NodeFailure =>
  ({ component: node.component, reason: `component-threw: ${String(error)}` })

const rootOf = (component: Component, node: ResolvedPrebuiltNode, view: VueView): Component =>
  defineComponent({
    name: 'GenoaMounted',
    setup () {
      provideView(view)
      return () => h(component, node.values)
    }
  })

// SDK.FRAMEWORK-1
const mountInto = (
  component: Component, node: ResolvedPrebuiltNode, host: Element, view: VueView
): Unmount => {
  const app = createApp(rootOf(component, node, view))
  app.config.errorHandler = error => { view.report(failureOf(node, error)) }
  app.mount(host)
  return () => { app.unmount() }
}

/** A site's Vue components, by publication name, as a renderer of `hoistGenoa`. */
const vue = (components: Record<string, Component>): ComponentRenderer<Component> =>
  defineRenderer({ components, mount: mountInto })

export { vue }
