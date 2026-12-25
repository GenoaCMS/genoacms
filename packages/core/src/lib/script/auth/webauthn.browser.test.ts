import { describe, it, expect, vi, afterEach } from 'vitest'
import { cdp } from 'vitest/browser'

const modulePath = './webauthn'
const webauthnModule = async () => await import(/* @vite-ignore */ modulePath)

interface DevTools { send: <Answer = void>(method: string, params?: object) => Promise<Answer> }

const AUTHENTICATOR = {
  protocol: 'ctap2',
  transport: 'internal',
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true
}

const REQUEST = { challenge: 'dGhlLWNoYWxsZW5nZS1vZi10aGlzLXRlc3Q', rpId: 'localhost' }

const toBase64 = (bytes: ArrayBuffer | Uint8Array): string => btoa(String.fromCharCode(...new Uint8Array(bytes)))

const toBase64Url = (base64: string): string => base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

const fromBase64Url = (text: string): string => atob(text.replaceAll('-', '+').replaceAll('_', '/'))

const devTools = (): DevTools => cdp() as unknown as DevTools

const restored: Array<() => unknown> = []

function replaceMember (holder: object, name: string, value: unknown): void {
  const own = Object.getOwnPropertyDescriptor(holder, name)
  Object.defineProperty(holder, name, { configurable: true, writable: true, value })
  restored.push(() => {
    if (own === undefined) Reflect.deleteProperty(holder, name)
    else Object.defineProperty(holder, name, own)
  })
}

async function privateKey (): Promise<string> {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])
  return toBase64(await crypto.subtle.exportKey('pkcs8', privateKey))
}

async function authenticatorWithPasskey (changed: Partial<typeof AUTHENTICATOR> = {}): Promise<{ authenticatorId: string, passkeyId: string }> {
  await devTools().send('WebAuthn.enable')
  const options = { ...AUTHENTICATOR, ...changed }
  const { authenticatorId } = await devTools().send<{ authenticatorId: string }>('WebAuthn.addVirtualAuthenticator', { options })
  restored.push(async () => { await devTools().send('WebAuthn.removeVirtualAuthenticator', { authenticatorId }) })
  const credentialId = toBase64(crypto.getRandomValues(new Uint8Array(32)))
  const userHandle = toBase64(crypto.getRandomValues(new Uint8Array(16)))
  const credential = { credentialId, userHandle, isResidentCredential: true, rpId: 'localhost', privateKey: await privateKey(), signCount: 0 }
  await devTools().send('WebAuthn.addCredential', { authenticatorId, credential })
  return { authenticatorId, passkeyId: toBase64Url(credentialId) }
}

const reachingTheBrowser = async (): Promise<void> => await new Promise(resolve => setTimeout(resolve, 400))

function endedAfterTheTest (): AbortController {
  const controller = new AbortController()
  restored.push(() => { controller.abort() })
  return controller
}

const credentialWithoutJson = { id: 'Y3JlZGVudGlhbA', type: 'public-key' }

const browserAnswering = (answer: () => Promise<unknown>) =>
  vi.spyOn(navigator.credentials, 'get').mockImplementation(answer as () => Promise<Credential | null>)

afterEach(async () => {
  for (const restore of restored.splice(0).reverse()) await restore()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('asking the browser for a passkey', () => {
  it('CONTRACT.SIGNIN-18: the browser signs the challenge of the request, and its answer is JSON', async () => {
    const { passkeyId } = await authenticatorWithPasskey()
    const { askForPasskey } = await webauthnModule()

    const answer = await askForPasskey(structuredClone(REQUEST), new AbortController().signal)

    expect(Object.keys(answer).sort()).toEqual(['credential', 'outcome'])
    expect(answer.outcome).toBe('answered')
    expect(answer.credential.id).toBe(passkeyId)
    const clientData = JSON.parse(fromBase64Url(answer.credential.response.clientDataJSON))
    expect(clientData).toMatchObject({ type: 'webauthn.get', challenge: REQUEST.challenge })
    expect(JSON.parse(JSON.stringify(answer.credential))).toStrictEqual(answer.credential)
  })

  it('CONTRACT.SIGNIN-18: Chromium takes a new request right after the one before was ended', async () => {
    const { authenticatorId } = await authenticatorWithPasskey({ automaticPresenceSimulation: false })
    const { askForPasskey } = await webauthnModule()
    const first = endedAfterTheTest()
    const second = endedAfterTheTest()

    const ended = askForPasskey(structuredClone(REQUEST), first.signal)
    await reachingTheBrowser()
    await devTools().send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled: true })
    first.abort()
    const next = askForPasskey(structuredClone(REQUEST), second.signal)

    expect(await ended).toStrictEqual({ outcome: 'not-used' })
    expect((await next).outcome).toBe('answered')
  })

  const LACKING: Array<{ name: string, remove: () => void, asked: number }> = [
    { name: 'PublicKeyCredential', remove: () => { vi.stubGlobal('PublicKeyCredential', undefined) }, asked: 0 },
    { name: 'parseRequestOptionsFromJSON', remove: () => { replaceMember(PublicKeyCredential, 'parseRequestOptionsFromJSON', undefined) }, asked: 0 },
    { name: 'navigator.credentials', remove: () => { replaceMember(navigator, 'credentials', undefined) }, asked: 0 },
    { name: 'navigator.credentials.get', remove: () => { replaceMember(navigator.credentials, 'get', undefined) }, asked: 0 },
    { name: 'toJSON of the credential', remove: () => {}, asked: 1 }
  ]

  it.each(LACKING)('CONTRACT.SIGNIN-18: a browser that lacks one of the functions is told apart: $name', async ({ remove, asked }) => {
    const { askForPasskey } = await webauthnModule()
    const get = browserAnswering(async () => credentialWithoutJson)
    remove()

    const answer = await askForPasskey(REQUEST, new AbortController().signal)

    expect(answer).toStrictEqual({ outcome: 'unsupported' })
    expect(get).toHaveBeenCalledTimes(asked)
  })

  const NO_CREDENTIAL: Array<{ name: string, request: typeof REQUEST, get: () => Promise<unknown>, asked: number }> = [
    { name: 'the user cancels', request: REQUEST, get: async () => { throw new DOMException('cancelled', 'NotAllowedError') }, asked: 1 },
    { name: 'the request is ended', request: REQUEST, get: async () => { throw new DOMException('ended', 'AbortError') }, asked: 1 },
    { name: 'the browser refuses with another error', request: REQUEST, get: async () => { throw new TypeError('refused') }, asked: 1 },
    { name: 'no credential is given', request: REQUEST, get: async () => null, asked: 1 },
    { name: 'the request cannot be converted', request: { ...REQUEST, challenge: 'not base64url!' }, get: async () => credentialWithoutJson, asked: 0 }
  ]

  it.each(NO_CREDENTIAL)('CONTRACT.SIGNIN-18: when the browser gives no credential, no passkey was used: $name', async ({ request, get, asked }) => {
    const { askForPasskey } = await webauthnModule()
    const spy = browserAnswering(get)

    const answer = await askForPasskey(request, new AbortController().signal)

    expect(answer).toStrictEqual({ outcome: 'not-used' })
    expect(spy).toHaveBeenCalledTimes(asked)
  })
})

const CREATION = {
  rp: { id: 'localhost', name: 'GenoaCMS' },
  user: { id: 'dXNlci1oYW5kbGU', name: 'ada@example.com', displayName: 'ada@example.com' },
  challenge: 'dGhlLWNoYWxsZW5nZS1vZi10aGlzLXRlc3Q',
  pubKeyCredParams: [{ type: 'public-key' as const, alg: -8 }, { type: 'public-key' as const, alg: -7 }, { type: 'public-key' as const, alg: -257 }],
  authenticatorSelection: { residentKey: 'required' as const, requireResidentKey: true, userVerification: 'required' as const },
  excludeCredentials: [] as Array<{ type: 'public-key', id: string }>,
  attestation: 'none' as const,
  timeout: 300_000
}

const browserCreating = (answer: () => Promise<unknown>) =>
  vi.spyOn(navigator.credentials, 'create').mockImplementation(answer as () => Promise<Credential | null>)

describe('asking the browser to create a passkey', () => {
  it('PASSKEYS.KEY-9: the browser creates a passkey, and its answer is JSON', async () => {
    await authenticatorWithPasskey()
    const { createPasskey } = await webauthnModule()

    const answer = await createPasskey(structuredClone(CREATION))

    expect(Object.keys(answer).sort()).toEqual(['credential', 'outcome'])
    expect(answer.outcome).toBe('answered')
    const clientData = JSON.parse(fromBase64Url(answer.credential.response.clientDataJSON))
    expect(clientData).toMatchObject({ type: 'webauthn.create', challenge: CREATION.challenge })
    expect(JSON.parse(JSON.stringify(answer.credential))).toStrictEqual(answer.credential)
  })

  it('PASSKEYS.KEY-9: a device that holds one of the person\'s passkeys is told apart', async () => {
    const { passkeyId } = await authenticatorWithPasskey()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { createPasskey } = await webauthnModule()

    const answer = await createPasskey({ ...CREATION, excludeCredentials: [{ type: 'public-key', id: passkeyId }] })

    expect(answer).toStrictEqual({ outcome: 'already-there' })
  })

  const LACKING_TO_CREATE: Array<{ name: string, remove: () => void }> = [
    { name: 'PublicKeyCredential', remove: () => { vi.stubGlobal('PublicKeyCredential', undefined) } },
    { name: 'parseCreationOptionsFromJSON', remove: () => { replaceMember(PublicKeyCredential, 'parseCreationOptionsFromJSON', undefined) } },
    { name: 'navigator.credentials', remove: () => { replaceMember(navigator, 'credentials', undefined) } },
    { name: 'navigator.credentials.create', remove: () => { replaceMember(navigator.credentials, 'create', undefined) } }
  ]

  it.each(LACKING_TO_CREATE)('PASSKEYS.KEY-8: a browser that cannot create one is told apart: $name', async ({ remove }) => {
    const { canCreatePasskey, createPasskey } = await webauthnModule()
    const create = browserCreating(async () => credentialWithoutJson)
    remove()

    expect(canCreatePasskey()).toBe(false)
    expect(await createPasskey(CREATION)).toStrictEqual({ outcome: 'unsupported' })
    expect(create).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'the browser rejects', create: async () => { throw new DOMException('cancelled', 'NotAllowedError') } },
    { name: 'the browser answers null', create: async () => null }
  ])('PASSKEYS.KEY-9: when the browser gives no answer, no passkey was created: $name', async ({ create }) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { canCreatePasskey, createPasskey } = await webauthnModule()
    const spy = browserCreating(create)

    expect(canCreatePasskey()).toBe(true)
    expect(await createPasskey(CREATION)).toStrictEqual({ outcome: 'not-created' })
    expect(spy).toHaveBeenCalledTimes(1)
  })
})
