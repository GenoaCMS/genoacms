import { randomUUID } from 'node:crypto'
import { building } from '$app/env'
import { isStorageAccessDenied } from '@genoacms/contracts/storage'
import { authenticateRequest } from '#lib/script/auth/auth.server.js'
import { ensureInstanceInitialized } from '#lib/script/bootstrap.server.js'
import { getAuthContext } from '#lib/script/authorization/grants.server.js'
import { clientAddressOf, withRequestIdentity } from '#lib/script/authorization/context.js'
import { formatHumanPrincipal } from '#lib/script/authorization/principals.js'
import { recordIfDenied } from '#lib/script/activity/record.server.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { logServerError } from '#lib/script/serverErrors.server.js'
import type { RequestEvent } from '@sveltejs/kit'
import type { CaughtError, Handle, HandleServerError } from '@sveltejs/kit/hooks'
import type { JWTPayload } from 'jose'

// Once per process, before anything is served. Awaited at module scope rather than per request so
// that a fresh instance has its signing keys and manifests in place before the first login, not
// after whichever request first happens to need them — which, for an instance whose only
// principals are declared in genoa.config, is never. Skipped while SvelteKit runs the app to analyse the build
// (build.md PD8): a build must not bootstrap the instance it is built for.
if (!building) await ensureInstanceInitialized()

/**
 * Attaches identity and grants to the request.
 *
 * The token carries identity only. Grants are resolved here, from a per-subject cache, so a service
 * function is handed a context rather than being trusted to fetch one — and a permission revoked
 * elsewhere stops being honored within the cache window rather than at token expiry.
 */
const AGENT_ENDPOINT = '/mcp'
const STORAGE_REFUSED = 'The storage service refused access. Ask an administrator to check the storage permissions.'
const UNEXPECTED = 'An unexpected error occurred.'

type Fault = Extract<CaughtError, { kind: 'unknown' | 'validation' }>

const emailOf = (payload: JWTPayload): string | undefined => typeof payload.email === 'string' ? payload.email : undefined

async function attachPrincipal (event: RequestEvent): Promise<void> {
  const payload: JWTPayload | undefined = await authenticateRequest(event.cookies)
  if (payload === undefined) return

  event.locals.user = payload
  if (typeof payload.sub !== 'string' || typeof payload.provider !== 'string') return
  const context = await getAuthContext(formatHumanPrincipal(payload.provider, payload.sub)) // RES-1, RES-3
  if (context === undefined) return
  if (context === 'unavailable') {
    event.locals.authUnavailable = true // ENF-2
    return
  }
  // ACT-6, AD4
  event.locals.auth = withRequestIdentity(context, { email: emailOf(payload), address: clientAddressOf(event) })
}

export const handle: Handle = async ({ event, resolve }) => {
  // MCP-2: cookies are ignored on /mcp, where an agent is admitted by its token alone.
  if (event.url.pathname !== AGENT_ENDPOINT) await attachPrincipal(event)
  return await resolve(event)
}

const isDenial = (caught: CaughtError): boolean =>
  caught.kind === 'unknown' && caught.error instanceof PermissionDeniedError

const isFault = (caught: CaughtError): caught is Fault =>
  caught.kind === 'unknown' || caught.kind === 'validation'

// SHL-2, BRW-16
function faultResponse (caught: Fault, errorId: string): App.Error | { errorId: string } {
  if (caught.kind === 'validation') return { errorId }
  if (isStorageAccessDenied(caught.error)) return { status: 403, message: STORAGE_REFUSED, errorId }
  return { status: 500, message: UNEXPECTED, errorId }
}

// SHL-2
function reportFault (caught: Fault): App.Error | { errorId: string } {
  const errorId = randomUUID()
  logServerError(caught, errorId)
  return faultResponse(caught, errorId)
}

// ACT-4, GRT-5, SHL-2
export const handleError: HandleServerError = async (caught) => {
  await recordIfDenied(caught.event.locals.auth, caught.error)
  if (isDenial(caught)) return { status: 403, message: 'Forbidden' }
  if (isFault(caught)) return reportFault(caught)
}
