import { verifyAuthenticationResponse } from '@simplewebauthn/server'
import type { AuthenticationResponseJSON } from '@genoacms/contracts/authentication'
import { isFromForeignFrame, relyingParty, userHandleOf } from './relyingParty.server'
import type { Passkey, PasskeyDocument } from './document'

// PKY-5

interface AnsweringPerson { subject: string, passkey: Passkey }

function holderOf (document: PasskeyDocument, id: string): AnsweringPerson | undefined {
  for (const [subject, { passkeys }] of Object.entries(document.people)) {
    const passkey = passkeys.find(candidate => candidate.id === id)
    if (passkey !== undefined) return { subject, passkey }
  }
  return undefined
}

async function isSigned (credential: AuthenticationResponseJSON, { id, publicKey }: Passkey, challenge: string): Promise<boolean> {
  const { origin, domain } = relyingParty()
  const { verified } = await verifyAuthenticationResponse({
    response: credential as Parameters<typeof verifyAuthenticationResponse>[0]['response'],
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: domain,
    credential: { id, publicKey: new Uint8Array(Buffer.from(publicKey, 'base64url')), counter: 0 },
    requireUserVerification: true
  })
  return verified
}

async function personWhoSigned (document: PasskeyDocument, credential: AuthenticationResponseJSON, challenge: string): Promise<AnsweringPerson | undefined> {
  const holder = holderOf(document, credential.id)
  if (holder === undefined || credential.response.userHandle !== userHandleOf(holder.subject)) return undefined
  if (isFromForeignFrame(credential)) return undefined
  return await isSigned(credential, holder.passkey, challenge) ? holder : undefined
}

/** PKY-5, 1 to 5. `undefined` whatever is wrong with the credential. Never rejects. */
async function answeringPerson (document: PasskeyDocument, credential: unknown, challenge: string): Promise<AnsweringPerson | undefined> {
  try {
    return await personWhoSigned(document, credential as AuthenticationResponseJSON, challenge)
  } catch {
    return undefined
  }
}

export { answeringPerson }
export type { AnsweringPerson }
