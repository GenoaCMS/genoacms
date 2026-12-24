import type { CDPSession, Page } from 'playwright'

const DEVICE = {
  protocol: 'ctap2',
  transport: 'internal',
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true
} as const

const SECURITY_KEY = { ...DEVICE, transport: 'usb' } as const

export interface Authenticator { devTools: CDPSession, authenticatorId: string }

async function attach (devTools: CDPSession, options: typeof DEVICE | typeof SECURITY_KEY): Promise<Authenticator> {
  const { authenticatorId } = await devTools.send('WebAuthn.addVirtualAuthenticator', { options: { ...options } })
  return { devTools, authenticatorId }
}

/** A virtual CTAP2 authenticator of the page, which confirms its user at once. It lives as long as the page. */
export async function addAuthenticator (page: Page): Promise<Authenticator> {
  const devTools = await page.context().newCDPSession(page)
  await devTools.send('WebAuthn.enable')
  return await attach(devTools, DEVICE)
}

/** A second authenticator of the same page, as a security key that is plugged in. */
export async function plugInSecurityKey ({ devTools }: Authenticator): Promise<Authenticator> {
  return await attach(devTools, SECURITY_KEY)
}

export async function setConfirming ({ devTools, authenticatorId }: Authenticator, enabled: boolean): Promise<void> {
  await devTools.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled })
}

export async function copyCredentials (from: Authenticator, to: Authenticator): Promise<void> {
  const { credentials } = await from.devTools.send('WebAuthn.getCredentials', { authenticatorId: from.authenticatorId })
  if (credentials.length === 0) throw new Error('the authenticator holds no passkey')
  for (const credential of credentials) {
    await to.devTools.send('WebAuthn.addCredential', { authenticatorId: to.authenticatorId, credential })
  }
}

export async function removeAuthenticator ({ devTools, authenticatorId }: Authenticator): Promise<void> {
  await devTools.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId })
}
