import { describe, it, expect, beforeAll, afterAll, inject } from 'vitest'
import { randomBytes, randomInt } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chromium, type Locator, type Page } from 'playwright'
import { startServer, type RunningServer, type SteppedUser, type User } from './server'
import { COOKIE_NAME, signIn, signOut, submitStep, openLoginPage, withExpiredAccessToken, accessClaims, type Submitted } from './client'
import { enabled, removeInstance, objectExists, deleteObjects, pendingSignInName } from './bucket'
import { launchBrowser, closeBrowser, freshSession, visit, hydrated, type Session } from './browser'
import { readManifestPayload } from './signing'

const password = (): string => randomBytes(18).toString('base64url')

const ada: User = { subject: 'e2e-ada', email: 'Ada.Lovelace@E2E.test', password: password() }
const adaElsewhere: User = { ...ada, password: password() }
const adaRenamed: User = { ...adaElsewhere, email: 'Countess.Lovelace@E2E.test' }
const bob: User = { subject: 'e2e-bob', email: 'bob@e2e.test', password: password() }
const stranger: User = { subject: 'e2e-stranger', email: 'stranger@e2e.test', password: password() }
const code = (): string => String(randomInt(1_000_000_000, 10_000_000_000))
const grace: SteppedUser = { subject: 'e2e-grace', email: 'grace@e2e.test', password: password(), code: code(), backup: password() }
const hedy: SteppedUser = { subject: 'e2e-hedy', email: 'hedy@e2e.test', password: password(), code: code(), backup: password() }
const wrongCodeOf = (right: string): string => `${(Number(right[0]) + 5) % 10}${right.slice(1)}`
const steppedSecrets = [grace, hedy].flatMap(user => [user.password, user.backup, user.code, wrongCodeOf(user.code)])
const secrets = [ada.password, adaElsewhere.password, bob.password, stranger.password, ...steppedSecrets]

const NOT_ACCEPTED = 'These sign-in details were not accepted'
const INVALID = { outcome: 'failed', status: 400, reason: 'invalid-credentials' }
const REFUSED = { outcome: 'failed', status: 400, reason: 'too-many-attempts' }

const BUILD_TIMEOUT_MS = 300_000
const REQUEST_TIMEOUT_MS = 60_000
const HYDRATION_TIMEOUT_MS = 30_000

let server: RunningServer
let viaPrimary: string
let viaSecondary: string
const written: string[] = []
const pendingTokens: string[] = []

async function stopServer (): Promise<void> {
  if (server === undefined) return
  await server.stop()
  written.push(server.output())
}

async function serve (providers: Parameters<typeof startServer>[0]): Promise<void> {
  await stopServer()
  server = await startServer(providers)
}

function storedSecretKeys (): string[] {
  return readFileSync(inject('secretsFile'), 'utf8')
    .split(/\r\n|\r|\n/)
    .map(line => line.trim().replace(/^export\s+/, ''))
    .filter(line => line !== '' && !line.startsWith('#'))
    .map(line => line.slice(0, line.indexOf('=')))
}

async function refreshed (cookie: string): Promise<Awaited<ReturnType<typeof openLoginPage>>> {
  return await openLoginPage(server, withExpiredAccessToken(cookie))
}

async function inBrowser (test: (session: Session) => Promise<void>, options: Parameters<typeof freshSession>[1] = {}): Promise<void> {
  const session = await freshSession(server, options)
  try {
    await test(session)
  } finally {
    await session.context.close()
  }
}

const formOf = (page: Page, provider: string): Locator => page.locator(`form[action*="provider=${provider}"]`)
const codeField = (page: Page): Locator => page.getByLabel('Code', { exact: true })
const message = (page: Page): Locator => page.getByRole('alert')

async function submitPassword (form: Locator, user: User): Promise<void> {
  await form.getByLabel('Email', { exact: true }).fill(user.email)
  await form.getByLabel('Password', { exact: true }).fill(user.password)
  await form.getByRole('button', { name: 'Sign in', exact: true }).click()
}

async function submitCodeIn (page: Page, value: string): Promise<void> {
  await codeField(page).fill(value)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
}

async function passwordStepIn (page: Page, user: User): Promise<void> {
  await page.getByRole('link', { name: 'Stepped: Password and code', exact: true }).click()
  await submitPassword(formOf(page, 'stepped'), user)
  await codeField(page).waitFor()
}

async function sessionCookieIn ({ context }: Session): Promise<string> {
  const cookie = (await context.cookies()).find(({ name }) => name === COOKIE_NAME)
  expect(cookie).toBeDefined()
  return cookie?.value as string
}

async function pendingSignInOf (user: SteppedUser, from?: string): Promise<string> {
  const answer = await signIn(server, user.email, user.password, 'stepped', from)
  expect(answer.outcome).toBe('next-step')
  const { cookie } = answer as { cookie: string }
  pendingTokens.push(cookie)
  return cookie
}

const submitCode = async (cookie: string, value: string, from?: string): Promise<Submitted> =>
  await submitStep(server, cookie, 'code', { code: value }, from)

describe.skipIf(!enabled).sequential('signing in and refreshing through the running server', { timeout: REQUEST_TIMEOUT_MS }, () => {
  beforeAll(async () => {
    await removeInstance()
    await launchBrowser()
  }, BUILD_TIMEOUT_MS)

  afterAll(async () => {
    await closeBrowser()
    await stopServer()
    await removeInstance()
  }, BUILD_TIMEOUT_MS)

  describe('with both providers', () => {
    beforeAll(async () => { await serve({ primary: [ada, stranger], secondary: [adaElsewhere, bob], stepped: [grace] }) }, BUILD_TIMEOUT_MS)

    it('CONTRACT.J-1a, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-15: the chosen provider signs the user in', async () => {
      await inBrowser(async session => {
        await visit(session.page, '/login')
        await submitPassword(formOf(session.page, 'primary'), ada)
        await session.page.waitForURL('**/dashboard')
        viaPrimary = await sessionCookieIn(session)
      })

      expect(accessClaims(viaPrimary)).toMatchObject({ sub: ada.subject, email: ada.email, provider: 'primary' })
      expect((await openLoginPage(server, viaPrimary)).signedIn).toBe(true)
    })

    it('SECRETS.J-1a, SECRETS.REFERENCE-9: the instance\'s own secrets are stored under its prefix, and env() credentials are not', async () => {
      const { current } = await readManifestPayload()
      const keys = storedSecretKeys()

      expect(keys).toEqual(expect.arrayContaining([
        'E2E__GENOACMS_ROOT_KEY_SEED',
        'E2E__GENOACMS_KEY_REGISTRY_SEQUENCE',
        `E2E__GENOACMS_SUBORDINATE_KEY_SEED_${current}`
      ]))
      expect(keys.filter(key => !key.startsWith('E2E__'))).toEqual([])
    })

    it('CONTRACT.J-1e, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-15: only the picked provider is asked', async () => {
      const before = server.output().length
      const answer = await signIn(server, adaElsewhere.email, adaElsewhere.password, 'secondary')

      expect(answer.outcome).toBe('signed-in')
      if (answer.outcome === 'signed-in') viaSecondary = answer.cookie
      expect(accessClaims(viaSecondary)).toMatchObject({ provider: 'secondary' })
      expect(server.output().slice(before)).not.toMatch(/provider (primary|stepped)/)
      expect(await signIn(server, adaElsewhere.email, adaElsewhere.password, 'primary')).toEqual(INVALID)
    })

    it('CONTRACT.J-1e, CONTRACT.SIGNIN-15: a browser remembers the way last used', async () => {
      await inBrowser(async session => {
        const { context, page } = session
        await visit(page, '/login')
        await page.getByRole('link', { name: 'secondary', exact: true }).click()
        await submitPassword(formOf(page, 'secondary'), bob)
        await page.waitForURL('**/dashboard')
        await signOut(server, await sessionCookieIn(session))
        await context.clearCookies()

        await visit(page, '/login')

        await formOf(page, 'secondary').waitFor()
      })
    })

    it('CONTRACT.J-1e, CONTRACT.J-1f, CONTRACT.SIGNIN-15, CONTRACT.SIGNIN-16: signing in works without JavaScript', async () => {
      await inBrowser(async ({ page }) => {
        await page.goto('/login')
        await passwordStepIn(page, grace)

        await submitCodeIn(page, wrongCodeOf(grace.code))
        await message(page).waitFor()
        expect(await message(page).textContent()).toContain(NOT_ACCEPTED)
        await submitCodeIn(page, grace.code)

        await page.waitForURL('**/dashboard')
      }, { javaScriptEnabled: false })
    })

    it('CONTRACT.J-1b, CONTRACT.SIGNIN-5: details the provider refuses fail as invalid-credentials', async () => {
      expect(await signIn(server, ada.email, `${ada.password}-wrong`)).toEqual(INVALID)
      expect(await signIn(server, 'nobody@e2e.test', ada.password)).toEqual(INVALID)
      expect(await signIn(server, stranger.email, stranger.password)).toEqual(INVALID)
    })

    it('CONTRACT.J-1f, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-16: a code completes the sign-in', async () => {
      await inBrowser(async session => {
        const { page } = session
        await visit(page, '/login')
        await passwordStepIn(page, grace)
        pendingTokens.push(await sessionCookieIn(session))
        await page.reload()
        await hydrated(page)
        await codeField(page).waitFor()

        await submitCodeIn(page, wrongCodeOf(grace.code))
        await message(page).waitFor()
        expect(await message(page).textContent()).toContain(NOT_ACCEPTED)
        expect(await codeField(page).count()).toBe(1)
        await submitCodeIn(page, grace.code)

        await page.waitForURL('**/dashboard')
        expect(accessClaims(await sessionCookieIn(session))).toMatchObject({ sub: grace.subject, provider: 'stepped' })
      })
    })

    it('CONTRACT.J-1f, CONTRACT.SIGNIN-17: the code field is shown as its type says', async () => {
      await inBrowser(async ({ page }) => {
        await visit(page, '/login')
        await passwordStepIn(page, grace)
        expect(await codeField(page).getAttribute('inputmode')).toBe('numeric')
        expect(await codeField(page).getAttribute('autocomplete')).toBe('one-time-code')

        await submitCodeIn(page, wrongCodeOf(grace.code))
        await message(page).waitFor()

        await expect.poll(async () => await codeField(page).inputValue()).toBe('')
      })
    })

    it('CONTRACT.SIGNIN-12, CONTRACT.SIGNIN-16: a pending sign-in opens no page of the admin area', async () => {
      const cookie = await pendingSignInOf(grace)

      const response = await fetch(`${server.origin}/dashboard`, { headers: { cookie: `${COOKIE_NAME}=${cookie}` }, redirect: 'manual' })
      await response.arrayBuffer()

      expect({ status: response.status, location: response.headers.get('location') }).toStrictEqual({ status: 303, location: '/' })
    })

    it('CONTRACT.J-1h, CONTRACT.SIGNIN-16: starting again leads to the first screen', async () => {
      await inBrowser(async session => {
        const { page } = session
        await visit(page, '/login')
        await passwordStepIn(page, grace)
        const token = await sessionCookieIn(session)
        pendingTokens.push(token)
        expect(await objectExists(pendingSignInName(token))).toBe(true)

        await page.getByRole('button', { name: 'Start again', exact: true }).click()

        await page.locator('form[action*="provider="]').waitFor()
        expect(await message(page).count()).toBe(0)
        expect(await objectExists(pendingSignInName(token))).toBe(false)
      })
    })

    it('CONTRACT.J-1h, CONTRACT.SIGNIN-16: a step of a sign-in that is gone fails as expired', async () => {
      const cookie = await pendingSignInOf(grace)
      await deleteObjects([pendingSignInName(cookie)])

      const submitted = await submitCode(cookie, grace.code)

      expect(submitted.answer).toEqual({ outcome: 'failed', status: 400, reason: 'sign-in-expired' })
      expect(submitted.cookie).toBeNull()
    })

    it('CONTRACT.J-2a, CONTRACT.SIGNIN-7: a refresh revalidates with the recorded provider and carries the email it returned', async () => {
      const page = await refreshed(viaSecondary)

      expect(page.signedIn).toBe(true)
      expect(typeof page.cookie).toBe('string')
      viaSecondary = page.cookie as string
      expect(accessClaims(viaSecondary)).toMatchObject({ sub: ada.subject, email: ada.email, provider: 'secondary' })
    })
  })

  describe('without a session', () => {
    beforeAll(async () => { await serve({ primary: [ada] }) }, BUILD_TIMEOUT_MS)

    it('CONTRACT.J-3a, CONTRACT.SIGNIN-12: every page of the admin area redirects to / without a session, and / and /login answer 200', async () => {
      for (const path of ['/dashboard', '/collections', '/components/registrar', '/components/compositions', '/configuration', '/configuration/iam', '/configuration/keys', '/storage']) {
        const response = await fetch(`${server.origin}${path}`, { redirect: 'manual' })
        expect({ path, status: response.status, location: response.headers.get('location'), body: (await response.text()).trim() })
          .toStrictEqual({ path, status: 303, location: '/', body: '' })
      }
      for (const path of ['/', '/login']) {
        const response = await fetch(`${server.origin}${path}`, { redirect: 'manual' })
        await response.arrayBuffer()
        expect({ path, status: response.status }).toStrictEqual({ path, status: 200 })
      }
    })

    it('SHELL.J-1a, SHELL.PAGE-1: a page is served without data-hydrated, and has it once hydrated, after an in-app navigation too', async () => {
      const served = await (await fetch(`${server.origin}/`)).text()
      expect(served.match(/<html[^>]*>/)?.[0]).not.toContain('data-hydrated')

      const browser = await chromium.launch()
      try {
        const page = await (await browser.newContext({ baseURL: server.origin })).newPage()
        await page.goto('/')
        const html = page.locator('html[data-hydrated]')
        await html.waitFor({ state: 'attached', timeout: HYDRATION_TIMEOUT_MS })
        expect(await html.getAttribute('data-hydrated')).toBe('')

        await page.evaluate(() => { (window as unknown as Record<string, unknown>).kept = true })
        await page.getByRole('link', { name: 'Sign in', exact: true }).click()
        await page.waitForURL(url => url.pathname === '/login', { timeout: HYDRATION_TIMEOUT_MS })
        expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).kept)).toBe(true)
        expect(await page.locator('html').getAttribute('data-hydrated')).toBe('')
      } finally {
        await browser.close()
      }
    })
  })

  describe('with the second provider failing', () => {
    beforeAll(async () => { await serve({ primary: [ada] }) }, BUILD_TIMEOUT_MS)

    it('CONTRACT.J-1c, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-15: a provider that fails is unavailable, and the others still work', async () => {
      expect(await signIn(server, bob.email, bob.password, 'secondary')).toEqual({ outcome: 'failed', status: 400, reason: 'sign-in-unavailable' })
      expect(server.output()).toMatch(/\[genoacms:auth\] provider secondary failed: /)
      expect((await signIn(server, ada.email, ada.password)).outcome).toBe('signed-in')

      const page = await (await fetch(`${server.origin}/login`)).text()
      expect(page).toContain('provider=primary')
      expect(page).not.toContain('provider=secondary')
    })

    it('CONTRACT.J-2c, CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-7: a refresh whose provider fails fails the request and leaves the cookie', async () => {
      const page = await refreshed(viaSecondary)

      expect(page.status).toBe(500)
      expect(page.cookie).toBeUndefined()
    })
  })

  describe('with the user renamed at the second provider', () => {
    beforeAll(async () => { await serve({ primary: [ada], secondary: [adaRenamed, bob] }) }, BUILD_TIMEOUT_MS)

    it('CONTRACT.SIGNIN-7: the renewed access token carries the email the provider now returns', async () => {
      const page = await refreshed(viaSecondary)

      expect(page.signedIn).toBe(true)
      viaSecondary = page.cookie as string
      expect(accessClaims(viaSecondary)).toMatchObject({ sub: ada.subject, email: adaRenamed.email, provider: 'secondary' })
    })
  })

  describe('with failures piling up', () => {
    const failTimes = async (times: number, user: User, provider = 'primary'): Promise<void> => {
      for (let failure = 0; failure < times; failure++) {
        expect(await signIn(server, user.email, `${user.password}-wrong`, provider)).toEqual(INVALID)
      }
    }

    const guessTimes = async (times: number, from: string): Promise<void> => {
      const cookie = await pendingSignInOf(hedy, from)
      for (let guess = 0; guess < times; guess++) {
        expect((await submitCode(cookie, wrongCodeOf(hedy.code), from)).answer).toEqual(INVALID)
      }
    }

    beforeAll(async () => { await serve({ primary: [ada], secondary: [bob], stepped: [hedy] }) }, BUILD_TIMEOUT_MS)

    it('CONTRACT.J-1d, CONTRACT.SIGNIN-9: a successful sign-in clears the failures of its email and address', async () => {
      await failTimes(4, bob, 'secondary')
      expect((await signIn(server, bob.email, bob.password, 'secondary')).outcome).toBe('signed-in')
      await failTimes(4, bob, 'secondary')

      expect((await signIn(server, bob.email, bob.password, 'secondary')).outcome).toBe('signed-in')
    })

    it('CONTRACT.J-1d, CONTRACT.SIGNIN-8: after 5 failures of an email from an address, the right password is refused too', async () => {
      expect((await signIn(server, ada.email, ada.password)).outcome).toBe('signed-in')
      await failTimes(5, ada)

      expect(await signIn(server, ada.email, ada.password)).toEqual(REFUSED)
      expect(await signIn(server, ` ${ada.email.toUpperCase()} `, ada.password)).toEqual(REFUSED)
      expect((await signIn(server, bob.email, bob.password, 'secondary')).outcome).toBe('signed-in')
    })

    it('CONTRACT.J-1g, CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-9: codes guessed from several addresses are refused for the account', async () => {
      await guessTimes(3, '127.0.0.2')
      await guessTimes(2, '127.0.0.3')
      const cookie = await pendingSignInOf(hedy, '127.0.0.4')

      expect((await submitCode(cookie, hedy.code, '127.0.0.4')).answer).toEqual(REFUSED)
    })
  })

  describe('with the user gone from the second provider only', () => {
    beforeAll(async () => { await serve({ primary: [ada], secondary: [bob] }) }, BUILD_TIMEOUT_MS)

    it('CONTRACT.J-2b, CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-7: the session the second provider signed in ends, though the first still knows the user', async () => {
      const page = await refreshed(viaSecondary)

      expect(page.signedIn).toBe(false)
      expect(page.cookie).toBeNull()
      expect((await refreshed(viaSecondary)).signedIn).toBe(false)
    })

    it('CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-7: the session the first provider signed in goes on', async () => {
      const page = await refreshed(viaPrimary)

      expect(page.signedIn).toBe(true)
      expect(accessClaims(page.cookie as string)).toMatchObject({ sub: ada.subject, email: ada.email, provider: 'primary' })
    })

    it('CONTRACT.SIGNIN-5: no line the server wrote contains an email or a password', () => {
      const output = [...written, server.output()].join('\n')
      const emails = [ada, adaRenamed, bob, stranger, grace, hedy].map(user => user.email)
      for (const secret of [...secrets, ...emails, ...pendingTokens, 'code:e2e-']) expect(output).not.toContain(secret)
    })
  })
})
