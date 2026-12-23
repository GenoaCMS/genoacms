import type { PublicKeyCredentialRequestOptionsJSON } from '@genoacms/contracts/authentication'

// AUTHN-18

type PasskeyAnswer = { outcome: 'answered', credential: unknown } | { outcome: 'unsupported' } | { outcome: 'not-used' }

type BrowserRequest = Parameters<typeof PublicKeyCredential.parseRequestOptionsFromJSON>[0]

const isFunction = (value: unknown): boolean => typeof value === 'function'

const canAsk = (): boolean =>
  isFunction(globalThis.PublicKeyCredential?.parseRequestOptionsFromJSON) && isFunction(navigator.credentials?.get)

async function credentialFor (request: PublicKeyCredentialRequestOptionsJSON, signal: AbortSignal): Promise<Credential | null> {
  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(request as BrowserRequest)
  return await navigator.credentials.get({ publicKey, signal })
}

function answerOf (credential: Credential | null): PasskeyAnswer {
  if (credential === null) return { outcome: 'not-used' }
  const passkey = credential as PublicKeyCredential
  if (!isFunction(passkey.toJSON)) return { outcome: 'unsupported' }
  return { outcome: 'answered', credential: passkey.toJSON() }
}

/** Asks the browser for a passkey (AUTHN-18). Never rejects. */
async function askForPasskey (request: PublicKeyCredentialRequestOptionsJSON, signal: AbortSignal): Promise<PasskeyAnswer> {
  if (!canAsk()) return { outcome: 'unsupported' }
  try {
    return answerOf(await credentialFor(request, signal))
  } catch (error) {
    if (!signal.aborted) console.error(error)
    return { outcome: 'not-used' }
  }
}

export { askForPasskey }
export type { PasskeyAnswer }
