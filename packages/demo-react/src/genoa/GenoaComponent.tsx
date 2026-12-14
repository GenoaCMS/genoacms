import { createElement, useEffect, useRef, type ReactNode, type ComponentType } from 'react'
import { renderResolved, isChildren, type RenderOptions, type ResolvedNode, type ResolvedValue } from '@genoacms/sdk'

/**
 * Rendering a GenoaCMS page as **React components**.
 *
 * This is the wrapper — the whole of what a React consumer writes, and the reason `resolvePage`
 * exists separately from `renderPage`. The SDK has already fetched every publication, verified every
 * signature, checked every pin and bound each node's values to what its component takes.
 * What is left is turning that into elements, which is the only part React has an opinion about.
 *
 * ## Named props
 *
 * A prebuilt node's values arrive keyed by prop name (RSL-1), so they become the component's props.
 *
 * ## Dynamic components are not React components, and cannot be
 *
 * A component authored in the CMS is compiled to a function that returns a **DOM node** and takes its
 * slot as `Node[]`. It cannot receive React children and cannot be an element. So a dynamic node
 * is handed to the SDK's DOM renderer as a whole subtree, and the node that comes back
 * is placed in a `<div>` by `DomSubtree`.
 *
 * That is not a gap in this wrapper. It is what compiling a component for the web means, and every
 * framework wrapper does the same thing with it.
 */

/** The React component for each published name. Its props arrive keyed by prop name (RND-1). */
type Bindings = Record<string, ComponentType<Record<string, unknown>>>

/**
 * A subtree the CMS compiled, rendered by the SDK and placed as it stands.
 *
 * `useRef` and an effect rather than `dangerouslySetInnerHTML`: the SDK produces a live node, and
 * serializing it to markup would throw away every event handler the component attached.
 */
const DomSubtree = ({ node, options }: { node: ResolvedNode, options?: RenderOptions }): ReactNode => {
  const host = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let cancelled = false
    void renderResolved(node, options).then(rendered => {
      if (cancelled || host.current === null) return
      host.current.replaceChildren(rendered.ok ? rendered.value : document.createComment(rendered.reason))
    })
    return () => { cancelled = true }
  }, [node, options])

  return createElement('div', { ref: host })
}

/**
 * One resolved node as a React element.
 *
 * Recurses into slots first, so a parent is given its children already built — the same shape the
 * SDK's own renderer uses, expressed in React's terms.
 */
const GenoaComponent = ({ node, bindings, options }: { node: ResolvedNode, bindings: Bindings, options?: RenderOptions }): ReactNode => {
  if (node.type === 'dynamic') return createElement(DomSubtree, { node, options })

  const component = bindings[node.name]
  if (component === undefined) {
    // Refused rather than skipped. A page naming a component this application does not have is a
    // page it cannot render; dropping the section would serve a page quietly missing part of itself.
    throw new Error(`component-not-supplied: this application has no component for '${node.name}'`)
  }

  const asProp = ([name, value]: [string, ResolvedValue]): [string, unknown] => {
    if (!isChildren(value)) return [name, value]
    return [
      name,
      value.map((child, position) =>
        createElement(GenoaComponent, { node: child, bindings, options, key: `${child.name}-${position}` }))
    ]
  }

  const props = Object.fromEntries(Object.entries(node.values).map(asProp))
  return createElement(component, props)
}

export { GenoaComponent, DomSubtree }
export type { Bindings }
