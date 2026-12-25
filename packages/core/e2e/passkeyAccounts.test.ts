import { describe, it, expect, beforeAll, afterAll, inject } from 'vitest'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Locator, Page } from 'playwright'
import { startServer, type RunningServer } from './server'
import { COOKIE_NAME, openLoginPage, withExpiredAccessToken, accessClaims } from './client'
import { enabled, removeInstance } from './bucket'
import { launchBrowser, closeBrowser, freshSession, hydrated, visit, type Session } from './browser'
import { genoa } from './cli'
import {
  addAuthenticator, plugInSecurityKey, setConfirming, copyCredentials, removeAuthenticator, type Authenticator
} from './authenticator'
import { signInButton, setUpPasskey } from './passkey'

const IDA = 'e2e-ida'
const JO_EMAIL = `jo-${randomBytes(4).toString('hex')}@e2e.test`

const NOT_ACCEPTED = 'These sign-in details were not accepted'
const SIGN_IN_PAGE = '?provider=passkey'
const ENDS_AHEAD_MS = 10_000

const BUILD_TIMEOUT_MS = 300_000
const REQUEST_TIMEOUT_MS = 120_000

let server: RunningServer
interface Device extends Session { authenticator: Authenticator }

let ida: Device
let laptop: Device
let phone: Device
let tablet: Device
const devices: Device[] = []

async function newDevice (): Promise<Device> {
  const session = await freshSession(server)
  const device = { ...session, authenticator: await addAuthenticator(session.page) }
  devices.push(device)
  return device
}

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole('button', { name, exact: true })

async function signIn ({ context, page }: Session): Promise<void> {
  await context.clearCookies()
  await visit(page, `/login${SIGN_IN_PAGE}`)
  await signInButton(page).click()
  await page.waitForURL('**/dashboard')
}

async function sessionCookie ({ context }: Session): Promise<string> {
  const cookie = (await context.cookies()).find(({ name }) => name === COOKIE_NAME)
  expect(cookie).toBeDefined()
  return cookie?.value as string
}

async function hasSessionCookie ({ context }: Session): Promise<boolean> {
  return (await context.cookies()).some(({ name }) => name === COOKIE_NAME)
}

async function signInAgain ({ page }: Session): Promise<void> {
  await button(page, 'Sign in again').click()
  await page.waitForURL(url => url.pathname === '/login' && url.search === SIGN_IN_PAGE)
}

async function expectNotRenewed (cookie: string): Promise<void> {
  const page = await openLoginPage(server, withExpiredAccessToken(cookie))
  expect(page.signedIn).toBe(false)
  expect(page.cookie).toBeNull()
}

async function expectPasskeyRefused ({ context, page }: Session): Promise<void> {
  await context.clearCookies()
  await visit(page, `/login${SIGN_IN_PAGE}`)
  await signInButton(page).click()
  await page.getByRole('alert').filter({ hasText: NOT_ACCEPTED }).waitFor()
}

async function cliLink (subject: string): Promise<string> {
  const ran = await genoa('passkey-link', subject)
  expect(ran.code, ran.stderr).toBe(0)
  return ran.stdout.trim()
}

async function shownLink (page: Page, note: string): Promise<string> {
  const dialog = page.getByRole('dialog').filter({ hasText: note })
  await dialog.waitFor()
  const link = (await dialog.textContent() ?? '').match(new RegExp(`${inject('origin')}/passkey#[A-Za-z0-9_-]{43}`))
  expect(link).not.toBeNull()
  return link?.[0] as string
}

const accountCard = (page: Page): Locator => page.locator('.card').filter({ hasText: JO_EMAIL })

async function openAccounts (): Promise<Page> {
  await visit(ida.page, '/configuration/iam')
  return ida.page
}

async function addAccount (): Promise<void> {
  const page = await openAccounts()
  await button(page, 'Add account').click()
  const dialog = page.getByRole('dialog', { name: 'Add account' })
  await dialog.locator('select[name="provider"]').selectOption('passkey')
  await dialog.locator('input[name="email"]').fill(JO_EMAIL)
  await button(dialog, 'Add').click()
  await accountCard(page).waitFor()
}

async function createLink (): Promise<string> {
  const page = await openAccounts()
  await button(accountCard(page), 'Create setup link').click()
  return await shownLink(page, `Send this link to ${JO_EMAIL}.`)
}

async function setUpAndSignIn (device: Session, link: string, name: string): Promise<void> {
  await setUpPasskey(device.page, link, { person: JO_EMAIL, device: name })
  await signIn(device)
}

async function openOwnPasskeys ({ page }: Session): Promise<void> {
  await visit(page, '/configuration/passkeys')
  await page.getByRole('heading', { name: 'My passkeys' }).waitFor()
}

const listed = (page: Page, name: string): Locator => page.getByText(name, { exact: true })

const rowOf = (page: Page, name: string): Locator => page.locator('li, tr, div')
  .filter({ has: listed(page, name) })
  .filter({ has: button(page, 'Remove') })
  .last()

async function addOnTheSpot ({ page }: Session, name: string): Promise<void> {
  await page.getByLabel('Name of this device').fill(name)
  await button(page, 'Add').click()
  await listed(page, name).waitFor()
}

/** Makes the passkey of `other` in the browser of `here`, as with a security key that is plugged in. */
async function addThroughSecurityKey (here: Device, other: Device, name: string): Promise<void> {
  await setConfirming(here.authenticator, false)
  const securityKey = await plugInSecurityKey(here.authenticator)
  try {
    await addOnTheSpot(here, name)
    await copyCredentials(securityKey, other.authenticator)
  } finally {
    await removeAuthenticator(securityKey)
    await setConfirming(here.authenticator, true)
  }
}

async function untilTheRemovalHasPassed (removedAt: number): Promise<void> {
  while (Date.now() <= removedAt + ENDS_AHEAD_MS) await sleep(removedAt + ENDS_AHEAD_MS - Date.now() + 1)
}

/** Removes the passkey `name`, and waits until a session that begins next has not ended (PASSKEYS.KEY-11). */
async function remove ({ page }: Session, name: string): Promise<void> {
  await button(rowOf(page, name), 'Remove').click()
  await page.getByText(`Remove ${name}. You are signed out everywhere, here too.`).waitFor()
  await button(page, 'Yes').click()
  await page.waitForURL(url => url.pathname === '/login' && url.search === SIGN_IN_PAGE)
  await hydrated(page)
  await untilTheRemovalHasPassed(Date.now())
}

describe.skipIf(!enabled).sequential('managing passkeys through the running server', { timeout: REQUEST_TIMEOUT_MS }, () => {
  beforeAll(async () => {
    await removeInstance()
    await launchBrowser()
    server = await startServer({})
    ida = await newDevice()
    await setUpPasskey(ida.page, await cliLink(IDA), { person: IDA, device: 'Laptop' })
    await signIn(ida)
  }, BUILD_TIMEOUT_MS)

  afterAll(async () => {
    await Promise.all(devices.map(async ({ context }) => { await context.close() }))
    await closeBrowser()
    await server?.stop()
    await removeInstance()
  }, BUILD_TIMEOUT_MS)

  it('PASSKEYS.J-3a, PASSKEYS.KEY-10, PASSKEYS.KEY-7: a manager adds a person, who sets up a passkey from the link', async () => {
    await addAccount()
    const link = await createLink()
    laptop = await newDevice()

    await setUpAndSignIn(laptop, link, 'Laptop')

    const claims = accessClaims(await sessionCookie(laptop))
    expect(claims.email).toBe(JO_EMAIL)
    expect(claims.sub).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('PASSKEYS.J-4a, PASSKEYS.KEY-12, PASSKEYS.KEY-13: a person adds another device', async () => {
    const { page } = laptop
    await visit(page, '/dashboard')
    await page.getByRole('link', { name: 'Configuration', exact: true }).click()
    await page.getByText('My passkeys', { exact: true }).click()
    await page.waitForURL(url => url.pathname === '/configuration/passkeys')
    phone = await newDevice()

    await addThroughSecurityKey(laptop, phone, 'Phone')

    expect(await hasSessionCookie(laptop)).toBe(true)
    expect(new URL(page.url()).pathname).toBe('/configuration/passkeys')
    await listed(page, 'Laptop').waitFor()
    await listed(page, 'Phone').waitFor()
    await signIn(phone)
    await openOwnPasskeys(phone)
    await listed(phone.page, 'Laptop').waitFor()
    await listed(phone.page, 'Phone').waitFor()
  })

  it('PASSKEYS.J-4b, PASSKEYS.KEY-11, PASSKEYS.KEY-12, PASSKEYS.KEY-13: a person removes a device and is signed out everywhere', async () => {
    const laptopCookie = await sessionCookie(laptop)
    await openOwnPasskeys(phone)

    await remove(phone, 'Laptop')

    expect(await hasSessionCookie(phone)).toBe(false)
    await openOwnPasskeys(laptop)
    await button(laptop.page, 'Sign in again').waitFor()
    await expectNotRenewed(laptopCookie)
    await signInAgain(laptop)
    await expectPasskeyRefused(laptop)
    await signIn(phone)
    await openOwnPasskeys(phone)
    await button(phone.page, 'Add').waitFor()
    expect(await button(phone.page, 'Remove').count()).toBe(0)
  })

  it('PASSKEYS.J-3b, PASSKEYS.KEY-10, PASSKEYS.KEY-11: a person who lost their only device gets in again and removes it', async () => {
    const link = await createLink()
    tablet = await newDevice()
    await setUpAndSignIn(tablet, link, 'Tablet')
    await openOwnPasskeys(tablet)

    await remove(tablet, 'Phone')

    await signIn(tablet)
    await openOwnPasskeys(tablet)
    await listed(tablet.page, 'Tablet').waitFor()
    expect(await listed(tablet.page, 'Phone').count()).toBe(0)
  })

  it('PASSKEYS.J-3c, PASSKEYS.KEY-6, PASSKEYS.KEY-10: a removed account ends', async () => {
    const tabletCookie = await sessionCookie(tablet)
    const page = await openAccounts()

    await button(accountCard(page), 'Delete').click()
    await button(page, 'Yes').click()
    await accountCard(page).waitFor({ state: 'detached' })

    await expectNotRenewed(tabletCookie)
    await expectPasskeyRefused(tablet)
  })
})
