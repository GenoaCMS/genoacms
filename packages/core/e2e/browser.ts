import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type Page, type Response } from 'playwright'
import type { RunningServer, User } from './server'

export interface Session {
  context: BrowserContext
  page: Page
}

let browser: Browser | undefined

const HYDRATED = 'html[data-hydrated]'

/** SHELL.PAGE-1: resolves once the page in `page` is hydrated. */
export async function hydrated (page: Page): Promise<void> {
  await page.locator(HYDRATED).waitFor({ state: 'attached' })
}

/** Navigates, then waits until the page has hydrated, so a click lands on the live page. */
export async function visit (page: Page, url: string): Promise<Response | null> {
  const response = await page.goto(url)
  await hydrated(page)
  return response
}

export async function launchBrowser (): Promise<void> {
  browser ??= await chromium.launch()
}

export async function closeBrowser (): Promise<void> {
  await browser?.close()
  browser = undefined
}

/** A fresh browser context on the server, signed out. */
export async function freshSession (server: RunningServer, options: BrowserContextOptions = {}): Promise<Session> {
  if (browser === undefined) throw new Error('launchBrowser first')
  const context = await browser.newContext({ ...options, baseURL: server.origin })
  return { context, page: await context.newPage() }
}

/**
 * A fresh browser context signed in through the login form, on the dashboard.
 *
 * Leaving a page through `page.goto` always goes ahead: a `beforeunload` prompt is accepted. Every
 * other dialog is left to the test.
 */
export async function signedInSession (server: RunningServer, user: User): Promise<Session> {
  const { context, page } = await freshSession(server)
  page.on('dialog', async dialog => { if (dialog.type() === 'beforeunload') await dialog.accept() })
  await page.goto('/login')
  await page.getByPlaceholder('Email', { exact: true }).fill(user.email)
  await page.getByPlaceholder('Password', { exact: true }).fill(user.password)
  await Promise.all([
    page.waitForURL('**/dashboard'),
    page.getByRole('button', { name: 'Sign in', exact: true }).click()
  ])
  return { context, page }
}
