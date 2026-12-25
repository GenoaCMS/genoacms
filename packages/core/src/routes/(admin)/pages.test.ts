import { describe, it, expect } from 'vitest'
import { pages } from './pages'
import { demandedPermissions, isPermitted } from '#lib/script/authorization/gate.js'
import { createAuthContext } from '#lib/script/authorization/context.js'
import type { Grant } from '#lib/script/authorization/grants.js'
import { isPermission, isResourceScoped, type Permission } from '#lib/script/authorization/permissions.js'

/**
 * Navigation gating.
 *
 * `PermissionGate` checks a navigation permission **without a resource**, because navigation names
 * a section rather than a bucket or a collection. A resource-scoped permission checked that way is
 * a programming error: the gate now fails closed rather than throwing, so the mistake would show up
 * as a menu entry silently missing instead of as an error — which is exactly the kind of thing that
 * survives to production unnoticed.
 *
 * An entry may demand one permission, all of several, or — for a section that is an index of
 * others — any of several. Every name in whichever form is subject to the same two rules, so they
 * are flattened through the gate's own helper rather than assumed to be a bare string.
 */

describe('navigation permissions', () => {
  const named = pages
    .filter(page => page.permission !== undefined)
    .flatMap(page => demandedPermissions(page.permission as never).map(permission => ({
      route: page.route,
      permission
    })))

  it('names permissions that exist', () => {
    for (const { route, permission } of named) {
      expect({ route, exists: isPermission(permission) }).toEqual({ route, exists: true })
    }
  })

  it('names only instance-scoped permissions', () => {
    for (const { route, permission } of named) {
      expect({ route, scoped: isResourceScoped(permission) }).toEqual({ route, scoped: false })
    }
  })

  it('gates something, so the mechanism is exercised at all', () => {
    // Guards against the gating quietly disappearing from every entry.
    expect(named.length).toBeGreaterThan(0)
  })
})

const navigationModule: string = './pages'

type Offered = (grants: Grant[], user: { sub: string, provider: string }) => Array<{ name: string }>

async function offeredNames (grants: Grant[], provider: string): Promise<string[]> {
  const { offeredPages } = await import(/* @vite-ignore */ navigationModule) as { offeredPages: Offered }
  return offeredPages(grants, { sub: 'ada', provider }).map(page => page.name)
}

const grantOf = (permission: Permission): Grant => ({ permission, resource: '*' }) as Grant

const ungated = pages.filter(page => page.permission === undefined).map(page => page.name)

function permittedNames (grants: Grant[]): string[] {
  const context = createAuthContext('ada', grants)
  return pages
    .filter(page => page.permission === undefined || isPermitted(context, page.permission))
    .map(page => page.name)
}

describe('the offered entries', () => {
  it('PASSKEYS.KEY-12: a passkey session is offered Configuration without any permission', async () => {
    expect(await offeredNames([], 'passkey')).toEqual([...ungated, 'Configuration'])
    expect(await offeredNames([], 'primary')).toEqual(ungated)
  })

  it('ACCESS.CHECK-4, PASSKEYS.KEY-12: other entries depend on permissions as before', async () => {
    const demanded = pages.flatMap(page => page.permission === undefined ? [] : demandedPermissions(page.permission))

    for (const permission of demanded) {
      const grants = [grantOf(permission)]
      expect({ permission, offered: await offeredNames(grants, 'primary') })
        .toEqual({ permission, offered: permittedNames(grants) })
    }
  })
})
