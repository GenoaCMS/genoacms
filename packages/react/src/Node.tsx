import type { ReactNode } from 'react'
import type { ResolvedNode } from '@genoacms/sdk'
import { NodeUidContext, useProvidedView } from './context.js'
import { DynamicNode } from './DynamicNode.js'

const CompositionNode = ({ node }: { node: ResolvedNode }): ReactNode => {
  const view = useProvidedView()
  if (node.type === 'dynamic') return <DynamicNode node={node} />
  const Shown = view.componentFor(node)
  return <NodeUidContext.Provider value={node.nodeUid}><Shown {...node.values} /></NodeUidContext.Provider>
}

export { CompositionNode }
