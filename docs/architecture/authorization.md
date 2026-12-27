---
type: architecture
title: Authorization in core
namespace: ACCESS
codes: [SCREEN, GRANT, MANIFEST, DECLARATION, RESOLUTION, CHANGE, CHECK]
verified: ea57a18c
---

# Authorization in core

## Overview

What a principal may do in GenoaCMS, and who decides it. Authentication (`contracts/authentication.md`)
answers who a user is; this document answers what that subject may do. Authorization is part of core:
it has no adapter, no contract and no provider (U-2).

It covers:

- the permission model: the vocabulary, grants and how a grant meets a demand (GRANT);
- the stored authorization data, two signed manifests in the primary bucket (MANIFEST);
- Tier-1 declarations in `genoa.config` and how they combine with what is stored (DECLARATION);
- resolving a subject to its grants, per request and cached (RESOLUTION);
- administering roles and accounts (CHANGE) and the roles screen (SCREEN);
- the rules every gated service follows, and the configuration operations' permissions (CHECK).

```mermaid
flowchart LR
  config["genoa.config<br/>authorization.roles, .assignments, .lockRoles"] -->|DECLARATION-1| merge
  roles[".genoacms/security/roles.json<br/>(signed)"] -->|MANIFEST-1..3| merge
  users[".genoacms/security/users.json<br/>(signed)"] -->|MANIFEST-1..3| merge
  agents["agents manifest (AGENT.ACCOUNT-2)"] --> merge
  merge["merged source (DECLARATION-2, DECLARATION-3)"] -->|RESOLUTION-1| resolve["grants of a subject"]
  resolve -->|RESOLUTION-4| cache["per-subject cache"]
  cache -->|RESOLUTION-3| ctx["AuthContext of the request"]
  ctx -->|CHECK-1, GRANT-3| services["gated services:<br/>STORAGE.BUCKET-2, COLLECTIONS.DOCUMENT-1, COMPONENTS.CATALOG-11, COMPONENTS.COMPOSITION-10, CHECK-3, SIGNING.SCREEN, AGENT.TOOL-17"]
```

The permissions of each domain's operations live with the domain: `storage.md` STORAGE.BUCKET-2,
`collections.md` COLLECTIONS.DOCUMENT-1 to COLLECTIONS.DOCUMENT-3, `components/` COMPONENTS.CATALOG-11 and COMPONENTS.COMPOSITION-10, `signing.md` SIGNING.SCREEN-1 to SIGNING.SCREEN-4,
`agent-access.md` AGENT.ACCOUNT-5, AGENT.TOOL-17 and AGENT.TOOL-29. This document holds the configuration operations (CHECK-3).

Out of scope, and specified elsewhere or not yet: the session lifecycle (access and refresh tokens,
rotation, the single cookie), of which `contracts/authentication.md` CONTRACT.SIGNIN-5 to CONTRACT.SIGNIN-7 hold the
joins to the providers; the signed envelope and the key registry (`signing.md`); agents
(`agent-access.md`); and the security policy document, which supplies `grantCacheSeconds` (RESOLUTION-4)
and is not yet specified anywhere.

The roles screen, and how its grant editor turns what an administrator switches on into the grants a
role stores:

```mermaid
flowchart LR
  card["/configuration<br/>index card, gated"] --> iam["/configuration/iam"]
  iam -->|New role| creating["dialog: name<br/>and grant editor"] --> createRole["?/createRole"]
  iam -->|Edit| editing["dialog:<br/>grant editor"] --> updateRole["?/updateRole"]
  iam -->|Delete| confirming[confirmation] --> deleteRole["?/deleteRole"]
  creating & editing -.->|"rows (SCREEN-3)"| field["hidden field grants<br/>JSON of Grant[]"]
```

### Use cases

```mermaid
flowchart LR
  admin[Administrator]
  user[User]
  subgraph core [GenoaCMS core]
    J-1([Manage roles])
    J-2([Act with the grants held now])
  end
  admin --- J-1
  user --- J-2
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Manage roles | Administrator | |
| J-2 | Act with the grants held now | User | |

### Open findings

None.

## Specification

### The roles screen

#### ACCESS.SCREEN-1 · The roles screen

`/configuration/iam` is titled `Roles and access`. The configuration index, `/configuration`,
shows a card `Roles and access` linking to it only to a principal holding `config:roles:manage`.
The screen lists each role as a card headed by its name. A role that can be administered has `Edit`
and `Delete`; one declared in the config, or any role while administration is locked, has neither
and is marked as declared. `New role` is offered to a holder of `config:roles:manage`.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

#### ACCESS.SCREEN-2 · A grant row

A row chooses its permission in two steps: a category, as tabs, then a permission of that category
in a combobox with the placeholder `Select permission...`. The categories, in order, are
`Storage` (permissions starting `storage:`), `Database` (`db:`), `Content` (`compositions:` and
`components:`, in the groups `Compositions` and `Components`) and `Configuration` (`config:`). An option's
value is the permission; its label drops the leading segments every option of its group shares, and
reads `_` as a space. A row opens on the category of its permission, or on `Storage` when it has none.

A resource-scoped permission shows `Applies to`: a switch `Any <scope>` and, while it is off, one
switch per declared resource of the permission's scope, named by its id: the buckets of the config
for a bucket scope, its collections for a collection scope. For `db:collection:read` and
`db:collection:write`, each collection switched on shows its fields: a switch `Every field`, and
while it is off one switch per field of the collection's schema. An instance-scoped permission shows
no resource.

The editor holds a hidden form field `grants`, whose value is the JSON of the grants its rows
describe (SCREEN-3), and changes as the rows are edited.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

#### ACCESS.SCREEN-3 · From rows to grants

A new row has no permission, `Any <scope>` off, no resource switched on, and no fields. The grants
of a set of rows are those of each row, in order:

```pseudo
grants(row):
  if row has no permission: return []
  if permission is instance-scoped: return [{ permission, resource: '*' }]
  if Any <scope> is on: return [{ permission, resource: '*' }]
  if no resource is on: return []
  if permission selects fields and some resource on has no field on and Every field off: return []
  for each resource on, in the order switched on:
    grant = { permission, resource: { scope: scope of permission, id: resource } }
    if permission selects fields and Every field is off for it: grant.fields = the fields on
    yield grant
```

Switching a collection on starts it with no field on and `Every field` off; switching it off drops
its fields. `Every field` on is recorded by the absence of `fields`.

Opening a role for editing turns its stored grants back into rows: grants sharing a permission and a
scope form one row, a grant over `*` forms a row of its own with `Any <scope>` on, and a role without
grants opens with one new row.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

#### ACCESS.SCREEN-4 · Adding and removing rows

`Add grant` appends a new row. Each row's `Remove grant` removes it and its grants.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

#### ACCESS.SCREEN-5 · Creating, editing and deleting a role

`New role` opens the dialog `New role`, with a name field and the grant editor seeded with one new
row; `Create` submits the form action `createRole` with the fields `name` and `grants`. A role's
`Edit` opens the dialog `Grants of <name>`, with the editor seeded from the role's stored grants
(SCREEN-3) each time it opens; `Save` submits `updateRole`. The dialog closes on success, and the page
data reloads. A dialog closed without submitting keeps nothing: reopening `New role` shows one new
row again. `Delete` asks `Delete the role "<name>". Anyone holding it loses what it granted.`; `Yes` submits
`deleteRole` with `name` and shows `Role deleted`, or `Role not deleted` with the reason, and `No`
submits nothing.

`createRole` and `updateRole` fail with 400 `{ reason: 'role/name-required' }` for a missing or
empty `name`, and with 400 `{ reason: 'role/grants-malformed' }` for a `grants` that is not a JSON
array of grants; `updateRole` replaces the role's grants with those submitted. `deleteRole` fails
with 400 `{ reason: 'role/name-required' }` for a missing `name`. A refusal by the authorization
service fails with 409 `{ reason }`.

- Test: `packages/core/e2e/configuration.test.ts`
- Level: e2e

### The permission model

#### ACCESS.GRANT-1 · The vocabulary

These twenty strings are the permissions, and nothing else is one. A string is a permission only if it is one of them exactly; an inherited object name such as `constructor` is not.

| Permission | Domain | Scope |
| :-- | :-- | :-- |
| `storage:bucket:read`, `storage:bucket:write`, `storage:bucket:delete` | storage | bucket |
| `db:collection:read`, `db:collection:write`, `db:collection:delete` | database | collection |
| `components:read`, `components:register`, `components:modify`, `components:code` | content | instance |
| `compositions:read`, `compositions:content_edit`, `compositions:structure_edit`, `compositions:publish`, `compositions:delete` | content | instance |
| `config:users:manage`, `config:roles:manage`, `config:keys:manage`, `config:security:manage`, `config:webhooks:manage` | configuration | instance |

A permission scoped to a bucket or a collection is resource-scoped; the others are instance-scoped.

- Test: `packages/internal/src/authorization/permissions.test.js`, `packages/core/src/lib/script/authorization/permissions.test.ts`
- Level: unit

#### ACCESS.GRANT-2 · A grant

A grant is a permission, or `'*'` for every permission, over a named resource, or `'*'` for every
resource of every kind, with an optional list of fields:

```ts
type Grant = {
  permission: Permission | '*'
  resource: { scope: 'bucket' | 'collection', id: string } | '*'
  fields?: string[] | '*'
}
```

A named resource's `id` is not empty. `fields` refines `db:collection:read` and
`db:collection:write` only (GRANT-6); on any other grant it has no effect.

- Test: unverified (no test carries the ID yet)
- Level: unit

#### ACCESS.GRANT-3 · A grant meets a demand

A demand is a permission and, when the permission is resource-scoped, the id of one resource. A
grant satisfies it exactly when:

```pseudo
satisfies(grant, permission, resource):
  (grant.permission is '*' or grant.permission == permission)
  and (grant.resource is '*'
       or (resource is given
           and grant.resource.scope == scope(permission)
           and grant.resource.id == resource))
```

A principal holds a permission when one of its grants satisfies the demand. So a grant over a named
resource never satisfies an instance-scoped permission, a grant over the collection `x` never
satisfies a demand on the bucket `x`, and no permission implies another.

- Test: unverified (no test carries the ID yet)
- Level: unit

#### ACCESS.GRANT-4 · A demand names its resource exactly when it must

A check of a resource-scoped permission without a resource, or with `'*'` or the empty string as
its resource, and a check of an instance-scoped permission with a resource, throw an error and
decide nothing. Their messages start with `permission-check-missing-resource`,
`permission-check-wildcard-resource`, `permission-check-empty-resource` and
`permission-check-unexpected-resource`. They are programming errors, not denials (GRANT-5).

- Test: unverified (no test carries the ID yet)
- Level: unit

#### ACCESS.GRANT-5 · A denial

A demand the principal does not hold throws `PermissionDeniedError`, which carries the subject, the
permission and the resource, with the message `permission-denied: '<subject>' lacks <permission>`,
followed by ` on '<resource>'` for a resource-scoped permission. A check that passes returns nothing
and changes nothing. A `PermissionDeniedError` that ends a request is never answered as 500 and is
never logged as an unexpected server fault: after recording the denial (`activity.md` ACTIVITY.RECORD-4) once,
page/layout loads answer HTTP 403 with `Forbidden`, remote functions return an error body carrying
status `403` and `Forbidden`, and form actions answer HTTP 403 with `{ reason: 'permission-denied' }`.

- Test: `packages/core/src/lib/script/activity/denials.server.test.ts`, `packages/core/src/lib/script/components/permissions.test.ts`
- Level: unit

#### ACCESS.GRANT-6 · Permitted fields

The fields a principal may read, or write, in a collection are, for `db:collection:read`, or
`db:collection:write`, over that collection:

- none, when no grant satisfies the demand;
- every field, including fields the collection gains later, when a satisfying grant has no `fields`
  or `fields: '*'`;
- otherwise the union of the `fields` of every satisfying grant.

The database service applies them (`collections.md` COLLECTIONS.DOCUMENT-2, COLLECTIONS.DOCUMENT-3).

- Test: unverified (no test carries the ID yet)
- Level: unit

#### ACCESS.GRANT-7 · Roles

A role is a name and a list of grants. A principal holding several roles holds every grant of each.
No role is built in.

- Test: unverified (no test carries the ID yet)
- Level: unit

### The manifests

#### ACCESS.MANIFEST-1 · Two signed manifests

The stored authorization data is two objects in the primary bucket, each a signed envelope
(`signing.md`):

| Object | Document type | Payload |
| :-- | :-- | :-- |
| `.genoacms/security/roles.json` | `genoacms.roles.v1` | `{ "roles": { "<role name>": [<Grant>, …] } }` |
| `.genoacms/security/users.json` | `genoacms.users.v1` | `{ "users": { "<provider>:<subject>": { "email": "<string>", "roles": ["<role name>", …] } } }` |

A payload is valid only if every object in it has exactly the properties shown (a grant's `fields`
optional), every permission is a GRANT-1 permission or `'*'`, a named resource's scope is `bucket` or
`collection` and its id is not empty, a field name or a role name in a list is not empty, no role
name or subject is `__proto__`, `constructor` or `prototype`, and every user key has the form
`<provider>:<subject>` with non-empty `<provider>` (not `agent`, containing no `:`) and non-empty
`<subject>`. An invalid payload yields no roles and no accounts at all, never the valid part of
them. The email is display data only (U-3).

- Test: `packages/core/src/lib/script/authorization/principals.test.ts`, `packages/core/src/lib/script/authorization/signedManifests.test.ts`
- Level: unit

#### ACCESS.MANIFEST-2 · An absent manifest is created signed

When a manifest read fails with `ObjectNotFoundError` (`contracts/storage.md` CONTRACT.STORAGE-16), an empty one
(`{ "roles": {} }`, `{ "users": {} }`) is written signed, by a write that succeeds only if the
object is still absent. A failed precondition is another writer having created it first, and is not
a failure. Any other failure reading the manifest is an outage, not absence: nothing is created and
the failure propagates. No reader ever acts on a manifest without a signature.

- Test: `packages/core/src/lib/script/authorization/signedManifests.test.ts`, `packages/core/src/lib/script/agents/manifest.test.ts`
- Level: unit (wanted integration: no live storage integration suite for authorization manifests yet)

#### ACCESS.MANIFEST-3 · A rejected manifest is quarantined and replaced

When resolution (RESOLUTION-1) reads a manifest that is not JSON, is not a signed envelope, names a signing
key the key registry does not list or has revoked, fails its signature or its document type, or has
an invalid payload (MANIFEST-1):

1. its text is copied unchanged to `.genoacms/security/rejected/<name>-<milliseconds since the
   epoch>.json`, `<name>` being `roles` or `users`;
2. it is replaced with an empty signed manifest, by a write conditional on the version that was
   read, so that two instances replace it once;
3. an alert naming the manifest, the reason and the quarantined copy is logged (RESOLUTION-2).

A storage, secret-store or key-registry outage is not a verdict: nothing is quarantined or replaced,
and `resolvePrincipal` falls back to Tier-1 declarations alone (DECLARATION-3), while bootstrap (MANIFEST-4) and
administration (CHANGE-1) receive the error directly.

- Test: `packages/core/src/lib/script/authorization/signedManifests.test.ts`
- Level: unit (wanted integration: no live storage integration suite for authorization manifests yet)

#### ACCESS.MANIFEST-4 · The manifests exist before the instance serves

Once per process, before it serves a request and not while the application is being built, the
instance ensures, in order, the key registry with its root key, the security policy document, and
the two manifests (MANIFEST-2). A failure is logged with the prefix `[genoacms:bootstrap]`, and the
instance serves anyway.

- Test: unverified (no test carries the ID yet)
- Level: integration

### Declarations

#### ACCESS.DECLARATION-1 · Declared roles and assignments

`genoa.config` MAY declare, in its `authorization` stanza, `roles`, an object from role name to a
list of grants, and `assignments`, an object from principal key (`agent:<name>` or
`<provider>:<subject>` with non-empty `<provider>` not equal to `agent` and containing no `:`, and
non-empty `<subject>`) to a list of role names. Every role name in `assignments` MUST be declared in
`authorization.roles`, and at config-load time every human `<provider>` MUST be a key of
`authentication.providers` (which itself forbids `'agent'` and `':'`). It also forbids
`'passkey'`, which `<provider>` may be when the config has `authentication.passkeys`. They are validated by the
rules of MANIFEST-1. When they are not valid, every resolution and every administration read fails with
an error whose message starts with `security/invalid-declarations:`, and nothing is resolved from
them in part.

- Test: `packages/config/src/load/loader.test.ts`, `packages/core/src/lib/script/authorization/declared.test.ts`
- Level: unit

#### ACCESS.DECLARATION-2 · Declarations are merged when authorization is read

Every time the authorization data is read, the declared roles and assignments are added to the
stored ones, and a stored role or account of a declared name or subject is ignored. Declarations are
never written to storage, so a declaration removed from `genoa.config` grants nothing from the next
read on.

- Test: unverified (no test carries the ID yet)
- Level: unit

#### ACCESS.DECLARATION-3 · Declarations alone when the stored data is rejected or unreachable

When `roles.json` or `users.json` is rejected (MANIFEST-3), or when `resolvePrincipal` encounters a
storage, secret-store or key-registry outage reading them (MANIFEST-2), resolution uses the declarations
alone: no stored role, account or agent is known. It logs `stored-authorization-unavailable: <reason>.
Only Tier-1 declarations are in effect.` `users.json` is not read when `roles.json` was rejected or
unreachable. An outage resolution sets `outage: true` and is not cached by RESOLUTION-4. During a
policy-damage or secret-store outage reading the security policy, `accessPolicy()` falls back to the
strictest access settings (SIGNING.POLICY-3) so declared principals can still sign in and hold sessions; during
a default-bucket storage outage where sign-in counters or session storage cannot be reached, new
sign-ins fail closed with `sign-in-unavailable` (`contracts/authentication.md` CONTRACT.SIGNIN-8) while
existing valid sessions continue on Tier-1 declarations.

- Test: `packages/core/src/lib/script/authorization/signedManifests.test.ts`, `packages/core/src/lib/script/authorization/grantCache.test.ts`, `packages/core/src/lib/script/auth/signIn.server.test.ts`
- Level: unit (wanted integration: no live storage integration suite for authorization manifests yet)

#### ACCESS.DECLARATION-4 · The lock

When `authorization.lockRoles` is `true`, every operation that changes roles, accounts or agents
(CHECK-3, `agent-access.md` AGENT.ACCOUNT-3) refuses with `administration/locked-by-configuration` after its
first permission check and changes nothing, and the IAM listing marks every role, account and agent
not editable. It also refuses making a setup link for another person, and does not stop
managing one's own passkeys (`passkeys.md` PASSKEYS.KEY-10, PASSKEYS.KEY-12).

- Test: `packages/core/src/lib/script/agents/administration.server.test.ts`, `packages/core/src/lib/script/configuration/accounts.server.test.ts`, `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts`
- Level: unit

### Resolution

#### ACCESS.RESOLUTION-1 · Resolving a subject

A principal key (`<provider>:<subject>` for a person, `agent:<name>` for an agent) is known exactly
when the merged authorization data (DECLARATION-2, DECLARATION-3) has an account, a declared assignment or a stored
agent (`agent-access.md` AGENT.ACCOUNT-2) for it. Two authentication providers issuing the same bare `subject`
produce distinct principal keys and never share roles. `users.json` validation already rejects `agent:`
keys at manifest parse time (MANIFEST-1), and in-memory resolution still ignores any account record whose
key starts with `agent:` as defense-in-depth (`agent-access.md` AGENT.ACCOUNT-4). A known principal holds the
grants of the roles its record names (GRANT-7); a name that is no role contributes nothing, and the
others still apply. An unknown principal holds nothing. An agent whose roles exceed the ceiling
holds nothing (`agent-access.md` AGENT.ACCOUNT-5). Only the principal key is looked up; no email takes part.

Sign-in admits only a known principal (`contracts/authentication.md` CONTRACT.SIGNIN-5).

- Test: `packages/core/src/lib/script/authorization/principals.test.ts`, `packages/core/src/lib/script/authorization/resolution.test.ts`, `packages/core/src/lib/script/configuration/accounts.server.test.ts`
- Level: unit

#### ACCESS.RESOLUTION-2 · Resolution reports what it worked around

Each resolution logs, with the prefix `[genoacms:authorization]`, every role name that resolved to
nothing (`unknown-role: '<name>' referenced by subject '<subject>'`), a rejected manifest (MANIFEST-3),
declarations used alone (DECLARATION-3), an agent refused for its ceiling, and a stored account left out by
RESOLUTION-1 (`account-agent-subject: '<subject>' in users.json is ignored; agents are stored in
agents.json.`).

- Test: `packages/core/src/lib/script/configuration/accounts.server.test.ts`
- Level: unit

#### ACCESS.RESOLUTION-3 · Every request is resolved

An access token carries `provider` alongside `sub`. A request outside `/mcp` whose token lacks a
non-empty string `provider` fails verification so session renewal re-mints one from the session
family's recorded provider (`contracts/authentication.md` CONTRACT.SIGNIN-6, CONTRACT.SIGNIN-7). A request carrying a
valid access token is given the grants its principal `<provider>:<sub>` holds now (RESOLUTION-1, RESOLUTION-4),
not grants recorded in the token. A request whose principal is not known is given no grants (CHECK-2).

- Test: `packages/core/src/lib/script/auth/auth.server.test.ts`
- Level: unit (wanted integration, e2e: live end-to-end provider-scoped renewal suite not run in CI)

#### ACCESS.RESOLUTION-4 · Resolutions are cached per subject

A principal's resolution is reused for the current `grantCacheSeconds` of the cached security policy
(re-read at least every 60,000 ms and immediately invalidated when this process writes the policy,
falling back to `0` while damaged or unreachable), and resolved again once that window has elapsed.
Concurrent resolutions of one principal run once. A resolution that throws, or an outage fallback
(`outage: true`, DECLARATION-3), is not reused. Administering a role clears every cached resolution on this
instance; administering an account or an agent drops that principal's resolution at once on the
instance that administered it. A permission removed from a role is therefore honored for at most the
window, on every instance.

- Test: `packages/core/src/lib/script/authorization/grantCache.test.ts`, `packages/core/src/lib/script/configuration/accounts.server.test.ts`
- Level: unit

### Administration

#### ACCESS.CHANGE-1 · Administration reads strictly and writes conditionally

Administration reads both manifests and refuses, without quarantining or replacing anything, when
one cannot be read (`manifest/unreadable: <path>`), is not JSON (`manifest/not-json: <path>`), does
not verify (`manifest/unverified: <path>: <reason>`) or is invalid (`manifest/invalid: <path>:
<reason>`). It writes a changed manifest signed, conditional on the version it read; a write that
loses that condition changes nothing and returns `manifest/conflict`.

Each of the four refusals of a read is logged with its reason, the unreadable one with its cause too. The stored agents
(`agent-access.md` AGENT.ACCOUNT-2) are read for a change with the same refusals, for their own path.
`/configuration/iam` never shows these reasons. It says the text below as the answer to a form, and in place of the page,
which answers 503. When only the stored agents cannot be read, the page is a fault instead (`shell.md` SHELL.PAGE-2):

| Reason | It says |
| :-- | :-- |
| `manifest/unreadable` | `The stored roles and accounts cannot be read right now. Try again in a moment.` |
| `manifest/not-json`, `manifest/unverified`, `manifest/invalid` | `The stored roles and accounts are damaged, and nothing was changed. An operator finds the reason in the log.` |

- Test: `packages/core/src/lib/script/authorization/administration.test.ts`, `packages/core/src/lib/script/authorization/signedManifests.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/refusalMessage.test.ts`, `packages/core/src/lib/script/agents/manifest.test.ts`
- Level: unit (wanted integration: no live storage integration suite for authorization administration yet)

#### ACCESS.CHANGE-2 · Changing roles

Each change is checked against the stored roles, the stored accounts, the stored agents and the
declarations, and is refused, changing nothing, with the first reason that applies:

| Change | Refused with |
| :-- | :-- |
| creating a role | `role/name-empty`; `role/declared-in-configuration` for a declared name; `role/already-exists` |
| replacing a role's grants | `role/declared-in-configuration`; `role/not-found`; the ceiling refusal (`agent-access.md` AGENT.ACCOUNT-5) when a stored agent holds it |
| deleting a role | `role/declared-in-configuration`; `role/not-found`; `role/in-use: held by <subjects>` while any stored account or stored agent names it |

- Test: `packages/core/src/lib/script/authorization/administration.test.ts`
- Level: unit

#### ACCESS.CHANGE-3 · Changing accounts

| Change | Refused with |
| :-- | :-- |
| creating or replacing an account, with its email and roles | `user/subject-empty`; `user/agent-subject` for a key starting with `agent:`; `user/invalid-principal-key` for a key not of the form `<provider>:<subject>`; `user/declared-in-configuration` for a declared principal key; `user/duplicate-roles`; `user/unknown-roles: <names>` |
| changing an account's roles | `user/agent-subject`; `user/invalid-principal-key`; `user/declared-in-configuration`; `user/not-found`; `user/duplicate-roles`; `user/unknown-roles: <names>` |
| removing an account | `user/declared-in-configuration`; `user/not-found` |

Nothing refuses removing the last account that can administer, nor removing a stored account with an
`agent:` subject. Creating or replacing an account of the provider `passkey` is refused with
`user/subject-not-accepted` when the request brings its subject, which core makes (`passkeys.md` PASSKEYS.KEY-10). This
is decided after `user/invalid-principal-key` and before `user/declared-in-configuration`.

- Test: `packages/core/src/lib/script/authorization/administration.test.ts`, `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/passkeyAccounts.server.test.ts`
- Level: unit

### Enforcement

#### ACCESS.CHECK-1 · Every operation is checked first

Every operation a user reaches, in the admin interface or through `/mcp`, demands its permissions
(STORAGE.BUCKET-2, COLLECTIONS.DOCUMENT-1, COMPONENTS.CATALOG-11, COMPONENTS.COMPOSITION-10, SIGNING.SCREEN-1 to SIGNING.SCREEN-4, CHECK-3, AGENT.TOOL-17, AGENT.TOOL-29) before it changes anything,
at the point its domain's statement names. A principal holding no grant is refused every one of
them before anything is read.

- Test: unverified (no test carries the ID yet)
- Level: unit

#### ACCESS.CHECK-2 · No principal, no operation

Outside `/mcp`, a gated operation reached by a request that has no session, or whose subject is not
known (RESOLUTION-1), is answered 401 with the message `unauthenticated` and runs nothing. While only the
declarations are in effect (DECLARATION-3), nobody can tell whether a principal that is not declared is known. Every
page of the admin area and every gated operation is then answered 503 for it, with the message
`Your permissions cannot be read right now. Try again in a moment.`, and runs nothing. A page of the
admin area requested without a session redirects before that (`contracts/authentication.md`
CONTRACT.SIGNIN-12).

- Test: `packages/core/src/lib/script/authorization/request.server.test.ts`, `packages/core/src/lib/script/authorization/grants.server.test.ts`, `packages/core/src/hooks.server.test.ts`, `packages/core/src/routes/(admin)/layout.server.test.ts`, `packages/core/src/lib/script/activity/denials.server.test.ts`, `packages/core/src/lib/script/shownMessage.test.ts`, `packages/core/src/routes/(admin)/configuration/passkeys/page.server.test.ts`
- Level: unit (wanted integration: no test runs a gated operation through SvelteKit without a principal yet)

#### ACCESS.CHECK-3 · Configuration permissions

| Operation | Permission |
| :-- | :-- |
| listing roles and accounts on `/configuration/iam` | `config:roles:manage` or `config:users:manage` |
| listing the buckets, collections and fields a grant can name | `config:roles:manage` |
| creating, replacing or deleting a role | `config:roles:manage` |
| creating an account with no roles, replacing one with the same roles, or removing one | `config:users:manage` |
| creating an account with roles, replacing one with different roles, or changing roles | `config:users:manage` and `config:roles:manage` |
| making a setup link for another person | `config:users:manage` and `config:roles:manage`, PASSKEYS.KEY-10 |
| managing one's own passkeys | none, PASSKEYS.KEY-12 |
| reading or changing the security policy | `config:security:manage` |
| reading or changing webhook delivery settings: WEBHOOKS.SETTINGS-4 (the screen), WEBHOOKS.SETTINGS-5 (saving the settings) | `config:webhooks:manage` |
| listing, resending, or deleting failed deliveries: WEBHOOKS.SETTINGS-6 (failed deliveries), WEBHOOKS.DELIVERY-3 (resending), WEBHOOKS.DELIVERY-4 (deleting) | `config:webhooks:manage` |

Whether creating or replacing an account changes its roles is decided against the stored account replaced, or none for a new account. Roles are compared as sets, so order does not count. A subject starting with `agent:` is never an account, CHANGE-3 (changing accounts).

Creating, replacing, and assigning run these checks in order, and a denial writes nothing:

1. Require `config:users:manage`.
2. Check the lock, DECLARATION-4 (the lock).
3. Require `config:roles:manage` when roles change for creating or replacing, and always for assigning.
4. Apply the refusals of CHANGE-3 (changing accounts).

A write whose decision no longer matches when it lands fails with `manifest/conflict`, CHANGE-1 (conditional administration writes). Agents follow the same permission and lock rules, AGENT.ACCOUNT-3 (administering agents).

The catalog of grantable resources gives names only. It lists every configured bucket and every collection with its field names, or none for a collection whose definition cannot be read.

- Test: `packages/core/evidence/permissionMatrix.test.ts`, `packages/core/src/lib/script/authorization/administration.test.ts`, `packages/core/src/lib/script/configuration/accounts.server.test.ts`, `packages/core/src/lib/script/configuration/user.server.test.ts`, `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/routes/(admin)/configuration/iam/page.server.test.ts`, `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts`
- Level: unit

#### ACCESS.CHECK-4 · Interface gates

A control or entry of the interface is shown when the principal holds what its gate demands: one
permission; a list, meaning every permission in it; or `{ anyOf: [...] }`, meaning at least one, and
nothing when the list is empty. A gate on a resource-scoped permission names the resource the
service would check. A gate that cannot be decided (GRANT-4) hides its element. A hidden element is a
courtesy only: the service behind it refuses on its own (CHECK-1).

- Test: `packages/core/src/routes/(admin)/pages.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | A grant row holds one permission over a set of resources | SCREEN-2, SCREEN-3 | [why](authorization.background.md#d-1) |
| D-2 | A fresh row grants nothing until something is chosen | SCREEN-3 | [why](authorization.background.md#d-2) |
| D-3 | A dialog's contents are mounted only while it is open | SCREEN-5 | [why](authorization.background.md#d-3) |
| D-4 | Two wildcards, and a named resource carries its kind | GRANT-2, GRANT-3 | [why](authorization.background.md#d-4) |
| D-5 | A permission's scope is fixed by the permission | GRANT-1, GRANT-4 | [why](authorization.background.md#d-5) |
| D-6 | No field list means every field | GRANT-6 | [why](authorization.background.md#d-6) |
| D-7 | A manifest is never unsigned | MANIFEST-2, MANIFEST-4 | [why](authorization.background.md#d-7) |
| D-8 | A bad manifest is quarantined and replaced; an outage is not a verdict | MANIFEST-3 | [why](authorization.background.md#d-8) |
| D-9 | Initialization never prevents startup | MANIFEST-4 | [why](authorization.background.md#d-9) |
| D-10 | Administration refuses an unverifiable manifest and writes conditionally | CHANGE-1 | [why](authorization.background.md#d-10) |
| D-11 | A denial is not a fault | GRANT-5 | [why](authorization.background.md#d-11) |
| D-12 | In an interface gate a list means all; `anyOf` is for an index | CHECK-4 | [why](authorization.background.md#d-12) |
| D-13 | A dangling role reference resolves to the rest | RESOLUTION-1 | [why](authorization.background.md#d-13) |
| D-14 | Resolution reads `users.json` and `agents.json` together once `roles.json` is accepted, and administration reads all three together | DECLARATION-3, CHANGE-1, RESOLUTION-4 | [why](authorization.background.md#d-14) |
| D-15 | Outage is distinct from absence, `accessPolicy` fails closed during outages, and denials answer 403 | MANIFEST-2, MANIFEST-3, DECLARATION-3, GRANT-5, MANIFEST-4, ACTIVITY.RECORD-4 | [why](authorization.background.md#d-15) |
| D-16 | Human principals are `<provider>:<subject>`, keeping `genoacms.users.v1` | MANIFEST-1, DECLARATION-1, RESOLUTION-1, CHANGE-3, CONTRACT.SIGNIN-6, MANIFEST-3, CHANGE-1 | [why](authorization.background.md#d-16) |
| D-17 | Tier-1 assignments reference only declared roles | DECLARATION-1, CHANGE-2 | [why](authorization.background.md#d-17) |

## Scenarios

### ACCESS.J-1a · An administrator creates a role with its grants

SCREEN-1 to SCREEN-5.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Storage
  A->>C: GET /configuration/iam
  C-->>A: the roles, accounts and agents (SCREEN-1)
  A->>C: New role, a name
  loop each grant row
    A->>C: a permission by category and value, then its resources switched on (SCREEN-2)
    opt Add grant or Remove grant
      A->>C: a row more, or one less with its grants (SCREEN-4)
    end
  end
  C->>C: the rows become the grants of the field grants (SCREEN-3)
  A->>C: Create (?/createRole)
  C->>S: write roles.json, signed (CHECK-3)
  C-->>A: the role listed, and reopening it shows its grants without a reload (SCREEN-5)
```

### ACCESS.J-1b · An administrator edits a role

SCREEN-5. Saving again replaces its grants, and reopening it
shows the grants of the last save.

### ACCESS.J-1c · An administrator deletes a role

SCREEN-5. `Delete` asks, and `Yes` removes it.

### ACCESS.J-1d · An administrator closes New role without creating it

SCREEN-5. Nothing is written, and
New role opens again with one empty row.

### ACCESS.J-1e · A principal without the permission sees no card

SCREEN-1. The configuration index shows no
`Roles and access` card.

### ACCESS.J-2a · A role changed by an administrator applies to the user's next request

RESOLUTION-3.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant S as Storage
  U->>C: a request with an access token
  C->>S: resolve the subject's grants now, not those of the token (RESOLUTION-3)
  C-->>U: answered with those grants
```
