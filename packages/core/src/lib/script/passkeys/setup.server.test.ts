import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fc from 'fast-check'
import { createHash, randomBytes } from 'node:crypto'
import type { LogRecord } from '@genoacms/contracts/logging'
import { memory, memoryProviders, type refuseStorage as RefuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, passkeySigned } from '#lib/script/testing/keyManifests.js'
import {
  softwarePasskey, userHandleOf, USER_PRESENT, USER_VERIFIED,
  type AskedAnswer, type ChangedAnswer, type CreatedResponse, type SoftwarePasskey, type Algorithm
} from '#lib/script/testing/softwarePasskey.js'
import { toBase64, verify } from '#lib/script/signing/envelope.js'
import { testKeyResolution } from '#lib/script/testing/signingKeys.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import type { Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

const ORIGIN = 'https://cms.example.com:8443'
const DOMAIN = 'cms.example.com'
const ADDRESS = '203.0.113.7'
const DAY_MS = 86_400_000

const logged = vi.hoisted(() => ({ records: [] as LogRecord[] }))
const mockedStorage = vi.hoisted(() => ({
  refuse: undefined as unknown as typeof RefuseStorage,
  providers: undefined as unknown as typeof memoryProviders
}))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const replaced: Record<PropertyKey, unknown> = {
    passkeys: { origin: 'https://cms.example.com:8443' },
    authorization: {
      roles: { Administrator: [{ permission: '*', resource: '*' }] },
      assignments: { 'passkey:linus': ['Administrator'] }
    },
    logging: async () => ({ write: async (record: LogRecord) => { logged.records.push(record) } })
  }
  return {
    host: new Proxy(host, {
      get: (target, key) => Object.hasOwn(replaced, key) ? replaced[key] : Reflect.get(target, key)
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { spyableProviders, refuseStorage, memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  mockedStorage.refuse = refuseStorage
  mockedStorage.providers = memoryProviders
  return spyableProviders
})
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const setupModulePath = './setup.server'
const linksModulePath = './links.server'
const providerModulePath = './provider.server'
const setupModule = async () => await import(/* @vite-ignore */ setupModulePath)
const linksModule = async () => await import(/* @vite-ignore */ linksModulePath)
const providerModule = async () => await import(/* @vite-ignore */ providerModulePath)

const PATH = '.genoacms/security/passkeys.json'
const ROLES_PATH = '.genoacms/security/roles.json'
const USERS_PATH = '.genoacms/security/users.json'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'
const FAILED_LINE = '[genoacms:passkeys] the setup page failed: '

const token = (): string => randomBytes(32).toString('base64url')
const TOKEN = token()

const hashOf = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex')

const challengeOf = (value: string): string =>
  createHash('sha256').update(`genoacms.passkeySetup.v1:${value}`, 'utf8').digest('base64url')

const openLink = (value = TOKEN) => ({ tokenHash: hashOf(value), expiresAt: Date.now() + DAY_MS })

const held = softwarePasskey()
const other = softwarePasskey()
const fresh = softwarePasskey()

const stored = ({ id, publicKey }: SoftwarePasskey) => ({ id, publicKey, name: 'Phone', addedAt: 1_000 })

const peopleWith = (subject = 'ada', link = openLink()) => ({
  ada: { passkeys: [stored(held)] },
  grace: { passkeys: [stored(other)] },
  [subject]: { passkeys: subject === 'ada' ? [stored(held)] : [], link }
})

const signedTexts = new Map<string, string>()

function signedText (payload: unknown): string {
  const key = JSON.stringify(payload)
  const text = signedTexts.get(key) ?? JSON.stringify(passkeySigned(payload as JsonValue))
  signedTexts.set(key, text)
  return text
}

function storePasskeys (people: Record<string, unknown> = peopleWith()): void {
  memory.set(PATH, signedText({ sequence: 1, endedAt: 0, people }))
  memorySecrets.set(MARK, '1')
}

async function storeAccounts (): Promise<void> {
  const { writeUsersManifest } = await import('#lib/script/authorization/manifests.server.js')
  await writeUsersManifest(['ada', 'grace'].map(name =>
    ({ subject: `passkey:${name}`, email: `${name}@example.com`, roles: [] })))
}

const asked = (value = TOKEN, subject = 'ada'): AskedAnswer =>
  ({ challenge: challengeOf(value), rpId: DOMAIN, origin: ORIGIN, subject })

const submitted = (credential: unknown = fresh.created(asked()), name: unknown = 'Laptop', value: unknown = TOKEN) =>
  ({ token: value, name, credential })

async function add (submission = submitted()): Promise<unknown> {
  const { addPasskey } = await setupModule()
  return await addPasskey(submission, ADDRESS)
}

async function open (...given: [value?: unknown]): Promise<Parsed> {
  const { openSetup } = await setupModule()
  return await openSetup(given.length === 0 ? TOKEN : given[0])
}

async function recordedEntries (): Promise<Parsed[]> {
  return await Promise.all(logged.records.map(async record => {
    const resolved = await testKeyResolution.resolveVerificationKey((record.payload as { keyId: string }).keyId)
    if (!resolved.ok) throw new Error(resolved.reason)
    const result = verify<Parsed>(record.payload, 'genoacms.activityEntry.v1', resolved.key)
    if (!result.valid) throw new Error(result.reason)
    return result.payload
  }))
}

const actor = (subject: string) =>
  ({ kind: 'person', subject: `passkey:${subject}`, email: `${subject}@example.com`, address: ADDRESS })

const addEntry = (outcome: string, subject = 'ada') =>
  expect.objectContaining({ action: 'passkey.add', outcome, actor: actor(subject), target: { account: `passkey:${subject}` } })

let written: string[]
let writes: string[]

function countWrites (): void {
  const real = mockedStorage.providers.uploadObject
  vi.spyOn(mockedStorage.providers, 'uploadObject').mockImplementation(async (reference, data, options) => {
    writes.push(reference.name)
    return await real(reference, data, options)
  })
}

beforeEach(async () => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  logged.records.length = 0
  written = captureConsole()
  await storeAccounts()
  storePasskeys()
  writes = []
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the setup page', () => {
  const optionsFor = (subject: string, shown: string, excluded: SoftwarePasskey[]) => ({
    rp: { id: DOMAIN, name: 'GenoaCMS' },
    user: { id: userHandleOf(subject), name: shown, displayName: shown },
    challenge: challengeOf(TOKEN),
    pubKeyCredParams: [{ type: 'public-key', alg: -8 }, { type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: excluded.map(({ id }) => ({ id, type: 'public-key' })),
    attestation: 'none',
    timeout: 300_000
  })

  it('PASSKEYS.KEY-8: a valid link opens with the options of a new passkey', async () => {
    expect(await open()).toEqual({
      kind: 'open',
      person: 'ada@example.com',
      options: optionsFor('ada', 'ada@example.com', [held])
    })
  })

  it('PASSKEYS.KEY-8: without an email the page names the subject', async () => {
    storePasskeys(peopleWith('linus'))

    expect(await open()).toEqual({ kind: 'open', person: 'linus', options: optionsFor('linus', 'linus', []) })
  })

  it('PASSKEYS.KEY-8: opening a link changes nothing, however often', async () => {
    const before = memory.text(PATH)
    countWrites()

    const first = await open()
    const second = await open()

    expect(first.kind).toBe('open')
    expect(second).toEqual(first)
    expect(writes).not.toContain(PATH)
    expect(memory.text(PATH)).toBe(before)
    expect(memorySecrets.get(MARK)).toBe('1')
  })

  async function replacedLink (): Promise<string> {
    const { createSetupLink } = await linksModule()
    const first = await createSetupLink('ada')
    await createSetupLink('ada')
    return first.slice(first.indexOf('#') + 1)
  }

  const NOT_VALID: Array<{ name: string, arrange: () => Promise<string> | string }> = [
    { name: 'an unknown token', arrange: () => token() },
    {
      name: 'an expired link',
      arrange: () => {
        storePasskeys(peopleWith('ada', { tokenHash: hashOf(TOKEN), expiresAt: Date.now() - 1 }))
        return TOKEN
      }
    },
    { name: 'a replaced link', arrange: replacedLink },
    {
      name: 'a person who is not known any more',
      arrange: () => {
        storePasskeys(peopleWith('mallory'))
        return TOKEN
      }
    }
  ]

  it.each(NOT_VALID)('PASSKEYS.KEY-8: a link that is not valid is told so and no more: $name', async ({ arrange }) => {
    const value = await arrange()

    expect(await open(value)).toEqual({ kind: 'invalid-link' })
  })

  it('PASSKEYS.KEY-7, PASSKEYS.KEY-8: a link expires at the moment that is stored for it', async () => {
    const now = Date.now()
    vi.useFakeTimers({ toFake: ['Date'], now })

    storePasskeys(peopleWith('ada', { tokenHash: hashOf(TOKEN), expiresAt: now }))
    expect(await open()).toEqual({ kind: 'invalid-link' })

    storePasskeys(peopleWith('ada', { tokenHash: hashOf(TOKEN), expiresAt: now + 1 }))
    expect(await open()).toMatchObject({ kind: 'open' })
  })

  const OTHER_FORMS: Array<{ name: string, value: unknown }> = [
    { name: 'none', value: undefined },
    { name: 'null', value: null },
    { name: 'a file', value: new File([TOKEN], 'token.txt') },
    { name: 'an empty one', value: '' },
    { name: '42 characters', value: TOKEN.slice(1) },
    { name: '44 characters', value: `${TOKEN}A` },
    { name: 'padding', value: `${TOKEN}=` }
  ]

  it.each(OTHER_FORMS)('PASSKEYS.KEY-8: a token of another form is refused before anything is read: $name', async ({ value }) => {
    const readSoFar = () => [memory.reads(PATH), memory.reads(ROLES_PATH), memory.reads(USERS_PATH), memorySecrets.reads(MARK)]
    const before = readSoFar()

    expect(await open(value)).toEqual({ kind: 'invalid-link' })

    expect(readSoFar()).toEqual(before)
  })

  const UNAVAILABLE_BECAUSE: Array<{ name: string, arrange: () => void }> = [
    { name: 'a damaged document', arrange: () => { memory.set(PATH, 'not json {') } },
    { name: 'storage fails', arrange: () => { mockedStorage.refuse('getObject', PATH, 'storage unreachable') } },
    { name: 'a stored person while roles.json fails', arrange: () => { mockedStorage.refuse('getObject', ROLES_PATH, 'storage unreachable') } }
  ]

  const failedLines = (): string[] => written.filter(line => line.startsWith(FAILED_LINE))

  it.each(UNAVAILABLE_BECAUSE)('PASSKEYS.KEY-8, PASSKEYS.KEY-3: while the passkeys or the accounts cannot be read, the page says unavailable: $name', async ({ arrange }) => {
    arrange()

    expect(await open()).toEqual({ kind: 'unavailable' })
    expect(failedLines()).toHaveLength(1)

    expect(await add()).toBe('unavailable')
    expect(failedLines()).toHaveLength(2)

    expect(written.join('\n')).not.toContain(TOKEN)
  })
})

describe('adding a passkey', () => {
  const storedPayload = () => memory.json(PATH).payload

  it('PASSKEYS.KEY-9, ACTIVITY.RECORD-1, ACTIVITY.RECORD-6: setting up adds the passkey, uses up the link and is recorded', async () => {
    countWrites()
    const before = Date.now()

    expect(await add(submitted(fresh.created(asked()), '  Laptop  '))).toBeUndefined()

    const after = Date.now()
    expect(writes.filter(name => name === PATH)).toHaveLength(1)
    expect(storedPayload().sequence).toBe(2)
    expect(memorySecrets.get(MARK)).toBe('2')
    expect(storedPayload().people.ada).toStrictEqual({
      passkeys: [stored(held), { id: fresh.id, publicKey: fresh.publicKey, name: 'Laptop', addedAt: expect.any(Number) }]
    })
    expect(storedPayload().people.ada.passkeys[1].addedAt).toBeGreaterThanOrEqual(before)
    expect(storedPayload().people.ada.passkeys[1].addedAt).toBeLessThanOrEqual(after)
    expect(await recordedEntries()).toEqual([addEntry('succeeded')])
  })

  it.each(['ES256', 'EdDSA', 'RS256'].map(algorithm => ({ algorithm: algorithm as Algorithm })))(
    'PASSKEYS.KEY-9, PASSKEYS.KEY-5: whoever set up a passkey signs in with it: $algorithm',
    async ({ algorithm }) => {
      const device = softwarePasskey(algorithm)

      expect(await add(submitted(device.created(asked())))).toBeUndefined()

      const { passkeyProvider } = await providerModule()
      const challenge = token()
      const credential = device.answer({ challenge, rpId: DOMAIN, origin: ORIGIN, subject: 'ada' })
      expect(await passkeyProvider.respond({ option: 'passkey', values: {}, state: challenge, credential }))
        .toEqual({ subject: 'ada', email: 'ada@example.com' })
    })

  it('PASSKEYS.KEY-9: of two submissions of one link one succeeds', async () => {
    const devices = [softwarePasskey(), softwarePasskey()]
    const { addPasskey } = await setupModule()

    const results = await Promise.all(devices.map(async device =>
      await addPasskey(submitted(device.created(asked())), ADDRESS)))

    expect(results.filter(result => result === undefined)).toHaveLength(1)
    expect(results.filter(result => result === 'invalid-link')).toHaveLength(1)
    const winner = devices[results.indexOf(undefined)]
    expect(storedPayload().people.ada.passkeys.map(({ id }: { id: string }) => id)).toEqual([held.id, winner.id])
    expect(await recordedEntries()).toEqual([addEntry('succeeded')])
  })

  function bothLookBeforeEitherWrites (): void {
    const real = mockedStorage.providers.getObject
    let looks = 0
    let bothLooked!: () => void
    const both = new Promise<void>(resolve => { bothLooked = resolve })
    vi.spyOn(mockedStorage.providers, 'getObject').mockImplementation(async reference => {
      const read = await real(reference)
      if (reference.name !== PATH || looks >= 2) return read
      if (++looks === 2) bothLooked()
      await both
      return read
    })
  }

  it('PASSKEYS.KEY-9: of two people who submit the same passkey at once one succeeds', async () => {
    const gracesToken = token()
    storePasskeys({ ...peopleWith(), grace: { passkeys: [stored(other)], link: openLink(gracesToken) } })
    const submissions = [
      { subject: 'ada', value: TOKEN },
      { subject: 'grace', value: gracesToken }
    ]
    bothLookBeforeEitherWrites()
    const { addPasskey } = await setupModule()

    const results = await Promise.all(submissions.map(async ({ subject, value }) =>
      await addPasskey(submitted(fresh.created(asked(value, subject)), 'Laptop', value), ADDRESS)))

    expect(results.filter(result => result === undefined)).toHaveLength(1)
    expect(results.filter(result => result === 'not-accepted')).toHaveLength(1)
    const loser = submissions[results.indexOf('not-accepted')]
    expect(storedPayload().people[loser.subject].link.tokenHash).toBe(hashOf(loser.value))
  })

  const changed = (answer: ChangedAnswer) => () => fresh.created(asked(), answer)
  const clientData = (members: Record<string, unknown>) => changed({ clientData: members })

  const BROKEN: Array<{ name: string, credential: () => CreatedResponse }> = [
    { name: 'the type webauthn.get', credential: clientData({ type: 'webauthn.get' }) },
    { name: 'the challenge of another token', credential: clientData({ challenge: challengeOf(token()) }) },
    { name: 'the origin with another port', credential: clientData({ origin: 'https://cms.example.com' }) },
    { name: 'the origin with another scheme', credential: clientData({ origin: 'http://cms.example.com:8443' }) },
    { name: 'a subdomain of the origin', credential: clientData({ origin: 'https://evil.cms.example.com:8443' }) },
    { name: 'a foreign frame', credential: clientData({ crossOrigin: true }) },
    { name: 'the hash of another domain', credential: changed({ hashedDomain: 'other.example.com' }) },
    { name: 'no flag for presence', credential: changed({ flags: USER_VERIFIED }) },
    { name: 'no flag for a checked user', credential: changed({ flags: USER_PRESENT }) },
    { name: 'an algorithm that was not offered (ES384)', credential: () => softwarePasskey('ES384').created(asked()) },
    { name: 'an id that is in the document at the same person', credential: () => held.created(asked()) },
    { name: 'an id that is in the document at another person', credential: () => other.created(asked()) }
  ]

  it.each(BROKEN)('PASSKEYS.KEY-9: an answer that breaks one condition is not accepted: $name', async ({ credential }) => {
    const before = memory.text(PATH)

    expect(await add(submitted(credential()))).toBe('not-accepted')

    expect(memory.text(PATH)).toBe(before)
    expect(await recordedEntries()).toEqual([addEntry('failed')])
    expect((await recordedEntries())[0].error).toBe('passkeys/not-accepted')
  })

  const kindOf = (value: unknown): string => {
    if (value === null) return 'null'
    return Array.isArray(value) ? 'array' : typeof value
  }

  const MEMBERS: string[][] = [
    ['id'], ['rawId'], ['type'], ['response'], ['response', 'attestationObject'], ['response', 'clientDataJSON']
  ]

  const memberAt = (holder: unknown, path: string[]): unknown =>
    path.reduce((value, name) => (value as Record<string, unknown>)[name], holder)

  function replaced (holder: object, [name, ...rest]: string[], value: unknown): object {
    const own = (holder as Record<string, unknown>)[name]
    return { ...holder, [name]: rest.length === 0 ? value : replaced(own as object, rest, value) }
  }

  const oneMemberOfAnotherType = (right: CreatedResponse) =>
    fc.constantFrom(...MEMBERS).chain(path => fc.jsonValue()
      .filter(value => kindOf(value) !== kindOf(memberAt(right, path)))
      .map(value => replaced(right, path, value)))

  it('PASSKEYS.KEY-9: whatever the browser\'s answer holds, it is refused without an error', async () => {
    const before = memory.text(PATH)
    const anyAnswer = fc.oneof(fc.jsonValue(), oneMemberOfAnotherType(fresh.created(asked())))
    const { addPasskey } = await setupModule()

    await fc.assert(fc.asyncProperty(anyAnswer, async credential => {
      expect(await addPasskey(submitted(credential), ADDRESS)).toBe('not-accepted')
    }), { numRuns: 200 })

    expect(memory.text(PATH)).toBe(before)
  })

  const BAD_NAMES: Array<{ name: string, deviceName: unknown }> = [
    { name: 'an empty one', deviceName: '' },
    { name: 'only spaces', deviceName: '   ' },
    { name: '65 characters', deviceName: 'a'.repeat(65) },
    { name: 'a line break', deviceName: 'Lap\ntop' },
    { name: 'a file', deviceName: new File(['Laptop'], 'name.txt') }
  ]

  it.each(BAD_NAMES)('PASSKEYS.KEY-9: a name that breaks its rule is refused, and the link stays: $name', async ({ deviceName }) => {
    const before = memory.text(PATH)

    expect(await add(submitted(fresh.created(asked()), deviceName))).toBe('invalid-name')

    expect(memory.text(PATH)).toBe(before)
  })

  it('PASSKEYS.KEY-9: the name is checked before the answer, and its refusal is recorded', async () => {
    const answer = fresh.created(asked(), { clientData: { type: 'webauthn.get' } })

    expect(await add(submitted(answer, ''))).toBe('invalid-name')

    expect(await recordedEntries()).toEqual([addEntry('failed')])
    expect((await recordedEntries())[0].error).toBe('passkeys/invalid-name')
  })

  function changedDuringEveryAttempt (): void {
    const real = mockedStorage.providers.uploadObject
    vi.spyOn(mockedStorage.providers, 'uploadObject').mockImplementation(async (reference, data, options) => {
      if (reference.name === PATH) memory.set(PATH, memory.text(PATH) as string)
      return await real(reference, data, options)
    })
  }

  const UNSTORABLE: Array<{ name: string, arrange: () => void }> = [
    { name: 'storage refuses the write', arrange: () => { mockedStorage.refuse('uploadObject', PATH, 'storage unreachable') } },
    { name: 'the document changes during every attempt', arrange: changedDuringEveryAttempt }
  ]

  it.each(UNSTORABLE)('PASSKEYS.KEY-9, PASSKEYS.KEY-2: a passkey that cannot be stored is told as unavailable, and the link stays: $name', async ({ arrange }) => {
    const before = memory.text(PATH)
    arrange()

    expect(await add()).toBe('unavailable')

    expect(memory.text(PATH)).toBe(before)
    expect(memorySecrets.get(MARK)).toBe('1')
    expect(await recordedEntries()).toEqual([addEntry('failed')])
    expect((await recordedEntries())[0].error).toBe('passkeys/unavailable')
    vi.restoreAllMocks()
    captureConsole()
    expect(await open()).toMatchObject({ kind: 'open' })
  })

  it('PASSKEYS.KEY-9, ACTIVITY.RECORD-1: a link that is not valid adds nothing and is not recorded', async () => {
    storePasskeys(peopleWith('ada', { tokenHash: hashOf(TOKEN), expiresAt: Date.now() - 1 }))
    countWrites()

    expect(await add()).toBe('invalid-link')
    expect(await add(submitted(fresh.created(asked()), ''))).toBe('invalid-link')

    expect(writes).toEqual([])
    expect(logged.records).toEqual([])
  })
})
