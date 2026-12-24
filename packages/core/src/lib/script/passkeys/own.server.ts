import { recordChange } from '#lib/script/activity/record.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { parsePrincipalKey } from '#lib/script/authorization/principals.js'
import { personOf, type Passkey, type PasskeyDocument } from './document'
import { createSetupLink } from './links.server'
import { hasEnded } from './provider.server'
import { changePasskeys, ENDS_AHEAD_MS, readPasskeys } from './store.server'

// PKY-11 to PKY-13

const RECENT_MS = 600_000

interface OwnPasskeys { passkeys: Array<{ id: string, name: string, addedAt: number }>, recent: boolean }

const ownerOf = (ctx: AuthContext): string => parsePrincipalKey(ctx.subject)!.subject

const passkeysOf = (document: PasskeyDocument, subject: string): Passkey[] =>
  personOf(document, subject)?.passkeys ?? []

// PKY-13
const isRecentSession = (document: PasskeyDocument, subject: string, beganAt: number | undefined, now: number): boolean =>
  beganAt !== undefined && now - beganAt < RECENT_MS && !hasEnded(document, subject, beganAt)

// PKY-13
function refuseUnlessRecent (document: PasskeyDocument, subject: string, beganAt: number | undefined): void {
  if (!isRecentSession(document, subject, beganAt, Date.now())) throw new Error('passkeys/sign-in-again')
}

/** PKY-12, PKY-13. Rejects when the document cannot be read. */
async function readOwnPasskeys (ctx: AuthContext, beganAt: number | undefined): Promise<OwnPasskeys> {
  const subject = ownerOf(ctx)
  const document = await readPasskeys()
  return {
    passkeys: passkeysOf(document, subject).map(({ id, name, addedAt }) => ({ id, name, addedAt })),
    recent: isRecentSession(document, subject, beganAt, Date.now())
  }
}

/** PKY-12, PKY-13. Gives the address. */
async function createOwnSetupLink (ctx: AuthContext, beganAt: number | undefined): Promise<string> {
  const subject = ownerOf(ctx)
  const target = { account: ctx.subject }
  return await recordChange(ctx, 'passkey.link', target, target, async () =>
    await createSetupLink(subject, undefined, document => { refuseUnlessRecent(document, subject, beganAt) }))
}

// PKY-11
function removablePasskey (document: PasskeyDocument, subject: string, id: string): Passkey {
  const passkeys = passkeysOf(document, subject)
  const passkey = passkeys.find(candidate => candidate.id === id)
  if (passkey === undefined) throw new Error('passkeys/not-found')
  if (passkeys.length === 1) throw new Error('passkeys/last-passkey')
  return passkey
}

// PKY-11, PKY-6
function withoutPasskey (document: PasskeyDocument, subject: string, id: string): PasskeyDocument {
  const { link: _open, ...person } = personOf(document, subject)!
  const passkeys = person.passkeys.filter(passkey => passkey.id !== id)
  const signedOut = { ...person, passkeys, endedAt: Date.now() + ENDS_AHEAD_MS }
  return { ...document, people: { ...document.people, [subject]: signedOut } }
}

// PKY-11, PKY-13
async function removedName (subject: string, beganAt: number | undefined, id: string): Promise<string> {
  let name = ''
  await changePasskeys(document => {
    refuseUnlessRecent(document, subject, beganAt)
    name = removablePasskey(document, subject, id).name
    return withoutPasskey(document, subject, id)
  })
  return name
}

/** PKY-11, PKY-13 */
async function removeOwnPasskey (ctx: AuthContext, beganAt: number | undefined, id: string): Promise<void> {
  const account = ctx.subject
  await recordChange(ctx, 'passkey.remove', name => ({ account, passkey: name }), { account }, async () =>
    await removedName(ownerOf(ctx), beganAt, id))
}

export { readOwnPasskeys, createOwnSetupLink, removeOwnPasskey }
export type { OwnPasskeys }
