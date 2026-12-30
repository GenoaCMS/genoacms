import { describe, it, expect } from 'vitest'
import { resolveRoles, resolveSubject, type AuthorizationSource } from './resolution'
import { WILDCARD } from './grants'
import { hasPermission } from './enforce'
import { permissions, isResourceScoped, type Permission } from './permissions'
import type { AuthContext } from './context'
import type { Role } from './roles'
import type { UserRecord } from './manifests'

const editor: Role = { name: 'Editor', grants: [{ permission: 'compositions:content_edit', resource: WILDCARD }] }
const publisher: Role = { name: 'Publisher', grants: [{ permission: 'compositions:publish', resource: WILDCARD }] }
/** What a Tier-1 declaration provisions in place of the former seed administrator. */
const admin: Role = { name: 'Administrator', grants: [{ permission: WILDCARD, resource: WILDCARD }] }

const available = (roles: Role[], users: UserRecord[]): AuthorizationSource =>
  ({ available: true, roles, users })
const unavailable: AuthorizationSource = { available: false, reason: 'manifest-unreadable' }

const user = (subject: string, roles: string[]): UserRecord =>
  ({ subject, email: `${subject}@example.com`, roles })

/** Checks a permission without the compile-time overloads, naming a resource only when required. */
const check = (context: AuthContext, permission: Permission): boolean => {
  const untyped = hasPermission as (c: AuthContext, p: Permission, r?: string) => boolean
  return isResourceScoped(permission) ? untyped(context, permission, 'resource-1') : untyped(context, permission)
}

const holdsEvery = (context: AuthContext): boolean => permissions.every(p => check(context, p))
const holdsNone = (context: AuthContext): boolean => permissions.every(p => !check(context, p))

describe('resolveRoles', () => {
  it('resolves names to roles, preserving order', () => {
    const { resolved, missing } = resolveRoles([editor, publisher], ['Publisher', 'Editor'])
    expect(resolved).toEqual([publisher, editor])
    expect(missing).toEqual([])
  })

  it('separates names that resolve to nothing', () => {
    const { resolved, missing } = resolveRoles([editor], ['Editor', 'Deleted'])
    expect(resolved).toEqual([editor])
    expect(missing).toEqual(['Deleted'])
  })
})

describe('resolving a known user', () => {
  const source = available([editor, publisher], [user('subject-1', ['Editor'])])

  it('grants the permissions of the roles it holds', () => {
    const { context } = resolveSubject('subject-1', source)
    expect(hasPermission(context, 'compositions:content_edit')).toBe(true)
  })

  it('grants nothing beyond them', () => {
    const { context } = resolveSubject('subject-1', source)
    expect(hasPermission(context, 'compositions:publish')).toBe(false)
    expect(hasPermission(context, 'config:roles:manage')).toBe(false)
  })

  it('unions several roles', () => {
    const both = available([editor, publisher], [user('subject-1', ['Editor', 'Publisher'])])
    const { context } = resolveSubject('subject-1', both)
    expect(hasPermission(context, 'compositions:content_edit')).toBe(true)
    expect(hasPermission(context, 'compositions:publish')).toBe(true)
  })

  it('is known, and reports nothing', () => {
    const resolution = resolveSubject('subject-1', source)
    expect(resolution.known).toBe(true)
    expect(resolution.warnings).toEqual([])
  })

  it('admits a user holding no roles, granting them nothing', () => {
    const source = available([editor], [user('subject-1', [])])
    const resolution = resolveSubject('subject-1', source)
    expect(resolution.known).toBe(true)
    expect(holdsNone(resolution.context)).toBe(true)
  })
})

describe('a dangling role reference', () => {
  const source = available([editor], [user('subject-1', ['Editor', 'Deleted'])])

  it('keeps the roles that do resolve', () => {
    const { context } = resolveSubject('subject-1', source)
    expect(hasPermission(context, 'compositions:content_edit')).toBe(true)
  })

  it('contributes no grants of its own', () => {
    const onlyDangling = available([editor], [user('subject-1', ['Deleted'])])
    const { context } = resolveSubject('subject-1', onlyDangling)
    expect(context.grants).toEqual([])
  })

  it('names the missing role in a warning', () => {
    const { warnings } = resolveSubject('subject-1', source)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('Deleted')
  })
})

describe('an unknown subject', () => {
  const source = available([editor], [user('subject-1', ['Editor'])])

  it('resolves to no grants', () => {
    const { context } = resolveSubject('stranger', source)
    expect(context.grants).toEqual([])
  })

  it('is not a known principal', () => {
    expect(resolveSubject('stranger', source).known).toBe(false)
  })
})

describe('fail closed when authorization data is unavailable', () => {
  it('denies every permission to an ordinary subject', () => {
    const { context } = resolveSubject('subject-1', unavailable)
    expect(context.grants).toEqual([])
  })

  it('does not treat the subject as known', () => {
    expect(resolveSubject('subject-1', unavailable).known).toBe(false)
  })

  it('reports the reason for the alert', () => {
    const { warnings } = resolveSubject('subject-1', unavailable)
    expect(warnings.join()).toContain('manifest-unreadable')
  })

  it('still admits a declared principal, with the authority declared', () => {
    // The direction that matters: denial alone would also pass against code that denies everyone.
    // This is the recovery property that replaced the seed administrator — declarations reach the
    // resolver as an available source even when storage cannot be read.
    const declaredOnly = { ...available([admin], [user('admin', ['Administrator'])]), declarationsOnly: true }
    const resolution = resolveSubject('admin', declaredOnly)

    expect(resolution.known).toBe(true)
    expect(holdsEvery(resolution.context)).toBe(true)
    expect(resolution.context.fromDeclarationsOnly).toBe(true)
  })
})

describe('a declared principal', () => {
  it('is resolved by the same path as a stored one, with no special case', () => {
    // Declarations are merged into the source before resolution, so nothing here distinguishes
    // them. That is the point: declared authority cannot drift away from ordinary matching.
    const source = available([admin], [user('admin', ['Administrator'])])
    const resolution = resolveSubject('admin', source)

    expect(resolution.known).toBe(true)
    expect(holdsEvery(resolution.context)).toBe(true)
  })

  it('holds nothing the declaration does not grant', () => {
    // There is no identity that is authorized regardless of the data any more. An unnamed subject
    // is denied even when declarations are the only thing in effect.
    const declaredOnly = { ...available([admin], [user('admin', ['Administrator'])]), declarationsOnly: true }
    const resolution = resolveSubject('nobody-declared', declaredOnly)

    expect(resolution.known).toBe(false)
    expect(resolution.context.grants).toEqual([])
  })

  it('marks recovery mode so it is reportable, without changing what is matched', () => {
    const declaredOnly = { ...available([admin], [user('admin', ['Administrator'])]), declarationsOnly: true }
    expect(resolveSubject('admin', declaredOnly).context.fromDeclarationsOnly).toBe(true)
    expect(resolveSubject('subject-1', available([], [user('subject-1', [])])).context.fromDeclarationsOnly).toBe(false)
  })
})

describe('provider-scoped principals', () => {
  it('ACCESS.RESOLUTION-1: users with the same subject on two providers do not share roles', () => {
    const source = available([admin], [user('idp-a:u1', ['Administrator']), user('idp-b:u1', [])])

    expect(holdsEvery(resolveSubject('idp-a:u1', source).context)).toBe(true)
    const other = resolveSubject('idp-b:u1', source)
    expect(other.known).toBe(true)
    expect(other.context.grants).toEqual([])
    expect(resolveSubject('u1', source).known).toBe(false)
  })
})
