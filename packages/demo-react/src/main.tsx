import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { bootRefusal } from '@genoacms/demo-support/refusal'
import { Loading, RefusalBox } from './Status'
import '@genoacms/demo-support/site.css'

const root = createRoot(document.querySelector('#app') as HTMLElement)

root.render(<Loading />)
try {
  const { App } = await import('./App')
  root.render(<StrictMode><App /></StrictMode>)
} catch (error) {
  root.render(<RefusalBox {...bootRefusal(error)} />)
}
