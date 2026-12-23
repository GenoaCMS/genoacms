import { isLabel } from '@genoacms/config'
import { recordActivity } from '#lib/script/activity/record.server.js'
import { formatHumanPrincipal } from '#lib/script/authorization/principals.js'
import { PASSKEY_PROVIDER } from '#lib/script/auth/configuredProviders.server.js'
import { createdPasskey, OFFERED_ALGORITHMS } from './attestation.server'
import { personOf, type Passkey, type PasskeyDocument, type Person } from './document'
import { holderOfLink, isToken, setupChallengeOf, tokenHashOf } from './links'
import { knownPerson, type KnownPerson } from './people.server'
import { relyingParty, userHandleOf } from './relyingParty.server'
import { changePasskeys, readPasskeys } from './store.server'

// PKY-8, PKY-9

const TIMEOUT_MS = 300_000

type SetupPage =
  | { kind: 'open', person: string, options: PublicKeyCredentialCreationOptionsJSON }
  | { kind: 'invalid-link' }
  | { kind: 'unavailable' }

type SetupRefusal = 'invalid-link' | 'invalid-name' | 'not-accepted' | 'unavailable'

interface ValidLink { token: string, document: PasskeyDocument, person: KnownPerson }

interface Submitted { token: unknown, name: unknown, credential: unknown }

class Refused extends Error {
  constructor (readonly refusal: SetupRefusal) {
    super(`passkeys/${refusal}`)
  }
}

function logFailure (error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`[genoacms:passkeys] the setup page failed: ${message}`)
}

// PKY-8
async function validLink (token: unknown): Promise<ValidLink | undefined> {
  if (!isToken(token)) return undefined
  const document = await readPasskeys()
  const subject = holderOfLink(document, tokenHashOf(token), Date.now())
  if (subject === undefined) return undefined
  const person = await knownPerson(document, subject)
  return person === undefined ? undefined : { token, document, person }
}

const shownNameOf = ({ subject, email }: KnownPerson): string => email || subject

// PKY-8
function creationOptions ({ token, document, person }: ValidLink): PublicKeyCredentialCreationOptionsJSON {
  const { subject } = person
  const shown = shownNameOf(person)
  const held = personOf(document, subject)?.passkeys ?? []
  return {
    rp: { id: relyingParty().domain, name: 'GenoaCMS' },
    user: { id: userHandleOf(subject), name: shown, displayName: shown },
    challenge: setupChallengeOf(token),
    pubKeyCredParams: OFFERED_ALGORITHMS.map(alg => ({ type: 'public-key', alg })),
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: held.map(({ id }) => ({ id, type: 'public-key' })),
    attestation: 'none',
    timeout: TIMEOUT_MS
  }
}

const openPage = (link: ValidLink): SetupPage =>
  ({ kind: 'open', person: shownNameOf(link.person), options: creationOptions(link) })

/** PKY-8 */
async function openSetup (token: unknown): Promise<SetupPage> {
  try {
    const link = await validLink(token)
    return link === undefined ? { kind: 'invalid-link' } : openPage(link)
  } catch (error) {
    logFailure(error)
    return { kind: 'unavailable' }
  }
}

// PKY-1
function deviceName (name: unknown): string {
  const trimmed = typeof name === 'string' ? name.trim() : undefined
  if (!isLabel(trimmed)) throw new Refused('invalid-name')
  return trimmed
}

const isTaken = (document: PasskeyDocument, id: string): boolean =>
  Object.values(document.people).some(({ passkeys }) => passkeys.some(passkey => passkey.id === id))

// PKY-9, 2 to 5
async function submittedPasskey ({ token, document }: ValidLink, { name, credential }: Submitted): Promise<Passkey> {
  const label = deviceName(name)
  const created = await createdPasskey(credential, setupChallengeOf(token))
  if (created === undefined || isTaken(document, created.id)) throw new Refused('not-accepted')
  return { ...created, name: label, addedAt: Date.now() }
}

const withoutLink = ({ link: _used, ...person }: Person): Person => person

// PKY-2, PKY-9
function withPasskey (document: PasskeyDocument, { token, person: { subject } }: ValidLink, passkey: Passkey): PasskeyDocument {
  if (holderOfLink(document, tokenHashOf(token), Date.now()) !== subject) throw new Refused('invalid-link')
  if (isTaken(document, passkey.id)) throw new Refused('not-accepted')
  const person = withoutLink(personOf(document, subject)!)
  const added = { ...person, passkeys: [...person.passkeys, passkey] }
  return { ...document, people: { ...document.people, [subject]: added } }
}

function refusalOf (error: unknown): SetupRefusal {
  if (error instanceof Refused) return error.refusal
  logFailure(error)
  return 'unavailable'
}

async function storedUnlessRefused (link: ValidLink, submitted: Submitted): Promise<SetupRefusal | undefined> {
  try {
    const passkey = await submittedPasskey(link, submitted)
    await changePasskeys(document => withPasskey(document, link, passkey))
    return undefined
  } catch (error) {
    return refusalOf(error)
  }
}

// ACT-1, ACT-6
async function recordAddition ({ subject, email }: KnownPerson, address: string, refusal?: SetupRefusal): Promise<void> {
  if (refusal === 'invalid-link') return
  const account = formatHumanPrincipal(PASSKEY_PROVIDER, subject)
  await recordActivity(
    { kind: 'person', subject: account, email, address },
    'passkey.add',
    { account },
    refusal === undefined ? 'succeeded' : 'failed',
    refusal === undefined ? undefined : `passkeys/${refusal}`
  )
}

async function addThrough (link: ValidLink, submitted: Submitted, address: string): Promise<SetupRefusal | undefined> {
  const refusal = await storedUnlessRefused(link, submitted)
  await recordAddition(link.person, address, refusal)
  return refusal
}

/** PKY-9, ACT-1. `undefined` when the passkey was added. */
async function addPasskey (submitted: Submitted, address: string): Promise<SetupRefusal | undefined> {
  try {
    const link = await validLink(submitted.token)
    return link === undefined ? 'invalid-link' : await addThrough(link, submitted, address)
  } catch (error) {
    logFailure(error)
    return 'unavailable'
  }
}

export { openSetup, addPasskey }
export type { SetupPage, SetupRefusal }
