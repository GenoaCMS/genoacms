import { host } from '#lib/script/host.server.js'
import { type Cookies } from '@sveltejs/kit'
import { SignJWT, jwtVerify, type JWTPayload } from 'jose'
import { randomUUID } from 'node:crypto'
import type { Identity } from '@genoacms/contracts/authentication'
import { revalidate } from './providers.server'
import { accessPolicy } from '#lib/script/securityPolicy/policy.server.js'
import { getSessionKey } from '#lib/script/signing/rootKey.server.js'
import { startSession, refreshSession, revokeSession, loadFamily } from './session.server'
import { assessToken, type SessionFamily } from './session'
import { packSessionCookie, unpackSessionCookie, type SessionCookie } from './sessionCookie'
import { writeCookie, readCookie, clearCookie } from './cookie.server'
import { recordActivity } from '#lib/script/activity/record.server.js'
import type { Actor } from '#lib/script/activity/entry.js'

const { cookieName } = host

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

/**
 * Identity only. Grants are resolved per request and cached, so the cookie stays a few hundred bytes
 * however many permissions the principal holds — and a revoked permission stops being honored at the
 * cache window rather than at token expiry.
 */
async function openSession (cookies: Cookies, identity: Identity, provider: string): Promise<void> {
  const session = await startSession(identity, provider)
  writeSessionCookie(cookies, {
    accessToken: await issueAccessToken(identity.subject, identity.email, provider),
    refreshToken: session.token,
    familyId: session.familyId
  }, session.expiresAt)
}

function writeSessionCookie (cookies: Cookies, session: SessionCookie, expiresAt: number): void {
  writeCookie(cookies, packSessionCookie(session), expiresAt)
}

/** The session this request presented, or `undefined` when it presented none we can read. */
function readSessionCookie (cookies: Cookies): SessionCookie | undefined {
  return unpackSessionCookie(readCookie(cookies))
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

  const result = await refreshSession(presented.familyId, presented.refreshToken, async family => await revalidate(family.subject, family.provider, family.createdAt))
  if (result.outcome === 'rejected') {
    clearCookie(cookies)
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

const isSessionOf = (family: SessionFamily, { sub, provider }: { sub: string, provider: string }): boolean =>
  family.subject === sub && family.provider === provider

function holdsTokenOf (family: SessionFamily, token: string): boolean {
  const { outcome } = assessToken(family, token, Date.now())
  return outcome === 'current' || outcome === 'concurrent'
}

interface OwnSession { id: string, beganAt: number }

/** PKY-13. `undefined` when its record is gone, is not that of `user`, or when the cookie does not hold its refresh token. */
async function ownSession (cookies: Cookies, user: { sub: string, provider: string }): Promise<OwnSession | undefined> {
  const { familyId, refreshToken } = readSessionCookie(cookies) ?? {}
  if (familyId === undefined || refreshToken === undefined) return undefined
  const family = (await loadFamily(familyId))?.family
  if (family === undefined || !isSessionOf(family, user) || !holdsTokenOf(family, refreshToken)) return undefined
  return { id: familyId, beganAt: family.createdAt }
}

async function logout (cookies: Cookies, actor: Actor | undefined) {
  const familyId = readSessionCookie(cookies)?.familyId
  // Ends the family in storage, not merely in the browser: clearing a cookie leaves a usable
  // refresh token in the hands of anyone who copied it.
  if (familyId !== undefined) await revokeSession(familyId)
  clearCookie(cookies)
  if (actor !== undefined) await recordActivity(actor, 'session.sign-out', {}, 'succeeded') // ACT-3
}

export {
  cookieName,
  openSession,
  authenticateRequest,
  verifyAuthCookie,
  ownSession,
  logout
}

export type { OwnSession }
