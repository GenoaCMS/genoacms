import {
  computed, defineComponent, h, onMounted, shallowRef, watch,
  type Component, type PropType, type Ref, type VNode
} from 'vue'
import type { DraftComposition, Genoa, NodeFailure, Composition, ResolvedNode, Viewed } from '@genoacms/sdk'
import { providedGenoa, provideView, type VueView } from './context.js'
import { CompositionNode } from './Node.js'

// SDK.FRAMEWORK-2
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
    return () => h(CompositionNode, { node: props.root })
  }
})

const shownView = ({ key, viewed }: Shown): VNode | null =>
  viewed.ok ? h(ShownView, { key, view: viewed.view, root: viewed.root }) : null

// SDK.FRAMEWORK-2
const useDrafted = (genoa: Genoa, composition: () => Composition): Readonly<Ref<Composition>> => {
  const draft = shallowRef<DraftComposition>()
  onMounted(() => {
    watch(() => composition().name, (name, _before, onCleanup) => {
      const unfollow = genoa.ondraft(name, handed => { draft.value = handed })
      onCleanup(() => {
        unfollow()
        draft.value = undefined
      })
    }, { immediate: true })
  })
  return computed(() => draft.value?.name === composition().name ? draft.value : composition())
}

/** Shows a composition in the application's own tree (SDK.FRAMEWORK-2). */
const GenoaComposition = defineComponent({
  name: 'GenoaComposition',
  props: {
    composition: { type: Object as PropType<Composition>, required: true },
    passthrough: { type: Object as PropType<Record<string, unknown>>, default: undefined },
    onrefused: { type: Function as PropType<(reason: string) => void>, default: undefined },
    onfailure: { type: Function as PropType<(failure: NodeFailure) => void>, default: undefined }
  },
  setup (props) {
    const genoa = providedGenoa()

    const shownFor = (composition: Composition): Shown => ({
      key: ++viewsMade,
      viewed: genoa.view<Component>(composition, {
        passthrough: props.passthrough,
        onfailure: failure => props.onfailure?.(failure)
      })
    })

    const current = useDrafted(genoa, () => props.composition)
    const shown = shallowRef(shownFor(current.value))
    watch(current, composition => { shown.value = shownFor(composition) })

    const tellRefusal = (): void => {
      const { viewed } = shown.value
      if (!viewed.ok) (props.onrefused ?? console.error)(viewed.reason)
    }
    onMounted(tellRefusal)
    watch(shown, tellRefusal)

    return () => shownView(shown.value)
  }
})

export { GenoaComposition }
