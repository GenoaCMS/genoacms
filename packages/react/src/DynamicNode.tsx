import { useEffect, useRef, type ReactNode } from 'react'
import type { ResolvedDynamicNode, Unmount } from '@genoacms/sdk'
import { useProvidedView, type ReactView } from './context.js'

const placeInto = (element: Element, node: ResolvedDynamicNode, view: ReactView): Unmount => {
  let removed = false
  let unmount: Unmount | undefined
  void view.render(node).then(rendered => {
    if (!rendered.ok) return
    if (removed) return rendered.unmount()
    element.replaceChildren(rendered.value)
    unmount = rendered.unmount
  })
  return () => {
    removed = true
    unmount?.()
    element.replaceChildren()
  }
}

const DynamicNode = ({ node }: { node: ResolvedDynamicNode }): ReactNode => {
  const view = useProvidedView()
  const element = useRef<HTMLDivElement>(null)
  useEffect(() => placeInto(element.current as HTMLDivElement, node, view), [node, view])
  return <div ref={element} style={{ display: 'contents' }} {...(node.nodeUid === undefined ? {} : { 'data-genoa-node': node.nodeUid })} />
}

export { DynamicNode }
