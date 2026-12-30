import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, type memoryProviders as MemoryProviders, type refuseStorage as RefuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole, clearDeclarations, declared } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed } from '#lib/script/testing/keyManifests.js'
import { toBase64 } from '#lib/script/signing/envelope.js'
import { importModule, principal, runAction, type Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

const ORIGIN = 'https://cms.example.com'

const hooks = vi.hoisted(() => ({ passkeys: undefined as undefined | { origin: string }, locked: false }))

const mockedStorage = vi.hoisted(() => ({
  refuse: undefined as unknown as typeof RefuseStorage,
  providers: undefined as unknown as typeof MemoryProviders
}))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return {
    host: new Proxy(withDeclarations(host), {
      get: (target, key) => {
        if (key === 'passkeys') return hooks.passkeys
        const value = Reflect.get(target, key)
        return key === 'authorization' && hooks.locked ? { ...value as object, lockRoles: true } : value
      }
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { spyableProviders, refuseStorage, memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  mockedStorage.refuse = refuseStorage
  mockedStorage.providers = memoryProviders
  return spyableProviders
})
const secrets = vi.hoisted(() => ({ unreadable: undefined as string | undefined }))

vi.mock('#lib/script/secrets/providers.server.js', async () => {
  const { memorySecretsProviders } = await import('#lib/script/testing/memorySecrets.js')
  return {
    ...memorySecretsProviders,
    getSecret: async (key: string) => {
      if (key === secrets.unreadable) throw new Error('secrets unreachable')
      return await memorySecretsProviders.getSecret(key)
    }
  }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testPolicyReaders)
vi.mock('#lib/script/database/database.server.js', () => ({
  getCollectionReferences: () => [],
  getCollectionReference: async () => { throw new Error('collection/not-found') }
}))

const { load, actions } = await import('./+page.server')

const PATH = '.genoacms/security/passkeys.json'
const USERS = '.genoacms/security/users.json'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'

const administrator = principal(['config:users:manage', 'config:roles:manage'], 'primary:owner')

async function storeAccounts (): Promise<void> {
  const { writeRolesManifest, writeUsersManifest } = await importModule('#lib/script/authorization/manifests.server.js')
  await writeRolesManifest([])
  await writeUsersManifest([{ subject: 'passkey:ada', email: 'ada@example.com', roles: [] }])
}

async function storedAccounts (): Promise<Parsed[]> {
  const { loadUsers } = await importModule('#lib/script/authorization/administration.server.js')
  const loaded = await loadUsers()
  if (!loaded.ok) throw new Error(loaded.reason)
  return loaded.value.value
}

const submit = async (action: string, fields: Record<string, string>, auth = administrator) =>
  await runAction(actions, action, fields, { auth, path: '/configuration/iam' })

const authProviders = async (): Promise<string[]> =>
  (await load({ locals: { auth: administrator } } as never) as Parsed).authProviders

let written: string[]

beforeEach(async () => {
  hooks.locked = false
  memory.clear()
  memorySecrets.clear()
  secrets.unreadable = undefined
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  clearDeclarations()
  hooks.passkeys = { origin: ORIGIN }
  written = captureConsole()
  await storeAccounts()
})

afterEach(() => { vi.restoreAllMocks() })

describe('passkey accounts on the IAM screen', () => {
  it('PASSKEYS.KEY-10, ACCESS.CHANGE-3: the form adds a passkey account without a subject, and refuses one with it', async () => {
    const added = await submit('createAccount', { provider: 'passkey', email: 'jo@example.com' })

    expect(added.status).toBe(200)
    const jo = (await storedAccounts()).find(({ email }) => email === 'jo@example.com')
    expect(jo?.subject).toMatch(/^passkey:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)

    const named = await submit('createAccount', { provider: 'passkey', subject: 'mine', email: 'jo@example.com' })

    expect(named).toMatchObject({ status: 409, data: { reason: 'user/subject-not-accepted' } })
    expect((await storedAccounts()).map(({ subject }) => subject)).toEqual(['passkey:ada', jo.subject])
  })

  const NOT_TEXT: Array<{ name: string, subject: string | File }> = [
    { name: 'an empty one', subject: '' },
    { name: 'a file', subject: new File(['mine'], 'subject.txt') }
  ]

  it.each(NOT_TEXT)('PASSKEYS.KEY-10, ACCESS.CHANGE-3: a subject that is there but no text adds nothing: $name', async ({ subject }) => {
    const fields = { provider: 'passkey', subject: subject as string, email: 'jo@example.com' }

    const answer = await submit('createAccount', fields)

    expect(answer.status).toBe(400)
    expect((await storedAccounts()).map(account => account.subject)).toEqual(['passkey:ada'])
  })

  it('PASSKEYS.KEY-10: the form gives the link, or the reason why not', async () => {
    declared.roles.Declared = [{ permission: 'compositions:read', resource: '*' }]
    declared.assignments['passkey:filip'] = ['Declared']

    const made = await submit('createSetupLink', { subject: 'passkey:ada' })
    const refused = await submit('createSetupLink', { subject: 'passkey:filip' })

    expect(made.status).toBe(200)
    expect(made.data).toEqual({ link: expect.stringMatching(new RegExp(`^${ORIGIN}/passkey#[A-Za-z0-9_-]{43}$`)) })
    expect(refused).toMatchObject({ status: 409, data: { reason: 'passkeys/declared' } })
  })

  const OUTAGES = [
    { name: 'the document cannot be read', fail: () => { mockedStorage.refuse('getObject', PATH, 'storage unreachable') }, cause: 'storage unreachable' },
    { name: 'the mark cannot be read', fail: () => { secrets.unreadable = MARK }, cause: 'secrets unreachable' },
    { name: 'the accounts cannot be read', fail: () => { mockedStorage.refuse('getObject', USERS, 'storage unreachable') }, cause: 'storage unreachable' },
    { name: 'the document cannot be written', fail: () => { mockedStorage.refuse('uploadObject', PATH, 'storage unreachable') }, cause: 'storage unreachable' }
  ]

  it.each(OUTAGES)('PASSKEYS.KEY-3, PASSKEYS.KEY-10: during an outage making a link says that passkeys are unavailable: $name', async ({ fail, cause }) => {
    fail()

    const answer = await submit('createSetupLink', { subject: 'passkey:ada' })

    expect(answer.status).toBe(409)
    expect(answer.data).toStrictEqual({ reason: 'passkeys/unavailable' })
    expect(written).toContainEqual(expect.stringMatching(new RegExp(`^\\[genoacms:passkeys\\] .*${cause}`)))
    expect(memory.has(PATH)).toBe(false)
  })

  function keepOutrunningWrites (): void {
    const providers = mockedStorage.providers
    const real = providers.uploadObject
    vi.spyOn(providers, 'uploadObject').mockImplementation(async (reference, data, options) => {
      if (reference.name === PATH) memory.set(PATH, memory.text(PATH) as string)
      await real(reference, data, options)
    })
  }

  async function keepTheDocumentBusy (): Promise<void> {
    await submit('createSetupLink', { subject: 'passkey:ada' })
    keepOutrunningWrites()
  }

  it.each([
    { name: 'the lock', arrange: () => { hooks.locked = true }, account: 'passkey:ada', reason: 'administration/locked-by-configuration' },
    { name: 'a config without passkeys', arrange: () => { hooks.passkeys = undefined }, account: 'passkey:ada', reason: 'passkeys/not-configured' },
    { name: 'an account that does not exist', arrange: () => {}, account: 'passkey:gone', reason: 'passkeys/unknown-person: passkey:gone' },
    { name: 'a damaged document', arrange: () => { memory.set(PATH, 'not json {') }, account: 'passkey:ada', reason: 'passkeys/damaged: not JSON' },
    { name: 'a document that stays busy', arrange: keepTheDocumentBusy, account: 'passkey:ada', reason: 'passkeys/busy' }
  ])('PASSKEYS.KEY-3, PASSKEYS.KEY-10: a refused link keeps its reason: $name', async ({ arrange, account, reason }) => {
    await arrange()
    const before = memory.text(PATH)

    const answer = await submit('createSetupLink', { subject: account })

    expect(answer).toMatchObject({ status: 409, data: { reason } })
    expect(memory.text(PATH)).toBe(before)
  })

  it('PASSKEYS.KEY-10, ACCESS.CHECK-3: a denied permission is no refusal of passkeys', async () => {
    const roleManager = principal(['config:roles:manage'], 'primary:owner')

    const answer = await submit('createSetupLink', { subject: 'passkey:ada' }, roleManager)

    expect(answer.status).toBe(403)
    expect(answer.data).toStrictEqual({ reason: 'permission-denied' })
    expect(written.join('\n')).not.toContain('passkeys/unavailable')
    expect(written.join('\n')).not.toContain('[genoacms:passkeys]')
    expect(memory.has(PATH)).toBe(false)
  })

  it('PASSKEYS.KEY-4, PASSKEYS.KEY-10: passkey is offered as the last provider of an account', async () => {
    expect(await authProviders()).toEqual(['array', 'passkey'])

    hooks.passkeys = undefined

    expect(await authProviders()).toEqual(['array'])
  })
})
