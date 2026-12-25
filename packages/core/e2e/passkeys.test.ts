import { describe, it, expect, beforeAll, afterAll, inject } from 'vitest'
import { startServer, type RunningServer } from './server'
import { COOKIE_NAME, openLoginPage, withExpiredAccessToken, accessClaims } from './client'
import { enabled, removeInstance, writeObject } from './bucket'
import { launchBrowser, closeBrowser, freshSession, visit, type Session } from './browser'
import { genoa, resetPasskeys } from './cli'
import { addAuthenticator } from './authenticator'
import { createButton, signInButton, setUpPasskey } from './passkey'

const PERSON = 'e2e-ida'
const LAPTOP = { person: PERSON, device: 'Laptop' }
const PASSKEYS_PATH = '.genoacms/security/passkeys.json'

const INVALID_LINK = 'This link is no longer valid. Ask for a new one'
const UNAVAILABLE = 'Sign-in is unavailable right now. Try again later'
const NOT_ACCEPTED = 'These sign-in details were not accepted'

const BUILD_TIMEOUT_MS = 300_000
const REQUEST_TIMEOUT_MS = 120_000

let server: RunningServer
let device: Session
let firstLink: string
let signedInCookie: string

async function newLink (): Promise<string> {
  const ran = await genoa('passkey-link', PERSON)
  expect(ran.code, ran.stderr).toBe(0)
  return ran.stdout.trim()
}

async function pressSignIn (): Promise<void> {
  await device.context.clearCookies()
  await visit(device.page, '/login?provider=passkey')
  await signInButton(device.page).click()
}

async function sessionCookie (): Promise<string> {
  const cookie = (await device.context.cookies()).find(({ name }) => name === COOKIE_NAME)
  expect(cookie).toBeDefined()
  return cookie?.value as string
}

async function refreshed (cookie: string): Promise<Awaited<ReturnType<typeof openLoginPage>>> {
  return await openLoginPage(server, withExpiredAccessToken(cookie))
}

async function signInRefusal (message: string): Promise<void> {
  await pressSignIn()
  await device.page.getByRole('alert').filter({ hasText: message }).waitFor()
}

describe.skipIf(!enabled).sequential('passkeys through the running server and the CLI', { timeout: REQUEST_TIMEOUT_MS }, () => {
  beforeAll(async () => {
    await removeInstance()
    await launchBrowser()
    server = await startServer({})
    device = await freshSession(server)
    await addAuthenticator(device.page)
  }, BUILD_TIMEOUT_MS)

  afterAll(async () => {
    await device?.context.close()
    await closeBrowser()
    await server?.stop()
    await removeInstance()
  }, BUILD_TIMEOUT_MS)

  it('PASSKEYS.J-1a, CLI.COMMAND-23, PASSKEYS.KEY-7: the operator makes a setup link for a declared person', async () => {
    const ran = await genoa('passkey-link', PERSON)

    expect(ran.code, ran.stderr).toBe(0)
    const lines = ran.stdout.trimEnd().split('\n')
    expect(lines).toHaveLength(1)
    firstLink = lines[0]
    expect(firstLink.startsWith(`${inject('origin')}/passkey#`)).toBe(true)
    expect(firstLink.split('#')[1]).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('CONTRACT.SIGNIN-12, PASSKEYS.KEY-8: the setup page is served without a session', async () => {
    const response = await fetch(`${server.origin}/passkey`, { redirect: 'manual' })
    await response.arrayBuffer()

    expect(response.status).toBe(200)
  })

  it('PASSKEYS.J-2a, PASSKEYS.KEY-8, PASSKEYS.KEY-9: a person sets up a passkey from the link', async () => {
    await setUpPasskey(device.page, firstLink, LAPTOP)

    await signInButton(device.page).waitFor()
    expect((await device.context.cookies()).find(({ name }) => name === COOKIE_NAME)).toBeUndefined()
  })

  it('CONTRACT.J-1i, CONTRACT.SIGNIN-18, PASSKEYS.KEY-4, PASSKEYS.KEY-5: a person signs in with the passkey', async () => {
    await signInButton(device.page).click()
    await device.page.waitForURL('**/dashboard')

    signedInCookie = await sessionCookie()

    expect(accessClaims(signedInCookie)).toMatchObject({ sub: PERSON, provider: 'passkey' })
  })

  it('CONTRACT.J-2a, PASSKEYS.KEY-6: a session signed in with a passkey is renewed', async () => {
    const page = await refreshed(signedInCookie)

    expect(page.signedIn).toBe(true)
    signedInCookie = page.cookie as string
    expect(accessClaims(signedInCookie)).toMatchObject({ sub: PERSON, provider: 'passkey' })
  })

  it('PASSKEYS.J-2b, PASSKEYS.KEY-8: a used link is no longer valid', async () => {
    const stranger = await freshSession(server)
    try {
      await visit(stranger.page, firstLink)

      await stranger.page.getByText(INVALID_LINK).waitFor()
      expect(await createButton(stranger.page).count()).toBe(0)
      expect(await stranger.page.getByRole('textbox').count()).toBe(0)
    } finally {
      await stranger.context.close()
    }
  })

  it('PASSKEYS.KEY-3: while the document is damaged nobody signs in and nobody is signed out', async () => {
    await writeObject(PASSKEYS_PATH, 'not a passkey document')

    await signInRefusal(UNAVAILABLE)
    const page = await refreshed(signedInCookie)

    expect(page.status).toBe(500)
    expect(page.cookie).toBeUndefined()
  })

  it('PASSKEYS.J-5a, PASSKEYS.KEY-14: after a reset the old passkey is refused and a new link works', async () => {
    const reset = await resetPasskeys()
    expect(reset.code, reset.stderr).toBe(0)

    const old = await refreshed(signedInCookie)
    expect(old.signedIn).toBe(false)
    expect(old.cookie).toBeNull()
    await signInRefusal(NOT_ACCEPTED)

    await device.context.clearCookies()
    await setUpPasskey(device.page, await newLink(), LAPTOP)
    await signInButton(device.page).click()
    await device.page.waitForURL('**/dashboard')

    expect(accessClaims(await sessionCookie())).toMatchObject({ sub: PERSON, provider: 'passkey' })
  })
})
