import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole, clearDeclarations, declared } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed } from '#lib/script/testing/keyManifests.js'
import { toBase64 } from '#lib/script/signing/envelope.js'
import { importModule, principal, runAction, type Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

const ORIGIN = 'https://cms.example.com'

const hooks = vi.hoisted(() => ({ passkeys: undefined as undefined | { origin: string } }))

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
vi.mock('#lib/script/database/database.server.js', () => ({
  getCollectionReferences: () => [],
  getCollectionReference: async () => { throw new Error('collection/not-found') }
}))

const { load, actions } = await import('./+page.server')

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

const submit = async (action: string, fields: Record<string, string>) =>
  await runAction(actions, action, fields, { auth: administrator, path: '/configuration/iam' })

const authProviders = async (): Promise<string[]> =>
  (await load({ locals: { auth: administrator } } as never) as Parsed).authProviders

beforeEach(async () => {
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  clearDeclarations()
  hooks.passkeys = { origin: ORIGIN }
  captureConsole()
  await storeAccounts()
})

afterEach(() => { vi.restoreAllMocks() })

describe('passkey accounts on the IAM screen', () => {
  it.fails('PKY-10, ADM-3: the form adds a passkey account without a subject, and refuses one with it', async () => {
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

  it.each(NOT_TEXT)('PKY-10, ADM-3: a subject that is there but no text adds nothing: $name', async ({ subject }) => {
    const fields = { provider: 'passkey', subject: subject as string, email: 'jo@example.com' }

    const answer = await submit('createAccount', fields)

    expect(answer.status).toBe(400)
    expect((await storedAccounts()).map(account => account.subject)).toEqual(['passkey:ada'])
  })

  it.fails('PKY-10: the form gives the link, or the reason why not', async () => {
    declared.roles.Declared = [{ permission: 'pages:read', resource: '*' }]
    declared.assignments['passkey:filip'] = ['Declared']

    const made = await submit('createSetupLink', { subject: 'passkey:ada' })
    const refused = await submit('createSetupLink', { subject: 'passkey:filip' })

    expect(made.status).toBe(200)
    expect(made.data).toEqual({ link: expect.stringMatching(new RegExp(`^${ORIGIN}/passkey#[A-Za-z0-9_-]{43}$`)) })
    expect(refused).toMatchObject({ status: 409, data: { reason: 'passkeys/declared' } })
  })

  it.fails('PKY-4, PKY-10: passkey is offered as the last provider of an account', async () => {
    expect(await authProviders()).toEqual(['array', 'passkey'])

    hooks.passkeys = undefined

    expect(await authProviders()).toEqual(['array'])
  })
})
