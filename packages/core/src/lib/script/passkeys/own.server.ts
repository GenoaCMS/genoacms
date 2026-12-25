import { recordChange } from '#lib/script/activity/record.server.js'
import type { OwnSession } from '#lib/script/auth/auth.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { parsePrincipalKey } from '#lib/script/authorization/principals.js'
import { messageOf } from '#lib/script/utils.js'
import { creationOptions, Refused, submittedPasskey, withPasskey } from './creation.server'
import { personOf, type Passkey, type PasskeyDocument } from './document'
import { addChallengeOf } from './key.server'
import { hasEnded } from './provider.server'
import type { SetupRefusal } from './setup.server'
import { changePasskeys, ENDS_AHEAD_MS, readPasskeys } from './store.server'

// PASSKEYS.KEY-11 to PASSKEYS.KEY-13, ACTIVITY.RECORD-1, ACTIVITY.RECORD-6

const RECENT_MS = 600_000

interface OwnPasskeys {
  passkeys: Array<{ id: string, name: string, addedAt: number }>
  recent: boolean
  options?: PublicKeyCredentialCreationOptionsJSON
}

type AddRefusal = Exclude<SetupRefusal, 'invalid-link'> | 'sign-in-again'

interface Submitted { name: unknown, credential: unknown }

const ownerOf = (ctx: AuthContext): string => parsePrincipalKey(ctx.subject)!.subject

const passkeysOf = (document: PasskeyDocument, subject: string): Passkey[] =>
  personOf(document, subject)?.passkeys ?? []

// PASSKEYS.KEY-13
const begunLately = (session: OwnSession | undefined, now: number): OwnSession | undefined =>
  session !== undefined && now - session.beganAt < RECENT_MS ? session : undefined

// PASSKEYS.KEY-13
function recentSession (document: PasskeyDocument, subject: string, session: OwnSession | undefined): OwnSession | undefined {
  const begun = begunLately(session, Date.now())
  return begun !== undefined && !hasEnded(document, subject, begun.beganAt) ? begun : undefined
}

const signInAgain = (): Refused<AddRefusal> => new Refused('sign-in-again')

// PASSKEYS.KEY-13
function refuseUnlessRecent (document: PasskeyDocument, subject: string, session: OwnSession | undefined): void {
  if (recentSession(document, subject, session) === undefined) throw signInAgain()
}

// PASSKEYS.KEY-12
const ownOptions = async (ctx: AuthContext, subject: string, held: Passkey[], session: OwnSession): Promise<PublicKeyCredentialCreationOptionsJSON> =>
  creationOptions({ subject, shownName: ctx.email || subject, held, challenge: await addChallengeOf(session.id) })

/** PASSKEYS.KEY-12, PASSKEYS.KEY-13. Rejects when the document cannot be read. */
async function readOwnPasskeys (ctx: AuthContext, session: OwnSession | undefined): Promise<OwnPasskeys> {
  const subject = ownerOf(ctx)
  const document = await readPasskeys()
  const held = passkeysOf(document, subject)
  const passkeys = held.map(({ id, name, addedAt }) => ({ id, name, addedAt }))
  const recent = recentSession(document, subject, session)
  if (recent === undefined) return { passkeys, recent: false }
  return { passkeys, recent: true, options: await ownOptions(ctx, subject, held, recent) }
}

// PASSKEYS.KEY-12, PASSKEYS.KEY-13
async function storedOwnPasskey (subject: string, session: OwnSession | undefined, submitted: Submitted): Promise<void> {
  const begun = begunLately(session, Date.now())
  if (begun === undefined) throw signInAgain()
  const passkey = await submittedPasskey(submitted, await addChallengeOf(begun.id))
  await changePasskeys(document => {
    refuseUnlessRecent(document, subject, begun)
    return withPasskey(document, subject, passkey)
  })
}

function refusalOf (error: unknown): AddRefusal {
  if (error instanceof Refused) return error.refusal as AddRefusal
  console.error(`[genoacms:passkeys] the passkey could not be added: ${messageOf(error)}`)
  return 'unavailable'
}

/** PASSKEYS.KEY-12, PASSKEYS.KEY-13. `undefined` when the passkey was added. */
async function addOwnPasskey (ctx: AuthContext, session: OwnSession | undefined, submitted: Submitted): Promise<AddRefusal | undefined> {
  const target = { account: ctx.subject }
  try {
    await recordChange(ctx, 'passkey.add', target, target, async () =>
      await storedOwnPasskey(ownerOf(ctx), session, submitted))
    return undefined
  } catch (error) {
    return refusalOf(error)
  }
}

// PASSKEYS.KEY-11
function removablePasskey (document: PasskeyDocument, subject: string, id: string): Passkey {
  const passkeys = passkeysOf(document, subject)
  const passkey = passkeys.find(candidate => candidate.id === id)
  if (passkey === undefined) throw new Error('passkeys/not-found')
  if (passkeys.length === 1) throw new Error('passkeys/last-passkey')
  return passkey
}

// PASSKEYS.KEY-11, PASSKEYS.KEY-6
function withoutPasskey (document: PasskeyDocument, subject: string, id: string): PasskeyDocument {
  const { link: _open, ...person } = personOf(document, subject)!
  const passkeys = person.passkeys.filter(passkey => passkey.id !== id)
  const signedOut = { ...person, passkeys, endedAt: Date.now() + ENDS_AHEAD_MS }
  return { ...document, people: { ...document.people, [subject]: signedOut } }
}

// PASSKEYS.KEY-11, PASSKEYS.KEY-13
async function removedName (subject: string, session: OwnSession | undefined, id: string): Promise<string> {
  let name = ''
  await changePasskeys(document => {
    refuseUnlessRecent(document, subject, session)
    name = removablePasskey(document, subject, id).name
    return withoutPasskey(document, subject, id)
  })
  return name
}

/** PASSKEYS.KEY-11, PASSKEYS.KEY-13 */
async function removeOwnPasskey (ctx: AuthContext, session: OwnSession | undefined, id: string): Promise<void> {
  const account = ctx.subject
  await recordChange(ctx, 'passkey.remove', name => ({ account, passkey: name }), { account }, async () =>
    await removedName(ownerOf(ctx), session, id))
}

export { readOwnPasskeys, addOwnPasskey, removeOwnPasskey }
export type { OwnPasskeys, AddRefusal }
