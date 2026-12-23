import { randomBytes } from 'node:crypto'
import type { Adapter, Challenge, Identity, Rejection, Submission } from '@genoacms/contracts/authentication'
import { lookUpAccount, type AccountLookup } from '#lib/script/authorization/resolution.server.js'
import { formatHumanPrincipal } from '#lib/script/authorization/principals.js'
import { PASSKEY_PROVIDER } from '#lib/script/auth/configuredProviders.server.js'
import { answeringPerson, relyingParty } from './assertion.server'
import { personOf, type PasskeyDocument, type Person } from './document'
import { readPasskeys } from './store.server'

// PKY-4 to PKY-6

const CHALLENGE_BYTES = 32
const TIMEOUT_MS = 300_000
const OPTION = 'passkey'

const unavailable = (reason: string): Error => new Error(`authentication/passkeys-unavailable: ${reason}`)

async function readDocument (): Promise<PasskeyDocument> {
  try {
    return await readPasskeys()
  } catch (error) {
    throw unavailable(error instanceof Error ? error.message : String(error))
  }
}

// PKY-4
async function accountOf (subject: string): Promise<Exclude<AccountLookup, { known: 'cannot-be-told' }>> {
  const account = await lookUpAccount(formatHumanPrincipal(PASSKEY_PROVIDER, subject))
  if (account.known === 'cannot-be-told') throw unavailable(account.reason)
  return account
}

// PKY-4
async function identityOf (subject: string, person: Person | undefined): Promise<Identity | null> {
  const account = await accountOf(subject)
  if (!account.known) return null
  return { subject, email: account.declared ? person?.email ?? '' : account.email }
}

// PKY-5
function passkeyRequest (): Challenge {
  const state = randomBytes(CHALLENGE_BYTES).toString('base64url')
  const request = { challenge: state, rpId: relyingParty().domain, userVerification: 'required' as const, timeout: TIMEOUT_MS }
  return { options: [{ id: OPTION, label: 'Use a passkey', step: { kind: 'webauthn', request } }], state }
}

async function signedIn (credential: unknown, challenge: string): Promise<Identity | Rejection> {
  const document = await readDocument()
  const answering = await answeringPerson(document, credential, challenge)
  const identity = answering === undefined ? null : await identityOf(answering.subject, personOf(document, answering.subject))
  return identity ?? { rejected: 'credentials' }
}

// PKY-6
async function identityWithPasskey (document: PasskeyDocument, subject: string): Promise<Identity | null> {
  const person = personOf(document, subject)
  if (person === undefined || person.passkeys.length === 0) return null
  return await identityOf(subject, person)
}

/** PKY-4 to PKY-6. */
const passkeyProvider: Adapter = {
  signIn: [{ id: OPTION, label: 'Sign in with a passkey', step: { kind: 'form', fields: [] } }],
  respond: async ({ state, credential }: Submission) =>
    state === undefined ? passkeyRequest() : await signedIn(credential, state),
  getIdentity: async (subject: string) => await identityWithPasskey(await readDocument(), subject)
}

const endedBy = (beganAt: number, endedAt: number | undefined): boolean => endedAt !== undefined && beganAt <= endedAt

const hasEnded = (document: PasskeyDocument, subject: string, beganAt: number): boolean =>
  endedBy(beganAt, document.endedAt) || endedBy(beganAt, personOf(document, subject)?.endedAt)

/** PKY-6. `null` also for a session that has ended. Reads the document once. */
async function renewedIdentity (subject: string, beganAt: number): Promise<Identity | null> {
  const document = await readDocument()
  return hasEnded(document, subject, beganAt) ? null : await identityWithPasskey(document, subject)
}

export { passkeyProvider, renewedIdentity }
