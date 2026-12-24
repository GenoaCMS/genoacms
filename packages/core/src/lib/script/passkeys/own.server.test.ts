import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import type { LogRecord } from '@genoacms/contracts/logging'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, rootSigned } from '#lib/script/testing/keyManifests.js'
import { testKeyResolution } from '#lib/script/testing/signingKeys.js'
import { toBase64, verify } from '#lib/script/signing/envelope.js'
import { createAuthContext, withRequestIdentity, type AuthContext } from '#lib/script/authorization/context.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import type { Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

const ORIGIN = 'https://cms.example.com'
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

const ownModulePath = './own.server'
const setupModulePath = './setup.server'
const providerModulePath = './provider.server'
const ownModule = async () => await import(/* @vite-ignore */ ownModulePath)
const setupModule = async () => await import(/* @vite-ignore */ setupModulePath)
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
  memory.set(PATH, JSON.stringify(rootSigned('genoacms.passkeys.v1', { sequence: 1, endedAt, people } as unknown as JsonValue)))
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

const tokenOf = (link: string): string => link.slice(link.indexOf('#') + 1)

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

const ACTOR = { kind: 'person', subject: 'passkey:ada', email: 'ada@example.com', address: ADDRESS }

let writes: string[]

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
  captureConsole()
  await storeAccounts()
  storePasskeys()
  writes = []
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('my passkeys', () => {
  it.fails('PKY-12: a person sees their own passkeys and nobody else\'s', async () => {
    const { readOwnPasskeys } = await ownModule()

    const own = await readOwnPasskeys(ADA, justNow())

    expect(own.passkeys).toStrictEqual([LAPTOP, PHONE].map(({ id, name, addedAt }) => ({ id, name, addedAt })))
    expect(own.recent).toBe(true)
  })

  it.fails('PKY-12, ACT-1: adding makes a link for the person\'s own account', async () => {
    const { createOwnSetupLink } = await ownModule()

    const link = await createOwnSetupLink(ADA, justNow())

    expect(link.startsWith(`${ORIGIN}/passkey#`)).toBe(true)
    const { openSetup } = await setupModule()
    expect(await openSetup(tokenOf(link))).toMatchObject({ kind: 'open', person: 'ada@example.com' })
    expect(await recordedEntries()).toEqual([expect.objectContaining({
      action: 'passkey.link', outcome: 'succeeded', actor: ACTOR, target: { account: 'passkey:ada' }
    })])
  })
})

describe('removing a passkey', () => {
  it.fails('PKY-11, ACT-1: removing takes the passkey and the open link away, and ends the person\'s sessions', async () => {
    const graces = { passkeys: [GRACES], link: openLink() }
    storePasskeys(peopleWith({ passkeys: [LAPTOP, PHONE], link: openLink() }, graces))
    countWrites()
    const { removeOwnPasskey } = await ownModule()
    const before = Date.now()

    await removeOwnPasskey(ADA, justNow(), LAPTOP.id)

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

  it.fails('PKY-11, PKY-6: after a removal no session of the person is renewed', async () => {
    const older = Date.now() - 5 * MINUTE_MS
    const newer = justNow()
    const { removeOwnPasskey } = await ownModule()

    await removeOwnPasskey(ADA, newer, LAPTOP.id)

    const { renewedIdentity } = await providerModule()
    expect(await renewedIdentity('ada', older)).toBeNull()
    expect(await renewedIdentity('ada', newer)).toBeNull()
    expect(await renewedIdentity('grace', older)).toEqual({ subject: 'grace', email: 'grace@example.com' })
  })

  it.fails('PKY-11: the only passkey stays', async () => {
    storePasskeys(peopleWith({ passkeys: [LAPTOP] }))
    const before = memory.text(PATH)
    const { removeOwnPasskey } = await ownModule()

    await expect(removeOwnPasskey(ADA, justNow(), LAPTOP.id)).rejects.toThrow('passkeys/last-passkey')

    expect(memory.text(PATH)).toBe(before)
    const entries = await recordedEntries()
    expect(entries).toEqual([expect.objectContaining({ action: 'passkey.remove', outcome: 'failed', error: 'passkeys/last-passkey' })])
    expect(entries[0].target).toStrictEqual({ account: 'passkey:ada' })
  })

  it.fails('PKY-11: a passkey of somebody else is not found', async () => {
    storePasskeys(peopleWith({ passkeys: [LAPTOP] }))
    const before = memory.text(PATH)
    const { removeOwnPasskey } = await ownModule()

    for (const id of [GRACES.id, 'dW5rbm93bg']) {
      await expect(removeOwnPasskey(ADA, justNow(), id)).rejects.toThrow('passkeys/not-found')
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

  it.fails('PKY-11, PKY-2: of two removals at once one passkey stays', async () => {
    const sessions = [justNow() - MINUTE_MS, justNow()]
    const { removeOwnPasskey } = await ownModule()
    bothLookBeforeEitherWrites()

    const results = await Promise.allSettled([LAPTOP, PHONE].map(async ({ id }, index) =>
      await removeOwnPasskey(ADA, sessions[index], id)))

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

  it.fails.each(NOT_RECENT)('PKY-13: a session that is not recent changes nothing: $name', async ({ beganAt, ofPerson, ofDocument }) => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    const ada = ofPerson === undefined ? { passkeys: [LAPTOP, PHONE] } : { passkeys: [LAPTOP, PHONE], endedAt: ofPerson }
    storePasskeys(peopleWith(ada), ofDocument)
    const before = memory.text(PATH)
    const { readOwnPasskeys, createOwnSetupLink, removeOwnPasskey } = await ownModule()

    expect((await readOwnPasskeys(ADA, beganAt)).recent).toBe(false)
    await expect(createOwnSetupLink(ADA, beganAt)).rejects.toThrow('passkeys/sign-in-again')
    for (const id of [LAPTOP.id, 'dW5rbm93bg']) {
      await expect(removeOwnPasskey(ADA, beganAt, id)).rejects.toThrow('passkeys/sign-in-again')
    }

    expect(memory.text(PATH)).toBe(before)
  })

  it.fails('PKY-13: a session 1 ms younger than 10 minutes is recent', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    storePasskeys()
    const beganAt = NOW - RECENT_MS + 1
    const { readOwnPasskeys, createOwnSetupLink, removeOwnPasskey } = await ownModule()

    expect((await readOwnPasskeys(ADA, beganAt)).recent).toBe(true)
    await expect(createOwnSetupLink(ADA, beganAt)).resolves.toContain(`${ORIGIN}/passkey#`)
    await removeOwnPasskey(ADA, beganAt, LAPTOP.id)

    expect(storedAda().passkeys).toEqual([PHONE])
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

  it.fails('PKY-13: a session that is ended during the change makes no link', async () => {
    const { createOwnSetupLink, removeOwnPasskey } = await ownModule()
    removedBeforeTheWrite(async () => { await removeOwnPasskey(ADA, justNow(), PHONE.id) })

    await expect(createOwnSetupLink(ADA, justNow())).rejects.toThrow('passkeys/sign-in-again')

    expect(storedAda().passkeys).toEqual([LAPTOP])
    expect(storedAda()).not.toHaveProperty('link')
  })

  it.fails('PKY-13, PKY-11: a session that is ended during the change removes nothing', async () => {
    const tablet = passkey('YWRhLXRhYmxldA', 'Tablet', 4_000)
    storePasskeys(peopleWith({ passkeys: [LAPTOP, PHONE, tablet] }))
    const { removeOwnPasskey } = await ownModule()
    removedBeforeTheWrite(async () => { await removeOwnPasskey(ADA, justNow(), PHONE.id) })

    await expect(removeOwnPasskey(ADA, justNow(), LAPTOP.id)).rejects.toThrow('passkeys/sign-in-again')

    expect(storedAda().passkeys).toEqual([LAPTOP, tablet])
  })
})
