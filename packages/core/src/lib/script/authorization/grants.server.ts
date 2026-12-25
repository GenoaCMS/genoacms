import { GrantCache } from './grantCache'
import { resolvePrincipal } from './resolution.server'
import { cachedAccessPolicy } from '#lib/script/securityPolicy/policy.server.js'
import type { AuthContext } from './context'

/**
 * The authorization context for a request.
 *
 * The session token carries identity only, so grants are resolved here and held per principal for the
 * window the security policy states, read live (ACCESS.RESOLUTION-4). That window is how long a revoked permission
 * is still honored, which is why it is policy rather than a constant.
 */

let cache: GrantCache | undefined

/** The cache holds no window of its own: every lookup supplies the one in force. */
function getCache (): GrantCache {
  cache ??= new GrantCache(resolvePrincipal)
  return cache
}

/**
 * The context for an authenticated principal key, `undefined` if it is not a principal here, or
 * `unavailable` while that cannot be told (ACCESS.CHECK-2, ACCESS.DECLARATION-3).
 */
async function getAuthContext (subject: string): Promise<AuthContext | 'unavailable' | undefined> {
  const { grantCacheSeconds } = await cachedAccessPolicy()
  const { known, context } = await getCache().get(subject, grantCacheSeconds)
  if (known) return context
  return context.fromDeclarationsOnly ? 'unavailable' : undefined
}

/** Called after this instance changes a user's roles, so the change is not delayed by the window. */
function forgetSubject (subject: string): void {
  getCache().forget(subject)
}

/** Called after this instance changes the roles themselves, which can affect every subject. */
function forgetAllSubjects (): void {
  getCache().clear()
}

export {
  getAuthContext,
  forgetSubject,
  forgetAllSubjects
}
