import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { memory, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { clearDeclarations } from '#lib/script/testing/host.js'
import { importModule, principal, runAction, type Parsed } from '#lib/script/testing/requests.js'

const database = vi.hoisted(() => ({ unavailable: false, locked: false }))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/authorization/declared.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/authorization/declared.server.js')>(),
  isAdministrationLocked: () => database.locked
}))
vi.mock('#lib/script/database/database.server.js', () => ({
  getCollectionReferences: () => {
    if (database.unavailable) throw new Error('database/unavailable')
    return []
  },
  getCollectionReference: async () => { throw new Error('collection/not-found') }
}))

const { load, actions } = await import('./+page.server')

const ROLES_PATH = '.genoacms/security/roles.json'
const AGENTS_PATH = '.genoacms/security/agents.json'
const administrator = principal(['config:roles:manage', 'config:users:manage'])
const accountManager = principal(['config:users:manage'])

async function thrownBy (run: () => Promise<unknown>): Promise<Parsed> {
  try {
    await run()
    return undefined
  } catch (error) {
    return error
  }
}

beforeEach(() => {
  memory.clear()
  clearDeclarations()
  database.unavailable = false
  database.locked = false
  memory.set(ROLES_PATH, 'not json')
})

describe('opening the IAM screen', () => {
  it('ACCESS.CHECK-3, ACCESS.CHANGE-1: /configuration/iam answers 503 for unreadable manifests even when agents or resources fail', async () => {
    const unreadable = { status: 503, body: { message: 'The stored roles and accounts are damaged, and nothing was changed. An operator finds the reason in the log.' } }

    memory.set(AGENTS_PATH, 'not json')
    expect(await thrownBy(async () => await load({ locals: { auth: administrator } } as never)), 'agents').toMatchObject(unreadable)

    memory.clear()
    memory.set(ROLES_PATH, 'not json')
    database.unavailable = true
    expect(await thrownBy(async () => await load({ locals: { auth: administrator } } as never)), 'resources').toMatchObject(unreadable)
  })
})

describe('opening the IAM screen while the storage fails', () => {
  it('ACCESS.CHANGE-1: the page says that roles and accounts cannot be read', async () => {
    refuseStorage('getObject', ROLES_PATH, 'storage unreachable')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const thrown = await thrownBy(async () => await load({ locals: { auth: administrator } } as never))

      expect(thrown).toMatchObject({ status: 503 })
      expect(thrown.body.message).toBe('The stored roles and accounts cannot be read right now. Try again in a moment.')
    } finally {
      vi.restoreAllMocks()
    }
  })
})

describe('a form for an agent while the stored agents are damaged', () => {
  it.each([
    { name: 'updateAgent', fields: { subject: 'agent:writer' } },
    { name: 'reissueAgentToken', fields: { subject: 'agent:writer' } },
    { name: 'revokeAgent', fields: { subject: 'agent:writer' } }
  ])('ACCESS.CHANGE-1: a form for an agent answers the reason: $name', async ({ name, fields }) => {
    memory.set(AGENTS_PATH, 'not json')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await runAction(actions, name, fields, { auth: administrator })).toEqual({ status: 409, data: { reason: `manifest/not-json: ${AGENTS_PATH}` } })
      expect(memory.text(AGENTS_PATH)).toBe('not json')
    } finally {
      vi.restoreAllMocks()
    }
  })
})

describe('an account manager opening the IAM screen', () => {
  it('ACCESS.CHECK-3: a principal holding only config:users:manage can load the IAM screen and see accounts without grantable resources', async () => {
    memory.clear()
    const { writeRolesManifest, writeUsersManifest } = await importModule('#lib/script/authorization/manifests.server.js')
    await writeRolesManifest([{ name: 'Editor', grants: [{ permission: 'compositions:content_edit', resource: '*' }] }])
    await writeUsersManifest([{ subject: 'array:u1', email: 'u1@example.com', roles: ['Editor'] }])

    const data = await load({ locals: { auth: accountManager } } as never) as Parsed

    expect(data.accounts.map((entry: Parsed) => entry.account.subject)).toContain('array:u1')
    expect(data.agents).toEqual(expect.any(Array))
    expect(data.resources).toEqual({ buckets: [], collections: [] })
    expect(data.roles.length).toBeGreaterThan(0)
    expect(data.roles.every((entry: Parsed) => !entry.editable)).toBe(true)
    expect(data.authProviders).toEqual(['array'])
  })

  it('ACCESS.CHECK-3: a principal holding neither permission is refused', async () => {
    const denied = await thrownBy(async () => await load({ locals: { auth: principal(['config:keys:manage']) } } as never))

    expect(denied).toBeInstanceOf(PermissionDeniedError)
  })

  it('ACCESS.DECLARATION-4: when authorization.lockRoles is true, stored agents are listed as non-editable', async () => {
    memory.clear()
    const { writeRolesManifest, writeUsersManifest } = await importModule('#lib/script/authorization/manifests.server.js')
    const { createAgent } = await importModule('#lib/script/agents/administration.server.js')
    await writeRolesManifest([{ name: 'Editor', grants: [{ permission: 'compositions:content_edit', resource: '*' }] }])
    await writeUsersManifest([])
    await createAgent(administrator, { name: 'writer', label: 'Writer', roles: ['Editor'] })

    const unlocked = await load({ locals: { auth: administrator } } as never) as Parsed
    expect(unlocked.agents.find((agent: Parsed) => agent.subject === 'agent:writer')?.editable).toBe(true)

    database.locked = true
    const locked = await load({ locals: { auth: administrator } } as never) as Parsed
    expect(locked.locked).toBe(true)
    expect(locked.agents.find((agent: Parsed) => agent.subject === 'agent:writer')?.editable).toBe(false)
  })
})
