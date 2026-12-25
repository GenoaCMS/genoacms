import { applyAction } from '$app/forms'
import type { ActionResult, SubmitFunction } from '$app/forms'
import { refreshAll } from '$app/navigation'
import { alertPending, toastSuccess } from '#lib/script/alert.svelte.js'

// CONTRACT.SIGNIN-16, CONTRACT.SIGNIN-17

async function showFailure (result: ActionResult, afterFailure?: () => void) {
  await refreshAll()
  await applyAction(result)
  afterFailure?.()
}

async function follow (result: ActionResult) {
  if (result.type === 'redirect' && result.location === '/dashboard') toastSuccess('Signed in')
  await applyAction(result)
}

/** Sends a step and follows its result (CONTRACT.SIGNIN-16). `afterFailure` runs once a failure is shown. */
const submitStep = (afterFailure?: () => void): ReturnType<SubmitFunction> => {
  const waiting = alertPending('Signing in')
  return async ({ result }) => {
    waiting.close()
    if (result.type === 'failure') await showFailure(result, afterFailure)
    else await follow(result)
  }
}

export { submitStep }
