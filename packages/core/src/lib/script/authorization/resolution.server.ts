import {
  quarantineManifest,
  readRawManifest,
  rolesManifestPath,
  usersManifestPath,
  writeSignedManifest,
  ROLES_DOCUMENT,
  USERS_DOCUMENT
} from './manifests.server'
import { parseRolesManifest, parseUsersManifest, type ManifestParseResult, type UserRecord } from './manifests'
import { isNotFound, isPreconditionFailed } from '@genoacms/contracts/storage'
import { peekUnverifiedHeader, verify, type DocumentType } from '#lib/script/signing/envelope.js'
import { resolveVerificationKey } from '#lib/script/signing/keyResolution.server.js'
import { resolveSubject, type AuthorizationSource, type Resolution } from './resolution'
import { AGENTS_DOCUMENT, EMPTY_AGENTS, agentsManifestPath } from '#lib/script/agents/manifest.server.js'
import { isAgentSubject } from '#lib/script/agents/ceiling.js'
import { parseAgentsManifest, type AgentRecord } from '#lib/script/agents/manifest.js'
import { mergeDeclarations, declarationsOnly, type Declarations } from './declared'
import { readDeclarations } from './declared.server'
import { settle, settledValue } from '#lib/script/utils.js'
import type { Role } from './roles'
import type { JsonValue } from '#lib/script/signing/canonical.js'

/**
 * Loading authorization data from storage and resolving a principal against it.
 *
 * Every manifest is a signed envelope. There is no unsigned form and no setting that tolerates one:
 * empty signed manifests are created on first start, so a reader never meets a manifest without a
 * signature.
 *
 * A manifest that fails verification is **quarantined and replaced** with a fresh empty one. The
 * outcome is the same declarations-only recovery mode as rejecting it outright — an empty manifest
 * grants nobody anything — but a declared administrator can sign in and rebuild rather than
 * repairing storage by hand, and the rejected document is preserved as evidence.
 */

/**
 * An instance running degraded must say so rather than doing it quietly.
 * A real alerting channel replaces this; the call sites do not change when it does.
 */
function reportAuthorizationAlert (message: string): void {
  console.warn(`[genoacms:authorization] ${message}`)
}

const EMPTY_ROLES: JsonValue = { roles: {} }
const EMPTY_USERS: JsonValue = { users: {} }

type ManifestVerdict<T> =
  | { ok: true, value: T }
  | { ok: false, reason: string }

/**
 * Creates or replaces a manifest, tolerating only the loss of a race.
 *
 * A conditional write that fails its precondition means another instance got there first, which is
 * the outcome we wanted anyway. Anything else — no permission, no bucket — is a real failure and
 * must not be mistaken for a race.
 */
async function writeEmptyManifest (
  path: string,
  type: DocumentType,
  empty: JsonValue,
  expected?: string
): Promise<void> {
  try {
    await writeSignedManifest(path, type, empty, expected)
  } catch (error) {
    if (!isPreconditionFailed(error)) throw error
  }
}

const createEmptyManifest = async (path: string, type: DocumentType, empty: JsonValue): Promise<void> =>
  await writeEmptyManifest(path, type, empty)

const replaceManifest = async (path: string, type: DocumentType, empty: JsonValue, expected?: string): Promise<void> =>
  await writeEmptyManifest(path, type, empty, expected)

/**
 * Verifies and parses one manifest, replacing it when it is definitively bad.
 *
 * The distinction that matters is **verdict versus outage**. A failed signature, a key the registry
 * does not list, and a key it has revoked are verdicts: the manifest is bad and is replaced. Storage
 * or the registry being *unreachable* is not a verdict — those propagate, because replacing on a
 * transient failure would destroy authorization data merely because it could not be read.
 */
/**
 * @param initial what to write when the manifest is absent — the configured starting state
 * @param empty   what to write when one is rejected — nothing, regardless of configuration
 */
async function loadManifest<T> (
  path: string,
  type: DocumentType,
  parse: (raw: unknown) => ManifestParseResult<T>,
  initial: JsonValue,
  empty: JsonValue
): Promise<ManifestVerdict<T>> {
  const valueOf = (template: JsonValue): T => {
    const parsed = parse(template)
    // Our own template. If it does not parse, the schema and the template have diverged.
    if (!parsed.ok) throw new Error(`manifest/template-invalid: ${path}: ${parsed.reason}`)
    return parsed.value
  }

  let raw
  try {
    raw = await readRawManifest(path)
  } catch (error) {
    // ACCESS.MANIFEST-2: only absence creates a manifest; any other read failure is an outage and propagates.
    if (!isNotFound(error)) throw error
    // Absent — first start, or someone deleted it. Create it signed, so the unsigned state never
    // exists. Losing the race to create is not a failure: the winner wrote the same thing.
    await createEmptyManifest(path, type, initial)
    return { ok: true, value: valueOf(initial) }
  }

  const rejected = async (reason: string): Promise<ManifestVerdict<T>> => {
    const quarantinePath = await quarantineManifest(path, raw.text)
    await replaceManifest(path, type, empty, raw.version)
    reportAuthorizationAlert(
      `manifest-rejected: ${path}: ${reason}. Preserved at ${quarantinePath} and replaced with an ` +
      'empty signed manifest; only Tier-1 declarations are in effect until roles are rebuilt.'
    )
    return { ok: false, reason }
  }

  let candidate: unknown
  try {
    candidate = JSON.parse(raw.text)
  } catch {
    return await rejected('not JSON')
  }

  const header = peekUnverifiedHeader(candidate)
  if (header === undefined) return await rejected('not a signed envelope')

  // Throws when the registry cannot be read — an outage, not a verdict, and must not replace.
  // SIGNING.VERIFY-1, SIGNING.ENVELOPE-6
  const resolution = await resolveVerificationKey(header.keyId)
  if (!resolution.ok) return await rejected(resolution.reason)

  const verified = verify(candidate, type, resolution.key)
  if (!verified.valid) return await rejected(`signature: ${verified.reason}`)

  const parsed = parse(verified.payload)
  if (!parsed.ok) return await rejected(parsed.reason)

  return { ok: true, value: parsed.value }
}

// ACCESS.RESOLUTION-1, ACCESS.RESOLUTION-2, ACCESS.U-14
const agentSubjectWarning = (account: UserRecord): string =>
  `account-agent-subject: '${account.subject}' in users.json is ignored; agents are stored in agents.json.`

/** AGENT.ACCOUNT-2: a stored agent is a user the source knows, with no email. */
const asUserRecord = (agent: AgentRecord): UserRecord => ({ subject: agent.subject, email: '', roles: agent.roles })

/** AGENT.ACCOUNT-2: the stored agents; a manifest that does not verify is quarantined, and no stored agent is known. */
async function loadStoredAgents (): Promise<AgentRecord[]> {
  const loaded = await loadManifest<AgentRecord[]>(agentsManifestPath, AGENTS_DOCUMENT, parseAgentsManifest, EMPTY_AGENTS, EMPTY_AGENTS)
  return loaded.ok ? loaded.value : []
}

interface LoadedSource {
  source: AuthorizationSource
  warnings: string[]
}

const loadRolesManifest = async (): Promise<ManifestVerdict<Role[]>> =>
  await loadManifest<Role[]>(rolesManifestPath, ROLES_DOCUMENT, parseRolesManifest, EMPTY_ROLES, EMPTY_ROLES)

const loadUsersManifest = async (): Promise<ManifestVerdict<UserRecord[]>> =>
  await loadManifest<UserRecord[]>(usersManifestPath, USERS_DOCUMENT, parseUsersManifest, EMPTY_USERS, EMPTY_USERS)

/**
 * Stored authorization unreadable — the recovery case. The
 * declarations still resolve, because they never depended on storage, so the subjects
 * configuration names can act while nobody else can. This is the whole reason a privileged
 * identity is no longer needed.
 */
const declarationsOnlySource = (declared: Declarations, reason: string, outage = false): LoadedSource => {
  const merged = declarationsOnly(declared)
  return {
    source: { available: true, roles: merged.roles, users: merged.users, declarationsOnly: true, ...(outage ? { outage } : {}) },
    warnings: [`stored-authorization-unavailable: ${reason}. Only Tier-1 declarations are in effect.`]
  }
}

const storedSource = (
  declared: Declarations,
  roles: Role[],
  users: UserRecord[],
  agents: AgentRecord[]
): LoadedSource => {
  const accounts = users.filter(account => !isAgentSubject(account.subject))
  const ignored = users.filter(account => isAgentSubject(account.subject))
  const merged = mergeDeclarations(declared, { roles, users: [...accounts, ...agents.map(asUserRecord)] })
  return {
    source: { available: true, roles: merged.roles, users: merged.users },
    warnings: ignored.map(agentSubjectWarning)
  }
}

/**
 * Both manifests or neither. Roles without users, or users without roles, is not a partial success —
 * it is a state in which permissions cannot be resolved correctly.
 */
async function loadAuthorizationSource (): Promise<LoadedSource> {
  const declared = readDeclarations()
  // ACCESS.DECLARATION-3, ACCESS.D-14
  const roles = await loadRolesManifest()
  if (!roles.ok) return declarationsOnlySource(declared, roles.reason)
  const [users, agents] = await Promise.all([loadUsersManifest(), settle(loadStoredAgents())])
  if (!users.ok) return declarationsOnlySource(declared, users.reason)
  return storedSource(declared, roles.value, users.value, settledValue(agents))
}

const isInvalidDeclarations = (error: unknown): boolean =>
  error instanceof Error && error.message.startsWith('security/invalid-declarations')

const reasonOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

/** ACCESS.DECLARATION-3: a read outage falls back to the declarations; a fault in the declarations themselves does not. */
async function loadSourceOrDeclarationsOnOutage (): Promise<LoadedSource> {
  try {
    return await loadAuthorizationSource()
  } catch (error) {
    if (isInvalidDeclarations(error)) throw error
    return declarationsOnlySource(readDeclarations(), reasonOf(error), true)
  }
}

const markedOutage = (resolution: Resolution, source: AuthorizationSource): Resolution =>
  source.available && source.outage === true ? { ...resolution, outage: true } : resolution

/**
 * Resolves a subject to the permissions it holds on this instance.
 *
 * There is no privileged identity to short-circuit for. Tier-1 declarations are merged into the
 * source, and remain in effect on their own when the stored authorization cannot be read — so the
 * recovery path never depends on the bucket being readable.
 */
async function resolvePrincipal (subject: string): Promise<Resolution> {
  const { source, warnings } = await loadSourceOrDeclarationsOnOutage()
  const resolution = resolveSubject(subject, source)
  const allWarnings = [...warnings, ...resolution.warnings]
  allWarnings.forEach(reportAuthorizationAlert)
  return markedOutage({ ...resolution, warnings: allWarnings }, source)
}

type AccountLookup =
  | { known: true, email: string, declared: boolean }
  | { known: false }
  | { known: 'cannot-be-told', reason: string }

const isDeclared = (principal: string): boolean =>
  readDeclarations().users.some(user => user.subject === principal)

// PASSKEYS.KEY-4, ACCESS.DECLARATION-3
function accountIn ({ source, warnings }: LoadedSource, principal: string): AccountLookup {
  if (!source.available) return { known: 'cannot-be-told', reason: source.reason }
  if (source.declarationsOnly === true) return { known: 'cannot-be-told', reason: warnings.join(' ') }
  const account = source.users.find(user => user.subject === principal)
  return account === undefined ? { known: false } : { known: true, email: account.email, declared: false }
}

/** PASSKEYS.KEY-4. A declared principal is answered without reading stored data. `email` is `''` for one. */
async function lookUpAccount (principal: string): Promise<AccountLookup> {
  if (isDeclared(principal)) return { known: true, email: '', declared: true }
  return accountIn(await loadSourceOrDeclarationsOnOutage(), principal)
}

export {
  lookUpAccount,
  resolvePrincipal,
  loadAuthorizationSource,
  loadStoredAgents
}
