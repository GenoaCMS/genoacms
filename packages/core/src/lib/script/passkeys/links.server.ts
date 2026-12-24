import { randomBytes } from 'node:crypto'
import { host } from '#lib/script/host.server.js'
import { personOf, type PasskeyDocument } from './document'
import { LINK_LIFETIME_MS, tokenHashOf } from './links'
import { knownPerson, type KnownPerson } from './people.server'
import { relyingParty } from './relyingParty.server'
import { changePasskeys, readPasskeys } from './store.server'

// PKY-7

const TOKEN_BYTES = 32

/** What the CLI shows before it asks. Rejects as `createSetupLink` does. */
async function describePerson (subject: string): Promise<KnownPerson> {
  if (host.passkeys === undefined) throw new Error('passkeys/not-configured')
  const person = await knownPerson(await readPasskeys(), subject)
  if (person === undefined) throw new Error(`passkeys/unknown-person: ${subject}`)
  return person
}

function withLink (document: PasskeyDocument, { subject, declared }: KnownPerson, token: string, email?: string): PasskeyDocument {
  const person = personOf(document, subject) ?? { passkeys: [] }
  const shown = declared && email !== undefined ? { email } : {}
  const link = { tokenHash: tokenHashOf(token), expiresAt: Date.now() + LINK_LIFETIME_MS }
  return { ...document, people: { ...document.people, [subject]: { ...person, ...shown, link } } }
}

/** PKY-7. Gives the address. `email` is stored for a declared person, and ignored for any other. `permit` gets the document that is changed, and throws to refuse (PKY-13). */
async function createSetupLink (
  subject: string,
  email?: string,
  permit: (document: PasskeyDocument) => void = () => {}
): Promise<string> {
  const person = await describePerson(subject)
  const token = randomBytes(TOKEN_BYTES).toString('base64url')
  await changePasskeys(document => {
    permit(document)
    return withLink(document, person, token, email)
  })
  return `${relyingParty().origin}/passkey#${token}`
}

export { describePerson, createSetupLink }
