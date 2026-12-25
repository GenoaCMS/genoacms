import type { ReactNode } from 'react'
import { useProvidedView, type ChildrenProps } from './context.js'
import { PageNode } from './Node.js'

/** Renders a slot's child nodes (SDK.FRAMEWORK-2). */
const Children = ({ nodes }: ChildrenProps): ReactNode => {
  useProvidedView()
  return nodes.map((node, index) => <PageNode key={index} node={node} />)
}

export { Children }
