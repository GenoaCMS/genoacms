import { outro } from '@clack/prompts'
import { loadConfig } from '@genoacms/config/load'
import { genoaEnvironment } from './environment.js'
import { runCoreScript } from './vite.js'

/** CLI-23, CLI-24 */
async function requirePasskeys ({ root, file, mode }) {
  const { config } = await loadConfig({ root, file, mode })
  if (config.authentication?.passkeys === undefined) throw new Error('passkeys/not-configured')
}

/** Calls `use` with core's passkey functions, as CLI-9 runs its script. */
async function withCorePasskeys ({ root, file, coreDir, mode }, use) {
  await runCoreScript(coreDir, 'scripts/passkeys.ts', genoaEnvironment({ root, file, mode }), use)
}

const cancelled = () => outro('Cancelled. Nothing was changed.')

export { requirePasskeys, withCorePasskeys, cancelled }
