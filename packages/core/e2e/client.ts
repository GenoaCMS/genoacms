import { createHash } from 'node:crypto'
import { request } from 'node:http'
import type { RunningServer } from './server'

export const COOKIE_NAME = '__session'

export type SignInAnswer =
  | { outcome: 'signed-in', cookie: string }
  | { outcome: 'next-step', cookie: string, reason?: undefined }
  | { outcome: 'failed', status: number, reason: string }

/** The answer, and the session cookie the response set (`null` when it cleared it). */
export interface Submitted { answer: SignInAnswer, cookie: string | null | undefined }

export interface PageAnswer {
  status: number
  signedIn: boolean
  cookie: string | null | undefined
}

interface ActionResult { type: string, status: number, location?: string, data?: string }

interface Posted { path: string, body: URLSearchParams, cookie?: string, from?: string }

interface Received { cookies: string[], text: string }

/** The session cookie the `set-cookie` lines set: its value, `null` when they clear it, `undefined` when they leave it alone. */
function sessionCookieIn (lines: string[]): string | null | undefined {
  const line = lines.find(cookie => cookie.startsWith(`${COOKIE_NAME}=`))
  if (line === undefined) return undefined
  const value = line.slice(COOKIE_NAME.length + 1).split(';')[0]
  return value === '' || /max-age=0/i.test(line) ? null : value
}

const sessionCookieOf = (response: Response): string | null | undefined => sessionCookieIn(response.headers.getSetCookie())

function reasonOf (data: string | undefined): string {
  const [root, ...values] = JSON.parse(data ?? '[{}]') as [Record<string, number>, ...unknown[]]
  return String(values[root.reason - 1])
}

function actionHeaders (server: RunningServer, content: string, cookie: string | undefined): Record<string, string> {
  return {
    host: new URL(server.origin).host,
    origin: server.origin,
    accept: 'application/json',
    'x-sveltekit-action': 'true',
    'content-type': 'application/x-www-form-urlencoded',
    'content-length': String(Buffer.byteLength(content)),
    ...(cookie === undefined ? {} : { cookie: `${COOKIE_NAME}=${cookie}` })
  }
}

/** Posts from the client address `from`, which `fetch` cannot choose. */
async function post (server: RunningServer, { path, body, cookie, from }: Posted): Promise<Received> {
  const content = body.toString()
  const options = { host: '127.0.0.1', port: new URL(server.origin).port, path, method: 'POST', localAddress: from, headers: actionHeaders(server, content, cookie) }
  return await new Promise((resolve, reject) => {
    const sent = request(options, response => {
      let text = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => { text += chunk })
      response.on('end', () => { resolve({ cookies: response.headers['set-cookie'] ?? [], text }) })
      response.on('error', reject)
    })
    sent.on('error', reject)
    sent.end(content)
  })
}

function submittedOf ({ cookies, text }: Received): Submitted {
  const result = JSON.parse(text) as ActionResult
  const cookie = sessionCookieIn(cookies)
  if (result.type === 'redirect' && typeof cookie === 'string') {
    if (result.location === '/dashboard') return { answer: { outcome: 'signed-in', cookie }, cookie }
    if (result.location === '/login') return { answer: { outcome: 'next-step', cookie }, cookie }
  }
  return { answer: { outcome: 'failed', status: result.status, reason: reasonOf(result.data) }, cookie }
}

const postedFields = (values: Record<string, string>): Array<[string, string]> =>
  Object.entries(values).map(([name, value]) => [`field.${name}`, value])

/** Submits the first screen of a provider that asks for an email and a password, as the page does. */
export async function signIn (server: RunningServer, email: string, password: string, provider = 'primary', from?: string): Promise<SignInAnswer> {
  const path = `/login?/submit&provider=${provider}&option=password`
  const body = new URLSearchParams(postedFields({ email, password }))
  return submittedOf(await post(server, { path, body, from })).answer
}

/** Submits a later step of the pending sign-in whose token is the cookie (CONTRACT.SIGNIN-16). */
export async function submitStep (server: RunningServer, cookie: string, option: string, values: Record<string, string>, from?: string): Promise<Submitted> {
  const pending = createHash('sha256').update(cookie, 'utf8').digest('hex')
  const body = new URLSearchParams([['pending', pending], ...postedFields(values)])
  return submittedOf(await post(server, { path: `/login?/submit&option=${option}`, body, cookie, from }))
}

/** Submits the logout form as the dashboard does. */
export async function signOut (server: RunningServer, cookie: string): Promise<{ status: number, cookie: string | null | undefined }> {
  const response = await fetch(`${server.origin}/?/logout`, {
    method: 'POST',
    headers: { origin: server.origin, accept: 'application/json', 'x-sveltekit-action': 'true', cookie: `${COOKIE_NAME}=${cookie}` },
    body: new URLSearchParams(),
    redirect: 'manual'
  })
  await response.arrayBuffer()
  return { status: response.status, cookie: sessionCookieOf(response) }
}

/** Opens the login page with the cookie: a signed-in user is redirected to the dashboard. */
export async function openLoginPage (server: RunningServer, cookie: string): Promise<PageAnswer> {
  const response = await fetch(`${server.origin}/login`, { headers: { cookie: `${COOKIE_NAME}=${cookie}` }, redirect: 'manual' })
  await response.arrayBuffer()
  return {
    status: response.status,
    signedIn: response.status === 303 && response.headers.get('location') === '/dashboard',
    cookie: sessionCookieOf(response)
  }
}

function unpacked (cookie: string): Record<string, string> {
  return JSON.parse(Buffer.from(cookie, 'base64url').toString('utf8')) as Record<string, string>
}

/** The same session with an access token no server accepts, so the next request refreshes it. */
export function withExpiredAccessToken (cookie: string): string {
  return Buffer.from(JSON.stringify({ ...unpacked(cookie), a: 'expired' }), 'utf8').toString('base64url')
}

/** The claims of the cookie's access token. */
export function accessClaims (cookie: string): { sub?: string, email?: string } {
  const [, payload] = unpacked(cookie).a.split('.')
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string, email?: string }
}
