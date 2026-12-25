import { error } from '@sveltejs/kit'
import type { AuthContext } from './context'

const UNREADABLE = 'Your permissions cannot be read right now. Try again in a moment.'

/** ACCESS.CHECK-2 */
function refuseWhileUnavailable (locals: App.Locals): void {
  if (locals.authUnavailable === true) error(503, UNREADABLE)
}

/**
 * The authorization context for a request, a 503 while it cannot be read, or a 401.
 *
 * Service functions take an `AuthContext` rather than reading one from ambient state, so every
 * route has to produce one. This is that one place: `locals.auth` is optional because a request may
 * be anonymous, and a route that needs authority says so here instead of each one inventing its own
 * check — or worse, reaching for a non-null assertion and turning "not signed in" into a crash.
 *
 * Absent means unauthenticated or a principal this instance does not know. Neither is "allowed".
 */
function requireAuthContext (locals: App.Locals): AuthContext {
  refuseWhileUnavailable(locals)
  const context = locals.auth
  if (context === undefined) error(401, 'unauthenticated')
  return context
}

export {
  refuseWhileUnavailable,
  requireAuthContext
}
