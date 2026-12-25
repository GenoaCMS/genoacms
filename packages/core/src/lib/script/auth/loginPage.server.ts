import type { Cookies } from '@sveltejs/kit'
import type { Option } from '@genoacms/contracts/authentication'
import { providerKeys, providerLabel } from './configuredProviders.server'
import { clearCookie, readCookie } from './cookie.server'
import { entriesOf, namedEntry, type LoginEntry, type OfferedProvider } from './entries'
import { firstScreenOf } from './providers.server'
import { readPending } from './pendingSignIn.server'
import { isPendingToken, pendingHash, namedOption, type PendingSignIn } from './pendingSignIn'
import { logNotOffered } from './authLog'
import { messageOf } from '#lib/script/utils.js'

/** What `/login` shows (CONTRACT.SIGNIN-15, CONTRACT.SIGNIN-16). Nothing in it holds a `state`. */

type LoginPage =
  /** `named` is the address of the entry the URL names. */
  | { kind: 'first-screen', entries: LoginEntry[], named: string | null }
  /** `pending` names the pending sign-in the step belongs to. */
  | { kind: 'next-step', options: Option[], open: string, pending: string }
  | { kind: 'unavailable' }

// CONTRACT.SIGNIN-15
async function offeredBy (key: string): Promise<OfferedProvider | undefined> {
  try {
    const signIn = await firstScreenOf(key)
    if (signIn === undefined) throw new Error('authentication/invalid-first-screen')
    return { key, label: providerLabel(key), signIn: signIn.map(option => namedOption(option) as OfferedProvider['signIn'][number]) }
  } catch (error) {
    logNotOffered(key, error)
    return undefined
  }
}

async function offeredEntries (): Promise<LoginEntry[]> {
  const keys = providerKeys()
  const offered = await Promise.all(keys.map(offeredBy))
  return entriesOf(offered.filter(provider => provider !== undefined), keys.length)
}

async function firstScreen (url: URL): Promise<LoginPage> {
  const entries = await offeredEntries()
  if (entries.length === 0) return { kind: 'unavailable' }
  const named = namedEntry(entries, url.searchParams.get('provider'), url.searchParams.get('option'))
  return { kind: 'first-screen', entries, named: named?.address ?? null }
}

// CONTRACT.SIGNIN-16
function nextStep ({ challenge: { options } }: PendingSignIn, token: string, url: URL): LoginPage {
  const asked = options.find(({ id }) => id === url.searchParams.get('option'))
  return { kind: 'next-step', options: [...options], open: (asked ?? options[0]).id, pending: pendingHash(token) }
}

async function pendingStep (token: string, cookies: Cookies, url: URL): Promise<LoginPage> {
  const pending = await readPending(token)
  if (pending !== undefined) return nextStep(pending, token, url)
  clearCookie(cookies)
  return await firstScreen(url)
}

async function loginPage (cookies: Cookies, url: URL): Promise<LoginPage> {
  const token = readCookie(cookies)
  if (!isPendingToken(token)) return await firstScreen(url)
  try {
    return await pendingStep(token, cookies, url)
  } catch (error) {
    console.error(`[genoacms:auth] could not read the pending sign-in: ${messageOf(error)}`)
    return { kind: 'unavailable' }
  }
}

export { loginPage }
export type { LoginPage }
