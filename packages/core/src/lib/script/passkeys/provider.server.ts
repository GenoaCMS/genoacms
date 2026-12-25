import { randomBytes } from 'node:crypto'
import type { Adapter, Challenge, Identity, Rejection, Submission } from '@genoacms/contracts/authentication'
import { messageOf } from '#lib/script/utils.js'
import { answeringPerson } from './assertion.server'
import { personOf, type PasskeyDocument } from './document'
import { knownPerson, PersonUnknowableError, type KnownPerson } from './people.server'
import { relyingParty } from './relyingParty.server'
import { readPasskeys } from './store.server'

// PASSKEYS.KEY-4 to PASSKEYS.KEY-6

const CHALLENGE_BYTES = 32
const TIMEOUT_MS = 300_000
const OPTION = 'passkey'

const unavailable = (reason: string): Error => new Error(`authentication/passkeys-unavailable: ${reason}`)

async function readDocument (): Promise<PasskeyDocument> {
  try {
    return await readPasskeys()
  } catch (error) {
    throw unavailable(messageOf(error))
  }
}

// PASSKEYS.KEY-4
async function providerPerson (document: PasskeyDocument, subject: string): Promise<KnownPerson | undefined> {
  try {
    return await knownPerson(document, subject)
  } catch (error) {
    if (error instanceof PersonUnknowableError) throw unavailable(error.reason)
    throw error
  }
}

// PASSKEYS.KEY-4
async function identityOf (document: PasskeyDocument, subject: string): Promise<Identity | null> {
  const person = await providerPerson(document, subject)
  return person === undefined ? null : { subject, email: person.email }
}

// PASSKEYS.KEY-5
function passkeyRequest (): Challenge {
  const state = randomBytes(CHALLENGE_BYTES).toString('base64url')
  const request = { challenge: state, rpId: relyingParty().domain, userVerification: 'required' as const, timeout: TIMEOUT_MS }
  return { options: [{ id: OPTION, label: 'Use a passkey', step: { kind: 'webauthn', request } }], state }
}

async function signedIn (credential: unknown, challenge: string): Promise<Identity | Rejection> {
  const document = await readDocument()
  const answering = await answeringPerson(document, credential, challenge)
  const identity = answering === undefined ? null : await identityOf(document, answering.subject)
  return identity ?? { rejected: 'credentials' }
}

// PASSKEYS.KEY-6
async function identityWithPasskey (document: PasskeyDocument, subject: string): Promise<Identity | null> {
  const person = personOf(document, subject)
  if (person === undefined || person.passkeys.length === 0) return null
  return await identityOf(document, subject)
}

/** PASSKEYS.KEY-4 to PASSKEYS.KEY-6. */
const passkeyProvider: Adapter = {
  signIn: [{ id: OPTION, label: 'Sign in with a passkey', step: { kind: 'form', fields: [] } }],
  respond: async ({ state, credential }: Submission) =>
    state === undefined ? passkeyRequest() : await signedIn(credential, state),
  getIdentity: async (subject: string) => await identityWithPasskey(await readDocument(), subject)
}

const endedBy = (beganAt: number, endedAt: number | undefined): boolean => endedAt !== undefined && beganAt <= endedAt

const hasEnded = (document: PasskeyDocument, subject: string, beganAt: number): boolean =>
  endedBy(beganAt, document.endedAt) || endedBy(beganAt, personOf(document, subject)?.endedAt)

/** PASSKEYS.KEY-6. `null` also for a session that has ended. Reads the document once. */
async function renewedIdentity (subject: string, beganAt: number): Promise<Identity | null> {
  const document = await readDocument()
  return hasEnded(document, subject, beganAt) ? null : await identityWithPasskey(document, subject)
}

export { passkeyProvider, renewedIdentity, hasEnded }
