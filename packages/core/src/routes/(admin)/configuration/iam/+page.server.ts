import {
  listUserRolesAndAccounts,
  listGrantableResources,
  createUserRole,
  updateUserRole,
  deleteUserRole,
  assignUserAccountRoles,
  upsertUserAccount,
  createUserPasskeyAccount,
  createUserSetupLink,
  removeUserAccount
} from '#lib/script/configuration/user.server.js'
import { createAgent, listAgents, reissueAgentToken, revokeAgent, updateAgent } from '#lib/script/agents/administration.server.js'
import { providerKeys, PASSKEY_PROVIDER } from '#lib/script/auth/configuredProviders.server.js'
import { answer } from '../answer.server'
import { refusalMessage } from '../refusalMessage'
import { passkeyAnswer } from '../passkeyAnswer.server'
import { formatHumanPrincipal } from '#lib/script/authorization/principals.js'
import type { GrantableResources } from '#lib/script/configuration/resources.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { withPermissionActions } from '#lib/script/authorization/http.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { isString, settle, settledValue } from '#lib/script/utils.js'
import { hasPermission } from '#lib/script/authorization/enforce.js'
import { error, fail, type Actions } from '@sveltejs/kit'
import type { AdministrationResult } from '#lib/script/authorization/administration.js'
import type { Grant } from '#lib/script/authorization/grants.js'

const listAgentsIfPermitted = async (ctx: AuthContext) =>
  hasPermission(ctx, 'config:users:manage') ? await listAgents(ctx) : []

const NO_RESOURCES: GrantableResources = { buckets: [], collections: [] }

/** ACCESS.CHECK-3: the catalog of grantable resources is for composing grants, which only `config:roles:manage` does. */
const listGrantableResourcesIfPermitted = async (ctx: AuthContext): Promise<GrantableResources> =>
  hasPermission(ctx, 'config:roles:manage') ? await listGrantableResources(ctx) : NO_RESOURCES

export const load = async ({ locals }) => {
  const ctx = requireAuthContext(locals)
  const [result, resources, agents] = await Promise.all([
    listUserRolesAndAccounts(ctx),
    settle(listGrantableResourcesIfPermitted(ctx)),
    settle(listAgentsIfPermitted(ctx))
  ])

  // A read that failed is not an empty instance. Rendering empty lists would suggest the roles are
  // gone, when the manifests may simply be unreadable.
  if (!result.ok) error(503, refusalMessage(result.reason, 'Roles and access cannot be shown')) // ACCESS.CHANGE-1, ACCESS.D-14

  return {
    ...result.value,
    resources: settledValue(resources),
    agents: settledValue(agents),
    authProviders: providerKeys()
  }
}

/**
 * Turns a refusal into something the page can show.
 *
 * A refusal here is an ordinary outcome — the role is declared, the instance is locked, someone
 * else wrote first — not a server fault, so it comes back as a form failure carrying the reason
 * rather than as a 500 that says nothing.
 */
const report = (result: AdministrationResult<void>) =>
  result.ok ? { success: true } : fail(409, { reason: result.reason })

/** Grants arrive as JSON from the editor; a malformed body is rejected before the service sees it. */
function parseGrants (raw: FormDataEntryValue | null): Grant[] | undefined {
  if (!isString(raw)) return undefined
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed as Grant[] : undefined
  } catch {
    return undefined
  }
}

/**
 * The selected role names.
 *
 * Read as repeated fields rather than one delimited string: a delimiter would have to be escaped,
 * and a role name containing it would be torn in two with nothing reporting that it happened.
 */
function selectedRoleNames (data: FormData): string[] {
  return data.getAll('roles').filter(isString).filter(name => name.length > 0)
}

async function assignAgentRoles (ctx: AuthContext, subject: string, roles: string[]): Promise<void> {
  const agent = (await listAgents(ctx)).find(candidate => candidate.subject === subject)
  await updateAgent(ctx, subject, { label: agent?.label ?? subject, roles })
}

export const actions = withPermissionActions({
  createAgent: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const data = await request.formData()
    const name = data.get('name')
    const label = data.get('label')
    if (!isString(name) || !isString(label)) return fail(400, { reason: 'agents/name-required' })

    return await answer(() => createAgent(ctx, { name, label, roles: selectedRoleNames(data) }), issued => ({ issued }))
  },

  reissueAgentToken: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const subject = (await request.formData()).get('subject')
    if (!isString(subject)) return fail(400, { reason: 'user/subject-required' })

    return await answer(() => reissueAgentToken(ctx, subject), ({ token }) => ({ issued: { subject, token } }))
  },

  updateAgent: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const data = await request.formData()
    const subject = data.get('subject')
    if (!isString(subject)) return fail(400, { reason: 'user/subject-required' })

    return await answer(() => assignAgentRoles(ctx, subject, selectedRoleNames(data)), () => ({ success: true }))
  },

  revokeAgent: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const subject = (await request.formData()).get('subject')
    if (!isString(subject)) return fail(400, { reason: 'user/subject-required' })

    return await answer(() => revokeAgent(ctx, subject), () => ({ success: true }))
  },

  createRole: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const data = await request.formData()
    const name = data.get('name')
    const grants = parseGrants(data.get('grants'))

    if (!isString(name) || name.length === 0) return fail(400, { reason: 'role/name-required' })
    if (grants === undefined) return fail(400, { reason: 'role/grants-malformed' })

    return report(await createUserRole(ctx, { name, grants }))
  },

  updateRole: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const data = await request.formData()
    const name = data.get('name')
    const grants = parseGrants(data.get('grants'))

    if (!isString(name) || name.length === 0) return fail(400, { reason: 'role/name-required' })
    if (grants === undefined) return fail(400, { reason: 'role/grants-malformed' })

    // The whole grant set is replaced, not merged: a grant removed from the editor must actually
    // go, and a merge would make removal impossible through this form.
    return report(await updateUserRole(ctx, { name, grants }))
  },

  deleteRole: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const name = (await request.formData()).get('name')
    if (!isString(name)) return fail(400, { reason: 'role/name-required' })

    return report(await deleteUserRole(ctx, name))
  },

  createAccount: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const data = await request.formData()
    const provider = data.get('provider')
    const subject = data.get('subject')
    const email = data.get('email')
    const roles = selectedRoleNames(data)

    if (provider === PASSKEY_PROVIDER && subject === null) {
      return report(await createUserPasskeyAccount(ctx, { email: isString(email) ? email : '', roles }))
    }
    if (!isString(subject) || subject.length === 0) return fail(400, { reason: 'user/subject-required' })
    if (!isString(provider) || provider.length === 0) return fail(400, { reason: 'user/provider-required' })

    return report(await upsertUserAccount(ctx, {
      subject: formatHumanPrincipal(provider, subject),
      email: isString(email) ? email : '',
      roles
    }))
  },

  createSetupLink: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const subject = (await request.formData()).get('subject')
    if (!isString(subject)) return fail(400, { reason: 'user/subject-required' })

    return await passkeyAnswer(() => createUserSetupLink(ctx, subject), link => ({ link }))
  },

  assignRoles: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const data = await request.formData()
    const subject = data.get('subject')
    if (!isString(subject)) return fail(400, { reason: 'user/subject-required' })

    // An empty selection is a legitimate instruction: it strips every role from the account.
    return report(await assignUserAccountRoles(ctx, subject, selectedRoleNames(data)))
  },

  removeAccount: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const subject = (await request.formData()).get('subject')
    if (!isString(subject)) return fail(400, { reason: 'user/subject-required' })

    return report(await removeUserAccount(ctx, subject))
  }
} satisfies Actions)
