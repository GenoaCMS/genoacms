import { createApp, defineComponent, h, onMounted, shallowRef, type PropType } from 'vue'
import { settings } from '@genoacms/demo-support/instance'
import { loadPage, type Outcome } from '@genoacms/demo-support/page'
import type { Genoa, Page } from '@genoacms/sdk'
import { GenoaPage, provideGenoa, vue } from '@genoacms/vue'
import { components } from './components/index'
import { passthrough } from './galaxy'
import { ui } from '@genoacms/demo-support/ui'
import '@genoacms/demo-support/site.css'

/**
 * A Vue consumer.
 *
 * Fetching and verifying is `loadPage`, identical in all four demos. What is Vue's is
 * `@genoacms/vue`, which shows the page, and `src/components/`, this application's own.
 *
 * **In `onMounted`, not at build time.** The whole claim is that a consumer verifies for itself; a
 * page that arrived already rendered would have had that done for it by something it cannot check.
 */
const HOISTING = { components: vue(components), grants: { passthrough } }

const ShownPage = defineComponent({
  props: {
    genoa: { type: Object as PropType<Genoa>, required: true },
    page: { type: Object as PropType<Page>, required: true }
  },
  setup (props) {
    provideGenoa(props.genoa)
    return () => h(GenoaPage, { page: props.page })
  }
})

const App = defineComponent({
  setup () {
    const outcome = shallowRef<Outcome | undefined>(undefined)
    onMounted(() => {
      void loadPage(settings(import.meta.env as Record<string, string | undefined>), HOISTING)
        .then(result => { outcome.value = result })
    })

    return () => {
      const result = outcome.value
      if (result === undefined) {
        return h('div', { class: ui.status, role: 'status' }, [
          h('div', { class: ui.spinner, 'aria-hidden': 'true' }),
          h('p', 'Fetching and verifying…')
        ])
      }
      if (!result.ok) {
        return h('div', { class: ui.refusal }, [
          h('h2', result.reason),
          ...(result.detail === undefined ? [] : [h('pre', result.detail)])
        ])
      }
      return h(ShownPage, { genoa: result.genoa, page: result.page })
    }
  }
})

createApp(App).mount('#app')
