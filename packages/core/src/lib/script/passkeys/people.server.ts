import { lookUpAccount } from '#lib/script/authorization/resolution.server.js'
import { formatHumanPrincipal } from '#lib/script/authorization/principals.js'
import { PASSKEY_PROVIDER } from '#lib/script/auth/configuredProviders.server.js'
import { personOf, type PasskeyDocument } from './document'

// PASSKEYS.KEY-4

type KnownPerson = { subject: string, email: string, declared: boolean }

/** `message` is `passkeys/unavailable: <reason>`. */
class PersonUnknowableError extends Error {
  constructor (readonly reason: string) {
    super(`passkeys/unavailable: ${reason}`)
    this.name = 'PersonUnknowableError'
  }
}

/** PASSKEYS.KEY-4. `undefined` for somebody who is not known. Rejects with `passkeys/unavailable: <reason>` when that cannot be told. */
async function knownPerson (document: PasskeyDocument, subject: string): Promise<KnownPerson | undefined> {
  const account = await lookUpAccount(formatHumanPrincipal(PASSKEY_PROVIDER, subject))
  if (account.known === 'cannot-be-told') throw new PersonUnknowableError(account.reason)
  if (!account.known) return undefined
  const email = account.declared ? personOf(document, subject)?.email ?? '' : account.email
  return { subject, email, declared: account.declared }
}

export { knownPerson, PersonUnknowableError }
export type { KnownPerson }
