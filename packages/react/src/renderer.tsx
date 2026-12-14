import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import {
  defineRenderer, type ComponentRenderer, type NodeFailure, type ResolvedPrebuiltNode, type Unmount
} from '@genoacms/sdk'
import { ViewContext, type ReactComponent, type ReactView } from './context.js'

const failureOf = (node: ResolvedPrebuiltNode, error: unknown): NodeFailure =>
  ({ component: node.component, reason: `component-threw: ${String(error)}` })

/** React refuses to unmount a root while it renders, which is when a page removes a mounted one. */
const unmountAfterTheCurrentRender = (root: Root): Unmount => () => {
  queueMicrotask(() => { root.unmount() })
}

// FWK-1
const mountInto = (
  Shown: ReactComponent, node: ResolvedPrebuiltNode, host: Element, view: ReactView
): Unmount => {
  const root = createRoot(host, { onUncaughtError: error => { view.report(failureOf(node, error)) } })
  flushSync(() => {
    root.render(
      <ViewContext.Provider value={view}>
        <Shown {...node.values} />
      </ViewContext.Provider>
    )
  })
  return unmountAfterTheCurrentRender(root)
}

/** A site's React components, by publication name, as a renderer of `hoistGenoa`. */
const react = (components: Record<string, ReactComponent>): ComponentRenderer<ReactComponent> =>
  defineRenderer({ components, mount: mountInto })

export { react }
