import { fail } from '@sveltejs/kit'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'

/** AGENT.ACCOUNT-3, PASSKEYS.KEY-10: a refusal of an action is an answer, not a fault. A denial stays thrown. */
async function answer<T, S> (run: () => Promise<T>, success: (value: T) => S) {
  try {
    return success(await run())
  } catch (cause) {
    if (cause instanceof PermissionDeniedError) throw cause
    return fail(409, { reason: cause instanceof Error ? cause.message : String(cause) })
  }
}

export { answer }
