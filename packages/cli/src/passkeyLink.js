import { isCancel, text } from '@clack/prompts'
import { commandUsage } from './help.js'
import { cancelled, requirePasskeys, withCorePasskeys } from './passkeys.js'
import { inTerminal } from './terminal.js'

async function chooseSubject (given) {
  if (given !== undefined) return given
  if (!inTerminal()) throw new Error(`cli/missing-subject\n${commandUsage('passkey-link')}`)
  return await text({ message: 'Whose setup link? (the subject, without passkey:)' })
}

/** CLI.COMMAND-23: `undefined` leaves the email as it is. */
async function chooseEmail ({ subject, email, declared }) {
  if (!declared || !inTerminal()) return undefined
  const answer = await text({ message: `Which email should GenoaCMS show for ${subject}?`, initialValue: email })
  return isCancel(answer) ? answer : answer ?? ''
}

async function makeLink (core, subject) {
  const email = await chooseEmail(await core.describePerson(subject))
  if (isCancel(email)) return cancelled()
  console.log(await core.createSetupLink(subject, email))
}

async function passkeyLink (context) {
  const subject = await chooseSubject(context.target)
  if (isCancel(subject)) return cancelled()
  await requirePasskeys(context)
  await withCorePasskeys(context, async core => await makeLink(core, subject))
}

export default passkeyLink
