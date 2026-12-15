import { createApp, type App as VueApp } from 'vue'
import { bootRefusal } from '@genoacms/demo-support/refusal'
import Loading from './Loading.vue'
import RefusalBox from './RefusalBox.vue'
import '@genoacms/demo-support/site.css'

const booted = async (): Promise<VueApp> => {
  try {
    const { default: App } = await import('./App.vue')
    return createApp(App)
  } catch (error) {
    return createApp(RefusalBox, { ...bootRefusal(error) })
  }
}

const loading = createApp(Loading)
loading.mount('#app')
const app = await booted()
loading.unmount()
app.mount('#app')
