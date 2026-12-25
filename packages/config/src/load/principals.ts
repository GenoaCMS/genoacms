import type { ConfigIssue } from '../errors.js'
import { isPlainObject } from '../references.js'

interface PrincipalRuleContext {
  readonly config: Record<string, unknown>
}

const AGENT_PREFIX = 'agent:'
const AGENT_PROVIDER_KEY = 'agent'
const PASSKEY_PROVIDER_KEY = 'passkey'
const KEY_SEPARATOR = ':'

const issue = (code: string, path: string, message: string): ConfigIssue => ({ code, path, message })

function authenticationProviderKeys (ctx: PrincipalRuleContext): string[] {
  const authentication = ctx.config.authentication
  if (!isPlainObject(authentication) || !isPlainObject(authentication.providers)) return []
  return Object.keys(authentication.providers)
}

const hasPasskeys = (ctx: PrincipalRuleContext): boolean =>
  isPlainObject(ctx.config.authentication) && Object.hasOwn(ctx.config.authentication, 'passkeys')

// ACCESS.DECLARATION-1
const peopleProviderKeys = (ctx: PrincipalRuleContext): string[] =>
  [...authenticationProviderKeys(ctx), ...(hasPasskeys(ctx) ? [PASSKEY_PROVIDER_KEY] : [])]

function declaredRoleNames (ctx: PrincipalRuleContext): string[] {
  const authorization = ctx.config.authorization
  return isPlainObject(authorization) && isPlainObject(authorization.roles) ? Object.keys(authorization.roles) : []
}

function declaredAssignments (ctx: PrincipalRuleContext): Array<[string, unknown]> {
  const authorization = ctx.config.authorization
  return isPlainObject(authorization) && isPlainObject(authorization.assignments) ? Object.entries(authorization.assignments) : []
}

const isReservedProviderKey = (key: string): boolean =>
  key === AGENT_PROVIDER_KEY || key.includes(KEY_SEPARATOR)

const isHumanKey = (key: string): boolean => !key.startsWith(AGENT_PREFIX)

/** The provider of a `<provider>:<subject>` key, split on the first separator only; undefined without a non-empty subject. */
function providerOfHumanKey (key: string): string | undefined {
  const separator = key.indexOf(KEY_SEPARATOR)
  if (separator <= 0 || separator === key.length - 1) return undefined
  return key.slice(0, separator)
}

// ACCESS.DECLARATION-1, ACCESS.RESOLUTION-1
function providerKeyIssues (ctx: PrincipalRuleContext): ConfigIssue[] {
  return authenticationProviderKeys(ctx)
    .filter(isReservedProviderKey)
    .map(key => issue('authentication/provider-key', `authentication.providers.${key}`,
      `authentication/provider-key: ${key} must not be 'agent' or contain ':'; it prefixes every principal key of its people.`))
}

// ACCESS.DECLARATION-1
const passkeyKeyIssues = (ctx: PrincipalRuleContext): ConfigIssue[] => authenticationProviderKeys(ctx)
  .filter(key => key === PASSKEY_PROVIDER_KEY)
  .map(key => issue('authentication/provider-key', `authentication.providers.${key}`,
    `authentication/provider-key: ${key} is reserved for the passkeys of GenoaCMS itself; rename the provider.`))

// ACCESS.DECLARATION-1
function humanAssignmentIssues (ctx: PrincipalRuleContext): ConfigIssue[] {
  const providers = new Set(peopleProviderKeys(ctx))
  return declaredAssignments(ctx)
    .filter(([key]) => isHumanKey(key))
    .flatMap(([key]) => {
      const provider = providerOfHumanKey(key)
      if (provider === undefined) {
        return [issue('authorization/principal-key', `authorization.assignments.${key}`,
          `authorization/principal-key: ${key} must be <provider>:<subject> or agent:<name>.`)]
      }
      if (providers.has(provider)) return []
      return [issue('authorization/unknown-provider', `authorization.assignments.${key}`,
        `authorization/unknown-provider: ${key} names provider ${provider}, which is not a key of authentication.providers.`)]
    })
}

// ACCESS.DECLARATION-1
function undeclaredRoleIssues (ctx: PrincipalRuleContext): ConfigIssue[] {
  const roles = new Set(declaredRoleNames(ctx))
  return declaredAssignments(ctx).flatMap(([key, names]) => (Array.isArray(names) ? names : [])
    .filter(name => typeof name === 'string' && !roles.has(name))
    .map(name => issue('authorization/undeclared-role', `authorization.assignments.${key}`,
      `authorization/undeclared-role: ${key} is assigned ${String(name)}, which is not a key of authorization.roles.`)))
}

/** The rules of `authorization.md` ACCESS.DECLARATION-1 and ACCESS.RESOLUTION-1 that the config alone decides. */
function principalIssues (ctx: PrincipalRuleContext): ConfigIssue[] {
  return [...providerKeyIssues(ctx), ...passkeyKeyIssues(ctx), ...humanAssignmentIssues(ctx), ...undeclaredRoleIssues(ctx)]
}

export { principalIssues }
