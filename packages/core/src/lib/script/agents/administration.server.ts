import { host } from '#lib/script/host.server.js'
import { requirePermission } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { recordChange } from '#lib/script/activity/record.server.js'
import { forgetSubject } from '#lib/script/authorization/grants.server.js'
import { isAdministrationLocked } from '#lib/script/authorization/declared.server.js'
import { loadAuthorizationSource } from '#lib/script/authorization/resolution.server.js'
import type { Role } from '#lib/script/authorization/roles.js'
import { readStoredAgentsForAdministration, writeStoredAgents } from './manifest.server'
import type { AgentRecord } from './manifest'
import { AgentCeilingError, exceedsAgentCeiling } from './ceiling'
import { sameRoleSet } from '#lib/script/authorization/administration.js'
import { generateAgentToken, hashAgentToken } from './tokens'

const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/

const subjectOf = (name: string): string => `agent:${name}`

const isDeclared = (subject: string): boolean => Object.hasOwn(host.agents, subject)

function requireValidName (name: string): string {
  if (!NAME.test(name)) throw new Error(`agents/invalid-name: ${name} must match ${NAME.source}.`)
  return subjectOf(name)
}

function requireUnclaimed (subject: string, stored: AgentRecord[]): void {
  if (isDeclared(subject) || stored.some(agent => agent.subject === subject)) throw new Error(`agents/exists: ${subject} already exists.`)
}

function requireStored (subject: string, stored: AgentRecord[]): AgentRecord {
  if (isDeclared(subject)) throw new Error(`agents/declared: ${subject} is declared in genoa.config.`)
  const agent = stored.find(candidate => candidate.subject === subject)
  if (agent === undefined) throw new Error(`agents/not-found: ${subject} does not exist.`)
  return agent
}

// AGENT.ACCOUNT-2, ACCESS.MANIFEST-2
async function loadKnownRoles (): Promise<Map<string, Role>> {
  const { source } = await loadAuthorizationSource()
  return new Map<string, Role>((source.available ? source.roles : []).map(role => [role.name, role]))
}

function requireAssignableRoles (subject: string, names: string[], known: Map<string, Role>): void {
  if (new Set(names).size !== names.length) throw new Error('user/duplicate-roles')
  const unknown = names.filter(name => !known.has(name))
  if (unknown.length > 0) throw new Error(`user/unknown-roles: ${unknown.join(', ')}`)
  const exceeding = names.find(name => exceedsAgentCeiling((known.get(name) as Role).grants))
  if (exceeding !== undefined) throw new AgentCeilingError(subject, exceeding)
}

function requireAdministrator (ctx: AuthContext): void {
  requirePermission(ctx, 'config:users:manage')
}

// ACCESS.DECLARATION-4, AGENT.ACCOUNT-3: after the first permission check, before any other
function requireUnlocked (): void {
  if (isAdministrationLocked()) throw new Error('administration/locked-by-configuration')
}

// AGENT.ACCOUNT-3, ACCESS.U-13
function requireRoleAdministratorWhen (ctx: AuthContext, needed: boolean): void {
  if (needed) requirePermission(ctx, 'config:roles:manage')
}

interface AgentListing {
  subject: string
  label: string
  roles: string[]
  declared: boolean
  editable: boolean
}

/** AGENT.ACCOUNT-3, ACCESS.DECLARATION-4: every agent, declared and stored. */
async function listAgents (ctx: AuthContext): Promise<AgentListing[]> {
  requireAdministrator(ctx)
  const locked = isAdministrationLocked()
  const assignments = host.authorization.assignments ?? {}
  const declared = Object.entries(host.agents).map(([subject, entry]) =>
    ({ subject, label: entry.label, roles: assignments[subject] ?? [], declared: true, editable: false }))
  const { agents } = await readStoredAgentsForAdministration()
  return [...declared, ...agents.map(agent => ({ subject: agent.subject, label: agent.label, roles: agent.roles, declared: false, editable: !locked }))]
}

/** AGENT.ACCOUNT-3: a stored agent and its first token, which is returned once and never stored. */
async function create (
  ctx: AuthContext,
  input: { name: string, label: string, roles: string[] }
): Promise<{ subject: string, token: string }> {
  requireAdministrator(ctx)
  requireUnlocked()
  const subject = requireValidName(input.name)
  requireRoleAdministratorWhen(ctx, input.roles.length > 0)
  const known = await loadKnownRoles()
  const { agents, version } = await readStoredAgentsForAdministration()
  requireUnclaimed(subject, agents)
  requireAssignableRoles(subject, input.roles, known)
  const token = generateAgentToken()
  const record: AgentRecord = { subject, label: input.label, tokenHash: hashAgentToken(token), roles: input.roles, createdAt: Date.now(), createdBy: ctx.subject }
  await writeStoredAgents([...agents, record], version)
  forgetSubject(subject)
  return { subject, token }
}

/** AGENT.ACCOUNT-3: the previous token stops working. */
async function reissue (ctx: AuthContext, subject: string): Promise<{ token: string }> {
  requireAdministrator(ctx)
  requireUnlocked()
  const { agents, version } = await readStoredAgentsForAdministration()
  const stored = requireStored(subject, agents)
  requireRoleAdministratorWhen(ctx, stored.roles.length > 0)
  const token = generateAgentToken()
  await writeStoredAgents(agents.map(agent => agent.subject === subject ? { ...agent, tokenHash: hashAgentToken(token) } : agent), version)
  return { token }
}

/** AGENT.ACCOUNT-3, AGENT.ACCOUNT-5 */
async function update (ctx: AuthContext, subject: string, input: { label: string, roles: string[] }): Promise<void> {
  requireAdministrator(ctx)
  requireUnlocked()
  const { agents, version } = await readStoredAgentsForAdministration()
  const stored = requireStored(subject, agents)
  requireRoleAdministratorWhen(ctx, !sameRoleSet(stored.roles, input.roles))
  requireAssignableRoles(subject, input.roles, await loadKnownRoles())
  await writeStoredAgents(agents.map(agent => agent.subject === subject ? { ...agent, label: input.label, roles: input.roles } : agent), version)
  forgetSubject(subject)
}

/** AGENT.ACCOUNT-3, AGENT.ACCOUNT-6 */
async function revoke (ctx: AuthContext, subject: string): Promise<void> {
  requireAdministrator(ctx)
  requireUnlocked()
  const { agents, version } = await readStoredAgentsForAdministration()
  requireStored(subject, agents)
  await writeStoredAgents(agents.filter(agent => agent.subject !== subject), version)
  forgetSubject(subject)
}

async function createAgent (
  ctx: AuthContext,
  input: { name: string, label: string, roles: string[] }
): Promise<{ subject: string, token: string }> {
  const target = { agent: subjectOf(input.name) }
  return await recordChange(ctx, 'agent.create', target, target, async () => await create(ctx, input))
}

async function reissueAgentToken (ctx: AuthContext, subject: string): Promise<{ token: string }> {
  return await recordChange(ctx, 'agent.token', { agent: subject }, { agent: subject }, async () => await reissue(ctx, subject))
}

async function updateAgent (ctx: AuthContext, subject: string, input: { label: string, roles: string[] }): Promise<void> {
  await recordChange(ctx, 'agent.update', { agent: subject }, { agent: subject }, async () => { await update(ctx, subject, input) })
}

async function revokeAgent (ctx: AuthContext, subject: string): Promise<void> {
  await recordChange(ctx, 'agent.revoke', { agent: subject }, { agent: subject }, async () => { await revoke(ctx, subject) })
}

export { listAgents, createAgent, reissueAgentToken, updateAgent, revokeAgent }
