import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { LogRecord } from '@genoacms/contracts/logging'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole, clearDeclarations, declared, setLoggingAdapter, clearLoggingAdapter } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, passkeySigned, testAddChallengeOf } from '#lib/script/testing/keyManifests.js'
import { softwarePasskey } from '#lib/script/testing/softwarePasskey.js'
import { testKeyResolution } from '#lib/script/testing/signingKeys.js'
import { toBase64, verify } from '#lib/script/signing/envelope.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { importModule, principal, type Parsed } from '#lib/script/testing/requests.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import type { Permission } from '#lib/script/authorization/permissions.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'

vi.setConfig({ testTimeout: 60_000 })

const ORIGIN = 'https://cms.example.com'

const hooks = vi.hoisted(() => ({
  locked: false,
  passkeys: undefined as undefined | { origin: string }
}))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return {
    host: new Proxy(withDeclarations(host), {
      get: (target, key) => key === 'passkeys' ? hooks.passkeys : Reflect.get(target, key)
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testPolicyReaders)
vi.mock('#lib/script/authorization/declared.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/authorization/declared.server.js')>(),
  isAdministrationLocked: () => hooks.locked
}))
vi.mock('#lib/script/database/database.server.js', () => ({
  getCollectionReferences: () => [],
  getCollectionReference: async () => { throw new Error('collection/not-found') }
}))

const PATH = '.genoacms/security/passkeys.json'
const USERS_PATH = '.genoacms/security/users.json'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'

const configuration = async () => await importModule('#lib/script/configuration/user.server.js')
const manifests = async () => await importModule('#lib/script/authorization/manifests.server.js')
const administration = async () => await importModule('#lib/script/authorization/administration.server.js')

const contextWith = (permissions: Permission[], subject: string): AuthContext => principal(permissions, subject)

const accountAdmin = contextWith(['config:users:manage'], 'primary:admin')
const bothAdmin = contextWith(['config:users:manage', 'config:roles:manage'], 'primary:owner')
const nobody = contextWith([], 'primary:nobody')

const STORED_ADA = { subject: 'passkey:ada', email: 'ada@example.com', roles: [] as string[] }
const STORED_PRIMARY = { subject: 'primary:ada', email: 'ada@example.com', roles: [] as string[] }

const logged: LogRecord[] = []

async function recordedEntries (): Promise<Parsed[]> {
  return await Promise.all(logged.map(async record => {
    const resolved = await testKeyResolution.resolveVerificationKey((record.payload as { keyId: string }).keyId)
    if (!resolved.ok) throw new Error(resolved.reason)
    const result = verify<Parsed>(record.payload, 'genoacms.activityEntry.v1', resolved.key)
    if (!result.valid) throw new Error(result.reason)
    return result.payload
  }))
}

async function storeAccounts (accounts = [STORED_ADA], roles: Parsed[] = []): Promise<void> {
  const { writeRolesManifest, writeUsersManifest } = await manifests()
  memory.clear()
  await writeRolesManifest(roles)
  await writeUsersManifest(accounts)
}

async function storedAccounts (): Promise<Parsed[]> {
  const { loadUsers } = await administration()
  const loaded = await loadUsers()
  if (!loaded.ok) throw new Error(loaded.reason)
  return loaded.value.value
}

const writtenDocuments = (): Array<string | undefined> => [memory.text(USERS_PATH), memory.text(PATH)]

function declare (...subjects: string[]): void {
  declared.roles.Declared = [{ permission: 'compositions:read', resource: '*' }]
  for (const subject of subjects) declared.assignments[subject] = ['Declared']
}

async function reasonOf (attempt: Promise<unknown>): Promise<string | undefined> {
  try {
    const result = await attempt as { ok: boolean, reason?: string } | undefined
    return result?.reason
  } catch (error) {
    return (error as Error).message
  }
}

async function expectDenied (attempt: Promise<unknown>, permission: Permission): Promise<void> {
  const error = await attempt.then(() => undefined, (caught: unknown) => caught)
  expect(error).toBeInstanceOf(PermissionDeniedError)
  expect(error).toMatchObject({ permission })
}

const tokenOf = (link: string): string => link.slice(link.indexOf('#') + 1)

beforeEach(async () => {
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  clearDeclarations()
  hooks.locked = false
  hooks.passkeys = { origin: ORIGIN }
  logged.length = 0
  captureConsole()
  setLoggingAdapter({ write: async (record: LogRecord) => { logged.push(record) } } as never)
  await storeAccounts()
})

afterEach(() => {
  clearLoggingAdapter()
  vi.restoreAllMocks()
})

describe('adding a passkey account', () => {
  const UUID_ACCOUNT = /^passkey:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

  it('PASSKEYS.KEY-10, ACCESS.CHANGE-3: core makes the subject of a passkey account', async () => {
    await storeAccounts([])
    const { createUserPasskeyAccount } = await configuration()

    for (const email of ['jo@example.com', 'sam@example.com']) {
      expect(await createUserPasskeyAccount(accountAdmin, { email, roles: [] })).toMatchObject({ ok: true })
    }

    const stored = await storedAccounts()
    expect(stored.map(({ email }) => email)).toEqual(['jo@example.com', 'sam@example.com'])
    for (const { subject } of stored) expect(subject).toMatch(UUID_ACCOUNT)
    expect(new Set(stored.map(({ subject }) => subject)).size).toBe(2)
    expect(await recordedEntries()).toEqual(stored.map(({ subject }) =>
      expect.objectContaining({ action: 'account.create', outcome: 'succeeded', target: { account: subject } })))
  })

  it('PASSKEYS.KEY-10, ACCESS.CHECK-3: a passkey account with roles needs the right to give them', async () => {
    await storeAccounts([], [{ name: 'Editor', grants: [{ permission: 'compositions:read', resource: '*' }] }])
    const before = writtenDocuments()
    const { createUserPasskeyAccount } = await configuration()

    const attempt = createUserPasskeyAccount(accountAdmin, { email: 'jo@example.com', roles: ['Editor'] })

    await expectDenied(attempt, 'config:roles:manage')
    expect(writtenDocuments()).toEqual(before)
  })

  const NAMED: Array<{ name: string, subject: string, arrange: () => Promise<void> | void }> = [
    { name: 'a new subject', subject: 'passkey:new', arrange: () => {} },
    { name: 'a stored subject', subject: 'passkey:ada', arrange: () => {} },
    { name: 'a declared subject', subject: 'passkey:filip', arrange: () => { declare('passkey:filip') } }
  ]

  it.each(NAMED)('PASSKEYS.KEY-10, ACCESS.CHANGE-3: a request cannot name the subject of a passkey account: $name', async ({ subject, arrange }) => {
    await arrange()
    const before = writtenDocuments()
    const { upsertUserAccount } = await configuration()

    const result = await upsertUserAccount(accountAdmin, { subject, email: 'jo@example.com', roles: [] })

    expect(result).toMatchObject({ ok: false, reason: 'user/subject-not-accepted' })
    expect(writtenDocuments()).toEqual(before)
  })

  it('ACCESS.CHANGE-3: a passkey key without a subject is an invalid key', async () => {
    const { upsertUserAccount } = await configuration()

    const result = await upsertUserAccount(accountAdmin, { subject: 'passkey:', email: 'jo@example.com', roles: [] })

    expect(result).toMatchObject({ ok: false, reason: 'user/invalid-principal-key' })
  })

  it('PASSKEYS.KEY-10: without passkeys in the config neither an account nor a link is made', async () => {
    hooks.passkeys = undefined
    const before = writtenDocuments()
    const { createUserPasskeyAccount, createUserSetupLink } = await configuration()

    expect(await reasonOf(createUserPasskeyAccount(bothAdmin, { email: 'jo@example.com', roles: [] })))
      .toBe('passkeys/not-configured')
    expect(await reasonOf(createUserSetupLink(bothAdmin, 'passkey:ada'))).toBe('passkeys/not-configured')

    expect(writtenDocuments()).toEqual(before)
  })

  interface Barred { name: string, ctx: AuthContext, locked: boolean, reason?: string }

  const BARRED: Barred[] = [
    { name: 'no config:users:manage', ctx: nobody, locked: false },
    { name: 'a lock', ctx: accountAdmin, locked: true, reason: 'administration/locked-by-configuration' }
  ]

  it.each(BARRED)('PASSKEYS.KEY-10, ACCESS.CHECK-3, ACCESS.DECLARATION-4: the permission and the lock are checked before the config: $name', async ({ ctx, locked, reason }) => {
    hooks.passkeys = undefined
    hooks.locked = locked
    const { createUserPasskeyAccount, createUserSetupLink } = await configuration()

    const attempts = [
      () => createUserPasskeyAccount(ctx, { email: 'jo@example.com', roles: [] }),
      () => createUserSetupLink(ctx, 'passkey:ada')
    ]

    for (const attempt of attempts) {
      if (reason === undefined) await expectDenied(attempt(), 'config:users:manage')
      else expect(await reasonOf(attempt())).toBe(reason)
    }
  })
})

describe('making a setup link for somebody', () => {
  it('PASSKEYS.KEY-10, ACCESS.CHECK-3, ACTIVITY.RECORD-1: a manager makes a setup link for a stored person', async () => {
    const { createUserSetupLink } = await configuration()

    const link = await createUserSetupLink(bothAdmin, 'passkey:ada')

    expect(link.startsWith(`${ORIGIN}/passkey#`)).toBe(true)
    const { openSetup } = await importModule('#lib/script/passkeys/setup.server.js')
    expect(await openSetup(tokenOf(link))).toMatchObject({ kind: 'open', person: 'ada@example.com' })
    expect(await recordedEntries()).toEqual([expect.objectContaining({
      action: 'passkey.link',
      outcome: 'succeeded',
      target: { account: 'passkey:ada' },
      actor: expect.objectContaining({ subject: 'primary:owner' })
    })])
  })

  interface Refusal { name: string, ctx: AuthContext, account: string, locked: boolean, reason?: string, denied?: Permission }

  const REFUSALS: Refusal[] = [
    { name: 'no config:users:manage', ctx: nobody, account: 'primary:ada', locked: true, denied: 'config:users:manage' },
    { name: 'a lock', ctx: accountAdmin, account: 'primary:ada', locked: true, reason: 'administration/locked-by-configuration' },
    { name: 'an account of another provider', ctx: accountAdmin, account: 'primary:ada', locked: false, reason: 'passkeys/unknown-person: primary:ada' },
    { name: 'no such account', ctx: accountAdmin, account: 'passkey:nobody', locked: false, reason: 'passkeys/unknown-person: passkey:nobody' },
    { name: 'a declared account', ctx: accountAdmin, account: 'passkey:filip', locked: false, reason: 'passkeys/declared' },
    { name: 'no config:roles:manage', ctx: accountAdmin, account: 'passkey:ada', locked: false, denied: 'config:roles:manage' }
  ]

  it.each(REFUSALS)('PASSKEYS.KEY-10, ACCESS.CHECK-3, ACCESS.DECLARATION-4: what a link needs is checked in order: $name', async ({ ctx, account, locked, reason, denied }) => {
    declare('primary:ada', 'passkey:filip')
    hooks.locked = locked
    const before = writtenDocuments()
    const { createUserSetupLink } = await configuration()

    const attempt = createUserSetupLink(ctx, account)

    if (denied === undefined) {
      expect(await reasonOf(attempt)).toBe(reason)
    } else {
      await expectDenied(attempt, denied)
    }
    expect(writtenDocuments()).toEqual(before)
  })

  it('PASSKEYS.KEY-10: an account of another provider gets no link', async () => {
    await storeAccounts([STORED_PRIMARY])
    const before = writtenDocuments()
    const { createUserSetupLink } = await configuration()
    const refused = 'passkeys/unknown-person: primary:ada'

    expect(await reasonOf(createUserSetupLink(bothAdmin, 'primary:ada'))).toBe(refused)
    await storeAccounts([])
    declare('primary:ada')
    expect(await reasonOf(createUserSetupLink(bothAdmin, 'primary:ada'))).toBe(refused)

    expect(memory.text(PATH)).toBe(before[1])
  })
})

describe('the lock', () => {
  const passkey = (id: string) => ({ id, publicKey: 'cHVibGljLWtleQ', name: 'Laptop', addedAt: 1_000 })

  function storePasskeys (): void {
    const people = { ada: { passkeys: [passkey('YWRhLW9uZQ'), passkey('YWRhLXR3bw')] } }
    memory.set(PATH, JSON.stringify(passkeySigned({
      sequence: 1,
      endedAt: 0,
      people
    } as unknown as JsonValue)))
    memorySecrets.set(MARK, '1')
  }

  it('PASSKEYS.KEY-12, ACCESS.DECLARATION-4: the lock does not stop people managing their own passkeys', async () => {
    hooks.locked = true
    storePasskeys()
    const { addOwnPasskey, removeOwnPasskey } = await importModule('#lib/script/passkeys/own.server.js')
    const ada = contextWith([], 'passkey:ada')
    const session = { id: 'the-session-of-ada', beganAt: Date.now() }
    const device = softwarePasskey()
    const credential = device.created({
      challenge: testAddChallengeOf(session.id), rpId: 'cms.example.com', origin: ORIGIN, subject: 'ada'
    })

    await expect(addOwnPasskey(ada, session, { name: 'Phone', credential })).resolves.toBeUndefined()
    await removeOwnPasskey(ada, session, 'YWRhLW9uZQ')

    expect(memory.json(PATH).payload.people.ada.passkeys)
      .toEqual([passkey('YWRhLXR3bw'), expect.objectContaining({ id: device.id })])
  })
})
