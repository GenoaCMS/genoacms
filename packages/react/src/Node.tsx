import type { ReactNode } from 'react'
import type { ResolvedNode } from '@genoacms/sdk'
import { useProvidedView } from './context.js'
import { DynamicNode } from './DynamicNode.js'

const PageNode = ({ node }: { node: ResolvedNode }): ReactNode => {
  const view = useProvidedView()
  if (node.type === 'dynamic') return <DynamicNode node={node} />
  const Shown = view.componentFor(node)
  return <Shown {...node.values} />
}

export { PageNode }
