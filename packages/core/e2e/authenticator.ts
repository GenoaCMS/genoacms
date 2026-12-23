import type { Page } from 'playwright'

const DEVICE = {
  protocol: 'ctap2',
  transport: 'internal',
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true
} as const

/** A virtual CTAP2 authenticator of the page, which confirms its user at once. It lives as long as the page. */
export async function addAuthenticator (page: Page): Promise<void> {
  const devTools = await page.context().newCDPSession(page)
  await devTools.send('WebAuthn.enable')
  await devTools.send('WebAuthn.addVirtualAuthenticator', { options: { ...DEVICE } })
}
