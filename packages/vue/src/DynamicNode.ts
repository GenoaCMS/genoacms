import { defineComponent, h, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import type { ResolvedDynamicNode, Unmount } from '@genoacms/sdk'
import { providedView, type VueView } from './context.js'

const placeInto = (element: Element, node: ResolvedDynamicNode, view: VueView): Unmount => {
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

const DynamicNode = defineComponent({
  name: 'GenoaDynamicNode',
  props: {
    node: { type: Object as PropType<ResolvedDynamicNode>, required: true }
  },
  setup (props) {
    const view = providedView()
    const element = ref<Element>()
    let remove: Unmount | undefined

    const place = (): void => {
      remove?.()
      remove = placeInto(element.value as Element, props.node, view)
    }
    onMounted(place)
    watch(() => props.node, place, { flush: 'post' })
    onBeforeUnmount(() => { remove?.() })

    return () => h('div', { ref: element, style: 'display: contents', ...(props.node.nodeUid === undefined ? {} : { 'data-genoa-node': props.node.nodeUid }) })
  }
})

export { DynamicNode }
