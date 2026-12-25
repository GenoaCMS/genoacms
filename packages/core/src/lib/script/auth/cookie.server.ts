import { host } from '#lib/script/host.server.js'
import type { Cookies } from '@sveltejs/kit'

/**
 * The one cookie: a session's, or the token of a pending sign-in (CONTRACT.SIGNIN-16).
 *
 * One, because some hosting layers forward only one: Firebase Hosting and Google Cloud CDN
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
 * Cookie lifetime, in seconds until what it names expires.
 *
 * Without this the cookie would last only until the browser closed, and the family lifetime in the
 * security policy would describe something no client could ever reach. Tied to the record's expiry
 * rather than restarted on each renewal: the family does not live longer for being used.
 */
function secondsUntil (expiresAt: number): number {
  return Math.max(0, Math.floor((expiresAt - Date.now()) / 1_000))
}

function writeCookie (cookies: Cookies, value: string, expiresAt: number): void {
  cookies.set(host.cookieName, value, { ...cookieOptions, maxAge: secondsUntil(expiresAt) })
}

function readCookie (cookies: Cookies): string | undefined {
  return cookies.get(host.cookieName)
}

function clearCookie (cookies: Cookies): void {
  cookies.delete(host.cookieName, { path: '/' })
}

export { writeCookie, readCookie, clearCookie }
