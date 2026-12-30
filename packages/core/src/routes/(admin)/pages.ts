import { isPermitted, type PermissionDemand } from '#lib/script/authorization/gate.js'
import type { Grant } from '#lib/script/authorization/grants.js'

interface AdminPage {
  name: string
  route: string
  icon: string
  /**
   * What makes this destination useful.
   *
   * Navigation is hidden without it — cosmetically. Every page behind these links resolves its own
   * context and is refused independently, so a typed URL reaches a denial rather than the page.
   *
   * Instance-scoped permissions only: a resource-scoped one would need a resource to check against,
   * and navigation names a section rather than a bucket.
   *
   * `anyOf` is for a section that is an **index** of others, each gated in turn behind it. It is
   * never right for a link to a single operation, where any-of would offer a page certain to refuse.
   */
  permission?: PermissionDemand
  /** A session of this provider is offered the destination whatever it holds (PASSKEYS.KEY-12). */
  provider?: string
}

export const pages: AdminPage[] = [
  {
    name: 'Dashboard',
    route: '/dashboard',
    icon: 'columns'
  },
  {
    name: 'Components',
    route: '/components',
    icon: 'bricks',
    permission: 'compositions:read'
  },
  {
    // No permission: db:collection:read is scoped to a collection, and the listing already narrows
    // itself to the ones this principal may read. Hiding the section entirely would need a
    // "holds it anywhere" question the vocabulary does not express.
    name: 'Collections',
    route: '/collections',
    icon: 'collection'
  },
  {
    // As above: storage:bucket:read names a bucket, and the bucket list is already filtered.
    name: 'Storage',
    route: '/storage',
    icon: 'folder2'
  },
  {
    // An index over sections governed by different permissions. Demanding all would hide it from
    // every administrator who is not all of them; the cards inside are gated one by one. An account
    // manager holding only config:users:manage reaches the IAM screen (ACCESS.CHECK-3).
    name: 'Configuration',
    route: '/configuration',
    icon: 'toggles',
    permission: { anyOf: ['config:roles:manage', 'config:users:manage', 'config:keys:manage', 'config:security:manage', 'config:webhooks:manage'] },
    provider: 'passkey'
  }
]

interface SessionUser {
  sub?: string
  provider?: unknown
}

function isOffered ({ permission, provider }: AdminPage, grants: Grant[], user: SessionUser | undefined): boolean {
  if (permission === undefined) return true
  if (provider !== undefined && provider === user?.provider) return true
  return isPermitted({ subject: user?.sub ?? '', grants, fromDeclarationsOnly: false }, permission)
}

/** The navigation entries of a session. Cosmetic, as `PermissionGate` is (ACCESS.CHECK-4, PASSKEYS.KEY-12). */
export function offeredPages (grants: Grant[], user: SessionUser | undefined): AdminPage[] {
  return pages.filter(page => isOffered(page, grants, user))
}
