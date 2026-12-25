import { confirm, isCancel, log, outro } from '@clack/prompts'
import { cancelled, requirePasskeys, withCorePasskeys } from './passkeys.js'

function warn () {
  log.warn('Resetting the passkeys will end:')
  log.message('  - every passkey')
  log.message('  - every open setup link')
  log.message('  - every session signed in with a passkey')
}

/** CLI.COMMAND-24 */
async function passkeyReset (context) {
  await requirePasskeys(context)
  warn()
  const proceed = await confirm({ message: 'Reset the passkeys?', initialValue: false })
  if (isCancel(proceed) || proceed !== true) return cancelled()
  await withCorePasskeys(context, async core => await core.resetPasskeys())
  outro('The passkeys are reset. Make new setup links with genoa passkey-link.')
}

export default passkeyReset
