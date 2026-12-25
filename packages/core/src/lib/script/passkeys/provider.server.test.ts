import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, type refuseStorage as RefuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, passkeySigned } from '#lib/script/testing/keyManifests.js'
import { softwarePasskey, type SoftwarePasskey } from '#lib/script/testing/softwarePasskey.js'
import { toBase64 } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'

vi.setConfig({ testTimeout: 60_000 })

const ORIGIN = 'https://cms.example.com'
const DOMAIN = 'cms.example.com'

const outage = vi.hoisted(() => ({ secrets: undefined as undefined | Error }))
const mockedStorage = vi.hoisted(() => ({ refuse: undefined as unknown as typeof RefuseStorage }))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const replaced: Record<PropertyKey, unknown> = {
    passkeys: { origin: 'https://cms.example.com' },
    authorization: {
      roles: { Administrator: [{ permission: '*', resource: '*' }] },
      assignments: { 'passkey:filip': ['Administrator'], 'passkey:linus': ['Administrator'] }
    }
  }
  return {
    host: new Proxy(host, {
      get: (target, key) => Object.hasOwn(replaced, key) ? replaced[key] : Reflect.get(target, key)
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { spyableProviders, refuseStorage } = await import('#lib/script/testing/memoryStorage.js')
  mockedStorage.refuse = refuseStorage
  return spyableProviders
})
vi.mock('#lib/script/secrets/providers.server.js', async () => {
  const { memorySecretsProviders } = await import('#lib/script/testing/memorySecrets.js')
  return {
    ...memorySecretsProviders,
    getSecret: async (key: string) => {
      if (outage.secrets !== undefined) throw outage.secrets
      return await memorySecretsProviders.getSecret(key)
    }
  }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const modulePath = './provider.server'
const providerModule = async () => await import(/* @vite-ignore */ modulePath)

const refuseStorage: typeof RefuseStorage = (...refused) => { mockedStorage.refuse(...refused) }

const PATH = '.genoacms/security/passkeys.json'
const ROLES_PATH = '.genoacms/security/roles.json'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'
const UNAVAILABLE = 'authentication/passkeys-unavailable: '
const CHALLENGE = 'dGhlLWNoYWxsZW5nZS1vZi10aGlzLXRlc3QtMDAwMDA'

const keys: Record<string, SoftwarePasskey> = {
  ada: softwarePasskey(),
  filip: softwarePasskey(),
  linus: softwarePasskey(),
  mallory: softwarePasskey()
}

const passkeysOf = (subject: string) =>
  [{ id: keys[subject].id, publicKey: keys[subject].publicKey, name: 'Laptop', addedAt: 1_000 }]

const PEOPLE = {
  ada: { passkeys: passkeysOf('ada') },
  filip: { email: 'filip@example.com', passkeys: passkeysOf('filip') },
  linus: { passkeys: passkeysOf('linus') },
  mallory: { passkeys: passkeysOf('mallory') },
  grace: { passkeys: [] }
}

const signedTexts = new Map<string, string>()

function signedText (payload: unknown): string {
  const key = JSON.stringify(payload)
  const text = signedTexts.get(key) ?? JSON.stringify(passkeySigned(payload as JsonValue))
  signedTexts.set(key, text)
  return text
}

function storePasskeys (people: Record<string, unknown> = PEOPLE, endedAt = 0): void {
  memory.set(PATH, signedText({ sequence: 1, endedAt, people }))
  memorySecrets.set(MARK, '1')
}

async function storeAccounts (): Promise<void> {
  const { writeUsersManifest } = await import('#lib/script/authorization/manifests.server.js')
  await writeUsersManifest(['ada', 'grace'].map(name =>
    ({ subject: `passkey:${name}`, email: `${name}@example.com`, roles: [] })))
}

const answerOf = (subject: string, challenge: string, signedBy?: SoftwarePasskey) =>
  keys[subject].answer({ challenge, rpId: DOMAIN, origin: ORIGIN, subject }, { signedBy })

const submissionOf = (subject: string, signedBy?: SoftwarePasskey) => ({
  option: 'passkey',
  values: {},
  state: CHALLENGE,
  credential: answerOf(subject, CHALLENGE, signedBy)
})

async function submit (subject: string, signedBy?: SoftwarePasskey): Promise<unknown> {
  const { passkeyProvider } = await providerModule()
  return await passkeyProvider.respond(submissionOf(subject, signedBy))
}

beforeEach(async () => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  outage.secrets = undefined
  captureConsole()
  await storeAccounts()
  storePasskeys()
})

afterEach(() => { vi.restoreAllMocks() })

describe('the provider passkey', () => {
  it('PASSKEYS.KEY-4: the first screen is one button', async () => {
    const { passkeyProvider } = await providerModule()

    expect(passkeyProvider.signIn).toEqual([
      { id: 'passkey', label: 'Sign in with a passkey', step: { kind: 'form', fields: [] } }
    ])
  })

  it('PASSKEYS.KEY-5: pressing it asks for a passkey, with a new challenge each time', async () => {
    const { passkeyProvider } = await providerModule()

    const first = await passkeyProvider.respond({ option: 'passkey', values: {} })
    const second = await passkeyProvider.respond({ option: 'passkey', values: {} })

    for (const challenge of [first, second]) {
      expect(challenge).toEqual({
        options: [{
          id: 'passkey',
          label: 'Use a passkey',
          step: {
            kind: 'webauthn',
            request: { challenge: challenge.state, rpId: DOMAIN, userVerification: 'required', timeout: 300_000 }
          }
        }],
        state: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/)
      })
      expect(Buffer.from(challenge.state, 'base64url')).toHaveLength(32)
    }
    expect(first.state).not.toBe(second.state)
  })

  it('PASSKEYS.KEY-5, PASSKEYS.KEY-4: a person with an account signs in with its email', async () => {
    expect(await submit('ada')).toEqual({ subject: 'ada', email: 'ada@example.com' })
  })

  it('PASSKEYS.KEY-5, PASSKEYS.KEY-4: a declared person signs in with the email of the document, or none', async () => {
    expect(await submit('filip')).toEqual({ subject: 'filip', email: 'filip@example.com' })
    expect(await submit('linus')).toEqual({ subject: 'linus', email: '' })
  })

  it('PASSKEYS.KEY-5: a passkey whose person is not known signs nobody in', async () => {
    expect(await submit('mallory')).toEqual({ rejected: 'credentials' })
  })

  it('PASSKEYS.KEY-4: while the accounts cannot be read, a declared person signs in and nobody else is judged', async () => {
    refuseStorage('getObject', ROLES_PATH, 'storage unreachable')

    expect(await submit('filip')).toEqual({ subject: 'filip', email: 'filip@example.com' })
    await expect(submit('ada')).rejects.toThrow(UNAVAILABLE)
  })

  it('PASSKEYS.KEY-5: a wrong answer is refused as wrong while the accounts cannot be read', async () => {
    refuseStorage('getObject', ROLES_PATH, 'storage unreachable')

    expect(await submit('ada', keys.mallory)).toEqual({ rejected: 'credentials' })
  })

  it('PASSKEYS.KEY-3, PASSKEYS.KEY-5: a document that is damaged or cannot be read is never an answer', async () => {
    const faults = {
      damaged: () => { memory.set(PATH, 'not json {') },
      'storage fails': () => { refuseStorage('getObject', PATH, 'storage unreachable') },
      'the secrets store fails': () => { outage.secrets = new Error('secrets unreachable') }
    }
    const { passkeyProvider, renewedIdentity } = await providerModule()

    for (const [name, fault] of Object.entries(faults)) {
      vi.restoreAllMocks()
      captureConsole()
      outage.secrets = undefined
      storePasskeys()
      fault()

      await expect(passkeyProvider.respond(submissionOf('ada')), name).rejects.toThrow(UNAVAILABLE)
      await expect(passkeyProvider.getIdentity('ada'), name).rejects.toThrow(UNAVAILABLE)
      await expect(renewedIdentity('ada', 1_000), name).rejects.toThrow(UNAVAILABLE)
    }
  })

  it('PASSKEYS.KEY-6: only a known person with a passkey has an identity', async () => {
    const { passkeyProvider } = await providerModule()

    expect(await passkeyProvider.getIdentity('ada')).toEqual({ subject: 'ada', email: 'ada@example.com' })
    expect(await passkeyProvider.getIdentity('grace')).toBeNull()
    expect(await passkeyProvider.getIdentity('mallory')).toBeNull()
    expect(await passkeyProvider.getIdentity('nobody')).toBeNull()
  })

  it('PASSKEYS.KEY-6: while the accounts cannot be read, a declared person keeps an identity and nobody else loses theirs', async () => {
    refuseStorage('getObject', ROLES_PATH, 'storage unreachable')
    const { passkeyProvider } = await providerModule()

    expect(await passkeyProvider.getIdentity('filip')).toEqual({ subject: 'filip', email: 'filip@example.com' })
    await expect(passkeyProvider.getIdentity('ada')).rejects.toThrow(UNAVAILABLE)
  })

  const ENDED_AT = 1_700_000_000_000

  it.each([
    { name: 'for everybody', people: PEOPLE, endedAt: ENDED_AT },
    { name: 'for its person', people: { ...PEOPLE, ada: { ...PEOPLE.ada, endedAt: ENDED_AT } }, endedAt: 0 }
  ])('PASSKEYS.KEY-6: a session ends at the time stored for its person or for everybody: $name', async ({ people, endedAt }) => {
    storePasskeys(people, endedAt)
    const { renewedIdentity } = await providerModule()

    expect(await renewedIdentity('ada', ENDED_AT - 1)).toBeNull()
    expect(await renewedIdentity('ada', ENDED_AT)).toBeNull()
    expect(await renewedIdentity('ada', ENDED_AT + 1)).toEqual({ subject: 'ada', email: 'ada@example.com' })
  })

  it('PASSKEYS.KEY-6: a renewal reads the document once', async () => {
    const { renewedIdentity } = await providerModule()

    expect(await renewedIdentity('ada', Date.now())).toEqual({ subject: 'ada', email: 'ada@example.com' })

    expect(memory.reads(PATH)).toBe(1)
  })
})
