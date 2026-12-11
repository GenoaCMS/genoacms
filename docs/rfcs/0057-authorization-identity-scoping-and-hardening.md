---
type: rfc
number: 57
title: Provider-scoped human principals and authorization hardening
status: auditing
commits: [c2f814b3]
depends: [56]
architecture: [architecture/authorization.md, architecture/agent-access.md, architecture/activity.md, architecture/contracts/authentication.md]
changes: [GRT-1 breaking, MAN-1 breaking, MAN-3 compatible, TIR-1 breaking, TIR-4 breaking, RES-1 breaking, RES-3 breaking, RES-4 compatible, ADM-1 compatible, ADM-2 compatible, ADM-3 breaking, ENF-3 compatible, AGT-3 breaking, AGT-5 compatible, ACT-6 breaking, AUTHN-5 compatible, AUTHN-7 compatible]
commit-subject: "feat(core,config,internal,cli): scope human principals by provider and harden authorization (RFC-0057)"
---

# RFC-0057: Provider-scoped human principals and authorization hardening

## Summary

Closes all remaining open findings in `docs/architecture/authorization.md` (`ZF7`, `ZF8`, `ZF9`,
`ZF10`, `ZF11`, `ZF12`, `ZF13`, `ZF14`, `ZF16`):

1. **Provider-scoped human principals (`ZF14`, ZU18, ZD16 — hard break).**
   - Every human principal is keyed as `<provider>:<subject>` across `genoacms.users.v2` (hard break
     from `genoacms.users.v1`, no fallback), `authorization.assignments`, `GrantCache`,
     `AuthContext.subject`, and `ActivityEntry.actor.subject` (`ACT-6`).
   - `@genoacms/config` rejects any `authentication.providers` key equal to `'agent'` or containing
     `':'`, and validates at config-load time that every human assignment in
     `authorization.assignments` names a configured authentication provider key and that every
     assigned role is declared in `authorization.roles`.
   - `issueAccessToken(subject, email, provider)` includes `provider` alongside `sub`.
     `verifiedPayload` rejects tokens lacking a string `provider` so pre-upgrade cookies trigger
     `renewSession` automatically; `refreshSession` returns `provider` from the session family
     (`AUTHN-6`) so renewed tokens carry `provider`.
   - `loadManifest` checks `header.type === 'genoacms.users.v1'` **before** `verify` so `v1` is
     refused without quarantining (`TIR-3` fallback in resolution; `manifest/needs-migration` in
     administration).
   - **Pre-deploy rollout requirement (ZD16, `signing.md` YD10):** Operators delete or migrate
     `users.json` to `genoacms.users.v2` (prefixing keys with `<provider>:`) and remove any legacy
     `config:adapters:manage` grant from `roles.json` before deploying, so `MAN-3` does not
     quarantine `roles.json`.
2. **Tier-1 immutability and agent-aware role deletion (`ZF7`, ZU19, ZD17).**
   - `parseDeclarations` rejects any assignment naming a role absent from `authorization.roles`.
   - `deleteRole` passes `[...state.users, ...state.agents]` to `removeRole`, matching `updateRole`.
3. **Remove obsolete `SuperAdmin` guard and unused `config:adapters:manage` (`ZF8`, `ZF11`).**
   - Delete `SUPER_ADMIN_ROLE_NAME` and `role/super-admin-immutable` checks (`ZF8`).
   - Remove `config:adapters:manage` from `@genoacms/internal/authorization` (`ZF11`, 20 → 19
     permissions).
4. **Live `grantCacheSeconds` window and immediate local invalidation (`ZF9`, `ZF10`).**
   - Add a 60 s cached `cachedAccessPolicy()` helper in `securityPolicy/policy.server.ts`
     (with `invalidateAccessPolicyCache()` called by `updateUserSecurityPolicy`), used by
     `grants.server.ts` to supply the live `ttlSeconds` to `GrantCache` on every lookup (`ZF9`).
   - Call `forgetAllSubjects()` after successful role mutations and `forgetSubject(subject)` after
     successful account mutations in `configuration/user.server.ts` (`ZF10`).
5. **Account-manager IAM access and agent lock parity (`ZF12`, `ZF16`).**
   - Gate `/configuration` navbar entry (`routes/(admin)/pages.ts`), `/configuration/+page.svelte`,
     and `/configuration/iam` on `{ anyOf: ['config:roles:manage', 'config:users:manage'] }`; a
     principal holding only `config:users:manage` sees accounts and agents with roles read-only and
     empty grantable resources (`ZF12`).
   - `agents/administration.server.ts` checks `isAdministrationLocked()` after `config:users:manage`
     and before `config:roles:manage`, throwing `administration/locked-by-configuration` (`ZF16`).
6. **Clean obsolete comments, log strings, and `authorization/README.md` (`ZF13`).**

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/internal/src/authorization/permissions.js`, `packages/internal/src/authorization/permissions.d.ts`, `packages/internal/src/authorization/permissions.test.js` | Remove `config:adapters:manage` (`ZF11`, `GRT-1`). |
| `packages/config/src/config.ts`, `packages/config/src/load/principals.ts` (**New**), `packages/config/src/load/rules.ts`, `packages/config/src/load/loader.test.ts` | Reject `authentication.providers` keys equal to `'agent'` or containing `':'`; validate `authorization.assignments` keys (`agent:<name>` or `<configuredProvider>:<subject>`) and that every assigned role exists in `authorization.roles` at config-load time (`ZF7`, `ZF14`). |
| `packages/cli/src/roles.js`, `packages/cli/src/roles.test.js`, `packages/cli/src/declaration.js`, `packages/cli/src/declaration.test.js`, `packages/cli/src/templates/authorization.ts` | Prompt for provider and emit `<provider>:<subject>` keys in generated authorization declarations (`ZF14`). |
| `packages/core/src/lib/script/authorization/principals.ts` | **New:** `formatHumanPrincipal(provider, subject)`, `parsePrincipalKey(key)`, `isValidHumanPrincipalKey(key)` (non-empty provider without `:`, not `agent`, non-empty subject). |
| `packages/core/src/lib/script/authorization/manifests.ts`, `packages/core/src/lib/script/authorization/manifestSchemas.ts` | Validate account keys in `genoacms.users.v2` via `isValidHumanPrincipalKey`. |
| `packages/core/src/lib/script/authorization/manifests.server.ts`, `packages/core/src/lib/script/signing/envelope.ts` | Change `USERS_DOCUMENT` to `'genoacms.users.v2'`, register `genoacms.users.v2` in `DOCUMENT_TYPES` (keeping `v1` registered so `v1` headers parse before rejection), and export `EARLIER_USERS_DOCUMENT = 'genoacms.users.v1'`. |
| `packages/core/src/lib/script/authorization/declared.ts` | Validate non-`agent:` assignment keys with `isValidHumanPrincipalKey` and reject any role name absent from `authorization.roles` (`ZF7`, `ZF14`). |
| `packages/core/src/lib/script/authorization/resolution.server.ts` | Check `header.type === EARLIER_USERS_DOCUMENT` before `verify` so `genoacms.users.v1` is refused without quarantining (falling back to Tier-1 declarations). Remove "seed-administrator-only" wording from alerts (`ZF13`). |
| `packages/core/src/lib/script/authorization/administration.server.ts` | Check `header.type === EARLIER_USERS_DOCUMENT` and return `manifest/needs-migration: .genoacms/security/users.json is genoacms.users.v1, which this version of core does not read`. Pass `[...state.users, ...state.agents]` to `removeRole` (`ZF7`). |
| `packages/core/src/lib/script/authorization/administration.ts`, `packages/core/src/lib/script/authorization/roles.ts` | Remove `SUPER_ADMIN_ROLE_NAME` and `role/super-admin-immutable` (`ZF8`); validate human principal keys in `upsertUser`/`setUserRoles` (`user/invalid-principal-key`) (`ZF14`); remove obsolete comments (`ZF13`). |
| `packages/core/src/lib/script/securityPolicy/policy.server.ts`, `packages/core/src/lib/script/securityPolicy/user.server.ts` | Add `cachedAccessPolicy()` (60 s TTL, `STRICTEST_ACCESS` on outage/damage) and `invalidateAccessPolicyCache()` called by `updateUserSecurityPolicy` (`ZF9`). |
| `packages/core/src/lib/script/authorization/grantCache.ts`, `packages/core/src/lib/script/authorization/grants.server.ts` | Accept a synchronous `ttlMs` value passed per `get(subject, ttlSeconds)` call (read from `await cachedAccessPolicy()`) so shortening `grantCacheSeconds` takes effect within 60 s and immediately on policy save (`ZF9`). |
| `packages/core/src/lib/script/configuration/user.server.ts` | Call `forgetAllSubjects()` after successful role create/update/delete and `forgetSubject(subject)` after successful account upsert/assign/remove (`ZF10`). Allow `listUserRolesAndAccounts` for either `config:roles:manage` or `config:users:manage` (`ZF12`). Clean obsolete comments (`ZF13`). |
| `packages/core/src/lib/script/agents/administration.server.ts` | Check `isAdministrationLocked()` after `requireAdministrator(ctx)` and before `requireRoleAdministratorWhen(...)`, throwing `administration/locked-by-configuration` (`ZF16`). |
| `packages/core/src/lib/script/auth/session.server.ts`, `packages/core/src/lib/script/auth/auth.server.ts`, `packages/core/src/hooks.server.ts` | Return `provider` from `refreshSession`; include `provider` in `issueAccessToken`; fail `verifiedPayload` when `provider` is not a non-empty string so `renewSession` re-mints from the session family; resolve and attach `formatHumanPrincipal(provider, sub)` and pass it as `actor.subject` in `login` (`ZF14`, `ACT-6`). Clean obsolete comments (`ZF13`). |
| `packages/core/src/routes/(admin)/pages.ts`, `packages/core/src/routes/(admin)/configuration/+page.svelte`, `packages/core/src/routes/(admin)/configuration/refusalMessage.ts`, `packages/core/src/routes/(admin)/configuration/iam/+page.server.ts`, `+page.svelte`, `CreateAccount.svelte`, `AccountCard.svelte`, `RoleCard.svelte` | Gate `/configuration` nav on `{ anyOf: ['config:roles:manage', 'config:users:manage', 'config:keys:manage', 'config:security:manage'] }` and `/configuration/iam` on `{ anyOf: ['config:roles:manage', 'config:users:manage'] }`; pass `authProviders: host.authenticationProviderKeys` to IAM screen; add Provider selector + Subject input in `CreateAccount.svelte` producing `<provider>:<subject>` (`ZF12`, `ZF14`). |
| `packages/core/src/lib/script/authorization/context.ts`, `packages/core/src/lib/script/authorization/grants.ts`, `packages/core/src/lib/script/bootstrap.server.ts`, `packages/core/src/lib/script/authorization/README.md` | Remove obsolete seed-administrator / `SuperAdmin` / token-grant comments and update `README.md` (`ZF13`). |
| `packages/core/genoa.config/authorization.ts`, `development.ts`, `production.ts`, `test.ts`, `aws.ts`, `gcp.ts`, `self-hosted.ts`, `e2e.ts` | Refactor `authorization.ts` into `authorizationFor(adminProvider: string)` so every config scopes its declared human admin with its own provider key (`array`, `identity-platform`, `admins`, `firebase`, `primary`/`secondary`). |
| `packages/core/src/lib/script/testing/signingKeys.ts`, `packages/core/evidence/permissionMatrix.ts`, `packages/authentication-adapter-array/README.md` | Expose cached access-policy helpers in test fixtures, allow `AccountAdministrator` to call `listUserRolesAndAccounts` in the permission matrix, and update array adapter examples to `<provider>:<subject>`. |
| `packages/docs/src/routes/guide/authorization/+page.md`, `packages/docs/src/routes/guide/agents/+page.md`, `packages/docs/src/routes/guide/getting-started/+page.md`, `packages/docs/src/routes/guide/config/examples/+page.md`, `packages/docs/src/routes/guide/config/structure/+page.md`, `packages/docs/src/routes/guide/config/services/+page.md`, `packages/docs/src/routes/guide/concepts/+page.md`, `packages/docs/src/routes/guide/sessions/+page.md` | Remove `config:adapters:manage` and update assignment examples to `<provider>:<subject>`. |
| `packages/core/src/lib/script/authorization/principals.test.ts`, `resolution.test.ts`, `signedManifests.test.ts`, `manifests.test.ts`, `declared.test.ts`, `administration.test.ts`, `grantCache.test.ts`, `permissions.test.ts`, `packages/core/src/lib/script/bootstrap.test.ts`, `packages/core/src/lib/script/configuration/accounts.server.test.ts`, `packages/core/src/lib/script/configuration/user.server.test.ts`, `packages/core/src/lib/script/agents/administration.server.test.ts`, `packages/core/src/lib/script/agents/ceiling.test.ts`, `packages/core/src/lib/script/auth/auth.server.test.ts`, `packages/core/src/lib/script/auth/session.server.test.ts`, `packages/core/src/lib/script/securityPolicy/policy.server.test.ts`, `packages/core/src/lib/script/securityPolicy/user.server.test.ts`, `packages/core/src/lib/script/activity/entry.test.ts`, `packages/core/src/lib/script/activity/services.server.test.ts`, `packages/core/src/lib/script/activity/sessions.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/page.server.test.ts`, `packages/core/e2e/signIn.test.ts`, `packages/core/e2e/activity.test.ts` | Exact test files updated for `<provider>:<subject>` and new regression tests below. |

## Specification

Full normative text of each statement this RFC changes:

#### GRT-1 · The vocabulary (`docs/architecture/authorization.md`)

These nineteen strings are the permissions, and nothing else is one. A string is a permission only
if it is one of them exactly; a name every object inherits, such as `constructor`, is not.

| Permission | Domain | Scope |
| :-- | :-- | :-- |
| `storage:bucket:read`, `storage:bucket:write`, `storage:bucket:delete` | storage | bucket |
| `db:collection:read`, `db:collection:write`, `db:collection:delete` | database | collection |
| `components:read`, `components:register`, `components:modify`, `components:code` | content | instance |
| `pages:read`, `pages:content_edit`, `pages:structure_edit`, `pages:publish`, `pages:delete` | content | instance |
| `config:users:manage`, `config:roles:manage`, `config:keys:manage`, `config:security:manage` | configuration | instance |

A permission scoped to a bucket or a collection is resource-scoped; the others are instance-scoped.

#### MAN-1 · Two signed manifests (`docs/architecture/authorization.md`)

The stored authorization data is two objects in the primary bucket, each a signed envelope
(`signing.md`):

| Object | Document type | Payload |
| :-- | :-- | :-- |
| `.genoacms/security/roles.json` | `genoacms.roles.v1` | `{ "roles": { "<role name>": [<Grant>, …] } }` |
| `.genoacms/security/users.json` | `genoacms.users.v2` | `{ "users": { "<provider>:<subject>": { "email": "<string>", "roles": ["<role name>", …] } } }` |

A payload is valid only if every object in it has exactly the properties shown (a grant's `fields`
optional), every permission is a GRT-1 permission or `'*'`, a named resource's scope is `bucket` or
`collection` and its id is not empty, a field name or a role name in a list is not empty, no role
name or subject is `__proto__`, `constructor` or `prototype`, and every user key has the form
`<provider>:<subject>` with non-empty `<provider>` (not `agent`, containing no `:`) and non-empty
`<subject>`. An invalid payload yields no roles and no accounts at all, never the valid part of
them. The email is display data only (ZU3). Core does not read `genoacms.users.v1`: resolution
refuses it without quarantining (falling back to Tier-1 declarations, TIR-3) and administration
refuses it with `manifest/needs-migration: .genoacms/security/users.json is genoacms.users.v1, which
this version of core does not read`.

#### MAN-3 · A rejected manifest is quarantined and replaced (`docs/architecture/authorization.md`)

When resolution (RES-1) reads a manifest that is not JSON, is not a signed envelope, names a signing
key the key registry does not list or has revoked, fails its signature or its document type (other
than `genoacms.users.v1`, which is refused without quarantining per MAN-1), or has an invalid
payload (MAN-1):

1. its text is copied unchanged to `.genoacms/security/rejected/<name>-<milliseconds since the
   epoch>.json`, `<name>` being `roles` or `users`;
2. it is replaced with an empty signed manifest, by a write conditional on the version that was
   read, so that two instances replace it once;
3. an alert naming the manifest, the reason and the quarantined copy is logged (RES-2).

A storage, secret-store or key-registry outage is not a verdict: nothing is quarantined or replaced,
and `resolvePrincipal` falls back to Tier-1 declarations alone (TIR-3).

#### TIR-1 · Declared roles and assignments (`docs/architecture/authorization.md`)

`genoa.config` MAY declare, in its `authorization` stanza, `roles`, an object from role name to a
list of grants, and `assignments`, an object from principal key (`agent:<name>` or
`<provider>:<subject>` with non-empty `<provider>` not equal to `agent` and containing no `:`, and
non-empty `<subject>`) to a list of role names. Every role name in `assignments` MUST be declared in
`authorization.roles`, and at config-load time every human `<provider>` MUST be a key of
`authentication.providers` (which itself forbids `'agent'` and `':'`). They are validated by the
rules of MAN-1. When they are not valid, every resolution and every administration read fails with
an error whose message starts with `security/invalid-declarations:`, and nothing is resolved from
them in part.

#### TIR-4 · The lock (`docs/architecture/authorization.md`)

When `authorization.lockRoles` is `true`, every operation that changes roles, accounts or agents
(ENF-3, `agent-access.md` AGT-3) refuses with `administration/locked-by-configuration` after its
first permission check and changes nothing, and the IAM listing marks every role, account and agent
not editable.

#### RES-1 · Resolving a subject (`docs/architecture/authorization.md`)

A principal key (`<provider>:<subject>` for a person, `agent:<name>` for an agent) is known exactly
when the merged authorization data (TIR-2, TIR-3) has an account, a declared assignment or a stored
agent (`agent-access.md` AGT-2) for it. Two authentication providers issuing the same bare `subject`
produce distinct principal keys and never share roles. `genoacms.users.v2` already rejects `agent:`
keys at manifest parse time (MAN-1), and in-memory resolution still ignores any account record whose
key starts with `agent:` as defense-in-depth (`agent-access.md` AGT-4). A known principal holds the
grants of the roles its record names (GRT-7); a name that is no role contributes nothing, and the
others still apply. An unknown principal holds nothing. An agent whose roles exceed the ceiling
holds nothing (`agent-access.md` AGT-5). Only the principal key is looked up; no email takes part.
Sign-in admits only a known principal (`contracts/authentication.md` AUTHN-5).

#### RES-3 · Every request is resolved (`docs/architecture/authorization.md`)

An access token carries `provider` alongside `sub`. A request outside `/mcp` whose token lacks a
non-empty string `provider` fails verification so session renewal re-mints one from the session
family's recorded provider (`contracts/authentication.md` AUTHN-6, AUTHN-7). A request carrying a
valid access token is given the grants its principal `<provider>:<sub>` holds now (RES-1, RES-4),
not grants recorded in the token. A request whose principal is not known is given no grants (ENF-2).

#### RES-4 · Resolutions are cached per subject (`docs/architecture/authorization.md`)

A principal's resolution is reused for the current `grantCacheSeconds` of the cached security policy
(re-read at least every 60,000 ms and immediately invalidated when this process writes the policy,
falling back to `0` while damaged or unreachable), and resolved again once that window has elapsed.
Concurrent resolutions of one principal run once. A resolution that throws, or an outage fallback
(`outage: true`, TIR-3), is not reused. Administering a role clears every cached resolution on this
instance; administering an account or an agent drops that principal's resolution at once on the
instance that administered it. A permission removed from a role is therefore honored for at most the
window, on every instance.

#### ADM-1 · Administration reads strictly and writes conditionally (`docs/architecture/authorization.md`)

Administration reads both manifests and refuses, without quarantining or replacing anything, when
one cannot be read (`manifest/unreadable: <path>`), is not JSON (`manifest/not-json: <path>`), is
of an earlier type (`manifest/needs-migration: <path> is <type>, which this version of core does not
read`), does not verify (`manifest/unverified: <path>: <reason>`), or is invalid (`manifest/invalid:
<path>: <reason>`). It writes a changed manifest signed, conditional on the version it read; a write
that loses that condition changes nothing and returns `manifest/conflict`.

#### ADM-2 · Changing roles (`docs/architecture/authorization.md`)

Each change is checked against the stored roles, the stored accounts, the stored agents and the
declarations, and is refused, changing nothing, with the first reason that applies:

| Change | Refused with |
| :-- | :-- |
| creating a role | `role/name-empty`; `role/declared-in-configuration` for a declared name; `role/already-exists` |
| replacing a role's grants | `role/declared-in-configuration`; `role/not-found`; the ceiling refusal (`agent-access.md` AGT-5) when a stored agent holds it |
| deleting a role | `role/declared-in-configuration`; `role/not-found`; `role/in-use: held by <subjects>` while any stored account or stored agent names it |

#### ADM-3 · Changing accounts (`docs/architecture/authorization.md`)

| Change | Refused with |
| :-- | :-- |
| creating or replacing an account, with its email and roles | `user/subject-empty`; `user/agent-subject` for a key starting with `agent:`; `user/invalid-principal-key` for a key not of the form `<provider>:<subject>`; `user/declared-in-configuration` for a declared principal key; `user/duplicate-roles`; `user/unknown-roles: <names>` |
| changing an account's roles | `user/agent-subject`; `user/invalid-principal-key`; `user/declared-in-configuration`; `user/not-found`; `user/duplicate-roles`; `user/unknown-roles: <names>` |
| removing an account | `user/declared-in-configuration`; `user/not-found` |

Nothing refuses removing the last account that can administer, nor removing a stored account with an
`agent:` subject.

#### ENF-3 · Configuration permissions (`docs/architecture/authorization.md`)

| Operation | Permission |
| :-- | :-- |
| listing roles and accounts on `/configuration/iam` | `config:roles:manage` or `config:users:manage` |
| listing the buckets, collections and fields a grant can name | `config:roles:manage` |
| creating, replacing or deleting a role | `config:roles:manage` |
| creating an account with no roles, replacing an account with the same set of roles, removing an account | `config:users:manage` |
| creating an account with roles, replacing an account with another set of roles, changing an account's roles | `config:users:manage` and `config:roles:manage` |
| reading or changing the security policy | `config:security:manage` |

Whether creating or replacing an account changes its roles is decided against the stored account the
write replaces, none for a new account, comparing the roles as sets, so order does not count. A
subject starting with `agent:` is never an account (ADM-3). Creating, replacing and assigning demand
`config:users:manage` first, then the lock (TIR-4), then `config:roles:manage` (when the roles
change for creating and replacing, always for assigning), then the refusals of ADM-3; a denial
writes nothing. A write that the decision no longer matches when it lands fails with
`manifest/conflict` (ADM-1). Agents follow the same permission and lock rules (`agent-access.md`
AGT-3).

The catalog of grantable resources gives names only: every configured bucket, and every collection
with the names of its fields, a collection whose definition cannot be read with none.

#### AGT-3 · Administering agents (`docs/architecture/agent-access.md`)

The Agents section of `/configuration/iam` lists every agent, declared and stored, by subject, label
and roles, the declared ones marked as declared in `genoa.config`. With `config:users:manage` a
principal may create, reissue a token for, update, or revoke a stored agent (as in the existing
action table).

Creating an agent with at least one role, changing a stored agent to another set of roles, and
issuing a new token to a stored agent that holds at least one role also need `config:roles:manage`
(`authorization.md` ZU13, ENF-3). The checks run in this order. Creating: `config:users:manage`;
`authorization.lockRoles` (`administration/locked-by-configuration`, TIR-4); the name matches;
`config:roles:manage` when roles are given; the name is not taken; no role repeats
(`user/duplicate-roles`), and the roles exist and stay within the ceiling (AGT-5). Changing,
reissuing a token, and revoking: `config:users:manage`; `authorization.lockRoles`
(`administration/locked-by-configuration`, TIR-4); the agent is stored and not declared;
`config:roles:manage` when it is needed; no role repeats, and the roles exist and stay within the
ceiling, when they are given. A failed check changes no stored agent and leaves the previous token
working. The write is conditional on the stored agents that were read (`conflict/modified-since`).
A new token is `gat_` followed by the base64url, without padding, of 32 random bytes, shown once and
stored hashed. Any action on a declared agent is refused with `agents/declared: <subject> is
declared in genoa.config.` Tokens do not expire.

#### AGT-5 · The ceiling (`docs/architecture/agent-access.md`)

An agent holds no permission of the `configuration` domain (`config:users:manage`,
`config:roles:manage`, `config:keys:manage`, `config:security:manage`) and no grant whose permission
is the wildcard `*`. (Existing refusal table unchanged.)

#### ACT-6 · Actors (`docs/architecture/activity.md`)

`AuthContext` carries optional `email` and `address`, populated at request entry and on `/mcp`
(AD4). A person's `subject` is their provider-scoped principal key `<provider>:<sub>` (`authorization.md`
RES-1) and their `email` is that of the session's access token. An agent's subject starts with
`agent:` (`agent-access.md` AGT-4). `anonymous` is the actor of the entries of ACT-7, which says
when it carries `email`. `address` is the client address as `contracts/authentication.md` AUTHN-10
takes it, `unknown` when the hosting layer reports none.

#### AUTHN-5 · Sign-in (`docs/architecture/contracts/authentication.md`)

Core calls `authenticate` on the providers one at a time, in key order. An answer that is neither an
`Identity`, an object with a non-empty string `subject` and a string `email`, nor a `Rejection`, an
object whose `rejected` is one of the three reasons, counts as a thrown failure. It stops at the
first that returns an `Identity`, or a `Rejection` other than `credentials`; a `credentials` rejection
or a thrown failure moves on to the next provider. An `Identity` is admitted only if the
authorization data knows its provider-scoped principal key `<provider>:<subject>` (`authorization.md`
RES-1). An `Identity` whose subject starts with `agent:` is never admitted (`agent-access.md` AGT-4),
and fails as an unknown one does. Otherwise the sign-in fails with one of three messages, the only
ones the user sees (`too-many-attempts`, `sign-in-unavailable`, `invalid-credentials`, as in the
existing table).

A `Rejection` that stops the trial fails as `invalid-credentials`, whatever earlier providers threw.
Core logs each `Rejection`, whatever its reason, with the provider's key and the reason, and each
failure with the provider's key and its message; a provider that cannot be constructed is a failure.
With no provider configured, it logs an error saying so. No line core writes during a sign-in, to
the console or to the process's standard output or error, contains the email or the password.

Core passes the admitted `Identity` on as the provider returned it: the session family carries its
raw `subject`, its `email`, and `provider`, and the access token carries `sub` (raw subject),
`email`, and `provider`.

*(Scenario CJ1a update: after a provider returns an `Identity`, core resolves `<provider>:<subject>`
and writes `provider` into both the session family and the access token.)*

#### AUTHN-7 · A refresh revalidates the session (`docs/architecture/contracts/authentication.md`)

(Same as current AUTHN-7, except that a session family recording no `provider` is revoked with
`provider-unknown` instead of falling back across providers because a provider-scoped access token
cannot be minted without one, and the renewed access token carries the session family's `provider`,
returned by `refreshSession`.)

## Non-goals

- Automatic migration of stored `genoacms.users.v1` documents or stripping `config:adapters:manage`
  from `roles.json` inside core (operators migrate/delete before deploy per `signing.md` YD10).
- Adding MFA / two-step authentication (`contracts/authentication.md` CF30).

## Tests

| File | Level | Title | Assertion (given / when / then) |
| :-- | :-- | :-- | :-- |
| `packages/core/src/lib/script/authorization/principals.test.ts` | unit | `RES-1, MAN-1: formatHumanPrincipal and isValidHumanPrincipalKey accept <provider>:<subject> and reject agent: or bare subjects` | Given `'array:u1'`, `'idp:sub:with:colon'`, `'agent:bot'`, `':u1'`, `'array:'`, and `'u1'`, when validated, then the first two pass and the last four fail. |
| `packages/core/src/lib/script/authorization/resolution.test.ts` | unit | `RES-1: users with the same subject on two providers do not share roles` | Given accounts `idp-a:u1` (Administrator) and `idp-b:u1` (no roles), when resolving `idp-b:u1`, then it holds zero grants; resolving bare `u1` is unknown. |
| `packages/core/src/lib/script/authorization/signedManifests.test.ts` | unit | `MAN-1, MAN-3, TIR-3, ADM-1: a genoacms.users.v1 manifest is refused without quarantining and falls back to declarations` | Given a valid signed `genoacms.users.v1` object in storage, when `resolvePrincipal` and `loadAdministrationState` run, then resolution falls back to Tier-1 declarations without quarantining and administration returns `manifest/needs-migration`. |
| `packages/core/src/lib/script/authorization/declared.test.ts` | unit | `TIR-1: declared assignments reject undeclared roles and unscoped human subjects` | Given `assignments: { 'array:u1': ['StoredOnly'] }` or `assignments: { 'u1': ['Admin'] }`, when `parseDeclarations` runs, then both return `{ ok: false }`. |
| `packages/config/src/load/loader.test.ts` | unit | `TIR-1: loadConfig rejects provider keys named agent or containing :, unknown providers in assignments, and undeclared roles in assignments` | Given configs violating each rule, when `loadConfig` runs, then each produces a load issue and fails before runtime. |
| `packages/core/src/lib/script/authorization/administration.test.ts` | unit | `ADM-2: SuperAdmin can be updated and deleted, and deleting a role held by a stored agent is refused` | Given stored role `SuperAdmin` with no holders and `Bot` held by `agent:ci`, when `replaceRole`/`removeRole` run on `SuperAdmin` they succeed, and `removeRole` on `Bot` fails with `role/in-use: held by agent:ci`. |
| `packages/core/src/lib/script/authorization/grantCache.test.ts` | unit | `RES-4: shortening grantCacheSeconds in the policy takes effect without restart` | Given a cache populated under a 300 s window, when the policy window is shortened to 5 s (invalidating the access-policy cache) and 6 s elapse, then the next `get` resolves again. |
| `packages/core/src/lib/script/configuration/accounts.server.test.ts` | unit | `RES-4: role and account mutations invalidate the local grant cache immediately` | Given a cached resolution for `array:u1`, when `updateUserRole` or `assignUserAccountRoles` succeeds, then the next `getAuthContext('array:u1')` resolves fresh grants without waiting for the TTL. |
| `packages/core/src/lib/script/authorization/permissions.test.ts` | unit | `GRT-1: config:adapters:manage is not a valid permission` | When `isPermission('config:adapters:manage')` runs, then it returns `false` and `permissions` has length 19. |
| `packages/core/src/routes/(admin)/configuration/iam/page.server.test.ts` | unit | `ENF-3: a principal holding only config:users:manage can load the IAM screen and see accounts without grantable resources` | Given a principal with only `config:users:manage`, when IAM `load` runs, then it succeeds with accounts and agents, returning empty grantable resources and marking roles read-only. |
| `packages/core/src/lib/script/agents/administration.server.test.ts` | unit | `TIR-4, AGT-3: agent mutations are refused when authorization.lockRoles is true` | Given `lockRoles: true` and a principal with both `config:users:manage` and `config:roles:manage`, when `createAgent`, `updateAgent`, `reissueAgentToken`, and `revokeAgent` run, then each rejects with `administration/locked-by-configuration` after `config:users:manage`. |
| `packages/core/src/lib/script/auth/auth.server.test.ts` | unit | `RES-3, AUTHN-5, AUTHN-7, ACT-6: login and renewal emit provider in JWT, missing-provider JWT triggers renewal, and activity records provider-scoped actor` | Given provider `array` admitting `u1`, when `login` runs, then `resolvePrincipal('array:u1')` is called, JWT carries `{ sub: 'u1', provider: 'array' }`, activity records `actor.subject === 'array:u1'`, and a token missing `provider` fails `verifiedPayload` and renews via `refreshSession` carrying `provider`. |

## Steps

1. Write expected-failure tests listed in `## Tests`.
2. Remove `config:adapters:manage` in `packages/internal`; add provider-key and assignment validation
   in `packages/config`; update `packages/cli` declaration generator.
3. Add `principals.ts`, bump `USERS_DOCUMENT` to `genoacms.users.v2`, check `v1` before `verify` in
   `resolution.server.ts` & `administration.server.ts`, and update `manifests*`, `declared.ts`,
   `administration*`, `roles.ts`, `session.server.ts`, `auth.server.ts`, and `hooks.server.ts`.
4. Add `cachedAccessPolicy()` / `invalidateAccessPolicyCache()` in `policy.server.ts` &
   `securityPolicy/user.server.ts`; update `grantCache.ts`, `grants.server.ts`,
   `configuration/user.server.ts`, `agents/administration.server.ts`, `routes/(admin)/pages.ts`, and
   `/configuration/iam` components.
5. Refactor `packages/core/genoa.config/*` (`authorizationFor(provider)`), update `testing/host.ts`,
   `demo-support`, `docs`, `authorization/README.md`, obsolete comments, and existing tests (`e2e/`
   included).
6. Remove expected-failure markers, verify all tests/typecheck/build/docs, and update architecture
   documents to current.

## Verification

```sh
pnpm --filter @genoacms/internal test
pnpm --filter @genoacms/config test
pnpm --filter @genoacms/cli test
pnpm --filter @genoacms/core test:unit
pnpm --filter @genoacms/core check
pnpm --filter @genoacms/core build
node docs/tools/check-docs.mjs docs
```

## Critique

**Pros**
- Clears every remaining open finding in `docs/architecture/authorization.md` (12/12 closed with
  RFC-0056).
- Catching invalid provider keys and undeclared roles at config-load time (`@genoacms/config`) stops
  typos at build/startup instead of failing every request with `security/invalid-declarations`.
- Rejecting pre-upgrade tokens missing `provider` in `verifiedPayload` triggers seamless renewal
  from `session.server.ts` (which already stores `family.provider`).

**Cons & trade-offs**
- Hard break requiring a documented pre-deploy step: delete or migrate `users.json` to
  `genoacms.users.v2` (`<provider>:<subject>`) and strip any legacy `config:adapters:manage` grant
  from `roles.json` before deploying.
- Touches 4 packages (`internal`, `config`, `cli`, `core`) plus docs so all config generators and
  validators enforce the same `<provider>:<subject>` contract.

**Blindspots & missed edge cases**
- Provider-scoped `subject` containing a colon (e.g., Auth0 `auth0|123` or `urn:sub:1`):
  `parsePrincipalKey` MUST split on the **first** `:` only (`key.indexOf(':')`), since provider keys
  contain no `:` while upstream subjects may contain `:`.
- `e2e/signIn.test.ts` signs in `e2e-ada` on both `primary` and `secondary` providers; `e2e.ts` must
  explicitly assign `primary:e2e-ada`, `secondary:e2e-ada`, and `secondary:e2e-bob` so existing e2e
  sign-in tests exercise provider separation accurately.
- `RES-3` declares `Level: integration, e2e` and `MAN-2` `Level: integration`; unit tests cover the
  new behavior while e2e tests (`signIn.test.ts`, `configuration.test.ts`) verify `RES-3` end to end.
