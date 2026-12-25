import { host } from '#lib/script/host.server.js'
import type { Adapter } from '@genoacms/contracts/authentication'

// PASSKEYS.KEY-4

const PASSKEY_PROVIDER = 'passkey'
const DEFAULT_PASSKEY_LABEL = 'Passkey'

const isCoreProvider = (key: string): boolean => key === PASSKEY_PROVIDER && host.passkeys !== undefined

/** The config's, then core's own when the config has passkeys (PASSKEYS.KEY-4). */
function providerKeys (): string[] {
  const own = host.passkeys === undefined ? [] : [PASSKEY_PROVIDER]
  return [...host.authenticationProviderKeys, ...own]
}

/** The name the login page lists a provider under (CONTRACT.SIGNIN-15, PASSKEYS.KEY-4). */
function providerLabel (key: string): string {
  if (isCoreProvider(key)) return host.passkeys?.label ?? DEFAULT_PASSKEY_LABEL
  return host.authenticationProviderLabels[key]
}

/** `host.authentication(key)`, or core's own, loaded with `import()` at its first use. */
async function providerOf (key: string): Promise<Adapter> {
  if (!isCoreProvider(key)) return await host.authentication(key)
  const { passkeyProvider } = await import('#lib/script/passkeys/provider.server.js')
  return passkeyProvider
}

export { PASSKEY_PROVIDER, providerKeys, providerLabel, providerOf }
