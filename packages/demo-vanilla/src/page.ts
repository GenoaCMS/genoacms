import type { DraftPage } from '@genoacms/sdk'
import { pageRefusal, type Refusal } from '@genoacms/demo-support/refusal'
import { failureNote, main, refusalBox } from './dom'
import { pageName } from './env'
import { genoa } from './genoa'

const page = await genoa.page(pageName)

const notRendered = (reason: string): Refusal => {
  const viewed = genoa.view(page)
  return viewed.ok
    ? { reason: 'The page could not be rendered.', detail: reason }
    : pageRefusal(page, viewed.reason)
}

// SDK.D-15
const show = async (draft?: DraftPage): Promise<void> => {
  const next = await genoa.render(draft ?? page)
  if (next.ok) main.replaceChildren(next.value, ...failureNote(next.failures))
  else if (!draft) main.replaceChildren(refusalBox(notRendered(next.reason)))
}

await show()
genoa.ondraft(page.name, draft => { void show(draft) })
