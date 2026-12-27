import type { ReactNode } from 'react'
import { useProvidedView, type ChildrenProps } from './context.js'
import { CompositionNode } from './Node.js'

/** Renders a slot's child nodes (SDK.FRAMEWORK-2). */
const Children = ({ nodes }: ChildrenProps): ReactNode => {
  useProvidedView()
  return nodes.map((node, index) => <CompositionNode key={index} node={node} />)
}

export { Children }
