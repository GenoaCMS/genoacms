import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'
import type { LogRecord } from '@genoacms/contracts/logging'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, passkeySigned, testAddChallengeOf } from '#lib/script/testing/keyManifests.js'
import {
  softwarePasskey, userHandleOf, USER_PRESENT,
  type AskedAnswer, type ChangedAnswer, type SoftwarePasskey
} from '#lib/script/testing/softwarePasskey.js'
import { testKeyResolution } from '#lib/script/testing/signingKeys.js'
import { toBase64, verify } from '#lib/script/signing/envelope.js'
import { createAuthContext, withRequestIdentity, type AuthContext } from '#lib/script/authorization/context.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import type { Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

const ORIGIN = 'https://cms.example.com'
const DOMAIN = 'cms.example.com'
const ADDRESS = '203.0.113.7'
const MINUTE_MS = 60_000
const RECENT_MS = 10 * MINUTE_MS
const ENDS_AHEAD_MS = 10_000
const DAY_MS = 86_400_000

const logged = vi.hoisted(() => ({ records: [] as LogRecord[] }))
const mockedStorage = vi.hoisted(() => ({ providers: undefined as unknown as typeof memoryProviders }))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const replaced: Record<PropertyKey, unknown> = {
    passkeys: { origin: 'https://cms.example.com' },
    authorization: { roles: {}, assignments: {} },
    logging: async () => ({ write: async (record: LogRecord) => { logged.records.push(record) } })
  }
  return {
    host: new Proxy(host, {
      get: (target, key) => Object.hasOwn(replaced, key) ? replaced[key] : Reflect.get(target, key)
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { spyableProviders, memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  mockedStorage.providers = memoryProviders
  return spyableProviders
})
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async () => {
  const { testPolicyReaders } = await import('#lib/script/testing/signingKeys.js')
  const oneMinuteAccess = async () => ({ ...await testPolicyReaders.accessPolicy(), accessTokenMinutes: 1 })
  return { ...testPolicyReaders, accessPolicy: oneMinuteAccess, cachedAccessPolicy: oneMinuteAccess }
})

const ownModulePath = './own.server'
const authModulePath = '#lib/script/auth/auth.server.js'
const providerModulePath = './provider.server'
const ownModule = async () => await import(/* @vite-ignore */ ownModulePath)
const authModule = async () => await import(/* @vite-ignore */ authModulePath)
const providerModule = async () => await import(/* @vite-ignore */ providerModulePath)

const PATH = '.genoacms/security/passkeys.json'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'

const passkey = (id: string, name: string, addedAt = 1_000) => ({ id, publicKey: 'cHVibGljLWtleQ', name, addedAt })

const LAPTOP = passkey('YWRhLWxhcHRvcA', 'Laptop', 1_000)
const PHONE = passkey('YWRhLXBob25l', 'Phone', 2_000)
const GRACES = passkey('Z3JhY2UtbGFwdG9w', 'Tablet', 3_000)

const openLink = () => ({ tokenHash: createHash('sha256').update('open', 'utf8').digest('hex'), expiresAt: Date.now() + DAY_MS })

const peopleWith = (ada: object = { passkeys: [LAPTOP, PHONE] }, grace: object = { passkeys: [GRACES] }) => ({ ada, grace })

function storePasskeys (people: Record<string, unknown> = peopleWith(), endedAt = 0): void {
  memory.set(PATH, JSON.stringify(passkeySigned({ sequence: 1, endedAt, people } as unknown as JsonValue)))
  memorySecrets.set(MARK, '1')
}

async function storeAccounts (): Promise<void> {
  const { writeUsersManifest } = await import('#lib/script/authorization/manifests.server.js')
  await writeUsersManifest(['ada', 'grace'].map(name =>
    ({ subject: `passkey:${name}`, email: `${name}@example.com`, roles: [] })))
}

const contextOf = (subject: string): AuthContext =>
  withRequestIdentity(createAuthContext(`passkey:${subject}`, []), { email: `${subject}@example.com`, address: ADDRESS })

const ADA = contextOf('ada')

const justNow = (): number => Date.now() - MINUTE_MS

const SESSION_ID = randomUUID()

interface OwnSession { id: string, beganAt: number }

const sessionAt = (beganAt: number): OwnSession => ({ id: SESSION_ID, beganAt })

const recentSession = (): OwnSession => sessionAt(justNow())

const askedOf = (challenge = testAddChallengeOf(SESSION_ID), subject = 'ada'): AskedAnswer =>
  ({ challenge, rpId: DOMAIN, origin: ORIGIN, subject })

const newDevice = softwarePasskey()

const submitted = (credential: unknown = newDevice.created(askedOf()), name: unknown = 'Tablet') =>
  ({ name, credential })

const stored = ({ id, publicKey }: SoftwarePasskey) => ({ id, publicKey, name: 'Held', addedAt: 1_000 })

const listedOf = (...passkeys: Array<typeof LAPTOP>) =>
  passkeys.map(({ id, name, addedAt }) => ({ id, name, addedAt }))

async function add (session: OwnSession | undefined, submission = submitted(), ctx = ADA): Promise<unknown> {
  const { addOwnPasskey } = await ownModule()
  return await addOwnPasskey(ctx, session, submission)
}

const storedPayload = (): Parsed => memory.json(PATH).payload

const storedAda = (): Parsed => storedPayload().people.ada

async function recordedEntries (): Promise<Parsed[]> {
  return await Promise.all(logged.records.map(async record => {
    const resolved = await testKeyResolution.resolveVerificationKey((record.payload as { keyId: string }).keyId)
    if (!resolved.ok) throw new Error(resolved.reason)
    const result = verify<Parsed>(record.payload, 'genoacms.activityEntry.v1', resolved.key)
    if (!result.valid) throw new Error(result.reason)
    return result.payload
  }))
}

const outcomesOfEntries = async (): Promise<unknown[]> =>
  (await recordedEntries()).map(({ action, outcome, error }) => ({ action, outcome, error }))

const failedWith = (refusal: string) =>
  [{ action: 'passkey.add', outcome: 'failed', error: `passkeys/${refusal}` }]

const ACTOR = { kind: 'person', subject: 'passkey:ada', email: 'ada@example.com', address: ADDRESS }

let writes: string[]
let written: string[]

function countWrites (): void {
  const real = mockedStorage.providers.uploadObject
  vi.spyOn(mockedStorage.providers, 'uploadObject').mockImplementation(async (reference, data, options) => {
    writes.push(reference.name)
    return await real(reference, data, options)
  })
}

const passkeyWrites = (): string[] => writes.filter(name => name === PATH)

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

describe('my passkeys', () => {
  it('PASSKEYS.KEY-12: a person sees their own passkeys and nobody else\'s', async () => {
    const { readOwnPasskeys } = await ownModule()

    const own = await readOwnPasskeys(ADA, recentSession())

    expect(own.passkeys).toStrictEqual(listedOf(LAPTOP, PHONE))
    expect(own.recent).toBe(true)
  })

  const NOW = Date.UTC(2026, 11, 24, 12)

  const creationOptions = (subject: string, shown: string, held: Array<typeof LAPTOP>) => ({
    rp: { id: DOMAIN, name: 'GenoaCMS' },
    user: { id: userHandleOf(subject), name: shown, displayName: shown },
    challenge: testAddChallengeOf(SESSION_ID),
    pubKeyCredParams: [{ type: 'public-key', alg: -8 }, { type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: held.map(({ id }) => ({ id, type: 'public-key' })),
    attestation: 'none',
    timeout: 300_000
  })

  const PEOPLE_SHOWN = [
    { name: 'with an email', subject: 'ada', email: 'ada@example.com', shown: 'ada@example.com' },
    { name: 'without an email', subject: 'grace', email: '', shown: 'grace' }
  ]

  it.each(PEOPLE_SHOWN)('PASSKEYS.KEY-12, PASSKEYS.KEY-8: a recent session gets the options of a new passkey: $name', async ({ subject, email, shown }) => {
    const held = [LAPTOP, PHONE].map(each => ({ ...each, id: `${each.id}-${subject}` }))
    storePasskeys({ [subject]: { passkeys: held } })
    const ctx = withRequestIdentity(createAuthContext(`passkey:${subject}`, []), { email, address: ADDRESS })
    const { readOwnPasskeys } = await ownModule()

    const own = await readOwnPasskeys(ctx, recentSession())

    expect(own.options).toEqual(creationOptions(subject, shown, held))
  })

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-13: a session that is not recent gets no options', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    const { readOwnPasskeys } = await ownModule()

    const old = await readOwnPasskeys(ADA, sessionAt(NOW - RECENT_MS))

    expect(old.options).toBeUndefined()
    expect(old.recent).toBe(false)
    expect((await readOwnPasskeys(ADA, sessionAt(NOW - RECENT_MS + 1))).options).toBeDefined()
  })
})

describe('adding a passkey on the spot', () => {
  it('PASSKEYS.KEY-12, ACTIVITY.RECORD-1: a passkey is added on the spot', async () => {
    const link = openLink()
    const graces = { passkeys: [GRACES], link: openLink() }
    storePasskeys(peopleWith({ passkeys: [LAPTOP, PHONE], link }, graces))
    countWrites()
    const before = Date.now()

    expect(await add(recentSession(), submitted(newDevice.created(askedOf()), '  Tablet  '))).toBeUndefined()

    const after = Date.now()
    expect(passkeyWrites()).toHaveLength(1)
    expect(storedAda()).toStrictEqual({
      passkeys: [LAPTOP, PHONE, { id: newDevice.id, publicKey: newDevice.publicKey, name: 'Tablet', addedAt: expect.any(Number) }],
      link
    })
    expect(storedAda().passkeys[2].addedAt).toBeGreaterThanOrEqual(before)
    expect(storedAda().passkeys[2].addedAt).toBeLessThanOrEqual(after)
    expect(storedPayload().people.grace).toStrictEqual(graces)
    expect(await recordedEntries()).toEqual([expect.objectContaining({
      action: 'passkey.add', outcome: 'succeeded', actor: ACTOR, target: { account: 'passkey:ada' }
    })])
  })

  it.each([
    { name: 'an empty one', deviceName: '' },
    { name: '65 characters', deviceName: 'a'.repeat(65) }
  ])('PASSKEYS.KEY-12, PASSKEYS.KEY-9, ACTIVITY.RECORD-6: a name that breaks its rule adds nothing: $name', async ({ deviceName }) => {
    const before = memory.text(PATH)

    expect(await add(recentSession(), submitted(newDevice.created(askedOf()), deviceName))).toBe('invalid-name')

    expect(memory.text(PATH)).toBe(before)
    expect(await outcomesOfEntries()).toEqual(failedWith('invalid-name'))
  })

  const LINK_TOKEN = 'a'.repeat(43)

  const setupChallengeOf = (token: string): string =>
    createHash('sha256').update(`genoacms.passkeySetup.v1:${token}`, 'utf8').digest('base64url')

  const answering = (asked: AskedAnswer, changed?: ChangedAnswer) => () => newDevice.created(asked, changed)

  const NOT_FOR_THIS_SESSION = [
    { name: 'the challenge of another session', credential: answering(askedOf(testAddChallengeOf(randomUUID()))) },
    { name: 'the challenge of a setup link', credential: answering(askedOf(setupChallengeOf(LINK_TOKEN))) },
    { name: 'another origin', credential: answering({ ...askedOf(), origin: 'https://evil.example.com' }) },
    { name: 'a user who was not checked', credential: answering(askedOf(), { flags: USER_PRESENT }) }
  ]

  it.each(NOT_FOR_THIS_SESSION)('PASSKEYS.KEY-12, PASSKEYS.KEY-9, ACTIVITY.RECORD-6: an answer that is not for this session adds nothing: $name', async ({ credential }) => {
    const tokenHash = createHash('sha256').update(LINK_TOKEN, 'utf8').digest('hex')
    storePasskeys(peopleWith({ passkeys: [LAPTOP], link: { tokenHash, expiresAt: Date.now() + DAY_MS } }))
    const before = memory.text(PATH)

    expect(await add(recentSession(), submitted(credential()))).toBe('not-accepted')

    expect(memory.text(PATH)).toBe(before)
    expect(await outcomesOfEntries()).toEqual(failedWith('not-accepted'))
  })

  const adasHeld = softwarePasskey()
  const gracesHeld = softwarePasskey()

  it.each([
    { name: 'an id of this person', device: adasHeld },
    { name: 'an id of another person', device: gracesHeld }
  ])('PASSKEYS.KEY-12, PASSKEYS.KEY-9: a passkey that is stored already is not added: $name', async ({ device }) => {
    storePasskeys(peopleWith({ passkeys: [stored(adasHeld)] }, { passkeys: [stored(gracesHeld)] }))
    const before = memory.text(PATH)

    expect(await add(recentSession(), submitted(device.created(askedOf())))).toBe('not-accepted')

    expect(memory.text(PATH)).toBe(before)
    expect(await outcomesOfEntries()).toEqual(failedWith('not-accepted'))
  })

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-13, ACTIVITY.RECORD-6: an old session is refused first, whatever it submits', async () => {
    const before = memory.text(PATH)

    expect(await add(sessionAt(Date.now() - RECENT_MS), { name: '', credential: undefined })).toBe('sign-in-again')
    expect(await add(sessionAt(Date.now() - RECENT_MS), { name: 'Tablet', credential: 'none' })).toBe('sign-in-again')

    expect(memory.text(PATH)).toBe(before)
    expect(await outcomesOfEntries()).toEqual([...failedWith('sign-in-again'), ...failedWith('sign-in-again')])
  })

  it('PASSKEYS.KEY-12: an answer still counts after the session was renewed', async () => {
    const NOW = Date.UTC(2026, 11, 24, 12)
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    const { openSession, authenticateRequest, ownSession } = await authModule()
    const { readOwnPasskeys } = await ownModule()
    const jar = new Map<string, string>()
    const cookies = {
      get: (name: string) => jar.get(name),
      set: (name: string, value: string) => { jar.set(name, value) },
      delete: (name: string) => { jar.delete(name) }
    }
    const user = { sub: 'ada', provider: 'passkey' }
    await openSession(cookies, { subject: 'ada', email: 'ada@example.com' }, 'passkey')
    const { options } = await readOwnPasskeys(ADA, await ownSession(cookies, user))
    const cookiesBefore = [...jar.values()]
    vi.setSystemTime(NOW + 2 * MINUTE_MS)
    expect(await authenticateRequest(cookies)).toBeDefined()
    expect([...jar.values()]).not.toEqual(cookiesBefore)

    const credential = newDevice.created(askedOf(options.challenge))

    expect(await add(await ownSession(cookies, user), submitted(credential))).toBeUndefined()
    expect(storedAda().passkeys.at(-1).id).toBe(newDevice.id)
  })

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-3: while the document is damaged nothing is added', async () => {
    memory.set(PATH, 'not json {')

    expect(await add(recentSession())).toBe('unavailable')

    expect(memory.text(PATH)).toBe('not json {')
    expect(await outcomesOfEntries()).toEqual(failedWith('damaged'))
    expect(written.join('\n')).toContain('passkeys/damaged')
  })
})

describe('removing a passkey', () => {
  it('PASSKEYS.KEY-11, ACTIVITY.RECORD-1: removing takes the passkey and the open link away, and ends the person\'s sessions', async () => {
    const graces = { passkeys: [GRACES], link: openLink() }
    storePasskeys(peopleWith({ passkeys: [LAPTOP, PHONE], link: openLink() }, graces))
    countWrites()
    const { removeOwnPasskey } = await ownModule()
    const before = Date.now()

    await removeOwnPasskey(ADA, recentSession(), LAPTOP.id)

    const after = Date.now()
    expect(passkeyWrites()).toHaveLength(1)
    expect(storedAda()).toStrictEqual({ passkeys: [PHONE], endedAt: expect.any(Number) })
    expect(storedAda().endedAt).toBeGreaterThanOrEqual(before + ENDS_AHEAD_MS)
    expect(storedAda().endedAt).toBeLessThanOrEqual(after + ENDS_AHEAD_MS)
    expect(storedPayload().people.grace).toStrictEqual(graces)
    expect(storedPayload().endedAt).toBe(0)
    expect(await recordedEntries()).toEqual([expect.objectContaining({
      action: 'passkey.remove', outcome: 'succeeded', actor: ACTOR, target: { account: 'passkey:ada', passkey: 'Laptop' }
    })])
  })

  it('PASSKEYS.KEY-11, PASSKEYS.KEY-6: after a removal no session of the person is renewed', async () => {
    const older = Date.now() - 5 * MINUTE_MS
    const newer = justNow()
    const { removeOwnPasskey } = await ownModule()

    await removeOwnPasskey(ADA, sessionAt(newer), LAPTOP.id)

    const { renewedIdentity } = await providerModule()
    expect(await renewedIdentity('ada', older)).toBeNull()
    expect(await renewedIdentity('ada', newer)).toBeNull()
    expect(await renewedIdentity('grace', older)).toEqual({ subject: 'grace', email: 'grace@example.com' })
  })

  it('PASSKEYS.KEY-11: the only passkey stays', async () => {
    storePasskeys(peopleWith({ passkeys: [LAPTOP] }))
    const before = memory.text(PATH)
    const { removeOwnPasskey } = await ownModule()

    await expect(removeOwnPasskey(ADA, recentSession(), LAPTOP.id)).rejects.toThrow('passkeys/last-passkey')

    expect(memory.text(PATH)).toBe(before)
    const entries = await recordedEntries()
    expect(entries).toEqual([expect.objectContaining({ action: 'passkey.remove', outcome: 'failed', error: 'passkeys/last-passkey' })])
    expect(entries[0].target).toStrictEqual({ account: 'passkey:ada' })
  })

  it('PASSKEYS.KEY-11: a passkey of somebody else is not found', async () => {
    storePasskeys(peopleWith({ passkeys: [LAPTOP] }))
    const before = memory.text(PATH)
    const { removeOwnPasskey } = await ownModule()

    for (const id of [GRACES.id, 'dW5rbm93bg']) {
      await expect(removeOwnPasskey(ADA, recentSession(), id)).rejects.toThrow('passkeys/not-found')
    }

    expect(memory.text(PATH)).toBe(before)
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

  it('PASSKEYS.KEY-11, PASSKEYS.KEY-2: of two removals at once one passkey stays', async () => {
    const sessions = [justNow() - MINUTE_MS, justNow()]
    const { removeOwnPasskey } = await ownModule()
    bothLookBeforeEitherWrites()

    const results = await Promise.allSettled([LAPTOP, PHONE].map(async ({ id }, index) =>
      await removeOwnPasskey(ADA, sessionAt(sessions[index]), id)))

    expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(storedAda().passkeys).toHaveLength(1)
  })
})

describe('a recent sign-in', () => {
  const NOW = Date.UTC(2026, 11, 24, 12)
  const LATELY = NOW - 1_000

  const NOT_RECENT: Array<{ name: string, beganAt?: number, ofPerson?: number, ofDocument?: number }> = [
    { name: 'began exactly 10 minutes ago', beganAt: NOW - RECENT_MS },
    { name: 'began longer ago', beganAt: NOW - 6 * RECENT_MS },
    { name: 'began at an unknown time' },
    { name: 'began at the endedAt of the person', beganAt: LATELY, ofPerson: LATELY },
    { name: 'began at the endedAt of the document', beganAt: LATELY, ofDocument: LATELY }
  ]

  it.each(NOT_RECENT)('PASSKEYS.KEY-13: a session that is not recent changes nothing: $name', async ({ beganAt, ofPerson, ofDocument }) => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    const ada = ofPerson === undefined ? { passkeys: [LAPTOP, PHONE] } : { passkeys: [LAPTOP, PHONE], endedAt: ofPerson }
    storePasskeys(peopleWith(ada), ofDocument)
    const before = memory.text(PATH)
    const session = beganAt === undefined ? undefined : sessionAt(beganAt)
    const { readOwnPasskeys, removeOwnPasskey } = await ownModule()

    const own = await readOwnPasskeys(ADA, session)
    expect(own.recent).toBe(false)
    expect(own.options).toBeUndefined()
    expect(await add(session)).toBe('sign-in-again')
    for (const id of [LAPTOP.id, 'dW5rbm93bg']) {
      await expect(removeOwnPasskey(ADA, session, id)).rejects.toThrow('passkeys/sign-in-again')
    }

    expect(memory.text(PATH)).toBe(before)
  })

  it('PASSKEYS.KEY-13: a session 1 ms younger than 10 minutes is recent', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    storePasskeys()
    const session = sessionAt(NOW - RECENT_MS + 1)
    const { readOwnPasskeys, removeOwnPasskey } = await ownModule()

    expect((await readOwnPasskeys(ADA, session)).recent).toBe(true)
    expect(await add(session)).toBeUndefined()
    await removeOwnPasskey(ADA, session, LAPTOP.id)

    expect(storedAda().passkeys).toEqual([PHONE, expect.objectContaining({ id: newDevice.id })])
  })

  function removedBeforeTheWrite (removal: () => Promise<void>): void {
    const real = mockedStorage.providers.uploadObject
    let removed = false
    vi.spyOn(mockedStorage.providers, 'uploadObject').mockImplementation(async (reference, data, options) => {
      if (reference.name === PATH && !removed) {
        removed = true
        await removal()
      }
      return await real(reference, data, options)
    })
  }

  it('PASSKEYS.KEY-13: a session that is ended during the change adds nothing', async () => {
    const { removeOwnPasskey } = await ownModule()
    removedBeforeTheWrite(async () => { await removeOwnPasskey(ADA, recentSession(), PHONE.id) })

    expect(await add(recentSession())).toBe('sign-in-again')

    expect(storedAda().passkeys).toEqual([LAPTOP])
    expect(await outcomesOfEntries()).toEqual(expect.arrayContaining(failedWith('sign-in-again')))
  })

  it('PASSKEYS.KEY-13, PASSKEYS.KEY-11: a session that is ended during the change removes nothing', async () => {
    const tablet = passkey('YWRhLXRhYmxldA', 'Tablet', 4_000)
    storePasskeys(peopleWith({ passkeys: [LAPTOP, PHONE, tablet] }))
    const { removeOwnPasskey } = await ownModule()
    removedBeforeTheWrite(async () => { await removeOwnPasskey(ADA, recentSession(), PHONE.id) })

    await expect(removeOwnPasskey(ADA, recentSession(), LAPTOP.id)).rejects.toThrow('passkeys/sign-in-again')

    expect(storedAda().passkeys).toEqual([LAPTOP, tablet])
  })
})
