import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import {
  defineRenderer, type ComponentRenderer, type NodeFailure, type ResolvedNode, type ResolvedPrebuiltNode,
  type RuntimeProps, type Unmount
} from '@genoacms/sdk'
import { ViewContext, type ReactComponent, type ReactView } from './context.js'

const failureOf = (node: ResolvedNode, error: unknown): NodeFailure =>
  ({ component: node.component, reason: `component-threw: ${String(error)}` })

// SDK.FRAMEWORK-1, SDK.D-23
const unmountAfterTheCurrentRender = (root: Root): Unmount => () => {
  queueMicrotask(() => { root.unmount() })
}

// SDK.FRAMEWORK-1
const mountWith = (
  Shown: ReactComponent, given: object, node: ResolvedNode, host: Element, view: ReactView
): Unmount => {
  const root = createRoot(host, { onUncaughtError: error => { view.report(failureOf(node, error)) } })
  flushSync(() => {
    root.render(
      <ViewContext.Provider value={view}>
        <Shown {...given} />
      </ViewContext.Provider>
    )
  })
  return unmountAfterTheCurrentRender(root)
}

const mountInto = (
  Shown: ReactComponent, node: ResolvedPrebuiltNode, host: Element, view: ReactView
): Unmount =>
  mountWith(Shown, node.values, node, host, view)

const mountRuntime = (Shown: ReactComponent, props: RuntimeProps, host: Element, view: ReactView): Unmount =>
  mountWith(Shown, props, props.node, host, view)

/**
 * A site's React components, by publication name, as a renderer of `hoistGenoa`. `runtimes` are the components
 * that show the builds of other platforms, by platform.
 */
const react = (
  components: Record<string, ReactComponent>, { runtimes }: { runtimes?: Record<string, ReactComponent> } = {}
): ComponentRenderer<ReactComponent> =>
  defineRenderer({ components, runtimes, mount: mountInto, mountRuntime })

export { react }
