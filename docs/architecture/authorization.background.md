---
type: background
---

# Authorization in core: background

Why [`authorization.md`](authorization.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**A grant row holds one permission over a set of resources (SCREEN-2, SCREEN-3).** A stored grant
carries one permission over one resource. The editor shows a row per permission, with a switch per
resource, and writes one grant per resource switched on.
*Why:* "this role may read these three buckets" is one decision. Three rows would repeat the
permission and have to be kept in step by hand.
*Cost:* a role opened for editing is regrouped into rows by permission and scope, so the order of
its stored grants is not kept.

### D-2

**A fresh row grants nothing until something is chosen (SCREEN-3).** It starts with no
permission, on named resources, with none switched on, and a collection switched on starts with no
fields.
*Why:* the wildcard and "every field" are the widest grants the editor can express. Defaulting to
them would make the widest grant the one reached by leaving a control alone.
*Cost:* an incomplete row is dropped silently from what is submitted.

### D-3

**A dialog's contents are mounted only while it is open (SCREEN-5).** The editor seeds its rows
from the role's stored grants each time its dialog opens.
*Why:* seeding once, at mount, kept showing the grants the editor was built with after a save had
reloaded the page data, so reopening looked unchanged until a refresh.
*Cost:* edits in a dialog closed without saving are lost.

### D-4

**Two wildcards, and a named resource carries its kind (GRANT-2, GRANT-3).** The permission and the
resource of a grant are each a wildcard independently, and a named resource is a scope and an id.
*Why:* one wildcard could express neither "read every bucket" nor "everything on the collection
`products`". The kind keeps a grant over the collection `products` away from a bucket of that name,
since a wildcard permission says nothing about the kind.
*Cost:* the widest grant is easy to write in a declaration; the editor only keeps it from being the
default (SCREEN-3).

### D-5

**A permission's scope is fixed by the permission (GRANT-1, GRANT-4).** Storage permissions are per
bucket, database permissions per collection, the rest per instance.
*Why:* a scope chosen per grant could contradict the permission; scoping by domain makes every check
of a permission name the same kind of resource.
*Cost:* no grant over a single composition, component or file can be expressed.

### D-6

**No field list means every field (GRANT-6).** A list names exactly its fields, and stays that
narrow when the collection gains fields.
*Why:* grants written before field lists existed must keep their meaning, and a restriction an
operator wrote must not widen by itself.
*Cost:* an unrestricted grant also covers fields added later, which may hold data nobody meant to
expose.

### D-7

**A manifest is never unsigned (MANIFEST-2, MANIFEST-4).** Absent manifests are created empty and signed
before the instance serves, and no setting accepts an unsigned one.
*Why:* a setting that tolerates unverified authorization data gets left on (`manifestTrust:
'accept-unsigned'` existed and was removed); creating them on first request would wait for a login
that the missing manifest makes fail.
*Cost:* an instance whose bootstrap failed has no manifests until a later start or request creates
them.

### D-8

**A bad manifest is quarantined and replaced; an outage is not a verdict (MANIFEST-3).**
*Why:* an empty manifest grants nothing, so replacing it opens nothing that deleting it would not,
and declared principals can rebuild from the screen; the copy keeps the evidence. Replacing on an
unreachable store would destroy data merely because it could not be read.
*Cost:* every stored role and account is lost from service until rebuilt or restored by hand from
the quarantined copy.

### D-9

**Initialization never prevents startup (MANIFEST-4).** *Why:* a declared administrator must be able
to sign in and repair a misconfigured store. *Cost:* an instance can serve while its keys or
manifests are missing; only the log says so.

### D-10

**Administration refuses an unverifiable manifest and writes conditionally (CHANGE-1).** *Why:*
editing over a manifest that failed verification would overwrite evidence, and quarantining from
the administration path would discard every role; two administrators editing at once would lose an
update. *Cost:* while a manifest is unverifiable, the roles screen cannot load until a request
replaces it (MANIFEST-3).

### D-11

**A denial is not a fault (GRANT-5).** A check throws an error of its own and returns nothing;
`hasPermission` answers a boolean for the interface only.
*Why:* a check whose result can be ignored will be; a denial reported as a server fault, or a fault
as a denial, misleads both the user and the operator.
*Cost:* every caller that turns errors into responses has to recognize the denial.

### D-12

**In an interface gate a list means all; `anyOf` is for an index (CHECK-4).** *Why:* every
service demand is a conjunction, so a gate offering a control on the weaker of two would show a
button certain to be refused. An entry leading to independently gated destinations is worth showing
when any is. *Cost:* two forms of demand to read.

### D-13

**A dangling role reference resolves to the rest (RESOLUTION-1).** *Why:* denying the account outright
would turn deleting a role into an outage for everyone who held it. *Cost:* the account holds less
than its record suggests, and only a warning says so.

### D-14

**Resolution reads `users.json` and `agents.json` together once `roles.json` is accepted, and administration reads all three together (DECLARATION-3, CHANGE-1, RESOLUTION-4).** *Why:* a resolution not served from the grant cache, and every roles screen, otherwise waits for three manifests one after another. *Cost:* `agents.json` is read, and created when absent, even when `users.json` is then rejected, though nothing from it takes effect (DECLARATION-3).

### D-15

**Outage is distinct from absence, `accessPolicy` fails closed during outages, and denials answer 403 (MANIFEST-2, MANIFEST-3, DECLARATION-3, GRANT-5).** Manifest loading creates an empty signed manifest only on `isNotFound(error)`; any other storage, secret-store or registry failure during `resolvePrincipal` falls back to Tier-1 declarations alone without quarantining or caching the fallback (while `loadAuthorizationSource` itself still throws so bootstrap logs `MANIFEST-4` and administration does not act on partial roles). `accessPolicy()` similarly falls back to `STRICTEST_ACCESS` on an outage so declared administrators can sign in and hold sessions during storage outages. Uncaught `PermissionDeniedError` maps to status `403` / `Forbidden` at `handleError` (for loads and remote functions, keeping the status override synchronous) and via route action helpers (for non-enhanced form actions), after recording `ACTIVITY.RECORD-4` once and without logging it as a server fault.
*Why:* F-3, F-4, F-6. Treating every error as absence turned transient outages into silent sign-outs; leaving `accessPolicy()` throwing still broke declared-admin sign-in during outages; SvelteKit 3.1's `handleError` covers loads and remote functions, while non-enhanced form actions take their status from SvelteKit's `error(403)`/`fail(403)`.
*Cost:* a genuine outage during sign-in admits declared principals only (on 1-minute access tokens and 0 s grant cache) and turns stored accounts away as `sign-in-unavailable` until the store recovers (`contracts/authentication.md` CONTRACT.SIGNIN-5); form actions outside `/storage` wrap denials through a shared helper.

### D-16

**Human principals are `<provider>:<subject>`, keeping `genoacms.users.v1` (MANIFEST-1, DECLARATION-1, RESOLUTION-1, CHANGE-3).** A person's principal key combines the configured authentication provider key (`contracts/authentication.md` CONTRACT.SIGNIN-6) with `Identity.subject`, matching `agent:<name>`. Provider keys may not be `agent` or contain `:`, and `@genoacms/config` validates provider existence and declared roles at load time. Access tokens carry `provider` alongside `sub`, and `refreshSession` returns `provider` so tokens lacking `provider` fail verification and renew silently from the session family. Because GenoaCMS is pre-1.0 with announced breaking changes, `users.json` stays on `genoacms.users.v1` rather than bumping the document type on every schema change: a pre-change `users.json` with bare `<subject>` keys fails `MANIFEST-1` payload validation (`users-manifest-invalid-principal-key`), so resolution quarantines and replaces it (`MANIFEST-3`, falling back to Tier-1 declarations) and administration refuses it as `manifest/invalid` (`CHANGE-1`); operators delete or migrate `users.json` and strip any legacy `config:adapters:manage` grant from `roles.json` before deploying (`signing.md` SIGNING.D-10).
*Why:* F-14. Subjects are unique only within a provider (`identities.md` IDENTITY.D-4); reading both v1 and v2 would keep an unscoped path alive (`signing.md` SIGNING.D-7, SIGNING.D-10).
*Cost:* existing `users.json` manifests and `authorization.assignments` entries must be updated to `<provider>:<subject>` before deploying; `ActivityEntry.actor.subject` for human principals becomes `<provider>:<subject>` (`activity.md` ACTIVITY.RECORD-6).

### D-17

**Tier-1 assignments reference only declared roles (DECLARATION-1, CHANGE-2).** `parseDeclarations` rejects any assignment naming a role not present in `authorization.roles`.
*Why:* F-7. Letting a Tier-1 assignment reference a Tier-2 stored role allowed runtime administrators to edit or delete a declared principal's authority, violating U-6.
*Cost:* operators cannot mix declared assignments with runtime-defined roles; every role assigned in `genoa.config` must be declared beside it.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-11-01: this document starts with the roles screen only, so that the browser tests that check it carry statement IDs (RFC-0045). The rest of authorization is specified later, in its own RFCs. | SCREEN-1 to SCREEN-5 |
| U-2 | 2026-08 (thesis, proposal §4.2.1a): authorization is a core module, not a service. The `authorization` service, its adapters and `@genoacms/authorization-adapter-array` were removed without deprecation. Cloud IAM cannot name collections or fields, would need a cloud identity per editor, and cannot evaluate a permission whose meaning only GenoaCMS defines. | this document |
| U-3 | 2026-08 (§4.2.1b): the subject is the only value an authorization decision reads. An email is display data: an address reassigned to another person must not inherit authority. | MANIFEST-1, RESOLUTION-1, DECLARATION-1 |
| U-4 | 2026-08 (§4.2.1b): the access token carries identity only; grants are resolved on the server for each request and cached per subject. | RESOLUTION-3, RESOLUTION-4 |
| U-5 | 2026-08-18 (change A): there is no seed administrator and no role is provisioned. The first administrator is a Tier-1 assignment of a declared role. A fresh instance grants nobody anything unless its configuration says so. | DECLARATION-1 to DECLARATION-3 |
| U-6 | 2026-08-18 (change A): Tier-1 declarations are authority, not seeds. They are merged whenever authorization is read, never written to storage, refused when an administrator tries to change them, and revoked by deleting them from `genoa.config`. `authorization.lockRoles` refuses all runtime administration. | DECLARATION-1, DECLARATION-2, DECLARATION-4, CHANGE-2, CHANGE-3 |
| U-7 | 2026-08 (§4.2.2.4): `config:roles:manage` is full authority by another route, and no barrier is attempted: a holder can create a wildcard role and take it. | CHECK-3 |
| U-8 | 2026-08-19 (change C): `config:roles:manage` governs the catalog of buckets, collections and fields a grant can name, unfiltered, since U-7 already lets its holder read them. | CHECK-3 |
| U-9 | 2026-08 (step 14): administration never leaves an account naming a role that does not exist; it refuses rather than cascades. There is no last-administrator rule, since declared principals do not depend on the manifests. | CHANGE-2, CHANGE-3 |
| U-10 | 2026-08 (step 14): changing an account's roles needs both `config:users:manage` and `config:roles:manage`, so that managing accounts does not amount to granting any role. | CHECK-3 |
| U-11 | 2026-08-19 (changes C and D): `db:collection:schema` and `storage:bucket:list` are not permissions; a field list on `read` and `write` grants replaces the first, the filtered catalog the second. Declarations live in the `authorization` stanza, policy seeds in `security`. | GRANT-1, DECLARATION-1 |
| U-12 | 2026-08-25: one set of four component permissions, `components:read`, `register`, `modify` and `code`, for prebuilt and dynamic components alike, replacing `components:prebuilt:*` and `components:dynamic:*`. | GRANT-1, COMPONENTS.CATALOG-11 |
| U-13 | 2026-11-20, RFC-0047. Setting the roles of an account or an agent needs both `config:users:manage` and `config:roles:manage` on every path. Creating or replacing an account, and creating or changing an agent, are no exception when the roles change, and neither is issuing a new token to an agent holding roles: account management alone covers the account, never the authority it holds (F-5). | CHECK-3, CHANGE-3, `agent-access.md` AGENT.ACCOUNT-3 |
| U-14 | 2026-11-21, RFC-0047. A subject starting with `agent:` is never an account. Account administration refuses it with `user/agent-subject`, and resolution ignores a stored account with such a subject and reports it, so a stored agent's roles live in `agents.json` alone (F-15). | CHANGE-3, RESOLUTION-1, RESOLUTION-2, `agent-access.md` AGENT.ACCOUNT-4 |
| U-15 | 2026-11-21, RFC-0047. Assigning an account's roles checks in the order creating and replacing do: `config:users:manage`, then the lock, then `config:roles:manage` (F-17). | CHECK-3, DECLARATION-4 |
| U-16 | 2026-11-21, RFC-0047. Agents follow the permission rule of CHECK-3, not its lock; the lock leaving agents changeable stays open (F-16). | CHECK-3 |
| U-17 | 2026-12-11, RFC-0056. Only `ObjectNotFoundError` counts as an absent manifest (MANIFEST-2, F-4); a storage, secret-store or registry outage during resolution falls back to Tier-1 declarations alone and logs an alert (DECLARATION-3, F-3), while `accessPolicy()` falls back to `STRICTEST_ACCESS` so declared administrators can still sign in during an outage. Uncaught `PermissionDeniedError` answers with status 403 / `Forbidden` instead of 500 (GRANT-5, F-6). | D-15; MANIFEST-2, MANIFEST-3, DECLARATION-3, RESOLUTION-4, GRANT-5 |
| U-18 | 2026-12-11, RFC-0057. Human principals are keyed by `<provider>:<subject>` everywhere (`users.json` keeps document type `genoacms.users.v1` during pre-1.0 development, `authorization.assignments`, grant cache, and `AuthContext.subject`) with a hard break and no fallback to bare subjects (F-14). | D-16; MANIFEST-1, DECLARATION-1, RESOLUTION-1, RESOLUTION-3, CHANGE-3 |
| U-19 | 2026-12-11, RFC-0057. Declared assignments may name declared roles only, keeping Tier-1 authority immutable at runtime, and deleting a stored role checks both stored accounts and stored agents (F-7). `SuperAdmin` has no special immutability guard (F-8), `config:adapters:manage` is removed from the vocabulary (F-11), `config:users:manage` can view accounts without `config:roles:manage` (F-12), `authorization.lockRoles` locks agent administration too (F-16), the grant cache tracks the live policy window and invalidates on role/account writes (F-9, F-10), and obsolete seed-administrator comments and logs are removed (F-13). | D-17; GRANT-1, DECLARATION-1, DECLARATION-4, RESOLUTION-4, CHANGE-2, CHECK-3 |
| U-20 | 2026-12-13, RFC-0065. `config:webhooks:manage` is a permission of the configuration domain: it reads and changes the webhook delivery settings, lists the deliveries that failed, resends them and deletes them (`webhooks.md` WEBHOOKS.SETTINGS-4 to WEBHOOKS.SETTINGS-6, WEBHOOKS.DELIVERY-3, WEBHOOKS.DELIVERY-4). An agent cannot hold it (AGENT.ACCOUNT-5). Setting a page's webhook URLs is `pages:publish` (`components/` COMPONENTS.COMPOSITION-18). | GRANT-1, CHECK-3, `agent-access.md` AGENT.ACCOUNT-5 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* **Every switch of the grant editor was inert.** Skeleton's `Switch` renders its visible parts as decoration and a visually hidden input as the control; without `Switch.HiddenInput` the switch renders, type-checks and passes every unit test, and cannot be clicked. Found by the Playwright suite in 2026-08. | fixed |
| F-2 | *History.* **Reopening a role after a save showed the grants from before it (D-3).** Found by the Playwright suite in 2026-08. | fixed |
| F-3 | *History.* **Declared administrators cannot sign in during a storage outage, the case they exist for.** Breaks U-5 and D-9: the thesis (§4.2.4, §4.2.7.3) promises that a declared principal signs in while the manifests are unreadable. Cause: when the primary bucket, the secret store or the key registry cannot be reached, resolution throws instead of falling back to the declarations, so a sign-in with valid credentials, and every request carrying a session, is answered 500. Only a verdict (MANIFEST-3) leaves the declarations in effect (DECLARATION-3). Found 2026-11-20. DECLARATION-3, RESOLUTION-3. | fixed, RFC-0056 (`08a98222`) |
| F-4 | *History.* **A momentary read error signs every stored account out of its permissions, silently, for the whole cache window.** Breaks D-8 (an outage is not a verdict) and RESOLUTION-2 (degraded operation is reported). Cause: any failure to read `roles.json` or `users.json` is taken for absence. The create that follows requires absence, fails its precondition because the object exists, and that failure is taken as a lost race, so the manifest resolves as empty, with no alert, and the result is cached (RESOLUTION-4). Found 2026-11-20. MANIFEST-2, RESOLUTION-4. | fixed, RFC-0056 (`08a98222`) |
| F-5 | *History.* **An account manager can give anyone any role, a wildcard role and themselves included, so `config:users:manage` alone is full authority.** Breaks U-10, which requires both `config:users:manage` and `config:roles:manage` to change an account's roles. Cause: changing roles requires both, but creating or replacing an account also writes its roles, and requires only `config:users:manage` (CHECK-3, CHANGE-3). The double check guards one door and leaves the other open. Agents have the same gap: `config:users:manage` alone creates an agent with roles or changes its roles (`agent-access.md` AGENT.ACCOUNT-3), within the ceiling (AGENT.ACCOUNT-5), and receives a new agent's token. The permission matrix allows `AccountAdministrator` to call `upsertUserAccount` without checking the roles it writes. Decided by U-13. Found 2026-11-20. CHECK-3, CHANGE-3. | fixed, RFC-0047 (`095cc7e6`) |
| F-6 | *History.* **A user refused permission sees a server error, everywhere outside storage.** Breaks D-11 and the thesis (§4.2.6): a denial and a fault must be reported differently. Cause: only the storage routes turn `PermissionDeniedError` into 403; in collections, pages, components, configuration, keys and the security policy it propagates and SvelteKit answers 500. Found 2026-11-20. GRANT-5. | fixed, RFC-0056 (`08a98222`) |
| F-7 | *History.* **A role can be deleted while an agent or a declared assignment still holds it, and a declared principal's authority can be changed at runtime.** Breaks U-9 (no account names a missing role) and U-6 (declarations are immutable at runtime). Cause: deleting a role looks for holders among stored accounts only, not stored agents (AGENT.ACCOUNT-2) or declared assignments (DECLARATION-1); and a declared assignment may name a stored role, which administration can edit. Found 2026-11-20. CHANGE-2, DECLARATION-2. | fixed, RFC-0057 (`c2f814b3`) |
| F-8 | *History.* **A role named `SuperAdmin` can be created but never changed or deleted.** Breaks U-5: no role is special any more. Cause: update and delete refuse that name (`role/super-admin-immutable`), left from the provisioned role that change A removed, while create accepts it. Found 2026-11-20. CHANGE-2. | fixed, RFC-0057 (`c2f814b3`) |
| F-9 | *History.* **Shortening the cache window in the security policy changes nothing until the instance restarts.** Breaks the thesis's §4.2.1b, which makes the window a security parameter administered at runtime. Cause: the window is read from the policy once per process (RESOLUTION-4). Found 2026-11-20. RESOLUTION-4. | fixed, RFC-0057 (`c2f814b3`) |
| F-10 | *History.* **A role or account change waits out the cache window even on the instance that made it.** Contradicts the code's own documentation in `grants.server.ts`; the bound of RESOLUTION-4 still holds. Cause: only agent administration drops a subject from the cache. Found 2026-11-20. RESOLUTION-4. | fixed, RFC-0057 (`c2f814b3`) |
| F-11 | *History.* **`config:adapters:manage` can be granted but allows nothing.** Breaks the reasoning behind U-11: a permission that decides nothing is eventually granted as though it decided something. Cause: no operation demands it, since adapters are declared in Tier 1 only. Found 2026-11-20. GRANT-1. | fixed, RFC-0057 (`c2f814b3`) |
| F-12 | *History.* **An account manager can create and remove accounts but cannot see them.** Breaks no decision, but makes `config:users:manage` unusable on its own. Cause: listing accounts requires `config:roles:manage`, and the roles screen loads only for it. Found 2026-11-20. CHECK-3. | fixed, RFC-0057 (`c2f814b3`) |
| F-13 | *History.* **The code and its README describe a design that no longer exists, and an operator is told so in the log.** Breaks WORKFLOW §6.4 (the reason lives in the document, not in comments). Cause: comments in `roles.ts`, `context.ts`, `administration.ts`, `resolution.server.ts`, `bootstrap.server.ts`, `auth/auth.server.ts` and `configuration/user.server.ts` speak of a seed administrator, of `SuperAdmin` provisioned on first run, of grants carried in the token or resolved at login; the alert on a rejected manifest says permissions are "seed-administrator-only"; `authorization/README.md` says no request-time `AuthContext` exists and lists service-layer enforcement as not here yet. Found 2026-11-20. | fixed, RFC-0057 (`c2f814b3`) |
| F-14 | *History.* **Users of two authentication providers who share a subject share its roles.** Breaks the reasoning behind U-3: an identifier that another party can issue again carries authority it was not given. Cause: a subject is unique within its provider, not across providers (`identities.md` IDENTITY.D-4), and resolution looks up the subject alone (RESOLUTION-1), in stored accounts and declared assignments alike (DECLARATION-1); the provider recorded with a session (`contracts/authentication.md` CONTRACT.SIGNIN-6) takes no part. A user whose provider issues, or whose administrator chooses, the subject of an administrator of another provider of the same instance signs in with that administrator's roles. Agents are not affected: their subjects carry the reserved prefix `agent:` (`agent-access.md` AGENT.U-4). Found 2026-11-21. RESOLUTION-1, DECLARATION-1. | fixed, RFC-0057 (`c2f814b3`) |
| F-15 | *History.* **An account manager alone can strip a stored agent of its roles, and get a token for an agent that holds roles.** Breaks U-13 and `agent-access.md` AGENT.ACCOUNT-3: an agent's roles change, and a token is issued to an agent holding roles, only with both permissions. Cause: account administration accepts a subject starting with `agent:`. Resolution merges the accounts of `users.json` before the agents of `agents.json` and takes the first record of a subject, so such an account shadows the agent: an account `agent:writer` with no roles strips the stored agent's, and one with roles, written by a holder of both, gives `agent:writer` roles that `createAgent` and `reissueAgentToken` do not see, so an account manager alone creates it and reissues its token. `changesRoles` compares with `users.json` alone. Decided by U-14. Found 2026-11-21 by the falsification audit of RFC-0047 (S-1). CHANGE-3, RESOLUTION-1, CHECK-3. | fixed, RFC-0047 (`471437ff`) |
| F-16 | *History.* **On a locked instance, the roles of agents can still be changed.** Breaks the purpose of DECLARATION-4: `authorization.lockRoles` freezes roles and accounts, but a holder of both permissions still creates agents with roles and changes their roles. Cause: agent administration never consults the lock. A non-goal of RFC-0047 (U-16). Found 2026-11-21 by the falsification audit of RFC-0047 (S-1). DECLARATION-4, `agent-access.md` AGENT.ACCOUNT-3. | fixed, RFC-0057 (`c2f814b3`) |
| F-17 | *History.* **On a locked instance, an account manager assigning roles is told they lack a permission, not that the instance is locked; and no test would notice the other checks reordered.** Breaks CHECK-3: `config:users:manage` first, then the lock, then `config:roles:manage`. Cause: `assignUserAccountRoles` demands `config:roles:manage` before it consults the lock. No test runs the lock against a principal without `config:users:manage`, nor the role check against a refusal of CHANGE-3, so reversing either order in `upsertUserAccount` passes every test. Decided by U-15. Found 2026-11-21 by the falsification audit of RFC-0047 (S-1). CHECK-3, DECLARATION-4. | fixed, RFC-0047 (`471437ff`) |
| F-18 | **Resolution could apply stored roles when `users.json` is rejected, or throw when `agents.json` cannot be read after `users.json` was rejected, and no test would notice (DECLARATION-3).** Cause: `DECLARATION-3: declarations alone when users.json cannot be read` in `signedManifests.test.ts` inherited an invalid `roles.json` from `beforeEach` and never reached the `users.json` branch; no test stored a valid signed `roles.json` with a rejected `users.json`. Found 2026-12-10 by the falsification audit of RFC-0054 (`components/` COMPONENTS.S-1). | fixed, RFC-0054 (`e21aecff`) |
| F-21 | *History.* **While the stored roles or accounts cannot be read, `Roles and access` shows an internal reason**, such as `manifest/unreadable: .genoacms/security/roles.json`, and the cause is lost. `loadManifest` (`administration.server.ts`) dropped the error, and the page showed what CHANGE-1 returns. Found 2026-12-24 by reading. It was first recorded as an error page on every failed write. That was wrong: the forms for roles and accounts catch the error and say that nothing was saved. For agents see `agent-access.md` AGENT.F-13. | fixed, RFC-0090 (`f3570f10`) |
| F-20 | *History.* **While the stored accounts cannot be read, a signed-in user is told they are not signed in, and an agent is told it lacks permission.** `getAuthContext` answers nothing for a principal it does not know and drops that only the declarations are in effect (DECLARATION-3). A gated operation then answers 401 `unauthenticated` (CHECK-2), while `/login` sends the user back to `/dashboard`. On `/mcp` every tool call is denied, and the activity record gets a `permission.denied` for each. Nobody gains a permission. The same cause as CONTRACT.F-73 (`contracts/authentication.md`). Found 2026-12-23 by the check of RFC-0081. | fixed, RFC-0081 (`2f6b9b22`) |
| F-19 | **Stored agents could keep their roles when `users.json` is rejected, and no test would notice (DECLARATION-3).** Cause: neither F-18 test stored a signed `agents.json`, leaving the "no stored ... agent is known" half of DECLARATION-3 untested. Found 2026-12-10 by the falsification re-audit of RFC-0054 (`components/` COMPONENTS.S-2). | fixed, RFC-0054 (`e0258434`) |

## Verification

- **`unit`.** The conversion between rows and grants (SCREEN-3) in
  `packages/core/src/routes/(admin)/configuration/iam/grantRows.test.ts`, the categories (SCREEN-2) in
  `grantCategories.test.ts`.
- **`e2e`.** `packages/core/e2e/configuration.test.ts` serves core built with `genoa.config/e2e.ts` and
  drives the screen in Chromium as an administrator. Most tests read the hidden `grants` field and
  submit nothing. The ones that save create a role of their own, named with the run's suffix, in the
  run's instance, which the run removes. The e2e config declares one bucket, so the case of several
  named resources in one row is checked on collections.
- **Not yet carrying IDs.** Apart from RFC-0047's tests, which carry CHECK-3, CHANGE-3, RESOLUTION-1 and RESOLUTION-2, and DECLARATION-4 without
  verifying all of it, no test carries a GRANT, MANIFEST, DECLARATION, RESOLUTION, CHANGE or CHECK ID yet. The suites that
  check them today are, in `packages/core/src/lib/script/authorization/`: `permissions.test.ts`
  and `packages/internal/src/authorization/permissions.test.js` (GRANT-1), `enforce.test.ts` (GRANT-3
  to GRANT-5), `fields.test.ts` (GRANT-6), `manifests.test.ts` and `signedManifests.test.ts` (MANIFEST-1,
  MANIFEST-3), `declared.test.ts` (DECLARATION-1, DECLARATION-2), `resolution.test.ts` (RESOLUTION-1, DECLARATION-3),
  `grantCache.test.ts` (RESOLUTION-4), `administration.test.ts` (CHANGE-2, CHANGE-3) and `gate.test.ts` (CHECK-4);
  `packages/core/evidence/permissionMatrix.test.ts` checks CHECK-1 and CHECK-3 role by role.
  `bootstrap.server.ts` has no tests (MANIFEST-2, MANIFEST-4); `signedManifests.test.ts`,
  `administration.test.ts` and `routes/(admin)/configuration/iam/page.server.test.ts` now check
  DECLARATION-3 and CHANGE-1 through memory storage at `unit` level (RFC-0054).

**S-1.** 2026-11-21, falsification audit of CHECK-3 and `agent-access.md` AGENT.ACCOUNT-3 as RFC-0047 changed
them (`095cc7e6`), by an agent that wrote none of the code, with mutations of the code and probes
through the services and the IAM routes over the memory adapters. The comparison as sets, the
decision against the stored record, the demand when roles are removed, the reissue check, the
conditional write of the users manifest, and the routes held. Counterexamples: F-15 to F-17,
`agent-access.md` AGENT.F-5 and AGENT.F-6.

**S-2.** 2026-12-12, falsification audit of GRANT-1, GRANT-5, MANIFEST-1 to MANIFEST-3, DECLARATION-1, DECLARATION-3, DECLARATION-4,
RESOLUTION-1, RESOLUTION-3, RESOLUTION-4, CHANGE-2, CHANGE-3, CHECK-3, `agent-access.md` AGENT.ACCOUNT-3 and AGENT.ACCOUNT-5, `activity.md` ACTIVITY.RECORD-6,
and `contracts/authentication.md` CONTRACT.SIGNIN-5 and CONTRACT.SIGNIN-7 as RFC-0056 and RFC-0057 changed them
(`5aff13e1`), by an agent that wrote none of the code, with 97 mutations across both RFCs (74
killed, 4 equivalent, 19 gaps). Found one authorization UI defect: `AgentCard.svelte` gated stored
agent edit/reissue/revoke controls on `!agent.declared` instead of the Tier-1 lock (`DECLARATION-4`).
Fixed in `8f3747a9` by adding `AgentListing.editable` (`!declared && !isAdministrationLocked()`)
and closing the surviving test gaps (`hooks.server.test.ts`, `denials.server.test.ts`,
`auth.server.test.ts`, `accounts.server.test.ts`, `agents/administration.server.test.ts`,
`iam/page.server.test.ts`, `pages/actions.test.ts`).

## History

*History.* The roles screen and its grant editor date from 2026-08. Until 2026-11-01 only the code,
`authorization/README.md` and `packages/core/tests/grantEditor.spec.ts`, a Playwright suite that
ran nowhere (`build.md` BUILD.F-32), described them. RFC-0045 wrote SCREEN-1 to SCREEN-5 from the code and moved
that suite to `packages/core/e2e/`.

*History.* The rest of authorization was designed in the author's master's thesis (proposal §4.2,
2026-08) and built on the branches `feat/authorization-rework` and `feat/code-signing`, before the
project followed the Spec Workflow. The thesis's later changes A to E (2026-08-18 to 2026-08-20)
removed the seed administrator, added the role composer of `cli.md`, the resource picker and field
lists, the `authorization` stanza and the key registry screen. Its vocabulary differs from GRANT-1:
the proposal lists `components:prebuilt:read`, `register`, `modify` and `components:dynamic:manage`,
`view_code`, `edit`, `commit`, which U-12 replaced on 2026-08-25. GRANT, MANIFEST, DECLARATION, RESOLUTION, CHANGE and CHECK
were written from the code at `77afa578` on 2026-11-20, and checked against the thesis; F-3 to F-13
record where they disagree.
