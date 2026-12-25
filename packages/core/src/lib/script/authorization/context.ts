import type { Grant } from './grants'

/**
 * The authorization context of a single principal.
 *
 * Grants are resolved per request, from a per-principal cache, and carried here, so an ordinary
 * permission check performs no I/O. The context is threaded explicitly through service functions
 * rather than read from ambient state, which is what makes omitting it a type error instead of an
 * unauthenticated call that happens to succeed.
 */
interface AuthContext {
  /** The principal key: `<provider>:<subject>` for a person, `agent:<name>` for an agent (ACCESS.RESOLUTION-1). */
  subject: string
  grants: Grant[]
  /**
   * Whether this authority was resolved from Tier-1 declarations alone, the stored authorization
   * being unreadable.
   *
   * The matcher does not consult it: a declared principal holds ordinary grants and is matched by
   * the same single code path as everyone else, so declared authority cannot drift away from normal
   * matching. It is recorded so that **recovery mode** — an instance whose manifests are absent or
   * failed verification — is distinguishable from ordinary operation, which the fail-closed
   * operational alert needs to report.
   */
  fromDeclarationsOnly: boolean
  /** The email of the session's access token; absent for an agent (activity.md ACTIVITY.RECORD-6). */
  email?: string
  /** The client address of the request, as the hosting layer reports it (activity.md ACTIVITY.RECORD-6). */
  address?: string
}

/** Who sent a request, as `withRequestIdentity` attaches it. */
interface RequestIdentity {
  email?: string
  address?: string
}

function createAuthContext (subject: string, grants: Grant[], fromDeclarationsOnly = false): AuthContext {
  return { subject, grants, fromDeclarationsOnly }
}

const definedMembers = (identity: RequestIdentity): RequestIdentity =>
  Object.fromEntries(Object.entries(identity).filter(([, value]) => value !== undefined))

/**
 * A copy of `ctx` carrying the request's identity. `ctx` itself is never changed: it may be the one
 * the grant cache holds for every request of its subject (activity.md ACTIVITY.D-4).
 */
function withRequestIdentity (ctx: AuthContext, identity: RequestIdentity): AuthContext {
  return { ...ctx, ...definedMembers(identity) }
}

const UNKNOWN_ADDRESS = 'unknown'

/** The request's client address, `unknown` when the hosting layer reports none (activity.md ACTIVITY.RECORD-6). */
function clientAddressOf (event: { getClientAddress?: () => string }): string {
  try {
    return event.getClientAddress?.() ?? UNKNOWN_ADDRESS
  } catch {
    return UNKNOWN_ADDRESS
  }
}

export {
  createAuthContext,
  withRequestIdentity,
  clientAddressOf,
  UNKNOWN_ADDRESS
}

export type {
  AuthContext,
  RequestIdentity
}
