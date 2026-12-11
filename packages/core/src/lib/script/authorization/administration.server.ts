import { isPreconditionFailed } from '@genoacms/contracts/storage'
import { peekUnverifiedHeader } from '#lib/script/signing/envelope.js'
import { readSignedDocument } from '#lib/script/signing/signedDocument.server.js'
import {
  readRawManifest,
  writeSignedManifest,
  rolesManifestPath,
  usersManifestPath,
  ROLES_DOCUMENT,
  USERS_DOCUMENT,
  EARLIER_USERS_DOCUMENT
} from './manifests.server'
import {
  parseRolesManifest,
  parseUsersManifest,
  serializeRolesManifest,
  serializeUsersManifest,
  type UserRecord
} from './manifests'
import {
  addRole,
  replaceRole,
  removeRole,
  upsertUser,
  setUserRoles,
  changesRoles,
  removeUser,
  type AdministrationResult
} from './administration'
import type { Role } from './roles'
import { declaredRoleNames, declaredSubjects, type Declarations } from './declared'
import { readDeclarations } from './declared.server'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { readStoredAgentsForAdministration } from '#lib/script/agents/manifest.server.js'
import { settle, settledValue } from '#lib/script/utils.js'

/**
 * Reading and writing the authorization manifests as an administrator.
 *
 * Separate from `resolution.server`, which reads the same documents to answer "what may this
 * principal do". That path **quarantines and replaces** a manifest it cannot verify, because a
 * request still has to be served. This one must never do that: an administrator editing roles on top
 * of a manifest that failed verification would be writing over evidence, and the empty replacement
 * would silently discard every role. Here an unverifiable manifest is simply refused.
 *
 * Every write is **conditional on the version that was read**. Two administrators editing roles at
 * once would otherwise last-write-wins, and the loser's change would vanish with nothing to say so —
 * the same lost update the key registry needed `ifVersion` to avoid.
 */

interface Loaded<T> {
  value: T
  version?: string
}

async function loadManifest<T> (
  path: string,
  type: typeof ROLES_DOCUMENT | typeof USERS_DOCUMENT,
  parse: (raw: unknown) => { ok: true, value: T } | { ok: false, reason: string }
): Promise<AdministrationResult<Loaded<T>>> {
  let raw
  try {
    raw = await readRawManifest(path)
  } catch {
    return { ok: false, reason: `manifest/unreadable: ${path}` }
  }

  let candidate: unknown
  try {
    candidate = JSON.parse(raw.text)
  } catch {
    return { ok: false, reason: `manifest/not-json: ${path}` }
  }

  if (peekUnverifiedHeader(candidate)?.type === EARLIER_USERS_DOCUMENT) {
    return { ok: false, reason: `manifest/needs-migration: ${path} is ${EARLIER_USERS_DOCUMENT}, which this version of core does not read` } // MAN-1, ADM-1
  }

  const read = await readSignedDocument(candidate, type)
  if (!read.ok) return { ok: false, reason: `manifest/unverified: ${path}: ${read.reason}` }

  const parsed = parse(read.payload)
  if (!parsed.ok) return { ok: false, reason: `manifest/invalid: ${path}: ${parsed.reason}` }

  return { ok: true, value: { value: parsed.value, version: raw.version } }
}

const loadRoles = async (): Promise<AdministrationResult<Loaded<Role[]>>> =>
  await loadManifest(rolesManifestPath, ROLES_DOCUMENT, parseRolesManifest)

const loadUsers = async (): Promise<AdministrationResult<Loaded<UserRecord[]>>> =>
  await loadManifest(usersManifestPath, USERS_DOCUMENT, parseUsersManifest)

/**
 * Both manifests together, since every rule that protects referential integrity needs both.
 *
 * Read as two objects, so they can change between the reads. That is why each is written back with
 * its own version: a role removal validated against a stale user list fails its precondition rather
 * than committing on an assumption that has since become false.
 */
interface AdministrationState {
  /** Stored roles only. Declared ones are never written, so they are not in here. */
  roles: Role[]
  users: UserRecord[]
  /** Stored agents as users with no email: the holders of a role that AGT-5 protects. */
  agents: UserRecord[]
  /**
   * What Tier 1 declares.
   *
   * Carried whole rather than reduced to name sets, because an administration screen has to *show*
   * declared entries — a list of only the stored ones would present a fresh instance as having no
   * roles while a declaration was in fact governing it.
   */
  declared: Declarations
  rolesVersion?: string
  usersVersion?: string
}

async function loadAdministrationState (): Promise<AdministrationResult<AdministrationState>> {
  // ADM-1, ZD14
  const [roles, users, stored] = await Promise.all([
    loadRoles(),
    loadUsers(),
    settle(readStoredAgentsForAdministration())
  ])
  if (!roles.ok) return roles
  if (!users.ok) return users
  const { agents } = settledValue(stored)

  return {
    ok: true,
    value: {
      roles: roles.value.value,
      users: users.value.value,
      agents: agents.map(agent => ({ subject: agent.subject, email: '', roles: agent.roles })),
      declared: readDeclarations(),
      rolesVersion: roles.value.version,
      usersVersion: users.value.version
    }
  }
}

/** A lost race is reported as a conflict rather than an error: the caller should re-read and retry. */
async function writeManifest (write: () => Promise<void>): Promise<AdministrationResult<void>> {
  try {
    await write()
    return { ok: true, value: undefined }
  } catch (error) {
    if (isPreconditionFailed(error)) return { ok: false, reason: 'manifest/conflict' }
    throw error
  }
}

const saveRoles = async (roles: Role[], expected?: string): Promise<AdministrationResult<void>> =>
  await writeManifest(async () => {
    await writeSignedManifest(
      rolesManifestPath, ROLES_DOCUMENT, serializeRolesManifest(roles) as unknown as JsonValue, expected
    )
  })

const saveUsers = async (users: UserRecord[], expected?: string): Promise<AdministrationResult<void>> =>
  await writeManifest(async () => {
    await writeSignedManifest(
      usersManifestPath, USERS_DOCUMENT, serializeUsersManifest(users) as unknown as JsonValue, expected
    )
  })

/**
 * Applies a rule to the current state and writes the result back conditionally.
 *
 * The rule is pure and the storage is conditional, so a refusal never writes and a lost race never
 * overwrites. Both failure modes come back as an `AdministrationResult` rather than an exception,
 * because both are ordinary outcomes an administrator should be shown.
 */
async function applyToRoles (
  rule: (state: AdministrationState) => AdministrationResult<Role[]>
): Promise<AdministrationResult<void>> {
  const state = await loadAdministrationState()
  if (!state.ok) return state

  const next = rule(state.value)
  if (!next.ok) return next

  return await saveRoles(next.value, state.value.rolesVersion)
}

async function applyToUsers (
  rule: (state: AdministrationState) => AdministrationResult<UserRecord[]>
): Promise<AdministrationResult<void>> {
  const state = await loadAdministrationState()
  if (!state.ok) return state

  const next = rule(state.value)
  if (!next.ok) return next

  return await saveUsers(next.value, state.value.usersVersion)
}

const createRole = async (role: Role): Promise<AdministrationResult<void>> =>
  await applyToRoles(state => addRole(state.roles, role, declaredRoleNames(state.declared)))

const updateRole = async (role: Role): Promise<AdministrationResult<void>> =>
  await applyToRoles(state => replaceRole(state.roles, role, declaredRoleNames(state.declared), [...state.users, ...state.agents]))

const deleteRole = async (name: string): Promise<AdministrationResult<void>> =>
  await applyToRoles(state => removeRole(state.roles, [...state.users, ...state.agents], name, declaredRoleNames(state.declared)))

// ENF-3
const upsertAccount = async (
  record: UserRecord,
  authorizeRoleChange: (changesRoles: boolean, existed: boolean) => void
): Promise<AdministrationResult<void>> =>
  await applyToUsers(state => {
    authorizeRoleChange(changesRoles(state.users, record), state.users.some(user => user.subject === record.subject))
    return upsertUser(state.users, state.roles, record, declaredSubjects(state.declared))
  })

const assignAccountRoles = async (subject: string, names: string[]): Promise<AdministrationResult<void>> =>
  await applyToUsers(state => setUserRoles(state.users, state.roles, subject, names, declaredSubjects(state.declared)))

const removeAccount = async (subject: string): Promise<AdministrationResult<void>> =>
  await applyToUsers(state => removeUser(state.users, subject, declaredSubjects(state.declared)))

export {
  loadRoles,
  loadUsers,
  loadAdministrationState,
  createRole,
  updateRole,
  deleteRole,
  upsertAccount,
  assignAccountRoles,
  removeAccount
}

export type {
  AdministrationState
}
