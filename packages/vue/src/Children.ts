import { defineComponent, h, type PropType } from 'vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { providedView } from './context.js'
import { CompositionNode } from './Node.js'

/** Renders a slot's child nodes (SDK.FRAMEWORK-2). */
const Children = defineComponent({
  name: 'GenoaChildren',
  props: {
    nodes: { type: Array as PropType<readonly ResolvedNode[]>, required: true }
  },
  setup (props) {
    providedView()
    return () => props.nodes.map((node, index) => h(CompositionNode, { node, key: index }))
  }
})

export { Children }
