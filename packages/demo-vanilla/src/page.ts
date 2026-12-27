import type { DraftComposition } from '@genoacms/sdk'
import { compositionRefusal, type Refusal } from '@genoacms/demo-support/refusal'
import { failureNote, main, refusalBox } from './dom'
import { compositionName } from './env'
import { genoa } from './genoa'

const composition = await genoa.composition(compositionName)

const notRendered = (reason: string): Refusal => {
  const viewed = genoa.view(composition)
  return viewed.ok
    ? { reason: 'The page could not be rendered.', detail: reason }
    : compositionRefusal(composition, viewed.reason)
}

// SDK.D-15
const show = async (draft?: DraftComposition): Promise<void> => {
  const next = await genoa.render(draft ?? composition)
  if (next.ok) main.replaceChildren(next.value, ...failureNote(next.failures))
  else if (!draft) main.replaceChildren(refusalBox(notRendered(next.reason)))
}

await show()
genoa.ondraft(composition.name, draft => { void show(draft) })
