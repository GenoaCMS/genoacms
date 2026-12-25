import type { PublicKeyCredentialRequestOptionsJSON } from '@genoacms/contracts/authentication'

// CONTRACT.SIGNIN-18, PASSKEYS.KEY-8, PASSKEYS.KEY-9

type PasskeyAnswer = { outcome: 'answered', credential: unknown } | { outcome: 'unsupported' } | { outcome: 'not-used' }

type BrowserRequest = Parameters<typeof PublicKeyCredential.parseRequestOptionsFromJSON>[0]

const isFunction = (value: unknown): boolean => typeof value === 'function'

const canAsk = (): boolean =>
  isFunction(globalThis.PublicKeyCredential?.parseRequestOptionsFromJSON) && isFunction(navigator.credentials?.get)

async function credentialFor (request: PublicKeyCredentialRequestOptionsJSON, signal: AbortSignal): Promise<Credential | null> {
  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(request as BrowserRequest)
  return await navigator.credentials.get({ publicKey, signal })
}

type JsonAnswer = { outcome: 'answered', credential: unknown } | { outcome: 'unsupported' }

function jsonAnswerOf (credential: Credential): JsonAnswer {
  const passkey = credential as PublicKeyCredential
  if (!isFunction(passkey.toJSON)) return { outcome: 'unsupported' }
  return { outcome: 'answered', credential: passkey.toJSON() }
}

const answerOf = (credential: Credential | null): PasskeyAnswer =>
  credential === null ? { outcome: 'not-used' } : jsonAnswerOf(credential)

/** Asks the browser for a passkey (CONTRACT.SIGNIN-18). Never rejects. */
async function askForPasskey (request: PublicKeyCredentialRequestOptionsJSON, signal: AbortSignal): Promise<PasskeyAnswer> {
  if (!canAsk()) return { outcome: 'unsupported' }
  try {
    return answerOf(await credentialFor(request, signal))
  } catch (error) {
    if (!signal.aborted) console.error(error)
    return { outcome: 'not-used' }
  }
}

type CreatedAnswer = JsonAnswer | { outcome: 'already-there' } | { outcome: 'not-created' }

const canCreatePasskey = (): boolean =>
  isFunction(globalThis.PublicKeyCredential?.parseCreationOptionsFromJSON) && isFunction(navigator.credentials?.create)

async function newCredential (options: PublicKeyCredentialCreationOptionsJSON): Promise<Credential | null> {
  const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options)
  return await navigator.credentials.create({ publicKey })
}

const createdAnswerOf = (credential: Credential | null): CreatedAnswer =>
  credential === null ? { outcome: 'not-created' } : jsonAnswerOf(credential)

const refusedAnswerOf = (error: unknown): CreatedAnswer =>
  (error as DOMException | undefined)?.name === 'InvalidStateError' ? { outcome: 'already-there' } : { outcome: 'not-created' }

/** Asks the browser to create a passkey (PASSKEYS.KEY-8, PASSKEYS.KEY-9). Never rejects. */
async function createPasskey (options: PublicKeyCredentialCreationOptionsJSON): Promise<CreatedAnswer> {
  if (!canCreatePasskey()) return { outcome: 'unsupported' }
  try {
    return createdAnswerOf(await newCredential(options))
  } catch (error) {
    console.error(error)
    return refusedAnswerOf(error)
  }
}

export { askForPasskey, canCreatePasskey, createPasskey }
export type { PasskeyAnswer, CreatedAnswer }
