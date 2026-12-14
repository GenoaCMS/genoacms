import { defineComponent, h, onMounted, shallowRef, watch, type Component, type PropType, type VNode } from 'vue'
import type { NodeFailure, Page, ResolvedNode, Viewed } from '@genoacms/sdk'
import { providedGenoa, provideView, type VueView } from './context.js'
import { PageNode } from './Node.js'

/** The view of one page, with a key that replaces what the page before it rendered. */
interface Shown {
  key: number
  viewed: Viewed<Component>
}

let viewsMade = 0

const ShownView = defineComponent({
  name: 'GenoaShownView',
  props: {
    view: { type: Object as PropType<VueView>, required: true },
    root: { type: Object as PropType<ResolvedNode>, required: true }
  },
  setup (props) {
    provideView(props.view)
    return () => h(PageNode, { node: props.root })
  }
})

const shownView = ({ key, viewed }: Shown): VNode | null =>
  viewed.ok ? h(ShownView, { key, view: viewed.view, root: viewed.root }) : null

/** Shows a page in the application's own tree (FWK-2). */
const GenoaPage = defineComponent({
  name: 'GenoaPage',
  props: {
    page: { type: Object as PropType<Page>, required: true },
    passthrough: { type: Object as PropType<Record<string, unknown>>, default: undefined },
    onrefused: { type: Function as PropType<(reason: string) => void>, default: undefined },
    onfailure: { type: Function as PropType<(failure: NodeFailure) => void>, default: undefined }
  },
  setup (props) {
    const genoa = providedGenoa()

    const shownFor = (page: Page): Shown => ({
      key: ++viewsMade,
      viewed: genoa.view<Component>(page, {
        passthrough: props.passthrough,
        onfailure: failure => props.onfailure?.(failure)
      })
    })

    const shown = shallowRef(shownFor(props.page))
    watch(() => props.page, page => { shown.value = shownFor(page) })

    const tellRefusal = (): void => {
      const { viewed } = shown.value
      if (!viewed.ok) (props.onrefused ?? console.error)(viewed.reason)
    }
    onMounted(tellRefusal)
    watch(shown, tellRefusal)

    return () => shownView(shown.value)
  }
})

export { GenoaPage }
