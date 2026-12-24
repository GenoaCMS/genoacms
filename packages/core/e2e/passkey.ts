import type { Page } from 'playwright'
import { visit } from './browser'

export interface NewPasskey { person: string, device: string }

export const createButton = (page: Page) => page.getByRole('button', { name: 'Create passkey', exact: true })

export const signInButton = (page: Page) => page.getByRole('button', { name: 'Sign in with a passkey', exact: true })

/** Opens the setup link and sets up a passkey, ending on the login page with `passkey` chosen. */
export async function setUpPasskey (page: Page, link: string, { person, device }: NewPasskey): Promise<void> {
  await visit(page, link)
  await page.getByText(`for ${person}`, { exact: true }).waitFor()
  await page.getByLabel('Name of this device').fill(device)
  await createButton(page).click()
  await page.waitForURL(url => url.pathname === '/login' && url.search === '?provider=passkey')
}
