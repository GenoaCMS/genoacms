import { defineComponent, h, type PropType } from 'vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { provideNodeUid, providedView } from './context.js'
import { DynamicNode } from './DynamicNode.js'

const CompositionNode = defineComponent({
  name: 'GenoaNode',
  props: {
    node: { type: Object as PropType<ResolvedNode>, required: true }
  },
  setup (props) {
    const view = providedView()
    provideNodeUid(() => props.node.nodeUid)
    return () => props.node.type === 'dynamic'
      ? h(DynamicNode, { node: props.node })
      : h(view.componentFor(props.node), props.node.values)
  }
})

export { CompositionNode }
