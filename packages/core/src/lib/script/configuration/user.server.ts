import { randomUUID } from 'node:crypto'
import { host } from '#lib/script/host.server.js'
import { PASSKEY_PROVIDER } from '#lib/script/auth/configuredProviders.server.js'
import { formatHumanPrincipal, parsePrincipalKey } from '#lib/script/authorization/principals.js'
import { createSetupLink } from '#lib/script/passkeys/links.server.js'
import { knownPerson } from '#lib/script/passkeys/people.server.js'
import { readPasskeys } from '#lib/script/passkeys/store.server.js'
import { hasPermission, requirePermission } from '#lib/script/authorization/enforce.js'
import { isPermitted } from '#lib/script/authorization/gate.js'
import { forgetAllSubjects, forgetSubject } from '#lib/script/authorization/grants.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { recordChange, recordResultChange } from '#lib/script/activity/record.server.js'
import type { Role } from '#lib/script/authorization/roles.js'
import type { UserRecord } from '#lib/script/authorization/manifests.js'
import type { AdministrationResult } from '#lib/script/authorization/administration.js'
import { isAdministrationLocked } from '#lib/script/authorization/declared.server.js'
import { getBucketReferences } from '#lib/script/storage/storage.server.js'
import { getCollectionReferences, getCollectionReference } from '#lib/script/database/database.server.js'
import { collectionFields } from '#lib/script/database/fields.js'
import type { GrantableCollection, GrantableResources } from './resources'
import {
  loadAdministrationState,
  createRole,
  updateRole,
  deleteRole,
  upsertAccount,
  assignAccountRoles,
  removeAccount
} from '#lib/script/authorization/administration.server.js'

/**
 * The configuration service: administering roles and accounts.
 *
 * `administration.server` is the primary layer and stays unprivileged, matching the split used by
 * storage, database and content. Everything here takes an `AuthContext` first and checks a
 * permission before delegating.
 *
 * Named by the **administrative act** rather than by mechanically prefixing the primitive, because
 * this is the one domain where the convention collides with its own subject matter: a user-faced
 * operation over user records would otherwise be `listUserUsers`. `roles` and `accounts` are what
 * an administrator manipulates, and `User` still marks the operation as one a user performed.
 *
 * ## The Tier-1 lock
 *
 * `authorization.lockRoles` disables runtime administration entirely, for instances whose
 * authorization should be fixed at deployment. It is checked **after** the permission, so a principal without the
 * permission is told it lacks the permission rather than learning that administration is disabled —
 * and a locked instance reports being locked rather than pretending the operation failed.
 *
 * A refusal here is returned rather than thrown. Being locked is a configuration state an
 * administrator should be shown, not an authorization failure.
 *
 * ## `config:roles:manage` is equivalent to full authority
 *
 * A principal holding it can create a role carrying the wildcard grant and assign it to themselves.
 * **No barrier against that is attempted here, deliberately.** Refusing to grant what the actor does
 * not already hold would be a partial containment: it would still permit delegating existing
 * authority to a new account, and it would prevent an administrator from ever provisioning a
 * role with full authority.
 *
 * The honest statement is therefore that `config:roles:manage` **is** full authority by another route,
 * and it should be granted as sparingly as `components:code`. A guard that looked like
 * containment but was not would be worse than the documented truth.
 */

const LOCKED_REASON = 'administration/locked-by-configuration'
const NOT_CONFIGURED_REASON = 'passkeys/not-configured'
const LOCKED: AdministrationResult<never> = { ok: false, reason: LOCKED_REASON }
const NOT_CONFIGURED: AdministrationResult<never> = { ok: false, reason: NOT_CONFIGURED_REASON }

const LISTING_PERMISSIONS = ['config:roles:manage', 'config:users:manage'] as const

/** ACCESS.CHECK-3: either permission lists; a principal holding neither is refused as lacking `config:roles:manage`. */
function requireListingPermission (ctx: AuthContext): void {
  if (!isPermitted(ctx, { anyOf: [...LISTING_PERMISSIONS] })) requirePermission(ctx, 'config:roles:manage')
}

/** ACCESS.RESOLUTION-4, ACCESS.F-10: this instance stops honoring the previous roles at once, not at the end of the window. */
function forgetOnSuccess (result: AdministrationResult<void>, forget: () => void): AdministrationResult<void> {
  if (result.ok) forget()
  return result
}

/**
 * One entry as an administration screen needs to see it.
 *
 * `editable` is the answer to "may this be changed here", and it is computed once, on the server,
 * from the same facts the write path checks. An interface that decided for itself would eventually
 * disagree with the rules and offer a control that is certain to be refused.
 */
interface AdministrableRole {
  role: Role
  editable: boolean
}

interface AdministrableAccount {
  account: UserRecord
  editable: boolean
}

interface AdministrationView {
  /** Declared and stored roles together. A screen showing only stored ones would misrepresent the instance. */
  roles: AdministrableRole[]
  accounts: AdministrableAccount[]
  /** True when `authorization.lockRoles` disables runtime administration entirely. */
  locked: boolean
}

/**
 * Roles and accounts as they currently stand, for an administration screen.
 *
 * **Declared entries are included and marked uneditable**, rather than omitted. Omitting them would
 * show a fresh instance as having no roles while a Tier-1 declaration was governing it, and would
 * leave an administrator unable to see why a subject has authority.
 *
 * Roles are marked editable only for a principal who may manage them: one holding `config:users:manage`
 * alone sees them read-only (ACCESS.CHECK-3).
 */
const listUserRolesAndAccounts = async (
  ctx: AuthContext
): Promise<AdministrationResult<AdministrationView>> => {
  // Reading the assignment reveals who holds what, which is administrative information in itself.
  requireListingPermission(ctx)

  const state = await loadAdministrationState()
  if (!state.ok) return state

  // Nothing is editable on a locked instance, declared or not.
  const locked = isAdministrationLocked()
  const editable = !locked
  const rolesEditable = editable && hasPermission(ctx, 'config:roles:manage')

  return {
    ok: true,
    value: {
      roles: [
        ...state.value.declared.roles.map(role => ({ role, editable: false })),
        ...state.value.roles.map(role => ({ role, editable: rolesEditable }))
      ],
      accounts: [
        ...state.value.declared.users.map(account => ({ account, editable: false })),
        ...state.value.users.map(account => ({ account, editable }))
      ],
      locked
    }
  }
}

/**
 * The buckets and collections a resource-scoped grant can name.
 *
 * Names only — no endpoint, no credential, no content. A grant over a bucket is not a decision until
 * the bucket is named, and an administrator composing one previously had to type the name
 * with nothing checking it, so a typo produced a grant that silently never matched.
 *
 * ## Why `config:roles:manage` and not a storage or database permission
 *
 * This is a **disclosure decision**, and it is the widest of the three considered. A role
 * administrator commonly holds no storage or database grant at all, so filtering the catalog by the
 * caller's own access — as the storage and database services do for their own navigation — would show
 * them an empty picker and force them back to typing.
 *
 * What makes the wider rule defensible is stated plainly above: `config:roles:manage` **is**
 * SuperAdmin by another route. A holder can grant themselves every permission over every resource and
 * read the catalog that way in one step, so withholding the names conceals nothing from them. It
 * conceals the names only from principals who cannot obtain them anyway.
 *
 * A dedicated `config:resources:list` permission was rejected on the same grounds as
 * `storage:bucket:list`: it would decide nothing that `config:roles:manage` does not already decide.
 *
 * The bucket list is Tier-1 configuration and therefore complete. The collection list is read once at
 * startup by the primary database module, so a collection created since is absent until restart —
 * which is why a grant may still name every collection rather than one.
 *
 * Collections carry their **field names**, because a `read` or `write` grant may name fields, and an
 * administrator choosing them needs the same guarantee as when choosing a collection: that what they
 * pick exists.
 */
const listGrantableResources = async (ctx: AuthContext): Promise<GrantableResources> => {
  requirePermission(ctx, 'config:roles:manage')

  return {
    buckets: getBucketReferences().map(bucket => bucket.name),
    collections: await Promise.all(getCollectionReferences().map(describeCollection))
  }
}

/**
 * One collection and the fields it declares.
 *
 * A definition that cannot be read yields a collection with no fields rather than propagating the
 * failure: the collection is known to exist — it is in the catalog — and taking the whole
 * administration screen down over one unreadable definition would be a worse answer than offering
 * the collection with nothing to refine it by.
 */
const describeCollection = async (name: string): Promise<GrantableCollection> => {
  try {
    return { name, fields: collectionFields(await getCollectionReference(name)) }
  } catch {
    return { name, fields: [] }
  }
}

const createUserRole = async (ctx: AuthContext, role: Role): Promise<AdministrationResult<void>> =>
  await recordResultChange(ctx, 'role.create', { role: role.name }, async () => {
    requirePermission(ctx, 'config:roles:manage')
    if (isAdministrationLocked()) return LOCKED
    return forgetOnSuccess(await createRole(role), forgetAllSubjects)
  })

const updateUserRole = async (ctx: AuthContext, role: Role): Promise<AdministrationResult<void>> =>
  await recordResultChange(ctx, 'role.update', { role: role.name }, async () => {
    requirePermission(ctx, 'config:roles:manage')
    if (isAdministrationLocked()) return LOCKED
    return forgetOnSuccess(await updateRole(role), forgetAllSubjects)
  })

const deleteUserRole = async (ctx: AuthContext, name: string): Promise<AdministrationResult<void>> =>
  await recordResultChange(ctx, 'role.delete', { role: name }, async () => {
    requirePermission(ctx, 'config:roles:manage')
    if (isAdministrationLocked()) return LOCKED
    return forgetOnSuccess(await deleteRole(name), forgetAllSubjects)
  })

// ACCESS.CHECK-3, ACCESS.CHANGE-3, PASSKEYS.KEY-10
const writeAccount = async (
  ctx: AuthContext,
  record: UserRecord,
  subjectFrom: 'request' | 'core'
): Promise<AdministrationResult<void>> => {
  let existed = false
  return await recordResultChange(ctx, () => existed ? 'account.update' : 'account.create', { account: record.subject }, async () => {
    requirePermission(ctx, 'config:users:manage')
    if (isAdministrationLocked()) return LOCKED
    if (subjectFrom === 'core' && host.passkeys === undefined) return NOT_CONFIGURED
    const result = await upsertAccount(record, (changes, wasStored) => {
      existed = wasStored
      if (changes) requirePermission(ctx, 'config:roles:manage')
    }, subjectFrom === 'request' ? PASSKEY_PROVIDER : undefined)
    return forgetOnSuccess(result, () => { forgetSubject(record.subject) })
  })
}

/**
 * Creates or replaces an account. Changing its roles, against the stored account the write
 * replaces, also needs `config:roles:manage` (ACCESS.CHECK-3, ACCESS.U-13).
 */
const upsertUserAccount = async (
  ctx: AuthContext,
  record: UserRecord
): Promise<AdministrationResult<void>> => await writeAccount(ctx, record, 'request')

/** PASSKEYS.KEY-10. Core makes the subject. */
const createUserPasskeyAccount = async (
  ctx: AuthContext,
  { email, roles }: { email: string, roles: string[] }
): Promise<AdministrationResult<void>> => {
  const subject = formatHumanPrincipal(PASSKEY_PROVIDER, randomUUID())
  return await writeAccount(ctx, { subject, email, roles }, 'core')
}

// PASSKEYS.KEY-10
async function linkableSubject (account: string): Promise<string> {
  const principal = parsePrincipalKey(account)
  const person = principal?.provider === PASSKEY_PROVIDER
    ? await knownPerson(await readPasskeys(), principal.subject)
    : undefined
  if (person === undefined) throw new Error(`passkeys/unknown-person: ${account}`)
  if (person.declared) throw new Error('passkeys/declared')
  return person.subject
}

/** PASSKEYS.KEY-10. `account` is the principal key. Gives the address, or throws the refusal. */
const createUserSetupLink = async (ctx: AuthContext, account: string): Promise<string> =>
  await recordChange(ctx, 'passkey.link', { account }, { account }, async () => {
    requirePermission(ctx, 'config:users:manage')
    if (isAdministrationLocked()) throw new Error(LOCKED_REASON)
    if (host.passkeys === undefined) throw new Error(NOT_CONFIGURED_REASON)
    const subject = await linkableSubject(account)
    requirePermission(ctx, 'config:roles:manage')
    return await createSetupLink(subject)
  })

/**
 * Changes which roles an account holds.
 *
 * Gated on **both** permissions: it is an account operation, and it is also the act that decides
 * what someone may do. A principal who may manage accounts but not roles could otherwise grant any
 * role that exists — which is `config:roles:manage` by another name.
 */
const assignUserAccountRoles = async (
  ctx: AuthContext,
  subject: string,
  names: string[]
): Promise<AdministrationResult<void>> =>
  await recordResultChange(ctx, 'account.update', { account: subject }, async () => {
    requirePermission(ctx, 'config:users:manage')
    if (isAdministrationLocked()) return LOCKED
    requirePermission(ctx, 'config:roles:manage')
    return forgetOnSuccess(await assignAccountRoles(subject, names), () => { forgetSubject(subject) })
  })

const removeUserAccount = async (
  ctx: AuthContext,
  subject: string
): Promise<AdministrationResult<void>> =>
  await recordResultChange(ctx, 'account.delete', { account: subject }, async () => {
    requirePermission(ctx, 'config:users:manage')
    if (isAdministrationLocked()) return LOCKED
    return forgetOnSuccess(await removeAccount(subject), () => { forgetSubject(subject) })
  })

export {
  listUserRolesAndAccounts,
  listGrantableResources,
  createUserRole,
  updateUserRole,
  deleteUserRole,
  upsertUserAccount,
  createUserPasskeyAccount,
  createUserSetupLink,
  assignUserAccountRoles,
  removeUserAccount
}

export type {
  GrantableResources
}
