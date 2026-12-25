import { recordActivity } from '#lib/script/activity/record.server.js'
import { formatHumanPrincipal } from '#lib/script/authorization/principals.js'
import { PASSKEY_PROVIDER } from '#lib/script/auth/configuredProviders.server.js'
import { messageOf } from '#lib/script/utils.js'
import { creationOptions, Refused, submittedPasskey, withPasskey } from './creation.server'
import { personOf, type Passkey, type PasskeyDocument } from './document'
import { holderOfLink, isToken, setupChallengeOf, tokenHashOf } from './links'
import { knownPerson, type KnownPerson } from './people.server'
import { changePasskeys, readPasskeys } from './store.server'

// PASSKEYS.KEY-8, PASSKEYS.KEY-9

type SetupPage =
  | { kind: 'open', person: string, options: PublicKeyCredentialCreationOptionsJSON }
  | { kind: 'invalid-link' }
  | { kind: 'unavailable' }

type SetupRefusal = 'invalid-link' | 'invalid-name' | 'not-accepted' | 'unavailable'

interface ValidLink { token: string, document: PasskeyDocument, person: KnownPerson }

interface Submitted { token: unknown, name: unknown, credential: unknown }

function logFailure (error: unknown): void {
  console.error(`[genoacms:passkeys] the setup page failed: ${messageOf(error)}`)
}

// PASSKEYS.KEY-8
async function validLink (token: unknown): Promise<ValidLink | undefined> {
  if (!isToken(token)) return undefined
  const document = await readPasskeys()
  const subject = holderOfLink(document, tokenHashOf(token), Date.now())
  if (subject === undefined) return undefined
  const person = await knownPerson(document, subject)
  return person === undefined ? undefined : { token, document, person }
}

const shownNameOf = ({ subject, email }: KnownPerson): string => email || subject

// PASSKEYS.KEY-8
const optionsOf = ({ token, document, person }: ValidLink): PublicKeyCredentialCreationOptionsJSON =>
  creationOptions({
    subject: person.subject,
    shownName: shownNameOf(person),
    held: personOf(document, person.subject)?.passkeys ?? [],
    challenge: setupChallengeOf(token)
  })

const openPage = (link: ValidLink): SetupPage =>
  ({ kind: 'open', person: shownNameOf(link.person), options: optionsOf(link) })

/** PASSKEYS.KEY-8 */
async function openSetup (token: unknown): Promise<SetupPage> {
  try {
    const link = await validLink(token)
    return link === undefined ? { kind: 'invalid-link' } : openPage(link)
  } catch (error) {
    logFailure(error)
    return { kind: 'unavailable' }
  }
}

// PASSKEYS.KEY-9
function withoutLink (document: PasskeyDocument, subject: string): PasskeyDocument {
  const { link: _used, ...person } = personOf(document, subject)!
  return { ...document, people: { ...document.people, [subject]: person } }
}

// PASSKEYS.KEY-2, PASSKEYS.KEY-9
function withPasskeyOfLink (document: PasskeyDocument, { token, person: { subject } }: ValidLink, passkey: Passkey): PasskeyDocument {
  if (holderOfLink(document, tokenHashOf(token), Date.now()) !== subject) throw new Refused('invalid-link')
  return withoutLink(withPasskey(document, subject, passkey), subject)
}

function refusalOf (error: unknown): SetupRefusal {
  if (error instanceof Refused) return error.refusal as SetupRefusal
  logFailure(error)
  return 'unavailable'
}

async function storedUnlessRefused (link: ValidLink, submitted: Submitted): Promise<SetupRefusal | undefined> {
  try {
    const passkey = await submittedPasskey(submitted, setupChallengeOf(link.token))
    await changePasskeys(document => withPasskeyOfLink(document, link, passkey))
    return undefined
  } catch (error) {
    return refusalOf(error)
  }
}

// ACTIVITY.RECORD-1, ACTIVITY.RECORD-6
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

/** PASSKEYS.KEY-9, ACTIVITY.RECORD-1. `undefined` when the passkey was added. */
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
