import { bootRefusal } from '@genoacms/demo-support/refusal'
import { loading, main, refusalBox } from './dom'
import '@genoacms/demo-support/site.css'

main.replaceChildren(loading())
try {
  await import('./page')
} catch (error) {
  main.replaceChildren(refusalBox(bootRefusal(error)))
}
