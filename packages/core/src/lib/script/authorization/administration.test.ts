import { describe, it, expect, vi, beforeEach } from 'vitest'
import { memory } from '#lib/script/testing/memoryStorage.js'
import {
  addRole,
  replaceRole,
  removeRole,
  upsertUser,
  setUserRoles,
  removeUser,
  holdersOf
} from './administration'
import { SUPER_ADMIN_ROLE_NAME, type Role } from './roles'
import { WILDCARD } from './grants'
import type { UserRecord } from './manifests'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

/**
 * The rules that govern the authorization data itself.
 *
 * Two invariants are under test. **Referential integrity**: no operation may leave a user naming a
 * role that does not exist. Reading tolerates a dangling reference — refusing at read time would be
 * a lockout — so writing is the only place it can be prevented.
 *
 * And **Tier-1 immutability**: a declared role or assignment cannot be altered at runtime. The
 * refusal happens when the change is attempted, which is the property worth pinning — accepting the
 * write and letting the merge discard it afterwards would look like success to the administrator
 * and change nothing.
 */

const editor: Role = { name: 'Editor', grants: [{ permission: 'pages:content_edit', resource: WILDCARD }] }
const designer: Role = { name: 'Designer', grants: [{ permission: 'pages:structure_edit', resource: WILDCARD }] }
const superAdmin: Role = { name: SUPER_ADMIN_ROLE_NAME, grants: [{ permission: WILDCARD, resource: WILDCARD }] }

const roles = (): Role[] => [superAdmin, editor]
const user = (subject: string, names: string[]): UserRecord =>
  ({ subject, email: `${subject}@example.com`, roles: names })

/** No Tier-1 declarations, which is the case every pre-existing rule was written against. */
const none = new Set<string>()

const unwrap = <T>(result: { ok: true, value: T } | { ok: false, reason: string }): T => {
  if (!result.ok) throw new Error(`expected success, got ${result.reason}`)
  return result.value
}

describe('adding a role', () => {
  it('appends it', () => {
    const value = unwrap(addRole(roles(), designer, none))
    expect(value.map(role => role.name)).toEqual([SUPER_ADMIN_ROLE_NAME, 'Editor', 'Designer'])
  })

  it('refuses a duplicate name', () => {
    // Names are the identity a user record references; two roles sharing one makes the reference
    // ambiguous and the composed grants unpredictable.
    expect(addRole(roles(), { ...designer, name: 'Editor' }, none)).toMatchObject({ ok: false })
  })

  it('refuses an empty name', () => {
    expect(addRole(roles(), { ...designer, name: '' }, none)).toMatchObject({ ok: false })
  })

  it('does not mutate the input', () => {
    const original = roles()
    addRole(original, designer, none)
    expect(original).toHaveLength(2)
  })
})

describe('replacing a role', () => {
  it('swaps its grants', () => {
    const narrowed: Role = { name: 'Editor', grants: [] }
    const value = unwrap(replaceRole(roles(), narrowed, none))
    expect(value.find(role => role.name === 'Editor')?.grants).toEqual([])
  })

  it('refuses an unknown role', () => {
    expect(replaceRole(roles(), designer, none)).toMatchObject({ ok: false, reason: 'role/not-found' })
  })

  it('refuses to alter SuperAdmin', () => {
    // Narrowing it could leave the instance with no principal holding full authority, recoverable
    // only through a Tier-1 declaration — which is a recovery path, not a management strategy.
    const narrowed: Role = { name: SUPER_ADMIN_ROLE_NAME, grants: [] }
    expect(replaceRole(roles(), narrowed, none)).toMatchObject({ ok: false, reason: 'role/super-admin-immutable' })
  })
})

describe('removing a role', () => {
  it('removes one nobody holds', () => {
    const value = unwrap(removeRole(roles(), [user('s-1', [])], 'Editor', none))
    expect(value.map(role => role.name)).toEqual([SUPER_ADMIN_ROLE_NAME])
  })

  it('refuses while a user still holds it', () => {
    // Cascading would narrow someone's authority as a side effect of an unrelated action, with
    // nothing recording whose.
    const result = removeRole(roles(), [user('s-1', ['Editor'])], 'Editor', none)
    expect(result).toMatchObject({ ok: false })
    if (result.ok) throw new Error('unreachable')
    expect(result.reason).toContain('s-1')
  })

  it('names every holder, not just the first', () => {
    const users = [user('s-1', ['Editor']), user('s-2', ['Editor'])]
    const result = removeRole(roles(), users, 'Editor', none)
    if (result.ok) throw new Error('unreachable')
    expect(result.reason).toContain('s-1')
    expect(result.reason).toContain('s-2')
  })

  it('refuses to remove SuperAdmin', () => {
    expect(removeRole(roles(), [], SUPER_ADMIN_ROLE_NAME, none))
      .toMatchObject({ ok: false, reason: 'role/super-admin-immutable' })
  })

  it('refuses an unknown role', () => {
    expect(removeRole(roles(), [], 'Nonexistent', none)).toMatchObject({ ok: false, reason: 'role/not-found' })
  })
})

describe('adding and updating users', () => {
  it('adds a user holding known roles', () => {
    const value = unwrap(upsertUser([], roles(), user('s-1', ['Editor']), none))
    expect(value).toHaveLength(1)
  })

  it('replaces the record for a subject already present', () => {
    const existing = [user('s-1', ['Editor'])]
    const value = unwrap(upsertUser(existing, roles(), user('s-1', []), none))
    expect(value).toHaveLength(1)
    expect(value[0].roles).toEqual([])
  })

  it('refuses a role that does not exist', () => {
    // The reference would dangle, and resolution would silently grant less than the record claims.
    const result = upsertUser([], roles(), user('s-1', ['Designer']), none)
    expect(result).toMatchObject({ ok: false })
    if (result.ok) throw new Error('unreachable')
    expect(result.reason).toContain('Designer')
  })

  it('refuses a duplicated role in one record', () => {
    expect(upsertUser([], roles(), user('s-1', ['Editor', 'Editor']), none)).toMatchObject({ ok: false })
  })

  it('refuses an empty subject', () => {
    expect(upsertUser([], roles(), user('', []), none)).toMatchObject({ ok: false })
  })
})

describe('setting a user\'s roles', () => {
  it('replaces the whole assignment', () => {
    const users = [user('s-1', ['Editor'])]
    const value = unwrap(setUserRoles(users, [...roles(), designer], 's-1', ['Designer'], none))
    expect(value[0].roles).toEqual(['Designer'])
  })

  it('refuses an unknown user', () => {
    expect(setUserRoles([], roles(), 's-1', [], none)).toMatchObject({ ok: false, reason: 'user/not-found' })
  })

  it('refuses an unknown role', () => {
    const users = [user('s-1', ['Editor'])]
    expect(setUserRoles(users, roles(), 's-1', ['Designer'], none)).toMatchObject({ ok: false })
  })

  it('leaves the assignment untouched when it refuses', () => {
    const users = [user('s-1', ['Editor'])]
    setUserRoles(users, roles(), 's-1', ['Designer'], none)
    expect(users[0].roles).toEqual(['Editor'])
  })
})

describe('removing a user', () => {
  it('removes them', () => {
    expect(unwrap(removeUser([user('s-1', [])], 's-1', none))).toEqual([])
  })

  it('refuses an unknown subject', () => {
    expect(removeUser([], 's-1', none)).toMatchObject({ ok: false, reason: 'user/not-found' })
  })

  it('allows removing the last administrator', () => {
    // Deliberately permitted: a Tier-1 assignment resolves without these manifests, so an instance
    // cannot be locked out by emptying them. A last-admin rule would guard against something the
    // architecture already prevents.
    const admins = [user('s-1', [SUPER_ADMIN_ROLE_NAME])]
    expect(unwrap(removeUser(admins, 's-1', none))).toEqual([])
  })
})

describe('holdersOf', () => {
  it('names the users holding a role', () => {
    const users = [user('s-1', ['Editor']), user('s-2', ['Designer']), user('s-3', ['Editor'])]
    expect(holdersOf(users, 'Editor')).toEqual(['s-1', 's-3'])
  })

  it('is empty when nobody holds it', () => {
    expect(holdersOf([user('s-1', ['Editor'])], 'Designer')).toEqual([])
  })
})

describe('Tier-1 declarations are immutable', () => {
  const declaredRole = new Set(['Declared'])
  const declaredSubject = new Set(['declared-subject'])
  const withDeclared = (): Role[] => [...roles(), { name: 'Declared', grants: [] }]

  it('refuses to alter a declared role', () => {
    expect(replaceRole(withDeclared(), { name: 'Declared', grants: [] }, declaredRole))
      .toMatchObject({ ok: false, reason: 'role/declared-in-configuration' })
  })

  it('refuses to remove a declared role, even when nobody holds it', () => {
    // It is removed by deleting the declaration, which revokes it everywhere at once.
    expect(removeRole(withDeclared(), [], 'Declared', declaredRole))
      .toMatchObject({ ok: false, reason: 'role/declared-in-configuration' })
  })

  it('refuses to create a runtime role under a declared name', () => {
    // The merge would discard it, so storing it would leave an entry that silently does nothing.
    expect(addRole(roles(), { name: 'Declared', grants: [] }, declaredRole))
      .toMatchObject({ ok: false, reason: 'role/declared-in-configuration' })
  })

  it('refuses to change a declared assignment', () => {
    const users = [user('declared-subject', ['Editor'])]
    expect(setUserRoles(users, roles(), 'declared-subject', [], declaredSubject))
      .toMatchObject({ ok: false, reason: 'user/declared-in-configuration' })
    expect(upsertUser(users, roles(), user('declared-subject', []), declaredSubject))
      .toMatchObject({ ok: false, reason: 'user/declared-in-configuration' })
  })

  it('refuses to remove a declared assignment', () => {
    const users = [user('declared-subject', ['Editor'])]
    expect(removeUser(users, 'declared-subject', declaredSubject))
      .toMatchObject({ ok: false, reason: 'user/declared-in-configuration' })
  })

  it('leaves undeclared entries administrable', () => {
    // The other direction: immutability must apply to declarations only, or runtime administration
    // would stop working the moment an operator declared anything.
    expect(unwrap(addRole(roles(), designer, declaredRole)).map(r => r.name)).toContain('Designer')
    expect(unwrap(removeUser([user('s-1', [])], 's-1', declaredSubject))).toEqual([])
  })
})

describe('the agent ceiling in administration', () => {
  const agent = (names: string[]): UserRecord => ({ subject: 'agent:writer', email: '', roles: names })
  const ceilingMessage = (role: string): string =>
    `authorization/agent-ceiling: agent:writer is assigned ${role}, which grants permissions an agent cannot hold.`
  const replaceRoleHeldBy = replaceRole as unknown as (roles: Role[], role: Role, declared: Set<string>, users: UserRecord[]) => ReturnType<typeof replaceRole>

  it('AGT-5: a role an agent holds cannot gain a configuration permission', () => {
    const gaining: Role = { name: 'Editor', grants: [...editor.grants, { permission: 'config:keys:manage', resource: WILDCARD }] }

    expect(replaceRoleHeldBy(roles(), gaining, none, [agent(['Editor']), user('person', ['Editor'])]))
      .toEqual({ ok: false, reason: ceilingMessage('Editor') })
    expect(unwrap(replaceRoleHeldBy(roles(), gaining, none, [user('person', ['Editor'])])))
      .toContainEqual(gaining)
  })
})

describe('accounts and agent subjects', () => {
  const agentAccount = (names: string[]): UserRecord => ({ subject: 'agent:writer', email: '', roles: names })

  it('ADM-3, ZF15: an account is never created or given roles with an agent subject', () => {
    expect(upsertUser([], roles(), agentAccount([]), none)).toEqual({ ok: false, reason: 'user/agent-subject' })
    expect(setUserRoles([agentAccount(['Editor'])], roles(), 'agent:writer', [], none)).toEqual({ ok: false, reason: 'user/agent-subject' })
  })

  it('ADM-3: a stored account with an agent subject can be removed', () => {
    expect(unwrap(removeUser([agentAccount(['Editor']), user('s-1', [])], 'agent:writer', none))).toEqual([user('s-1', [])])
  })
})

describe('reading for administration', () => {
  const ROLES_PATH = '.genoacms/security/roles.json'
  const AGENTS_PATH = '.genoacms/security/agents.json'

  beforeEach(() => {
    memory.clear()
  })

  it('ADM-1: an unverifiable roles.json is refused before an agents.json failure', async () => {
    const { loadAdministrationState } = await importModule('#lib/script/authorization/administration.server.js')
    memory.set(ROLES_PATH, JSON.stringify({ roles: {} }))
    memory.set(AGENTS_PATH, 'not json')

    const state = await loadAdministrationState()

    expect(state).toMatchObject({ ok: false })
    expect(state.reason).toMatch(/^manifest\/unverified: \.genoacms\/security\/roles\.json: /)
  })
})

describe('changesRoles', () => {
  const rules = async (): Promise<Parsed> => await importModule('#lib/script/authorization/administration.js')
  const account = (subject: string, roles: string[]): UserRecord => ({ subject, email: `${subject}@example.com`, roles })

  it('ENF-3, AGT-3: the same roles in another order are the same set', async () => {
    const { sameRoleSet } = await rules()

    expect(sameRoleSet(['Editor', 'Publisher'], ['Publisher', 'Editor'])).toBe(true)
    expect(sameRoleSet(['Editor'], ['Editor', 'Publisher'])).toBe(false)
    expect(sameRoleSet(['Editor'], [])).toBe(false)
  })

  it('ENF-3: a new account with no roles changes no roles', async () => {
    const { changesRoles } = await rules()

    expect(changesRoles([], account('s-1', []))).toBe(false)
  })

  it('ENF-3: a new account with roles changes roles', async () => {
    const { changesRoles } = await rules()

    expect(changesRoles([], account('s-1', ['Editor']))).toBe(true)
  })

  it("ENF-3: a stored account's roles in another order change no roles", async () => {
    const { changesRoles } = await rules()

    expect(changesRoles([account('s-1', ['Editor', 'Publisher'])], account('s-1', ['Publisher', 'Editor']))).toBe(false)
  })

  it('ENF-3: a role added or removed changes roles', async () => {
    const { changesRoles } = await rules()
    const stored = [account('s-1', ['Editor'])]

    expect(changesRoles(stored, account('s-1', ['Editor', 'Publisher']))).toBe(true)
    expect(changesRoles(stored, account('s-1', []))).toBe(true)
  })

  it("ENF-3: another subject's roles do not count", async () => {
    const { changesRoles } = await rules()

    expect(changesRoles([account('s-2', ['Editor'])], account('s-1', ['Editor']))).toBe(true)
  })
})
