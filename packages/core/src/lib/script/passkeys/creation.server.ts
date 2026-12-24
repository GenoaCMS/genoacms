import { createdPasskey, OFFERED_ALGORITHMS } from './attestation.server'
import { deviceNameOf } from './deviceName'
import { personOf, type Passkey, type PasskeyDocument } from './document'
import { relyingParty, userHandleOf } from './relyingParty.server'

// PKY-8, PKY-9, PKY-12

const TIMEOUT_MS = 300_000

interface Creation { subject: string, shownName: string, held: Passkey[], challenge: string }

/** A passkey that is not added, and why. */
class Refused<Refusal extends string = string> extends Error {
  constructor (readonly refusal: Refusal) {
    super(`passkeys/${refusal}`)
  }
}

// PKY-8
function creationOptions ({ subject, shownName, held, challenge }: Creation): PublicKeyCredentialCreationOptionsJSON {
  return {
    rp: { id: relyingParty().domain, name: 'GenoaCMS' },
    user: { id: userHandleOf(subject), name: shownName, displayName: shownName },
    challenge,
    pubKeyCredParams: OFFERED_ALGORITHMS.map(alg => ({ type: 'public-key', alg })),
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: held.map(({ id }) => ({ id, type: 'public-key' })),
    attestation: 'none',
    timeout: TIMEOUT_MS
  }
}

// PKY-1
function acceptedName (name: unknown): string {
  const accepted = deviceNameOf(name)
  if (accepted === undefined) throw new Refused('invalid-name')
  return accepted
}

// PKY-9, 2 to 4
async function submittedPasskey ({ name, credential }: { name: unknown, credential: unknown }, challenge: string): Promise<Passkey> {
  const label = acceptedName(name)
  const created = await createdPasskey(credential, challenge)
  if (created === undefined) throw new Refused('not-accepted')
  return { ...created, name: label, addedAt: Date.now() }
}

const isTaken = (document: PasskeyDocument, id: string): boolean =>
  Object.values(document.people).some(({ passkeys }) => passkeys.some(passkey => passkey.id === id))

// PKY-9, 5
function withPasskey (document: PasskeyDocument, subject: string, passkey: Passkey): PasskeyDocument {
  if (isTaken(document, passkey.id)) throw new Refused('not-accepted')
  const person = personOf(document, subject) ?? { passkeys: [] }
  const added = { ...person, passkeys: [...person.passkeys, passkey] }
  return { ...document, people: { ...document.people, [subject]: added } }
}

export { creationOptions, submittedPasskey, withPasskey, Refused }
