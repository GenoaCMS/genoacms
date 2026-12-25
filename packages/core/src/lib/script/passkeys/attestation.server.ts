import { verifyRegistrationResponse } from '@simplewebauthn/server'
import { isFromForeignFrame, relyingParty } from './relyingParty.server'

// PASSKEYS.KEY-9

/** EdDSA, ES256, RS256, as COSE numbers them. */
const OFFERED_ALGORITHMS = [-8, -7, -257]

type RegistrationResponse = Parameters<typeof verifyRegistrationResponse>[0]['response']

interface CreatedPasskey { id: string, publicKey: string }

async function verifiedPasskey (answer: RegistrationResponse, challenge: string): Promise<CreatedPasskey | undefined> {
  const { origin, domain } = relyingParty()
  const { verified, registrationInfo } = await verifyRegistrationResponse({
    response: answer,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: domain,
    supportedAlgorithmIDs: OFFERED_ALGORITHMS,
    requireUserPresence: true,
    requireUserVerification: true
  })
  if (!verified || registrationInfo === undefined) return undefined
  const { id, publicKey } = registrationInfo.credential
  return id === '' ? undefined : { id, publicKey: Buffer.from(publicKey).toString('base64url') }
}

/** PASSKEYS.KEY-9, 3 and 4. `undefined` whatever is wrong with the answer. Never rejects. */
async function createdPasskey (answer: unknown, challenge: string): Promise<CreatedPasskey | undefined> {
  try {
    const registration = answer as RegistrationResponse
    if (isFromForeignFrame(registration)) return undefined
    return await verifiedPasskey(registration, challenge)
  } catch {
    return undefined
  }
}

export { createdPasskey, OFFERED_ALGORITHMS }
