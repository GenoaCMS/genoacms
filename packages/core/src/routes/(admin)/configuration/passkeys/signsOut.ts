import { applyAction } from '$app/forms'
import { invalidateAll } from '$app/navigation'
import { toastError } from '#lib/script/alert.svelte.js'
import { clearSubtreeClipboard } from '#lib/script/components/composition/clipboard.js'
import { refusalMessage } from '../refusalMessage'
import type { SubmitFunction } from '$app/forms'

type ResultHandler = Exclude<Awaited<ReturnType<SubmitFunction>>, void>

// PASSKEYS.KEY-11, PASSKEYS.KEY-13
const handleSignOut = (failure: string): ResultHandler => async ({ result }) => {
  if (result.type !== 'redirect') {
    toastError(refusalMessage(result.type === 'failure' ? result.data?.reason : undefined, failure))
    await invalidateAll()
    return
  }
  clearSubtreeClipboard()
  await applyAction(result)
}

export { handleSignOut }
