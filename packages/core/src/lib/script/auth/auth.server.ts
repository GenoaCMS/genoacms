import { host } from '#lib/script/host.server.js'
import { type Cookies } from '@sveltejs/kit'
import { SignJWT, jwtVerify, type JWTPayload } from 'jose'
import { randomUUID } from 'node:crypto'
import type { Identity } from '@genoacms/contracts/authentication'
import { signIn, revalidate } from './providers.server'
import type { SignInFailure } from './providers.server'
import { checkLimits, recordFailure, clearPair } from './limits.server'
import { resolvePrincipal } from '../authorization/resolution.server'
import { formatHumanPrincipal } from '../authorization/principals'
import { accessPolicy } from '#lib/script/securityPolicy/policy.server.js'
import { getSessionKey } from '#lib/script/signing/rootKey.server.js'
import { startSession, refreshSession, revokeSession } from './session.server'
import { packSessionCookie, unpackSessionCookie, type SessionCookie } from './sessionCookie'
import { recordActivity } from '#lib/script/activity/record.server.js'
import type { Actor } from '#lib/script/activity/entry.js'

const { cookieName } = host

/**
 * One cookie carries the whole session.
 *
 * Not three, because some hosting layers forward only one: Firebase Hosting and Google Cloud CDN
 * pass `__session` through and strip everything else, which would leave renewal permanently broken
 * on those deployments. Operators there set `authentication.cookieName` to `__session`; the packing
 * is the same everywhere, so there is one code path rather than a deployment-specific one.
 *
 * It is scoped to the whole site rather than a refresh endpoint: SvelteKit renders on the server, so
 * every request that might need to renew is an ordinary page request.
 */
const cookieOptions = {
  path: '/',
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production'
} as const

/**
 * Cookie lifetime, in seconds until the session family's own expiry.
 *
 * Without this the cookie would last only until the browser closed, and the family lifetime in the
 * security policy would describe something no client could ever reach. Tied to the record's expiry
 * rather than restarted on each renewal: the family does not live longer for being used.
 */
function secondsUntil (expiresAt: number): number {
  return Math.max(0, Math.floor((expiresAt - Date.now()) / 1_000))
}

/** Mints an access token for a subject and the provider that issued it. Identity only; grants are resolved per request (RES-3). */
async function issueAccessToken (subject: string, email: string, provider: string): Promise<string> {
  const { accessTokenMinutes } = await accessPolicy()
  return await new SignJWT({ email, provider })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(subject)
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime(`${accessTokenMinutes}m`)
    .sign(await getSessionKey())
}

/** A sign-in that did not succeed, with the one message the user sees (AUTHN-5). */
class SignInError extends Error {
  readonly code: SignInFailure

  constructor (code: SignInFailure) {
    super(code)
    this.name = 'SignInError'
    this.code = code
  }
}

/** AUTHN-8: refuses the attempt before any provider is called. */
async function requireWithinLimits (email: string, address: string): Promise<void> {
  const verdict = await checkLimits(email, address).catch((error: unknown) => {
    console.error(`[genoacms:auth] could not read the sign-in failures: ${error instanceof Error ? error.message : String(error)}`)
    return 'sign-in-unavailable' as const
  })
  if (verdict !== 'allowed') throw new SignInError(verdict)
}

/** AUTHN-9: only `invalid-credentials` counts against the limits. */
async function refuse (failure: SignInFailure, email: string, address: string): Promise<never> {
  if (failure === 'invalid-credentials') await recordFailure(email, address)
  throw new SignInError(failure)
}

interface Admission {
  identity: Identity
  provider: string
  principal: string
}

/**
 * The identity the providers and the authorization data both accept.
 *
 * Valid credentials are not admission: the provider-scoped principal must also be known to the
 * authorization data. A known user holding no roles may sign in and will simply be denied every
 * operation.
 */
async function admit (email: string, password: string, address: string): Promise<Admission> {
  const result = await signIn(email, password)
  if (result.outcome === 'failed') return await refuse(result.failure, email, address)
  const principal = formatHumanPrincipal(result.provider, result.identity.subject)
  const { known } = await resolvePrincipal(principal)
  if (!known) return await refuse('invalid-credentials', email, address)
  return { identity: result.identity, provider: result.provider, principal }
}

/**
 * Identity only. Grants are resolved per request and cached, so the cookie stays a few hundred bytes
 * however many permissions the principal holds — and a revoked permission stops being honored at the
 * cache window rather than at token expiry.
 */
async function openSession (cookies: Cookies, { identity, provider }: Admission): Promise<void> {
  const session = await startSession(identity, provider)
  writeSessionCookie(cookies, {
    accessToken: await issueAccessToken(identity.subject, identity.email, provider),
    refreshToken: session.token,
    familyId: session.familyId
  }, session.expiresAt)
}

async function login (email: string, password: string, cookies: Cookies, address: string) {
  await requireWithinLimits(email, address)
  const admission = await admit(email, password, address)
  await openSession(cookies, admission)
  await clearPair(email, address) // AUTHN-9
  const actor: Actor = { kind: 'person', subject: admission.principal, email: admission.identity.email, address }
  await recordActivity(actor, 'session.sign-in', { provider: admission.provider }, 'succeeded') // ACT-3
}

function writeSessionCookie (cookies: Cookies, session: SessionCookie, expiresAt: number): void {
  cookies.set(cookieName, packSessionCookie(session), {
    ...cookieOptions,
    maxAge: secondsUntil(expiresAt)
  })
}

/** The session this request presented, or `undefined` when it presented none we can read. */
function readSessionCookie (cookies: Cookies): SessionCookie | undefined {
  return unpackSessionCookie(cookies.get(cookieName))
}

/**
 * Renews an expired access token from the refresh cookie, in place.
 *
 * Done during an ordinary request rather than at an endpoint the client calls: the admin interface
 * renders on the server, so there is no client code running when a server load needs a session.
 *
 * Returns the subject when the session continues, `undefined` when the client must sign in again.
 */
async function renewSession (cookies: Cookies): Promise<string | undefined> {
  const presented = readSessionCookie(cookies)
  if (presented?.refreshToken === undefined || presented.familyId === undefined) return undefined

  const result = await refreshSession(presented.familyId, presented.refreshToken, async family => await revalidate(family.subject, family.provider))
  if (result.outcome === 'rejected') {
    clearSession(cookies)
    return undefined
  }

  const accessToken = await issueAccessToken(result.subject, result.email, result.provider)
  // On 'concurrent' the refresh half is written back unchanged: another request has already rotated
  // it, and replacing the winner's token with the superseded one would undo that rotation.
  const refreshToken = result.outcome === 'refreshed' ? result.token : presented.refreshToken
  writeSessionCookie(
    cookies,
    { accessToken, refreshToken, familyId: presented.familyId },
    result.expiresAt
  )
  return result.subject
}

function clearSession (cookies: Cookies): void {
  cookies.delete(cookieName, { path: '/' })
}

async function verifyAuthCookie (cookies: Cookies): Promise<JWTPayload | false> {
  const session = readSessionCookie(cookies)
  if (session === undefined) return false
  const result = await jwtVerify(session.accessToken, await getSessionKey())
  return result.payload
}

/** Verifies the access cookie, or `undefined` when it is absent, expired or not ours. */
const hasProvider = (payload: JWTPayload): boolean =>
  typeof payload.provider === 'string' && payload.provider.length > 0

/** RES-3: a token without `provider` is no session, so renewal mints one from the session family. */
async function verifiedPayload (cookies: Cookies): Promise<JWTPayload | undefined> {
  try {
    const payload = await verifyAuthCookie(cookies)
    return payload !== false && hasProvider(payload) ? payload : undefined
  } catch {
    return undefined
  }
}

/**
 * The authenticated payload for a request, renewing the access token when it has expired.
 *
 * Renewal happens here rather than at an endpoint the client calls, because the access token
 * lifetime is short and nothing in a server-rendered admin interface is running to notice
 * it lapse — the next page load simply has to carry on.
 *
 * `undefined` means the request is anonymous, whether it arrived that way or lost its session.
 */
async function authenticateRequest (cookies: Cookies): Promise<JWTPayload | undefined> {
  const current = await verifiedPayload(cookies)
  if (current !== undefined) return current

  // No usable access token. `renewSession` clears the cookies when the refresh token is spent, so
  // an unrenewable request does not keep presenting a dead session on every page.
  if (await renewSession(cookies) === undefined) return undefined
  return await verifiedPayload(cookies)
}

async function logout (cookies: Cookies, actor: Actor | undefined) {
  const familyId = readSessionCookie(cookies)?.familyId
  // Ends the family in storage, not merely in the browser: clearing a cookie leaves a usable
  // refresh token in the hands of anyone who copied it.
  if (familyId !== undefined) await revokeSession(familyId)
  clearSession(cookies)
  if (actor !== undefined) await recordActivity(actor, 'session.sign-out', {}, 'succeeded') // ACT-3
}

export {
  SignInError,
  cookieName,
  authenticateRequest,
  login,
  verifyAuthCookie,
  logout
}
