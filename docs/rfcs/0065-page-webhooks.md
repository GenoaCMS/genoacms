---
type: rfc
number: 65
title: Page webhooks
status: auditing
commits: [c05e0eb4, 333a39b7, 954403df, 031388aa, 0bf6d1d4]
audit: []
depends: [64]
architecture: [architecture/webhooks.md, architecture/components.md, architecture/signing.md, architecture/authorization.md, architecture/agent-access.md, architecture/configuration.md, architecture/host.md, architecture/activity.md]
changes: [PGE-1 compatible, PGE-10 compatible, TOL-8 compatible, TOL-17 compatible, AGT-5 compatible, GRT-1 compatible, ENF-3 compatible, POL-1 compatible, CFG-3 compatible, HST-6 compatible, ACT-1 compatible]
commit-subject: "feat(core,config,internal,sdk): page webhooks: signed page events on build, delivery settings and resend (RFC-0065)"
---

# RFC-0065: Page webhooks

## Summary

Issue #31 adds signed `page.built` webhooks so a consuming site that renders ahead of time learns when a page is built without polling. A page deletion event is not part of this RFC.

The author settled the design on 2026-12-13 across these decisions:

| Document | Decisions |
| :-- | :-- |
| `webhooks.md` | WHU1 (page events only), WHU2 (`webhookOrigins` policy list), WHU3 (Tier-1/Tier-2 delivery settings), WHU4 (in-request bounded delivery), WHU5 (failed delivery records and screen) |
| `webhooks.md` | WHU6 (`genoacms.pageWebhook.v1` signed envelope), WHU7 (`page.built` only for now), WHU8 (bounds, 16-URL limit, `http:` allowed), WHU9 (delete failed delivery without resend) |
| Other docs | NU18 (page webhook URLs), YU7 (`webhookOrigins` in policy), ZU20 (`config:webhooks:manage`), TU19 (`set_webhook_urls` tool), KU14 (`webhooks` config stanza), AU18 (webhook activity actions) |

**1. A page lists webhook URLs.** Beside its preview URL, a page entry holds `webhookURLs`, at most 16 URLs, under PGE-18 (a page's webhook URLs) and PGE-1 (a page entry). The node editor's new `Webhooks` dialog saves them through `changeWebhookURLs`, conditional on `version` with no undo step, like `changePreviewURL`. Setting them requires `pages:read` and `pages:publish`, PGE-10 (page permissions), and only `pages:publish` holders see them, ND28 (publisher-only webhook URL visibility). Agents get `set_webhook_urls`, TOL-30 (the webhook URLs) and TOL-17 (tool permissions), and `get_page` shows URLs only to `pages:publish` holders, TOL-8 (reading pages).

**2. Allowed destinations live in the security policy.** Under POL-1 (the policy document), `webhookOrigins` is bounded like `fetchOrigins`, defaults to empty, is seeded by `security.webhookOrigins`, and is edited in its own list on `/configuration/security`. Any URL whose origin is not listed is refused when set and sent nothing on delivery, WHD3 (double-checked origin boundary).

**3. Building sends a signed event.** After writing the tree, a build signs one `genoacms.pageWebhook.v1` envelope (`event`, `deliveryId`, `page`, `treeDigest`, `sentAt`) with the current subordinate key. It POSTs to every URL concurrently inside the request with bounded retries within a total time. This follows TRE-6 (building tells the page's webhooks), EVT-1 (a page event), EVT-2 (the tree digest), EVT-3 (the request), DLV-1 (delivering an event), and DLV-2 (the delivery record). A webhook failure never fails the build: the build answers `{ webhooks: { delivered, failed } }`, and the editor warns with a link to `/configuration/webhooks`. A delivery record is written before the first request and deleted once every URL receives the event.

**4. Delivery settings.** `attempts`, `attemptTimeoutSeconds`, `backoffMilliseconds`, and `budgetSeconds` can be declared in a new `webhooks` stanza of `genoa.config`, which binds. Otherwise they are stored in `.genoacms/configuration/webhooks.json` as `genoacms.webhookSettings.v1` or fall back to defaults. This implements HKS-1 (the delivery settings), HKS-2 (where a setting comes from), HKS-3 (the stored settings), LDR-23 (the webhooks stanza), and CFG-3 (the config's shape).

**5. The webhooks screen.** `/configuration/webhooks` requires the new `config:webhooks:manage` permission under GRT-1 (the vocabulary) and ENF-3 (configuration permissions), which lies beyond an agent's ceiling, AGT-5 (the ceiling). Under HKS-4 (the screen), HKS-5 (saving the settings), HKS-6 (failed deliveries), DLV-3 (resending), and DLV-4 (deleting a failed delivery), it edits settings with declared ones locked. It also lists failed deliveries with `Resend` (re-signing the same event with a new `sentAt`) and `Delete` (dropping a delivery whose receiver is gone).

**6. SDK verification and activity recording.** Under VFY-4 (verifying a page event), the SDK adds `verifier.pageEvent(candidate)` and `pageTreeDigest(tree)`. Under ACT-1 (what is recorded), activity logs record `page.webhook-urls`, `webhooks.settings.update`, `webhooks.resend`, and `webhooks.delete`.

## Specification

### Added statements

Every added statement, use case, and scenario already lives in its architecture document with `State: new (RFC-0065)` and is not repeated here.

| Document | Added statements |
| :-- | :-- |
| `webhooks.md` | EVT-1 (a page event), EVT-2 (the tree digest), EVT-3 (the request) |
| `webhooks.md` | DLV-1 (delivering an event), DLV-2 (the delivery record), DLV-3 (resending), DLV-4 (deleting a failed delivery) |
| `webhooks.md` | HKS-1 (the delivery settings), HKS-2 (where a setting comes from), HKS-3 (the stored settings) |
| `webhooks.md` | HKS-4 (the screen), HKS-5 (saving the settings), HKS-6 (failed deliveries) |
| `components.md` | PGE-18 (a page's webhook URLs), TRE-6 (building tells the page's webhooks) |
| `signing.md` | VFY-4 (verifying a page event) |
| `agent-access.md` | TOL-30 (the webhook URLs) |
| `configuration.md` | LDR-23 (the webhooks stanza) |

| Document | Added use cases and scenarios |
| :-- | :-- |
| `webhooks.md` | WHJ1 (configure webhook delivery): WHJ1a (change delivery settings), WHJ1b (declared setting is locked) |
| `webhooks.md` | WHJ2 (resend or delete a failed delivery): WHJ2a (resend arrives), WHJ2b (resend fails again), WHJ2c (delete delivery whose receiver is gone) |
| `webhooks.md` | WHJ3 (receive a page event): WHJ3a (site receives event and rebuilds), WHJ3b (forged or altered event is refused) |
| `components.md` | NJ6b (build tells every consuming site), NJ6c (webhook fails, build succeeds and warns) |
| `components.md` | NJ8 (set a page's webhooks): NJ8a (publisher sets webhook URLs), NJ8b (unlisted origin is refused) |

### Changed statements

The full new text of each statement this RFC changes follows. Each statement keeps its existing `Test:` files and adds the files named in §Tests.

#### PGE-1 · A page entry (`components.md`)

```ts
interface PageEntry {
  name: string
  previewURL: string                       // where the consuming site shows the page; '' at first
  webhookURLs?: string[]                   // PGE-18; absent is none
  contents: {
    nodes: Record<string, ComponentNode>   // keyed by node uid
    rootNodeUid: string
  }
  history: Step[]                          // HIS-1, over contents
  future: Step[]
  lastModified: string                     // ISO 8601, set on every write
}

interface ComponentNode {
  uid: string                              // a random UUID
  entryReference: string                   // the component's uid
  name?: string                            // MAY be stored; replaced on read (PGE-3)
  data: Record<string, {                   // keyed by attribute uid
    uid: string
    name: string                           // the attribute's schema.title
    type: AttributeType
    schema?: object                        // MAY be stored; replaced on read
    value: AttributeValue                  // CMP-3
  }>
}
```

A slot's value lists node uids of the same page.

- Level: unit

#### PGE-10 · Page permissions (`components.md`)

Each operation requires its permission before writing:

| Operation | Permission |
| :-- | :-- |
| listing pages, reading an entry | `pages:read` |
| creating a page, PGE-2 (creating a page), or adding a child node, PGE-5 (adding a child node) | `pages:structure_edit` |
| editing a node's values, PGE-4 (editing a node), or preview URL, PGE-6 (preview URL) | `pages:content_edit` |
| changing a slot of a node, PGE-4 (editing a node) | `pages:structure_edit` |
| undo and redo, PGE-7 (undo and redo) | `pages:content_edit` and `pages:structure_edit` |
| building, TRE-1 (building a page), and telling its webhooks, TRE-6 (building tells webhooks) | `pages:content_edit` and `pages:publish` |
| setting the webhook URLs, PGE-18 (a page's webhook URLs) | `pages:publish` |
| adding a collection reference, PGE-14 (saving document references) | `db:collection:read` on that collection, besides the edit's own |
| reading the documents a node references, PGE-15 (reading referenced documents) | `pages:read` alone |
| deleting, PGE-8 (deleting a page) | `pages:delete` |

Every action on an existing page reads its entry first, and so also requires `pages:read`. Opening `/components/pages/<name>` also requires `components:read`, PUB-7 (composable components). Opening `/components/pages` requires `pages:read` alone. Without `components:read`, it records no denial, ACT-4 (denials), and offers no component to create a page from.

- Level: unit

#### TOL-8 · Reading pages (`agent-access.md`)

`list_pages()` returns `[{ name, lastModified, built }]`, where `built` indicates whether a published tree exists. `get_page({ name })` returns:

```ts
interface PageView {
  name: string
  previewURL: string
  webhookURLs?: string[]                         // present exactly when the caller holds pages:publish (PGE-18)
  root: string                                   // the root node's uid
  nodes: Array<{
    uid: string
    component: { uid: string, name: string }
    values: Array<{                              // in the component's attributeOrder
      uid: string, name: string, type: AttributeType,
      value: AttributeValue                      // a slot's value lists child node uids, in order
    }>
  }>
  version: string
}
```

Only nodes reachable from the root are listed. An unknown page fails with `pages/no-such-page: <name>`.

- Level: unit

#### TOL-17 · Tool permissions (`agent-access.md`)

Each tool requires the permissions of the operation it performs, checked by the same services:

| Tool | Permissions |
| :-- | :-- |
| `list_components`, `get_component` | `components:read` |
| `create_component`, `delete_component` | `components:register` |
| `update_component` | `components:modify` |
| `get_component_source`, `save_component_source` | `components:code` |
| `publish_component` | as CMP-11 (component permissions) |
| `list_pages`, `get_page` | `pages:read` |
| `create_page`, `add_node`, `move_node`, `remove_node` | `pages:read`, `pages:structure_edit` |
| `set_values` | `pages:read`, `pages:content_edit`, and `db:collection:read` on each added reference's collection, PGE-14 (saving document references) |
| `set_preview_url` | `pages:read`, `pages:content_edit` |
| `set_webhook_urls` | `pages:read`, `pages:publish` |
| `build_page` | `pages:read`, `pages:content_edit`, `pages:publish` |
| `delete_page` | `pages:delete` |

- Level: unit

#### AGT-5 · The ceiling (`agent-access.md`)

An agent holds no permission of the `configuration` domain (`config:users:manage`, `config:roles:manage`, `config:keys:manage`, `config:security:manage`, `config:webhooks:manage`) and no grant whose permission is `*`. A role exceeds the ceiling when one of its grants does.

| Where | Refusal |
| :-- | :-- |
| config, at load: an agent assigned a declared role that exceeds the ceiling | server does not start: `authorization/agent-ceiling: <subject> is assigned <role>, which grants permissions an agent cannot hold.` |
| administration: assigning such a role to an agent, or editing an agent's role to exceed it | refused with the same message |
| resolution: an agent whose roles exceed it anyway, such as a declared assignment of a stored role | resolves with no grants, every tool call is denied, and the error is logged |

- Level: unit

#### GRT-1 · The vocabulary (`authorization.md`)

These twenty strings are the permissions, and nothing else is one. A string is a permission only if it is one of them exactly; an inherited object name such as `constructor` is not.

| Permission | Domain | Scope |
| :-- | :-- | :-- |
| `storage:bucket:read`, `storage:bucket:write`, `storage:bucket:delete` | storage | bucket |
| `db:collection:read`, `db:collection:write`, `db:collection:delete` | database | collection |
| `components:read`, `components:register`, `components:modify`, `components:code` | content | instance |
| `pages:read`, `pages:content_edit`, `pages:structure_edit`, `pages:publish`, `pages:delete` | content | instance |
| `config:users:manage`, `config:roles:manage`, `config:keys:manage`, `config:security:manage`, `config:webhooks:manage` | configuration | instance |

A permission scoped to a bucket or a collection is resource-scoped; the others are instance-scoped.

- Level: unit

#### ENF-3 · Configuration permissions (`authorization.md`)

| Operation | Permission |
| :-- | :-- |
| listing roles and accounts on `/configuration/iam` | `config:roles:manage` or `config:users:manage` |
| listing the buckets, collections and fields a grant can name | `config:roles:manage` |
| creating, replacing or deleting a role | `config:roles:manage` |
| creating an account with no roles, replacing one with the same roles, or removing one | `config:users:manage` |
| creating an account with roles, replacing one with different roles, or changing roles | `config:users:manage` and `config:roles:manage` |
| reading or changing the security policy | `config:security:manage` |
| reading or changing webhook delivery settings: HKS-4 (the screen), HKS-5 (saving the settings) | `config:webhooks:manage` |
| listing, resending, or deleting failed deliveries: HKS-6 (failed deliveries), DLV-3 (resending), DLV-4 (deleting) | `config:webhooks:manage` |

Whether creating or replacing an account changes its roles is decided against the stored account replaced, or none for a new account. Roles are compared as sets, so order does not count. A subject starting with `agent:` is never an account, ADM-3 (changing accounts).

Creating, replacing, and assigning run these checks in order, and a denial writes nothing:

1. Require `config:users:manage`.
2. Check the lock, TIR-4 (the lock).
3. Require `config:roles:manage` when roles change for creating or replacing, and always for assigning.
4. Apply the refusals of ADM-3 (changing accounts).

A write whose decision no longer matches when it lands fails with `manifest/conflict`, ADM-1 (conditional administration writes). Agents follow the same permission and lock rules, AGT-3 (administering agents).

The catalog of grantable resources gives names only. It lists every configured bucket and every collection with its field names, or none for a collection whose definition cannot be read.

- Level: unit

#### POL-1 · The policy document (`signing.md`)

`.genoacms/security/policy.json` holds the security policy as a root-signed envelope of type `genoacms.securityPolicy.v2`. Its payload has these members and no other, each an integer within bounds except `fetchOrigins` and `webhookOrigins`:

| Member | Bounds | Governs |
| :-- | :-- | :-- |
| `sequence` | at least 1 | POL-2 (sequence and mark) |
| `subordinateKeyRotationDays` | 1 to 365 | when the current key rotates on use, REG-7 (signing with the current key) |
| `accessTokenMinutes` | 1 to 1440 | the lifetime of an access token |
| `grantCacheSeconds` | 0 to 300 | how long resolved grants are cached, RES-4 (cached resolutions) |
| `refreshTokenDays` | 1 to 365 | the lifetime of a session |
| `maxFuel` | 1000 to 1,000,000,000 | guard ceilings compiled into a dynamic component |
| `maxDepth` | 8 to 10,000 | guard ceilings compiled into a dynamic component |
| `maxAllocation` | 1000 to 1,000,000,000 | guard ceilings compiled into a dynamic component |
| `fetchOrigins` | at most 64 origins (scheme, host, optional port) | origins a dynamic component may fetch from |
| `webhookOrigins` | at most 64 origins (scheme, host, optional port) | origins a page webhook may target: PGE-18 (a page's webhook URLs), DLV-1 (delivering an event) |
| `signInFailuresPerPair` | 1 to 100, default 5 | failed sign-ins per email and address before refusal, AUTHN-8 (limits before any provider) |
| `signInFailuresPerAddress` | 1 to 10,000, default 50 | failed sign-ins from one address before refusal |
| `signInWindowMinutes` | 1 to 1,440, default 15 | how long a failed sign-in counts |

An origin is a string with scheme `https:` or `http:` that equals the origin a URL parser reads from it. A list naming one origin twice is refused.

A stored document omitting `signInFailuresPerPair`, `signInFailuresPerAddress`, or `signInWindowMinutes` stays valid and takes them from `host.security` or defaults, AUTHN-11 (sign-in limits are security policy). A stored document omitting `webhookOrigins` stays valid and takes it from `host.security.webhookOrigins`, or `[]`. The `/configuration/security` screen edits `webhookOrigins` under `Webhook origins`, just as it edits `fetchOrigins` under `Allowed origins`.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| First start | Nothing stored at the path and mark, POL-2 (sequence and mark), is absent or 0 | Writes the `security` stanza policy with sequence 1, conditionally if still absent |
| Missing after write | Nothing stored at the path and mark is above 0 | Policy is damaged, POL-3 (a damaged policy), with `policy-absent: nothing is stored, but the mark is <mark>` |
| Other read failure | Storage read fails with any other error | Failure propagates |

- Level: unit, e2e

#### CFG-3 · The config's shape (`configuration.md`)

`@genoacms/config` exports these types, including `AuthorizationConfig`, `SecurityConfig`, and `WebhooksConfig`. Their meanings are specified in [`authorization.md`](../architecture/authorization.md), [`signing.md`](../architecture/signing.md), and [`webhooks.md`](../architecture/webhooks.md).

```ts
interface ProviderEntry<S extends string = string, O = unknown> { readonly adapter: S, readonly options: O }
type Providers = Record<string, ProviderEntry>

interface Config<AP extends Providers, DP extends Providers, SP extends Providers,
  XP extends Providers, LP extends Providers, TP extends Providers> {
  authentication: {
    providers: AP                     // tried in key order; the first Identity wins
    cookieName: string
    agents?: Record<string, { label: string, token: Secret<string> }>   // keyed by agent:<name>
  }
  database: { providers: DP, databases: Record<string, { provider: keyof DP & string, collections: CollectionReference[] }> }
  storage: {
    providers: SP
    buckets: Record<string, { provider: keyof SP & string }>
    defaultBucket: string
    pathDelimiter?: string            // segment separator in storage browser URLs; default '|->'
  }
  secrets: { providers: XP, prefix?: string }   // exactly one provider; prefix by REF-9
  logging?: { providers: Providers }            // exactly one provider when present (activity.md LOG-4)
  languages: { providers: LP }        // keyed by the language name a component records
  deployment?: { targets: TP, default?: keyof TP & string }   // a build requires a target
  authorization: AuthorizationConfig
  security: SecurityConfig
  webhooks?: WebhooksConfig           // webhooks.md HKS-1; a declared setting binds (HKS-2)
}

type WebhooksConfig = Partial<Record<'attempts' | 'attemptTimeoutSeconds' | 'backoffMilliseconds' | 'budgetSeconds', number>>
```

Under `tsc --strict`, a bucket or database naming a provider not in its `providers` is an error, as is a `deployment.default` naming no target.

- Level: unit

In `configuration.md`, links are written relative to it (`authorization.md`, `signing.md`, `webhooks.md`). The paragraph under `### The loader's rules` adds LDR-23 (the webhooks stanza) beside the existing loader rules and LDR-22 (the secrets prefix).

#### HST-6 · The config's data (`host.md`)

These members are read from the manifest on every access, never copied. Reading them constructs nothing.

| Member | Value |
| :-- | :-- |
| `authorization`, `security` | the manifest's stanza |
| `webhooks` | the manifest's stanza, or `{}` when absent |
| `cookieName` | `authentication.cookieName` |
| `agents` | `authentication.agents`, unresolved, `{}` when absent |
| `defaultBucket` | `storage.defaultBucket` |
| `pathDelimiter` | `storage.pathDelimiter`, `'|->'` when absent |
| `buckets`, `databases` | their names in key order |
| `collections` | every collection of every database (databases in key order, collections in array order) |
| `authenticationProviderKeys` | provider keys in key order |

- Level: unit

#### ACT-1 · What is recorded (`activity.md`)

With a logging provider configured, LOG-4 (the config), each operation below writes an entry with its action and target, whether reached in the admin interface or through `/mcp`. Names are as the operation receives them; a target member in brackets is an array.

| Action | Target | Operations |
| :-- | :-- | :-- |
| `component.register` | `{ component, name }` on `succeeded`; `{ name }` on `failed` | CMP-6 (registering a component), TOL-3 (creating a component) |
| `component.header.save` | `{ component }` | CMP-8 (saving a header), TOL-4 (describing a component) |
| `component.source.save` | `{ component }` | SRC-4 (saving a body), TOL-5 (a component's source) |
| `component.undo`, `component.redo` | `{ component, part }`, `part` `header` or `source` | HIS-1 (undo and redo) |
| `component.publish` | `{ component }` | PUB-1 (publishing), TOL-6 (publishing a component) |
| `component.delete` | `{ component }` | CMP-9 (deleting a component), TOL-7 (deleting a component) |
| `page.create` | `{ page }` | PGE-2 (creating a page), TOL-9 (creating a page) |
| `page.edit` | `{ page, node }` | PGE-4 (edit values), PGE-5 (add node), PGE-12 (edit link), TOL-10 (add node), TOL-11 (set values), TOL-12 (move node), TOL-13 (remove node) |
| `page.preview-url` | `{ page }` | PGE-6 (the preview URL), TOL-14 (the preview URL) |
| `page.webhook-urls` | `{ page }` | PGE-18 (a page's webhook URLs), TOL-30 (the webhook URLs) |
| `page.undo`, `page.redo` | `{ page }` | PGE-7 (undo and redo) |
| `page.build` | `{ page }` | TRE-1 (building a page), TRE-6 (building tells webhooks), TOL-15 (building and deleting) |
| `page.delete` | `{ [pages] }` | PGE-8 (deleting a page), TOL-15 (building and deleting) |
| `document.create` | `{ collection, document }` on `succeeded`; `{ collection }` on `failed` | DOC-5 (creating and updating), TOL-21 (creating a document) |
| `document.update` | `{ collection, document }` | DOC-5 (creating and updating), TOL-22 (updating a document) |
| `document.delete` | `{ collection, [documents] }` | DOC-6 (deleting one), DOC-7 (deleting several), TOL-23 (deleting a document) |
| `storage.upload` | `{ bucket, [items] }` | BRW-6 (uploading), TOL-26 (uploading an object) |
| `storage.create-directory` | `{ bucket, directory }` | BRW-7 (creating a directory), TOL-28 (directories) |
| `storage.move` | `{ bucket, [items], destination }` | BRW-8 (renaming), BRW-9 (moving here), TOL-27 (moving/deleting), TOL-28 (directories) |
| `storage.delete` | `{ bucket, [items] }` | BRW-10 (deleting), TOL-27 (moving/deleting), TOL-28 (directories) |
| `role.create`, `role.update`, `role.delete` | `{ role }` | ROL-5 (managing roles), ADM-2 (changing roles) |
| `account.create`, `account.update`, `account.delete` | `{ account }` | ADM-3 (changing accounts), ENF-3 (configuration permissions) |
| `agent.create`, `agent.update`, `agent.token`, `agent.revoke` | `{ agent }` | AGT-3 (administering agents) |
| `policy.update` | `{}` | POL-2 (sequence and mark), written from the security screen |
| `key.rotate` | `{}` | KEY-3 (rotating) |
| `key.revoke` | `{ key }` | KEY-4 (revoking) |
| `webhooks.settings.update` | `{}` | HKS-5 (saving the settings) |
| `webhooks.resend` | `{ delivery }` | DLV-3 (resending), HKS-6 (failed deliveries) |
| `webhooks.delete` | `{ delivery }` | DLV-4 (deleting a failed delivery), HKS-6 (failed deliveries) |
| `session.sign-in`, `session.sign-out`, `mcp.token-refused` | ACT-3 (sessions and MCP auth), ACT-7 (failed sign-ins and refused tokens) | |
| `permission.denied` | ACT-4 (denials) | |

`items` are object names, and directory names ending in `/`. A `page.edit` `node` is the node edited. Adding a child names the added node on `succeeded` and its parent on `failed`, and a target omits `node` when the edit has none. A `storage.move` `destination` is the new name for a single item and the destination directory for a selection. `account` and `agent` are subjects, `key` is a key id, and `delivery` is a `deliveryId`.

Nothing else writes an entry:

- Reads or session refreshes.
- Automatic key rotation, key issuance, or root rotation, REG-5 (what root rotation writes).
- Creating absent manifests or policy, MAN-2 (absent manifest created signed) and POL-1 (the policy document), or a quarantine, MAN-3 (rejected manifest quarantined).
- Requests sending a page's webhook events while it is built, DLV-1 (delivering an event), which `page.build` covers.

Without a logging provider, no operation writes anything and every operation behaves as it would without this document.

- Level: unit, e2e

### Public package exports

`@genoacms/config` exports the webhook setting definitions and validator under HKS-1 (the delivery settings) and CFG-3 (the config's shape):

```ts
type WebhookSetting = 'attempts' | 'attemptTimeoutSeconds' | 'backoffMilliseconds' | 'budgetSeconds'
type WebhookSettings = Record<WebhookSetting, number>

const WEBHOOK_SETTINGS: readonly WebhookSetting[] = ['attempts', 'attemptTimeoutSeconds', 'backoffMilliseconds', 'budgetSeconds']
const WEBHOOK_SETTING_BOUNDS: Readonly<Record<WebhookSetting, { min: number, max: number }>> = {
  attempts: { min: 1, max: 5 },
  attemptTimeoutSeconds: { min: 1, max: 30 },
  backoffMilliseconds: { min: 0, max: 10_000 },
  budgetSeconds: { min: 1, max: 120 }
}
const WEBHOOK_SETTING_DEFAULTS: Readonly<WebhookSettings> = { attempts: 3, attemptTimeoutSeconds: 5, backoffMilliseconds: 1_000, budgetSeconds: 10 }

function isWebhookSetting (name: string): name is WebhookSetting
/** `must be an integer from <min> to <max>`, or undefined for a value within the bounds. */
function webhookSettingRefusal (setting: WebhookSetting, value: unknown): string | undefined
```

`@genoacms/sdk` and `@genoacms/sdk/verify` export the page event verifier and tree digest under VFY-4 (verifying a page event) and EVT-2 (the tree digest):

```ts
const PAGE_EVENT_DOCUMENT = 'genoacms.pageWebhook.v1'
interface PageEvent { event: 'page.built', deliveryId: string, page: string, treeDigest: string, sentAt: string }
/** VFY-4: `page-event-malformed: <what>`, <what> naming the first member that fails, in EVT-1's order, or `unexpected member <name>`. */
function readPageEvent (payload: JsonValue): Read<PageEvent>
/** EVT-2 */
function pageTreeDigest (tree: ReadablePageNode): string
// Verifier.pageEvent(candidate: unknown): Promise<Verdict<PageEvent>>
```

### Target diagram

The system diagram of `docs/README.md`, with what this RFC adds:

```mermaid
flowchart LR
  user[User, in a browser]
  site[Consuming site]
  subgraph core [GenoaCMS core]
    shell[Page shell]
    signing[Signing keys]
    components[Components and pages]
    webhooks[Page webhooks]
    activity[Activity record]
    host[Host]
  end
  user --> shell
  shell --> components & webhooks & signing
  components -->|on build| webhooks
  webhooks -->|sign, allowed origins| signing
  webhooks -->|signed page events| site
  webhooks -->|record| activity
  webhooks --> host
  classDef new stroke:#1a7f37,stroke-width:3px
  class webhooks new
```

Building a page, NJ6a (user builds a page), with what NJ6b (build tells every consuming site) adds when every URL is delivered:

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant K as Current subordinate key
  participant S as Default bucket
  participant C as Consuming site
  U->>G: Build
  G->>S: read the entry and each component's pointer (TRE-2)
  G->>K: sign the tree (TRE-1, TRE-2)
  G->>S: write .genoacms/pages/readables/<name> (TRE-1)
  rect rgba(26,127,55,0.15)
    G->>S: write the delivery record, every URL pending (DLV-2)
    G->>S: read the security policy, then the delivery settings (DLV-1)
    G->>K: sign one page.built event: page, deliveryId, treeDigest, sentAt (EVT-1)
    par each valid webhook URL whose origin the policy lists (DLV-1)
      G->>C: POST the event (EVT-3)
      C-->>G: 2xx
    end
    G->>S: delete the delivery record (DLV-2)
    G-->>U: built, webhooks delivered (TRE-6)
  end
```

And what NJ6c (webhook fails, build succeeds and warns) adds when a URL fails:

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant S as Default bucket
  participant C as Consuming site
  U->>G: Build
  G->>S: write the tree (TRE-1)
  rect rgba(26,127,55,0.15)
    G->>S: write the delivery record (DLV-2)
    loop until the attempts run out, or the next wait would reach the budget (DLV-1)
      G->>C: POST the event
      C-->>G: 503
    end
    G->>S: rewrite the record with the URL and status 503 (DLV-2)
    G-->>U: built, a warning naming the URL and its reason, and /configuration/webhooks (TRE-6)
  end
```

## Non-goals

- An event when a page is deleted, for any change except a build, or when a component is published, WHU1 (page events only).
- A queue, retries after the build request ends, a scheduled resend, or any background work, WHU4 (in-request bounded delivery).
- Resending from the page editor, or by an agent, WHU5 (failed delivery records and screen).
- A shared secret, HMAC header, or any receiver authentication beyond the signature.
- Signing the delivery record or the page entry, WHD7 (unsigned record, rechecked on resend).
- Checking that a listed host's resolved address is public: the origin list is the boundary, WHU2 (`webhookOrigins` policy list), and DNS is not consulted.
- Changing PGE-6 (the preview URL) or the preview URL's permission.

## Critique

**Pros**
- No new infrastructure: delivery runs inside the build request using existing storage, signing, and policy, with nothing running in the background, WHU4 (in-request bounded delivery).
- One trust story: a receiver verifies an event exactly like a tree using its existing root public key, with no shared secret to rotate, WHD1 (envelope verification).
- The root-signed policy enforces the SSRF boundary on save and delivery, and redirects fail, so unsigned entries or records cannot widen it, WHD3 (origin checks), WHD4 (no redirects), WHD7 (rechecked on resend).
- A delivery interrupted by the platform remains visible because the record is written first, WHD6 (record before request). Resend only targets URLs held by the server.
- Delivery settings follow the familiar Tier-1/Tier-2 pattern from roles, showing locked values on screen, WHU3 (Tier-1/Tier-2 delivery settings).
- The policy keeps its document type: stored policies omitting `webhookOrigins` stay valid, matching how omitted sign-in limits behave.

**Cons & trade-offs**
- A build with webhooks waits up to `budgetSeconds` (default 10 s), leaving 20 s inside AWS Lambda's 30 s default (`adapter-aws/deployment.md`). Raising the budget above the platform timeout requires raising that timeout too.
- Delivery is at least once: an interrupted delivery or an unsettled record is resent to URLs that may already have the event. Receivers must deduplicate on `deliveryId`.
- One instance now holds two precedence rules: stored policy values beat config, while declared webhook settings beat stored values, WHD8 (declared settings win).
- A receiver without the SDK must implement ML-DSA-65, RFC 8785, and the key registry. Hosted deploy hooks verify nothing and rely on secret URLs, which ND28 (publisher-only visibility) hides only on screens, not from bucket readers.
- Saving a policy with `webhookOrigins` makes it unreadable to an older core (`policy has unexpected fields`). Rolling core back after a save damages the policy until the older core saves it again.
- `webhookURLs` lives in the unsigned, Flatted page entry; a bucket writer can add URLs, though bounded by the origin check.
- Deleting a failed delivery, DLV-4 (deleting a failed delivery), notifies nobody. A receiver that missed the event learns only on the next build.

**Blindspots & missed edge cases**
- The storage contract lacks conditional delete (`contracts/storage.md`), so DLV-3 (resending) checks version then deletes, allowing a concurrent resend rewrite in between to be lost. Because `uploadObject` returns no version, NF21 (unversioned save), build settling under DLV-2 (the delivery record) is unconditional and can overwrite a concurrent resend.
- Setting `budgetSeconds` above the platform request timeout (Cloud Run 60 s default, or Lambda's configured timeout) ends the request early. The tree is written, but the editor sees a failed request instead of `{ webhooks }`, and nothing checks the budget against target timeouts.
- The origin list checks host names, not resolved IPs. Listing `http://localhost:…` or an internal hostname reaches addresses inside the deployment's network.
- Plain `http:` origins are allowed as in `fetchOrigins`. Events remain signed, but secret hook URLs traverse the network in clear text.
- Page names are fixed, so renames do not exist. Deleting a page while a record is outstanding still allows resending an announcement for a missing page and tree.
- Removing a URL from a page after a failed delivery does not stop resend from targeting that URL from the record.
- Concurrent builds of one page send separate `deliveryId` events with no arrival order guarantee. Receivers must rely on `treeDigest`, not arrival order, to identify the tree.
- The e2e build declares `budgetSeconds: 8`, fixing the budget for every e2e delivery. An e2e test needing another budget cannot override it.
- Listing records reads one file per record, slowing down large deliveries directories. Any single non-not-found read error answers 503 for the entire screen, settings included.
- Node's `fetch` returns the 3xx status under `redirect: 'manual'`, while runtimes returning an opaque redirect report `redirect 0` with no status code.

## Implementation

### Config loader and host

**`packages/config/src/config.ts` and `packages/config/src/index.ts`:** Add `SecurityConfig.webhookOrigins?: string[]`, `type WebhooksConfig = Partial<WebhookSettings>`, and `Config.webhooks?: WebhooksConfig`, and re-export the new webhook values and types.

**`packages/config/src/load/webhooks.ts`:** `webhookIssues(ctx: { config: Record<string, unknown> }): ConfigIssue[]` emits issues with code `config/invalid-webhooks` under LDR-23 (the webhooks stanza). Absent `webhooks` yields no issues.

| Case | Condition | Issue |
| :-- | :-- | :-- |
| Non-object stanza | `webhooks` is not a plain object | path `webhooks`, `must be an object` |
| Unknown key | own key in key order is not a `WebhookSetting` | path `webhooks.<key>`, `is not a webhook setting` |
| Invalid value | `webhookSettingRefusal` returns a message | path `webhooks.<key>`, that refusal message |

**`packages/config/src/host/index.ts`:** Add `webhooks` to `Host` and `createHost` beside `security`:

```ts
get webhooks () { return config.webhooks ?? {} }
```

### Security policy

**`packages/core/src/lib/script/securityPolicy/policy.ts` and `policy.server.ts`:**

- Add `webhookOrigins` to `SecurityPolicy` and `POLICY_FIELDS`, generalise the origin validator to both lists, and set `MAX_WEBHOOK_ORIGINS = 64`.
- `parseSecurityPolicy` copies `webhookOrigins` defensively (`[...list]`), never returning the payload's array reference.
- `defaultPolicy()` sets `webhookOrigins: host.security.webhookOrigins ?? []`, and a stored payload omitting `webhookOrigins` takes `defaultPolicy().webhookOrigins`.
- `parseSecurityPolicy(payload, defaults)` widens its second parameter to `PolicyDefaults = SignInLimitDefaults & { webhookOrigins: readonly string[] }`. An omitted `webhookOrigins` defaults to `defaults.webhookOrigins` (or `[]` when omitted), matching AUTHN-11 (sign-in limits are security policy). A present invalid `webhookOrigins` is refused like `fetchOrigins`.
- Add `webhookOrigins: []` to `ORIGINS` (`policy.test.ts`), `CONFIGURED` (`policy.server.test.ts`), and the other policy fixtures in `user.server.test.ts`, `securityPolicies.ts`, `signingKeys.ts`, `publication/index.test.ts`, `signing/user.server.test.ts`, and `permissionMatrix.test.ts`. A test checking an omitted member strips it explicitly; `user.server.test.ts`'s bounds test omits `webhookOrigins` as it omits `fetchOrigins`.

### Webhooks module

**`packages/core/src/lib/script/webhooks/event.ts`:**

```ts
const PAGE_EVENT_DOCUMENT: DocumentType = 'genoacms.pageWebhook.v1'
interface PageEventBody { event: 'page.built', page: string, treeDigest: string }
interface PageEvent extends PageEventBody { deliveryId: string, sentAt: string }
type SignedPageEvent = Omit<SignedEnvelope, 'payload'> & { payload: PageEvent }

const newDeliveryId = (): string => crypto.randomUUID()
/** EVT-2: bytesToHex(sha256(canonicalBytes(tree))). */
function pageTreeDigest (tree: ReadablePageNode): string
/** EVT-1: signs with getCurrentSigningKey(); sentAt = now.toISOString(). */
async function signPageEvent (body: PageEventBody, deliveryId: string, now?: Date): Promise<SignedPageEvent>
```

**`packages/core/src/lib/script/webhooks/delivery.server.ts`:**

```ts
interface DeliveryOutcome { delivered: string[], failed: Array<{ url: string, reason: string }> }
type Sleep = (ms: number) => Promise<void>
/** EVT-3: one request, never throwing; `fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, redirect: 'manual', signal })`. */
async function postEvent (url: string, body: string, timeoutMs: number): Promise<{ ok: true } | { ok: false, reason: string }>
/** DLV-1: every URL failed with one reason, nothing sent. */
const failEvery = (urls: string[], reason: string): DeliveryOutcome
/** DLV-1, whole: reads the policy, then the settings, then signs, then delivers; never throws. */
async function sendPageEvent (body: PageEventBody, deliveryId: string, urls: string[], sleep?: Sleep): Promise<DeliveryOutcome>
/** DLV-1, after the reads and the signing: checks each URL by itself, then sends to the rest at once. */
async function deliverEvent (envelope: SignedPageEvent, urls: string[], settings: WebhookSettings, origins: readonly string[], sleep?: Sleep): Promise<DeliveryOutcome>
```

`sendPageEvent` short-circuits an empty `urls` list to `{ delivered: [], failed: [] }` without reading policy or keys. Otherwise it runs in order, stopping on first failure:

1. Call `governingPolicy()` (`securityPolicy/policy.server.ts`). A throw answers `failEvery(urls, 'security-policy/unreachable: <message>')`; `{ ok: false }` answers `failEvery(urls, 'security-policy/damaged')`.
2. Call `deliverySettings()`.
3. Call `signPageEvent(body, deliveryId)`. A throw answers `failEvery(urls, 'unsigned: <message>')`.
4. Call `deliverEvent(envelope, urls, settings, policy.policy.webhookOrigins, sleep)`.

`deliverEvent` deduplicates via `[...new Set(urls)]`, keeping the first 16 distinct URLs and failing any later distinct URL with `too-many-urls`. For each kept URL, `isWebhookURL(url)` (`components/page/webhookURLs.ts`) false fails with `invalid-url`, and `new URL(url).origin` outside `origins` fails with `origin-not-allowed: <origin>`. Neither sends a request nor throws.

Remaining URLs run DLV-1's loop concurrently (`Promise.all`) with `deadline = Date.now() + budgetSeconds × 1000`. Each attempt calls `postEvent(url, body, min(attemptTimeoutSeconds × 1000, deadline − Date.now()))`. Before waiting, if `Date.now() + delay >= deadline`, it stops without calling `sleep`. `sleep` defaults to a `setTimeout` promise, and both outcome lists preserve `urls` order.

In `postEvent`, `AbortSignal.timeout` yields `timeout`, and a `fetch` `TypeError` yields `network: <cause message, or error.message>`. Response bodies are cancelled unread (`response.body?.cancel()`). Under `redirect: 'manual'`, Node's undici returns the 3xx response (`redirect <status>`) while browsers return `opaqueredirect` (`redirect 0`).

**`packages/core/src/lib/script/webhooks/records.server.ts`:**

```ts
const deliveryRecordsPath = '.genoacms/webhooks/deliveries/'
const deliveryRecordPath = (deliveryId: string): string => `${deliveryRecordsPath}${deliveryId}.json`
/** EVT-1's form of a deliveryId: a lowercase version 4 UUID. */
const isDeliveryId = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
class WebhookError extends Error { constructor (readonly code: string, message: string) }
interface DeliveryRecord {
  deliveryId: string
  event: PageEventBody
  createdAt: string
  outstanding: Array<{ url: string, reason: string, at: string }>
}
/** deliveryId: present when the file's name is `<deliveryId>.json` (HKS-6 offers Delete for it). */
type ListedRecord = { ok: true, record: DeliveryRecord } | { ok: false, name: string, deliveryId?: string }
/** DLV-2's match, for the file named `<deliveryId>.json`; undefined when `value` does not match. */
function parseDeliveryRecord (value: unknown, deliveryId: string): DeliveryRecord | undefined
/** DLV-2: ifAbsent; every URL `pending`; answers the record written. */
async function writePendingRecord (deliveryId: string, event: PageEventBody, urls: string[], now?: Date): Promise<DeliveryRecord>
/** DLV-2: delete when nothing failed, else rewrite with the failures; failures are logged, never thrown. */
async function settleRecord (record: DeliveryRecord, outcome: DeliveryOutcome, now?: Date): Promise<void>
/** HKS-6: newest createdAt first, then every file that does not match, by name. */
async function listDeliveryRecords (): Promise<ListedRecord[]>
/** DLV-3 */
async function resendDelivery (deliveryId: string): Promise<DeliveryOutcome>
/** DLV-4 */
async function deleteDelivery (deliveryId: string): Promise<void>
```

A string is an **instant** when `Date.parse(value)` is not `NaN` and `new Date(value).toISOString() === value`. Checking `NaN` first avoids `toISOString` throwing on invalid dates.

`parseDeliveryRecord` accepts `value` only when all of these hold:

- `value` is a plain object with exact own keys `deliveryId`, `event`, `createdAt`, `outstanding`.
- `value.deliveryId` is a string satisfying `isDeliveryId` and equal to the `deliveryId` argument.
- `value.event` is a plain object with exact own keys `event` (`'page.built'`), `page` (non-empty string), and `treeDigest` (`/^[0-9a-f]{64}$/`).
- `createdAt` is an instant.
- `outstanding` is a non-empty array of plain objects with exact own keys `url`, `reason`, `at` (all strings, `at` an instant).

`listDeliveryRecords` lists `deliveryRecordsPath` (propagating listing failures) and reads each file with `getInternalObjectStringVersioned`. `isNotFound` skips the file, while any other read error propagates. Unparseable JSON or a `parseDeliveryRecord` refusal yields `{ ok: false, name }`, setting `deliveryId` to the stem without `.json` when `isDeliveryId` holds.

`resendDelivery(id)` runs in order:

1. If `!isDeliveryId(id)`, throw `WebhookError('webhooks/no-such-delivery', 'webhooks/no-such-delivery: <id>')` before any storage call.
2. Call `getInternalObjectStringVersioned(deliveryRecordPath(id))` for `{ text, version }`. `isNotFound` throws the same `WebhookError`; other errors propagate.
3. Run `JSON.parse(text)` in `try`, then `parseDeliveryRecord(value, id)`. Do not use `getInternalObjectJSONVersioned`, which lets `SyntaxError` escape. Any failure throws `WebhookError('webhooks/unreadable-delivery', 'webhooks/unreadable-delivery: <id>')`.
4. Run `outcome = await sendPageEvent(record.event, id, record.outstanding.map(entry => entry.url))`.
5. If `outcome.failed` is empty, re-read `current` version (`undefined` on `isNotFound`) and call `requireCurrent('delivery <id>', version, current)` (`components/conflict.ts`). That throws `ConflictError` (`conflict/modified-since: …`) on mismatch or deletion, and `UnversionedError` if the first read lacked a version. Then call `deleteInternalObject(path)`, treating `isNotFound` as success.
6. Otherwise call `writeConditionally(options => uploadInternalObjectJSON(path, { ...record, outstanding: outcome.failed.map(({ url, reason }) => ({ url, reason, at: now.toISOString() })) }, options), 'delivery <id>', version)`, throwing `ConflictError` on a lost race.
7. Return `outcome`.

Any throw in step 5 or 6 occurs after requests were sent. The window between step 5's read and delete is WHF1 (lost concurrent failure record).

`deleteDelivery(id)` rejects `!isDeliveryId(id)` with `WebhookError('webhooks/no-such-delivery', …)` before any storage call. It then calls `deleteInternalObject(deliveryRecordPath(id))`, treating `isNotFound` as success.

**`packages/core/src/lib/script/webhooks/settings.ts` and `settings.server.ts`:**

```ts
type StoredSettings =
  | { state: 'absent' }
  | { state: 'stored', settings: Partial<WebhookSettings>, version?: string }
  | { state: 'damaged', reason: string, version?: string }
  | { state: 'unreachable', reason: string }
/** HKS-3: refuses another member or a value HKS-1 refuses, with `webhooks/invalid-setting: <setting> must be …` or `settings have unexpected fields: <names>`. */
function parseStoredSettings (payload: unknown): { ok: true, settings: Partial<WebhookSettings> } | { ok: false, reason: string }
/** HKS-2 */
function effectiveSettings (declared: Partial<WebhookSettings>, stored: Partial<WebhookSettings>): WebhookSettings
/** HKS-2: the members of host's `webhooks` stanza. */
function declaredSettings (): Partial<WebhookSettings>
async function readStoredSettings (): Promise<StoredSettings>
/** HKS-2, HKS-3: logs HKS-3's warning when damaged or unreachable. */
async function deliverySettings (): Promise<WebhookSettings>
/** HKS-5: ifAbsent when version is undefined or '', else ifVersion; a refused precondition of either is a ConflictError. */
async function writeStoredSettings (settings: Partial<WebhookSettings>, version: string | undefined): Promise<void>
```

`readStoredSettings` uses `getInternalObjectStringVersioned` so non-JSON documents still retain their version. `isNotFound` returns `absent`, and any other read error returns `unreachable` with its message. A JSON `SyntaxError`, an unverified or wrong-type envelope, or a `parseStoredSettings` refusal returns `damaged` with the version read.

`writeStoredSettings` uploads `sign('genoacms.webhookSettings.v1', settings, await getCurrentSigningKey())` with `{ ifAbsent: true }` for `undefined`/`''` version, else `{ ifVersion: version }`. It avoids `writeConditionally`, which throws `UnversionedError` for empty versions. Instead, `isPreconditionFailed` becomes `new ConflictError('webhook settings', version || 'none')` (`conflict/modified-since:`), and other errors propagate. `declaredSettings` reads `host.webhooks` from `#lib/script/host.server.js`.

**`packages/core/src/lib/script/webhooks/pageBuilt.server.ts`:**

```ts
/** TRE-6, DLV-2: nothing for an empty list. */
async function tellPageBuilt (page: string, urls: string[], tree: ReadablePageNode): Promise<DeliveryOutcome>
```

For non-empty `urls`, `tellPageBuilt` never throws and runs in order:

1. Generate `deliveryId = newDeliveryId()` and build `body = { event: 'page.built', page, treeDigest: pageTreeDigest(tree) }`.
2. Call `writePendingRecord(deliveryId, body, urls)`. On throw, return `failEvery(urls, 'record-unwritten: <message>')` without reading, signing, sending, or settling.
3. Call `outcome = await sendPageEvent(body, deliveryId, urls)` (reading policy before settings and both before signing, DLV-1 (delivering an event)).
4. Call `settleRecord(record, outcome)` unconditionally so unreadable/damaged policy or signing failures record their reason on every URL, DLV-2 (the delivery record).

`resendDelivery` uses the same `sendPageEvent` with the record's event and `deliveryId`, preserving the same read order.

**`packages/core/src/lib/script/webhooks/user.server.ts`:**

```ts
interface WebhookScreen {
  settings: Array<{ setting: WebhookSetting, value: number, min: number, max: number, declared: boolean }>
  damaged?: string
  version: string                      // the stored document's, damaged or not; '' when absent
  deliveries: ListedRecord[]
}
type WebhookResult<T> = { ok: true, value: T } | { ok: false, reason: string }   // as securityPolicy's PolicyResult
async function readUserWebhookScreen (ctx: AuthContext): Promise<WebhookResult<WebhookScreen>>
async function saveUserWebhookSettings (ctx: AuthContext, submitted: Record<string, unknown>, version: string | undefined): Promise<{ ok: true } | { ok: false, reason: string }>
async function resendUserDelivery (ctx: AuthContext, deliveryId: string): Promise<DeliveryOutcome>
async function deleteUserDelivery (ctx: AuthContext, deliveryId: string): Promise<void>
```

Each function checks `requirePermission(ctx, 'config:webhooks:manage')` before any storage call and lets `PermissionDeniedError` propagate.

- `readUserWebhookScreen` returns `{ ok: false, reason }` if `readStoredSettings()` is `unreachable` (its reason) or `listDeliveryRecords()` throws (error message). Otherwise it returns `{ ok: true, value }`, putting damaged reasons in `damaged` without applying damaged settings, and records no activity.
- `saveUserWebhookSettings` wraps its body in `recordResultChange(ctx, 'webhooks.settings.update', {}, …)` (`activity/record.server.ts`) so refusals record `failed` with their reason code. After checking permission, it drops keys outside `WEBHOOK_SETTINGS` or present in `declaredSettings()`.
- The first remaining setting in `WEBHOOK_SETTINGS` order refused by `webhookSettingRefusal` returns `{ ok: false, reason: 'webhooks/invalid-setting: <setting> <refusal>' }` without writing. Then `writeStoredSettings(remaining, version)` runs, converting `ConflictError` to `{ ok: false, reason: error.message }` and propagating other errors.
- `resendUserDelivery` and `deleteUserDelivery` wrap their bodies in `recordChange(ctx, 'webhooks.resend' | 'webhooks.delete', { delivery: deliveryId }, { delivery: deliveryId }, …)` so thrown refusals record `failed`.

### Pages, editor routes, and MCP

**`packages/core/src/lib/script/components/page/webhookURLs.ts`:**

```ts
const MAX_WEBHOOK_URLS = 16
const MAX_WEBHOOK_URL_LENGTH = 2048
/** PGE-18's rules for one URL, which DLV-1 applies again before sending: at most MAX_WEBHOOK_URL_LENGTH
 * characters, `URL.canParse(url)`, `protocol` `https:` or `http:`, `username` and `password` both ''. */
function isWebhookURL (url: string): boolean
/** PGE-18: the first refusal, in PGE-18's order, as `{ code, message }`, `isWebhookURL` false being
 * `pages/invalid-webhook-url`; undefined when the list is accepted. Each rule runs over the whole list
 * before the next starts: every URL's validity before any URL's origin. */
function webhookURLsRefusal (urls: string[], origins: readonly string[]): { code: string, message: string } | undefined
```

**`packages/core/src/lib/script/components/page/page.server.ts` and `user.server.ts`:**

```ts
interface BuildOutcome { webhooks: DeliveryOutcome }
const generateReadablePageTree = async (page: PageEntry<boolean>, readHeader?: ComponentHeaderReader): Promise<BuildOutcome>
/** PGE-18, PGE-10 */
const setUserWebhookURLs = async (ctx: AuthContext, name: string, version: string, urls: string[]): Promise<string | undefined>
```

`setWebhookURLs(name, version, urls)` reads via `readStoredPageEntry` and saves `{ ...stored, webhookURLs: urls }` via `savePageEntry`, ND15 (untouched stored nodes). `generateReadablePageTree` uploads the tree, then returns `{ webhooks: await tellPageBuilt(page.name, page.webhookURLs ?? [], readableTree) }`.

`setUserWebhookURLs` runs inside `recordChange(ctx, 'page.webhook-urls', { page: name }, { page: name }, …)`. It checks `requirePermission(ctx, 'pages:read')`, `requirePermission(ctx, 'pages:publish')`, and `governingPolicy()`. A damaged policy throws `PageEditError('security-policy/damaged', 'security-policy/damaged: <reason>')`. A `webhookURLsRefusal` throws `PageEditError(code, message)`. Otherwise `setWebhookURLs` runs.

**Page editor routes (`[pageName]/` and `[nodeUid]/`):**

```ts
changeWebhookURLs: async ({ request, params, locals }) => {
  // urls: JSON.parse of the field; not a string array → fail(400, { reason: 'pages/invalid-webhook-urls' })
  // missing urls or version → fail(400, { reason: 'no-diff' })
  // setUserWebhookURLs; errors through answerFor (PageEditError → 400, conflict → 409)
}
```

- `[nodeUid]/+page.server.ts`: `buildTree` returns `generateUserReadablePageTree`'s `BuildOutcome`, so `updateAndGenerateTree` answers `{ webhooks }`.
- `NodeEditor.svelte`: `enhanceAction` adds optional `warningOf?: (data: unknown) => string | undefined`. On success after `invalidate(pageEditorData)` (when `reload`), a returned string toasts with `toastWarning` instead of `toastSuccess(succeeded)`.
- `build-form` uses `enhanceBuild = sendingCurrentNode(enhanceAction('Saving', 'Saved', 'Error saving', true, webhookWarning))`, preserving node submission, re-fetching, and `Saved` when nothing failed (`packages/core/e2e/pages.test.ts` stays unchanged). `webhookWarning` returns TRE-6's text when `data.webhooks.failed` is non-empty (`<sent>` = `delivered.length + failed.length`), else `undefined`. `update-form` keeps `enhanceUpdate`.
- `[pageName]/+layout.server.ts`: `editorData` omits `webhookURLs` from `page` unless `hasPermission(ctx, 'pages:publish')`.
- `[pageName]/+layout.svelte`: adds `<PermissionGate permission="pages:publish"><UpdateWebhookURLs urls={data.page.webhookURLs ?? []} /></PermissionGate>` in the right snippet.
- `UpdateWebhookURLs.svelte`: uses Svelte 5 runes only (`$state` list seeded on open, no `$effect`). Renders a button (`aria-label="Webhooks"`, icon `bi bi-broadcast`) opening `<Modal title="Webhook URLs">` with `<code>` items, `Remove`, an `Input` with `Add`, hidden `urls` (`JSON.stringify(list)`), and hidden `version`.
- `UpdateWebhookURLs.svelte` submission: `Save` posts `?/changeWebhookURLs`. Success toasts `Webhook URLs saved` and invalidates `pageEditorData`; failure toasts the reason.

**MCP (`packages/core/src/lib/script/mcp/tools/registry.server.ts` and `pages.server.ts`):**

Register `tool('set_webhook_urls', 'Sets the webhook URLs of a page.', object({ page: identifier, version, urls: { type: 'array', items: text } }, ['page', 'version', 'urls']), pages.setWebhookUrls)`. Omit `maxItems` from the schema so a 17th URL reaches `TOL-30` and returns `pages/too-many-webhook-urls: at most 16` instead of `tools/invalid-arguments` from `mcp/protocol.ts`. `setWebhookUrls` returns `{ version }`, `getPage` includes `webhookURLs` when `hasPermission(ctx, 'pages:publish')`, and `buildPage` returns `{ built: page, ...(await generateUserReadablePageTree(…)) }`.

### Admin screens

**Webhooks screen (`packages/core/src/routes/(admin)/configuration/webhooks/`):**

- `+page.server.ts` `load`: calls `readUserWebhookScreen(ctx)`, answering `error(503, result.reason)` on `!result.ok` (matching the security screen) and `result.value` otherwise; `PermissionDeniedError` propagates.
- `save` (through `withPermissionActions`): reads only `WEBHOOK_SETTINGS` keys from the form, passing `version` (`''` when absent) and returning `{ success: true }` or `fail(409, { reason })`.
- `save` field parsing: `null` or blank (`trim() === ''`) omits the setting (clearing it from stored settings), and a non-string becomes `Number.NaN`. Any other string becomes `Number(field)` so `webhookSettingRefusal` refuses non-numeric input instead of coercing to 0.
- `resend`: empty `deliveryId` returns `fail(400, { reason: 'webhooks/delivery-id-required' })`. `WebhookError` or `ConflictError` returns `fail(409, { reason: error.message })`; otherwise returns `{ delivered, failed }`.
- `delete`: validates `deliveryId` like `resend`, maps `WebhookError` to `fail(409, { reason: error.message })`, and otherwise returns `{ deleted: true }`. Other errors propagate.
- `DeliverySettings.svelte` takes `{ settings, damaged, version }`, and `FailedDelivery.svelte` takes `{ delivery }`. The screen matches HKS-4 (the screen), HKS-5 (saving the settings), and HKS-6 (failed deliveries) texts verbatim.
- `FailedDelivery.svelte` renders `Resend` and `Delete` for `{ ok: true }`. For `{ ok: false }`, it renders the name with `unreadable`, no `Resend`, and `Delete` iff `deliveryId` is set.

**Security screen (`packages/core/src/routes/(admin)/configuration/security/`):**

`OriginList.svelte` adds props `name`, `label`, `empty`, and `fullNote` beside `origins` and `maximum`. Defaults preserve today's list: `fetchOrigins`, `Allowed origins`, existing empty text, and `Each one travels inside every published component.` (after `<maximum> origins is the maximum.`). The hidden input uses `name`, and the draft input `id` (matched by `Label`'s `for`) is `` `${name}-draft` `` so two lists never collide.

`+page.svelte` adds a second `OriginList` with `name="webhookOrigins"`, `label="Webhook origins"`, `empty="Empty, which permits nothing. No page webhook can be sent until an origin is added here."`, and `fullNote=""`. `+page.server.ts` adds `webhookOrigins: originsFrom(form.get('webhookOrigins'))` to `submitted` and returns `maxWebhookOrigins: MAX_WEBHOOK_ORIGINS` from `load`.

### SDK, permission matrix, and test harnesses

**SDK (`packages/sdk/src/verify/pageEvent.ts` and `client.ts`):** `Verifier.pageEvent(candidate: unknown): Promise<Verdict<PageEvent>>` calls `verifyDocument(candidate, PAGE_EVENT_DOCUMENT)` then `readPageEvent`. `readPageEvent` requires `deliveryId` to match `/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`, `treeDigest` `/^[0-9a-f]{64}$/`, `page` a non-empty string, and `sentAt` a string passing `Date.parse` (`!NaN` first) and `new Date(sentAt).toISOString() === sentAt`.

**Permission matrix (`packages/core/evidence/permissionMatrix.ts` and `permissionMatrix.test.ts`):** Add `setUserWebhookURLs` (allowed for `Publisher`), plus `readUserWebhookScreen`, `saveUserWebhookSettings`, `resendUserDelivery`, and `deleteUserDelivery` (allowed for a new `WebhookAdministrator` holding `config:webhooks:manage`). The test adds lazy-importing runners and mocks for `setWebhookURLs`, `governingPolicy`, `settings.server.ts`, and `records.server.ts`. Its temporary expected-failure markers are the set `awaitingRFC0065`, the `settled` filters it drives, and `.fails` on the tests it names.

**Test harnesses and docs site:** Unit tests needing HTTP start a `node:http` server on `127.0.0.1`, port 0, in-process, never mocking `fetch`. `packages/core/e2e/receiver.ts` runs an in-process `node:http` server on `127.0.0.1`, port 0, recording requests and returning test-controlled statuses, with `http://127.0.0.1:<port>` added on `/configuration/security` in `beforeAll`. `packages/docs` adds a receiver guide under `Operations` as `Page webhooks` (`/guide/webhooks/`).

### Audit amendment (WHS1)

The audit WHS1 found WHF2 to WHF4, fixed as follows:

| Finding | Change |
| :-- | :-- |
| WHF2 | In `resend` and `delete` of `/configuration/webhooks`, call `requirePermission(ctx, 'config:webhooks:manage')` before reading `deliveryId`. `withPermissionActions` already turns the denial into 403 `{ reason: 'permission-denied' }`. |
| WHF3 | In `deliverTo`, after `await plan.sleep(delay)`, return the last attempt's reason when `Date.now() >= plan.deadline`. |
| WHF4 | `parseDeliveryRecord` refuses a record whose `outstanding` repeats a `url`, so the screen lists it as unreadable. |

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/internal/src/authorization/permissions.js`, `permissions.d.ts`, `permissions.test.js` | Add `config:webhooks:manage` (`configuration`, `instance`) to the vocabulary and `Permission` union (GRT-1). |
| `packages/core/src/lib/script/authorization/permissions.test.ts` | Vocabulary count becomes 20 (GRT-1). |
| `packages/config/src/webhooks.ts` | **New.** Export webhook setting types, bounds, defaults, `isWebhookSetting`, and `webhookSettingRefusal` (HKS-1). |
| `packages/config/src/config.ts`, `packages/config/src/index.ts` | Add `SecurityConfig.webhookOrigins?`, `WebhooksConfig`, and `Config.webhooks?`; re-export webhook values and types (CFG-3). |
| `packages/config/src/host/index.ts`, `packages/config/src/host/host.test.ts` | Add `Host.webhooks`, read from the manifest on every access, `{}` when absent (HST-6). |
| `packages/core/genoa.config/e2e.ts` | Declare `webhooks: { budgetSeconds: 8 }` so e2e tests observe a declared setting (WHJ1b). |
| `packages/config/src/load/webhooks.ts` | **New.** Implement `webhookIssues(ctx)` for LDR-23. |
| `packages/config/src/load/rules.ts` | Add `webhookRules` (`// LDR-23`) to `RULES`. |
| `packages/config/src/load/loader.test.ts` | Add LDR-23 loader tests. |
| `packages/core/src/lib/script/securityPolicy/policy.ts`, `policy.server.ts`, `policy.test.ts`, `policy.server.test.ts` | Add `webhookOrigins` (`MAX_WEBHOOK_ORIGINS = 64`), defensive copy, `PolicyDefaults` fallback, and fixture updates (POL-1; §Implementation). |
| `packages/core/src/lib/script/securityPolicy/user.server.test.ts`, `packages/core/src/lib/script/testing/securityPolicies.ts`, `packages/core/src/lib/script/testing/signingKeys.ts` | Add `webhookOrigins: []` to policy fixtures beside `fetchOrigins`; `user.server.test.ts`'s bounds test leaves it out (POL-1). No assertion changes. |
| `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/signing/user.server.test.ts`, `packages/core/evidence/permissionMatrix.test.ts` | Add `webhookOrigins: []` to each policy fixture beside `fetchOrigins` (POL-1). No assertion changes. |
| `packages/core/src/routes/(admin)/configuration/security/+page.server.ts`, `+page.svelte`, `OriginList.svelte` | Parameterise `OriginList` and add a second `Webhook origins` list on the security screen (POL-1). |
| `packages/core/src/lib/script/signing/envelope.ts` | Add `genoacms.pageWebhook.v1` and `genoacms.webhookSettings.v1` to `DOCUMENT_TYPES` (EVT-1, HKS-3). |
| `packages/core/src/lib/script/webhooks/event.ts`, `event.test.ts` | **New.** `PAGE_EVENT_DOCUMENT`, `PageEvent`, `PageEventBody`, `newDeliveryId`, `pageTreeDigest`, `signPageEvent` (EVT-1, EVT-2). |
| `packages/core/src/lib/script/webhooks/delivery.server.ts`, `delivery.server.test.ts` | **New.** `sendPageEvent`, `deliverEvent`, `postEvent`, `failEvery`, `DeliveryOutcome` (EVT-3, DLV-1). |
| `packages/core/src/lib/script/webhooks/records.server.ts`, `records.server.test.ts` | **New.** Record paths, `WebhookError`, `isDeliveryId`, `parseDeliveryRecord`, pending/settle/list/resend/delete helpers (DLV-2, DLV-3, DLV-4). |
| `packages/core/src/lib/script/webhooks/settings.ts`, `settings.test.ts` | **New.** `parseStoredSettings`, `effectiveSettings`, `declaredSettings` (HKS-1, HKS-2). |
| `packages/core/src/lib/script/webhooks/settings.server.ts`, `settings.server.test.ts` | **New.** `readStoredSettings`, `deliverySettings`, `writeStoredSettings` (HKS-3). |
| `packages/core/src/lib/script/webhooks/pageBuilt.server.ts`, `pageBuilt.server.test.ts` | **New.** `tellPageBuilt(page, urls, tree)`: record, deliver, settle (TRE-6, DLV-2). |
| `packages/core/src/lib/script/webhooks/user.server.ts`, `user.server.test.ts` | **New.** `readUserWebhookScreen`, `saveUserWebhookSettings`, `resendUserDelivery`, `deleteUserDelivery` (HKS-4, HKS-5, HKS-6, DLV-4, ENF-3, ACT-1). |
| `packages/core/src/lib/script/components/page/entry/types.ts`, `entry/index.ts` | Add `PageEntry.webhookURLs?: string[]`, kept by `deserializePageEntry` and `serializePageEntry` (PGE-1). |
| `packages/core/src/lib/script/components/page/webhookURLs.ts`, `webhookURLs.test.ts` | **New.** `MAX_WEBHOOK_URLS = 16`, `MAX_WEBHOOK_URL_LENGTH = 2048`, `isWebhookURL`, `webhookURLsRefusal` (PGE-18, DLV-1). |
| `packages/core/src/lib/script/components/page/page.server.ts` | Return `BuildOutcome` from `generateReadablePageTree` after `tellPageBuilt` (TRE-6); add `setWebhookURLs` (PGE-18). |
| `packages/core/src/lib/script/components/page/user.server.ts`, `user.server.test.ts`, `pages.test.ts` | Add `setUserWebhookURLs`; return `BuildOutcome` from `generateUserReadablePageTree` (PGE-10, PGE-18, TRE-6). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.server.ts`, `+layout.svelte`, `UpdateWebhookURLs.svelte` (**new**) | Omit `webhookURLs` without `pages:publish`; add the `Webhooks` button and dialog (PGE-18). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/+page.server.ts`, `NodeEditor.svelte` | Add `changeWebhookURLs`; return `{ webhooks }` from `updateAndGenerateTree`; toast warning on failed webhooks (PGE-18, TRE-6; §Implementation). |
| `packages/core/src/routes/(admin)/components/pages/actions.test.ts` | Add action tests for `changeWebhookURLs`, layout visibility, and `updateAndGenerateTree` (PGE-18, TRE-6). |
| `packages/core/src/lib/script/mcp/tools/pages.server.ts`, `registry.server.ts`, `pages.test.ts`, `components.test.ts`, `packages/core/src/lib/script/mcp/protocol.test.ts` | Add `set_webhook_urls`; gate `get_page` `webhookURLs` on `pages:publish`; return `{ built, webhooks }` from `build_page` (TOL-8, TOL-17, TOL-30). |
| `packages/core/e2e/mcp.test.ts` | Add `set_webhook_urls` to `TOOLS` expected from `tools/list` (TOL-30). |
| `packages/core/src/lib/script/agents/ceiling.test.ts` | Verify AGT-5 covers `config:webhooks:manage`. |
| `packages/core/src/lib/script/activity/services.server.test.ts` | Verify ACT-1 records `page.webhook-urls`. |
| `packages/core/src/routes/(admin)/configuration/+page.svelte`, `packages/core/src/routes/(admin)/pages.ts` | Add `Webhooks` card and `config:webhooks:manage` to navigation `anyOf` (HKS-4). |
| `packages/core/src/routes/(admin)/configuration/webhooks/+page.server.ts`, `+page.svelte`, `DeliverySettings.svelte`, `FailedDelivery.svelte`, `page.server.test.ts`, `DeliverySettings.browser.test.ts`, `FailedDelivery.browser.test.ts` | **New.** Webhooks settings and failed deliveries screen with tests (HKS-4, HKS-5, HKS-6). |
| `packages/core/evidence/permissionMatrix.ts`, `permissionMatrix.test.ts` | Add the five new service operations, `WebhookAdministrator`, lazy runners, mocks, and RFC-0065 markers (ENF-3, PGE-10; §Implementation). |
| `packages/core/e2e/receiver.ts`, `packages/core/e2e/webhooks.test.ts`, `packages/core/e2e/securityPolicy.test.ts` | **New** e2e receiver and webhooks suite; add webhook origins e2e test (POL-1). |
| `packages/sdk/src/verify/pageEvent.ts`, `pageEvent.test.ts`, `client.ts`, `client.test.ts`, `index.ts` | **New** `PAGE_EVENT_DOCUMENT`, `readPageEvent`, `pageTreeDigest`; add `Verifier.pageEvent` (VFY-4). |
| `packages/docs/src/routes/guide/webhooks/+page.md` (**new**), `packages/docs/vite.config.ts` | Add receiver guide listed in sidebar under `Operations` as `Page webhooks` (`/guide/webhooks/`). |
| `packages/docs/src/routes/guide/authorization/+page.md`, `packages/docs/src/routes/guide/agents/+page.md`, `packages/docs/src/routes/reference/mcp/+page.md` | Document `config:webhooks:manage` permission and `set_webhook_urls` MCP tool. |
| `docs/architecture/*.md`, `docs/README.md`, `docs/MAP.md` | Update architecture docs, index, and map to current (step 8). |
| `packages/core/src/routes/(admin)/configuration/webhooks/+page.server.ts`, `page.server.test.ts` | **Audit amendment.** Permission before `deliveryId` (WHF2). |
| `packages/core/src/lib/script/webhooks/delivery.server.ts`, `delivery.server.test.ts` | **Audit amendment.** No attempt after a wait that reaches the deadline (WHF3). |
| `packages/core/src/lib/script/webhooks/records.server.ts`, `records.server.test.ts` | **Audit amendment.** A repeated outstanding `url` does not match DLV-2 (WHF4). |

## Tests

Every test is written first, marked `it.fails`, by a session that has not seen the code (WORKFLOW §8.2). Unit tests needing HTTP start a `node:http` server on `127.0.0.1`, port 0, in-process, and never mock `fetch`.

### `packages/internal/src/authorization/permissions.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `GRT-1: config:webhooks:manage is the twentieth permission, configuration-scoped to the instance` | The permission vocabulary | Listed | Has 20 permissions and `config:webhooks:manage` is `{ domain: 'configuration', scope: 'instance' }` |

### `packages/config/src/host/host.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HST-6: webhooks is the manifest's stanza, or {} when absent` | Manifest with `webhooks: { attempts: 2 }` and one without | `host.webhooks` is read | Returns `{ attempts: 2 }` and `{}` respectively |
| `HST-6: webhooks is the manifest's stanza, or {} when absent` | Constructed host whose manifest `webhooks` stanza is mutated afterward | `host.webhooks` is read again | Returns the mutated stanza without caching |

### `packages/config/src/load/loader.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LDR-23: a webhooks stanza within the bounds loads` | Config with `webhooks: { attempts: 5, budgetSeconds: 1 }` | Loaded | No issue, and the manifest carries the stanza |
| `LDR-23: a webhooks stanza that is not an object, has an unknown member or a value out of bounds is refused` | Config with `webhooks: 3` | Loaded | `config/invalid-webhooks` at `webhooks` with `must be an object` |
| `LDR-23: a webhooks stanza that is not an object, has an unknown member or a value out of bounds is refused` | Config with `webhooks: { budget: 10 }` | Loaded | `config/invalid-webhooks` at `webhooks.budget` with `is not a webhook setting` |
| `LDR-23: a webhooks stanza that is not an object, has an unknown member or a value out of bounds is refused` | Configs with `{ attempts: 0 }`, `{ attempts: 2.5 }`, and `{ backoffMilliseconds: 10001 }` | Loaded | `config/invalid-webhooks` at each setting with `must be an integer from <min> to <max>` |

### `packages/core/src/lib/script/securityPolicy/policy.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `POL-1: webhookOrigins is bounded as fetchOrigins is` | Payloads with 65 origins, `https://a.test/path`, `ftp://a.test`, duplicates, or string `https://a.test` | Parsed | Each is refused naming `policy.webhookOrigins`; 64 distinct origins are accepted |
| `POL-1: webhookOrigins is bounded as fetchOrigins is` | Payload with `webhookOrigins: ['https://a.test']` | Parsed, then the payload array is pushed to | Policy still holds `['https://a.test']` |
| `POL-1: webhookOrigins is bounded as fetchOrigins is` | Payload omitting `webhookOrigins` | Parsed with defaults `['https://hooks.test']`, then without defaults | Holds `['https://hooks.test']` with defaults and `[]` without |

### `packages/core/src/lib/script/securityPolicy/policy.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `POL-1: a stored policy without webhookOrigins takes the stanza's` | Root-signed v2 stored policy omitting `webhookOrigins` and `host.security.webhookOrigins: ['https://hooks.test']` | Governing policy is read | Trusted with `webhookOrigins: ['https://hooks.test']` |
| `POL-1: a stored policy without webhookOrigins takes the stanza's` | Root-signed v2 stored policy omitting `webhookOrigins` and no stanza value | Governing policy is read | Trusted with `webhookOrigins: []` |

### `packages/core/e2e/securityPolicy.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `POL-1: the security screen saves the webhook origins` | Administrator on `/configuration/security` | Adds `https://hooks.example` under `Webhook origins` and saves | After reload, `Webhook origins` shows it and `Allowed origins` is unchanged |

### `packages/core/src/lib/script/webhooks/event.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `EVT-1: a page event is a genoacms.pageWebhook.v1 envelope with exactly the five members` | Event body, delivery id, and stubbed real ML-DSA-65 current key | Signed with injected time | Verifies under `genoacms.pageWebhook.v1` with exact keys `event`, `deliveryId`, `page`, `treeDigest`, `sentAt` (`toISOString()`) |
| `EVT-1: two signings of one delivery share the deliveryId and differ in sentAt` | — | `newDeliveryId()` runs twice | Both are distinct lowercase version 4 UUIDs |
| `EVT-1: two signings of one delivery share the deliveryId and differ in sentAt` | One event body and delivery id | Signed at two different times | Both payloads share `deliveryId` and have different `sentAt` |
| `EVT-2: the tree digest is the SHA-256 of the tree's canonical form, in hex` | A tree written in two key orders | Digested | Both yield identical 64 lowercase hex chars matching SHA-256 of RFC 8785 text |

### `packages/core/src/lib/script/webhooks/delivery.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `EVT-3: an event is one POST of the envelope as JSON` | Receiver answering 204 | Delivered | Receiver gets one `POST` (`content-type: application/json`) parsing to envelope; URL is `delivered` |
| `EVT-3: a redirect is a failure and is not followed` | Receiver answering 302 to a second receiver; `attempts: 1` | Delivered | URL fails with `redirect 302` and second receiver receives nothing |
| `EVT-3: other statuses, silence and a refused connection fail with their reasons` | Receivers answering 500, hanging (`attemptTimeoutSeconds: 1`), and closed port; `attempts: 1` | Delivered | Reasons are `status 500`, `timeout`, and one starting with `network: ` |
| `DLV-1: a URL is retried until it answers 2xx, waiting backoff then twice it` | Receiver failing twice then answering 200; `attempts: 3`, `backoffMilliseconds: 100`, recording `sleep` | Delivered | 3 requests arrive, URL is `delivered`, waits are 100 and 200 |
| `DLV-1: a URL is retried until it answers 2xx, waiting backoff then twice it` | Receiver always answering 503; `attempts: 3`, `backoffMilliseconds: 100`, recording `sleep` | Delivered | 3 requests arrive, `sleep` called twice, URL fails with `status 503` |
| `DLV-1: no attempt starts after the budget` | Receiver never answering; `attempts: 5`, `attemptTimeoutSeconds: 30`, `budgetSeconds: 1` | Delivered | Ends within 1.5 s with 1 request received and reason `timeout` |
| `DLV-1: every URL is sent at once` | Two receivers each answering after 800 ms; `budgetSeconds: 1` | Delivered | Both URLs are `delivered` |
| `DLV-1: when the next wait would reach the budget, it stops at once` | Receiver answering 500 immediately; `attempts: 5`, `backoffMilliseconds: 10000`, `budgetSeconds: 1`, recording `sleep` | Delivered | Ends within 500 ms, 1 request received, `sleep` uncalled, fails `status 500` |
| `DLV-1: a page is told at most 16 distinct URLs` | 18 listed-origin URLs where the second duplicates the first | Delivered | First 16 distinct URLs get 1 request each, 17th fails `too-many-urls`, first appears once |
| `DLV-1: an origin the policy does not list is sent nothing` | Only receiver A's origin listed | Delivered to A and B | A is `delivered`, B fails `origin-not-allowed: <B's origin>` with 0 requests, order preserved |
| `DLV-1: a URL breaking PGE-18's rules is sent nothing and fails with invalid-url, before its origin is checked` | Receiver A listed, B unlisted; `not a url`, `ftp://127.0.0.1:<port>/h`, `http://user:pw@127.0.0.1:<port>/h`, 2049-char `http://127.0.0.1:<port>/…` (B's port), and A | Delivered | Resolves; first four fail `invalid-url` (not `origin-not-allowed`) in order, B gets 0 requests, A gets 1 and is `delivered` |
| `DLV-1: a wait that ends past the deadline starts no further attempt` | Receiver answering 503; `attempts: 3`, `backoffMilliseconds: 100`, `budgetSeconds: 1`, a `sleep` that moves the clock past the deadline | Delivered | 1 request received, fails `status 503` |

### `packages/core/src/lib/script/webhooks/pageBuilt.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `DLV-1, DLV-2: an unreadable or damaged policy, or an unavailable key, sends nothing, and the record keeps the reason` | Storage failing the policy read and a listening receiver | Page event is told | Receiver gets 0 requests; URL fails `security-policy/unreachable: …` and record keeps it |
| `DLV-1, DLV-2: an unreadable or damaged policy, or an unavailable key, sends nothing, and the record keeps the reason` | Damaged policy and a listening receiver | Page event is told | Receiver gets 0 requests; URL fails `security-policy/damaged` and record keeps it |
| `DLV-1, DLV-2: an unreadable or damaged policy, or an unavailable key, sends nothing, and the record keeps the reason` | Readable policy, unloadable current key, and a listening receiver | Page event is told | Receiver gets 0 requests; URL fails `unsigned: …` and record keeps it |
| `DLV-1: the policy is read before anything is signed` | Damaged policy and an unloadable current key | Page event is told | Every URL fails `security-policy/damaged` and key loader spy count is 0 |

### `packages/core/src/lib/script/webhooks/records.server.test.ts` (unit)

Uses memory storage honoring preconditions.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `DLV-2: the record lists every URL as pending before the first request` | Receiver that reads the delivery record from storage when called | Page event is told to two URLs | Record read by receiver lists both URLs with reason `pending` |
| `DLV-2: a delivery that reached every URL leaves no record, and one that did not keeps only its failures` | One receiver answering 200 and one answering 503 | Page event is told | Record keeps only the second URL with `status 503` |
| `DLV-2: a delivery that reached every URL leaves no record, and one that did not keeps only its failures` | Both receivers answering 200 | Page event is told | No delivery record remains in storage |
| `DLV-2: a record that cannot be written sends nothing` | Storage refusing the pending record write | Page event is told | No receiver gets a request; every URL fails `record-unwritten: <message>` |
| `DLV-2: a record that cannot be settled leaves the answer as it is` | Storage refusing record delete and receiver answering 200 | Page event is told | Answers `delivered`, record still lists URL as `pending`, `console.warn` logs DLV-2's message |
| `DLV-3: a resend signs the same event and deliveryId with a new sentAt, to the record's URLs only` | Record with one outstanding URL | Resent | Receiver gets envelope with same event and `deliveryId`, later `sentAt`; record is deleted |
| `DLV-3: a resend that fails again keeps the record with the new reasons and its createdAt` | Record with outstanding URL and receiver answering 500 | Resent | Record keeps URL with `status 500` and original `createdAt` |
| `DLV-3: an absent, unreadable or changed record is refused` | No record for the UUID | Resent | Throws `webhooks/no-such-delivery: <id>` |
| `DLV-3: an absent, unreadable or changed record is refused` | Files holding `not json`, `{}`, mismatched `deliveryId`, or `outstanding: []` | Resent | Each throws `webhooks/unreadable-delivery: <id>` |
| `DLV-3: an absent, unreadable or changed record is refused` | Record rewritten between read and write (stub bumps version) | Resent | Requests are sent, throws `conflict/modified-since:…`, rewritten record stays unchanged |
| `DLV-3: an id that is not a version 4 UUID is refused before anything is read` | `../security/policy`, `junk`, and uppercase UUID of an existing record | Resent | Each throws `webhooks/no-such-delivery: <id>`, storage read spy count 0, 0 requests |
| `DLV-3: a resend that delivered everywhere does not delete a record changed or gone since it was read` | Receiver answering 200 that rewrites or deletes the record during the call | Resent | Each fails `conflict/modified-since:…` after request arrives; rewritten record kept, deleted stays gone |
| `DLV-4: deleting removes the record and sends nothing` | Record with one outstanding URL and a listening receiver | Deleted | Record is removed and receiver receives 0 requests |
| `DLV-4: an unreadable file is deleted too, and an absent one is not an error` | File `<uuid>.json` holding `{}`, then no file for a UUID | Deleted | First is removed; second resolves leaving storage unchanged |
| `DLV-4: an id that is not a version 4 UUID touches nothing` | `../security/policy`, `junk`, and uppercase UUID of an existing record | Deleted | Each throws `webhooks/no-such-delivery: <id>` and storage is unchanged |
| `DLV-3: a resend checks the origins again` | Record whose URL's origin was removed from the policy | Resent | Sends nothing and record keeps the URL with `origin-not-allowed: <origin>` |
| `DLV-2: a record listing one URL twice does not match` | `<uuid>.json` matching DLV-2 except that `outstanding` holds `https://hooks.test/h` twice | Records listed | Listed as `{ ok: false, name: '<uuid>.json', deliveryId: '<uuid>' }` |

### `packages/core/src/lib/script/webhooks/settings.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HKS-1: each setting is refused outside its bounds or when not an integer` | Each setting at min − 1, max + 1, 1.5, min, and max | Parsed as stored settings | Out-of-bounds and 1.5 fail `webhooks/invalid-setting: <setting> must be an integer from <min> to <max>`; min and max pass |
| `HKS-2: a declared setting wins, a stored one fills, a default completes` | Declared `{ attempts: 1 }` and stored `{ attempts: 5, budgetSeconds: 60 }` | Effective settings computed | `{ attempts: 1, budgetSeconds: 60, attemptTimeoutSeconds: 5, backoffMilliseconds: 1000 }` |

### `packages/core/src/lib/script/webhooks/settings.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HKS-3: stored settings are a signed genoacms.webhookSettings.v1 document` | Settings written by `writeStoredSettings` | Read raw and via `readStoredSettings` | Raw object verifies as `genoacms.webhookSettings.v1`; `readStoredSettings` returns them with a version |
| `HKS-3: damaged or unreachable settings fall back to the declared ones and the defaults, with a warning` | Non-JSON object, wrong envelope type, unexpected `foo` member, or non-not-found storage read error | `deliverySettings()` runs | Each returns declared settings completed by defaults and logs HKS-3's warning with its reason |
| `HKS-5: an empty version writes only where nothing is stored, and a lost race of either condition is a conflict` | Empty storage | `writeStoredSettings` runs twice with `''` then once with `undefined` | First succeeds; second and third throw `conflict/modified-since:` (not `storage/unversioned`), keeping first document |
| `HKS-5: an empty version writes only where nothing is stored, and a lost race of either condition is a conflict` | Stored settings with a newer version | `writeStoredSettings` runs with an older version | Throws `conflict/modified-since:` and leaves stored document unchanged |

### `packages/core/src/lib/script/webhooks/user.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HKS-4, ENF-3: the screen and its actions need config:webhooks:manage` | Principal holding every other permission | All four `webhooks/user.server` functions run | Each throws `PermissionDeniedError` before any storage call (spy count 0) |
| `HKS-4: a declared setting is marked declared with its declared value` | Declared `{ budgetSeconds: 7 }` and stored `{ budgetSeconds: 60 }` | Screen read | `budgetSeconds` is `{ value: 7, declared: true }`; others are `declared: false` |
| `HKS-4: damaged stored settings give their reason, the declared values and the defaults, and their version` | Declared `{ budgetSeconds: 7 }` and signed stored document with unexpected `foo` | Screen read | `{ ok: true }` with `damaged` naming `foo`, `budgetSeconds` 7 declared, others default, and document `version` |
| `HKS-4, HKS-6: unreachable settings or an unlistable deliveries directory answer not ok` | Storage failing settings read (non-not-found) or deliveries listing | Screen read | Each returns `{ ok: false, reason }` carrying the storage error message |
| `HKS-5: saving stores exactly the settings that are not declared` | Declared `{ attempts: 1 }` | Saved with `{ attempts: 4, budgetSeconds: 30 }` | Stored payload is `{ budgetSeconds: 30 }` |
| `HKS-5: an out-of-bounds value or a stale version writes nothing` | `budgetSeconds: 500`, then a stale version | Saved | `{ ok: false }` with `webhooks/invalid-setting: budgetSeconds …` then `conflict/modified-since:`; storage unchanged |
| `HKS-5: saving replaces damaged settings, and a first save loses to one that landed first` | Non-JSON stored object with its version | Saved with that version and `{ attempts: 2 }` | `{ ok: true }` and stored document verifies with `{ attempts: 2 }` |
| `HKS-5: saving replaces damaged settings, and a first save loses to one that landed first` | Nothing stored | Two saves run with version `''` | First is `{ ok: true }`, keeping its payload; second is `{ ok: false }` with `conflict/modified-since:` |
| `ACT-1, DLV-4: deleting a delivery is recorded` | Logging stub | Delivery deleted | Writes entry `webhooks.delete` with `{ delivery: <id> }` |
| `ACT-1: saving the settings and resending are recorded, a refused save as failed` | Logging stub | Valid save, invalid save (`budgetSeconds: 500`), and resend | Writes `webhooks.settings.update` `succeeded`, `failed` (`webhooks/invalid-setting`), and `webhooks.resend` `succeeded` |

### `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HKS-6, DLV-4: delete answers deleted, and refuses a missing or malformed id` | Missing `deliveryId`, `junk`, and a valid record id | `delete` action runs | 400 `webhooks/delivery-id-required`, 409 `webhooks/no-such-delivery: junk`, and `{ deleted: true }` removing record |
| `HKS-6: resend answers its outcome, and refuses a missing or unknown delivery` | Missing `deliveryId`, unknown id, and record with receiver answering 200 | `resend` action runs | 400 `webhooks/delivery-id-required`, 409 `webhooks/no-such-delivery: <id>`, and `{ delivered: [<url>], failed: [] }` |
| `HKS-4: unreachable stored settings answer 503` | Storage failing settings read | `load` runs | Throws 503 carrying the reason |
| `HKS-6: a deliveries directory that cannot be listed answers 503` | Storage failing deliveries directory listing | `load` runs | Throws 503 carrying the reason |
| `HKS-6: records list newest first, then each unreadable file by its name, with its deliveryId only when named by one` | Records at `t1 < t2`, `junk.json`, and `<uuid>.json` holding `{}` | `load` runs | Lists `t2`, `t1`, `{ ok: false, name: '<uuid>.json', deliveryId: '<uuid>' }`, then `{ ok: false, name: 'junk.json' }` (no `deliveryId`) |
| `HKS-5: a blank field restores the default, a non-numeric one is refused` | Stored `{ backoffMilliseconds: 500, attempts: 4 }` | `save` runs with `backoffMilliseconds=` (blank) and `attempts=4` | Stored becomes `{ attempts: 4 }` and screen shows `backoffMilliseconds` 1000 |
| `HKS-5: a blank field restores the default, a non-numeric one is refused` | Stored settings | `save` runs with `attempts=abc` | 409 `webhooks/invalid-setting: attempts must be an integer from 1 to 5` and nothing changes |
| `HKS-6, ENF-1: resend and delete refuse a principal without the permission before reading the deliveryId` | Principal with no grants | `resend` posts no `deliveryId`, `delete` posts an empty one | Each answers 403 `{ reason: 'permission-denied' }` |

### `packages/core/src/routes/(admin)/configuration/webhooks/DeliverySettings.browser.test.ts` (unit)

Browser unit test.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HKS-4: damaged settings show their reason, and a declared setting is locked` | `damaged: 'settings have unexpected fields: foo'` and `budgetSeconds` declared at 8 | Mounted | Shows `The stored settings could not be read: settings have unexpected fields: foo. Delivery uses genoa.config and the defaults until they are saved here.` |
| `HKS-4: damaged settings show their reason, and a declared setting is locked` | `damaged: 'settings have unexpected fields: foo'` and `budgetSeconds` declared at 8 | Mounted | `Budget (seconds)` shows 8 with `Set in genoa.config` and no `budgetSeconds` input; other three are inputs |

### `packages/core/src/routes/(admin)/configuration/webhooks/FailedDelivery.browser.test.ts` (unit)

Browser unit test.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HKS-6: an unreadable file offers Delete only when named by a deliveryId, and never Resend` | `{ ok: false, name: '<uuid>.json', deliveryId: '<uuid>' }` | Mounted | Shows `unreadable` and `Delete`, with no `Resend` |
| `HKS-6: an unreadable file offers Delete only when named by a deliveryId, and never Resend` | `{ ok: false, name: 'junk.json' }` | Mounted | Shows `unreadable` with neither `Resend` nor `Delete` |
| `HKS-6: an unreadable file offers Delete only when named by a deliveryId, and never Resend` | Valid `ListedRecord` | Mounted | Shows page, event, `deliveryId`, `createdAt`, each URL with reason, `Resend`, and `Delete` |

### `packages/core/src/lib/script/components/page/webhookURLs.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PGE-18: a list breaking a rule is refused with the first rule's reason` | 17 URLs, or a duplicate URL | Checked | Refused with `pages/too-many-webhook-urls: at most 16`, then `pages/duplicate-webhook-url: <url>` |
| `PGE-18: a list breaking a rule is refused with the first rule's reason` | `https://user:pw@a.test/h`, `ftp://a.test/h`, 2049-char URL, or `not a url` | Checked | Each refused with `pages/invalid-webhook-url: <url>` |
| `PGE-18: a list breaking a rule is refused with the first rule's reason` | `https://b.test/h` with only `https://a.test` listed; also 16 listed URLs and `[]` | Checked | First refused with `pages/webhook-origin-not-allowed: https://b.test`; 16 listed URLs and `[]` accepted |

### `packages/core/src/lib/script/components/page/pages.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PGE-18, PGE-1: setting webhook URLs writes only webhookURLs, conditionally, without a step` | Entry with history depth 2 and a headerless component node | URLs set with current version, then older version | First updates only `webhookURLs` and `lastModified` (depth stays 2); stale fails `conflict/modified-since:` |
| `PGE-18: a damaged policy refuses setting webhook URLs` | Damaged security policy | Webhook URLs set | Fails with `security-policy/damaged:` and writes nothing |
| `TRE-6: building tells every webhook URL once the tree is written` | Entry listing a receiver answering 200 | Built | Tree stored before request, receiver gets `page.built` with matching `treeDigest`, and returns `{ webhooks: { delivered: [<url>], failed: [] } }` |
| `TRE-6: a failed webhook does not fail the build` | Receiver answering 503 | Built | Build resolves, tree is stored, and `failed` is `[{ url, reason: 'status 503' }]` |
| `TRE-6: a page without webhook URLs is told nothing and writes no record` | Entry without `webhookURLs` | Built | Returns `{ webhooks: { delivered: [], failed: [] } }` and `.genoacms/webhooks/deliveries/` is empty |
| `TRE-6: a build that fails sends nothing` | Slot under its `minItems` and a listening receiver | Built | Fails with `pages/slot-under-minimum:` and receiver gets nothing |

### `packages/core/src/lib/script/components/page/user.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PGE-10, PGE-18: setting webhook URLs needs pages:read and pages:publish` | Principals lacking `pages:read` or lacking `pages:publish` | `setUserWebhookURLs` runs | Each is denied before any read |
| `PGE-10, PGE-18: setting webhook URLs needs pages:read and pages:publish` | Principal holding `pages:read` and `pages:publish` without `pages:content_edit` | `setUserWebhookURLs` runs | Succeeds |

### `packages/core/src/routes/(admin)/components/pages/actions.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PGE-18: changeWebhookURLs answers its refusals` | Missing `urls`, `urls=not-json`, `urls=[1]`, and an unlisted origin | `changeWebhookURLs` runs | 400 `no-diff`, `pages/invalid-webhook-urls` twice, and `pages/webhook-origin-not-allowed: <origin>` |
| `PGE-18: the editor's data has webhook URLs only for pages:publish` | Page entry with webhook URLs | Layout loads for `pages:read` alone, then with `pages:publish` | First omits `webhookURLs` from `page`; second includes the list |
| `TRE-6: updateAndGenerateTree answers the webhooks outcome` | Receiver answering 500 | `updateAndGenerateTree` runs | Returns `{ webhooks: { delivered: [], failed: [{ url, reason: 'status 500' }] } }` |

### `packages/core/src/lib/script/mcp/tools/pages.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `TOL-30: set_webhook_urls sets the URLs and returns the new version, with PGE-18's refusals` | Agent with `pages:read` and `pages:publish` | Sets listed URL, then unlisted origin | Returns `{ version }`, `get_page` shows it, history unchanged; unlisted fails `pages/webhook-origin-not-allowed: <origin>` |
| `TOL-8: get_page shows webhookURLs only to an agent holding pages:publish` | One agent with `pages:publish` and one without | Both call `get_page` | Only the publisher's view contains `webhookURLs` |
| `TRE-6: build_page answers built and webhooks` | Page without webhook URLs | `build_page` runs | Returns `{ built: <page>, webhooks: { delivered: [], failed: [] } }` |

### `packages/core/src/lib/script/mcp/tools/components.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `TOL-17: set_webhook_urls needs pages:read and pages:publish` | Existing table-driven permission test | Added as a row for `set_webhook_urls` | Requires `pages:read` and `pages:publish` |

### `packages/core/src/lib/script/agents/ceiling.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGT-5: a role granting config:webhooks:manage exceeds the ceiling` | Role granting `config:webhooks:manage` | Checked against agent ceiling | Reports that the role exceeds the ceiling |

### `packages/core/evidence/permissionMatrix.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ENF-1, ENF-3: $roleName $operation → allowed=$expected` | Matrix roles and the five new operations | Each operation runs | Allowed for `Publisher` (`setUserWebhookURLs`), `WebhookAdministrator` (four webhook ops), and `SuperAdmin` (all five) |
| `ENF-1: covers every export of the webhooks service` | Exports of `webhooks/user.server.ts` | Checked against matrix operations | Every exported function is a matrix operation |
| `ENF-1: refuses a principal with no grants at RFC-0065's service functions` | Principal `Nobody` | Each of the five new operations runs | Every one is denied |
| `ENF-3, PGE-10: is permitted there too` | Tier-1 declared administrator | Each of the five new operations runs | None is denied |

### `packages/core/src/lib/script/activity/services.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACT-1: setting webhook URLs is recorded as page.webhook-urls` | Logging stub | Page webhook URLs set | Writes entry `page.webhook-urls` `{ page }` `succeeded` |

### `packages/sdk/src/verify/pageEvent.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `VFY-4: a payload breaking EVT-1 is refused as malformed` | Payloads missing each member, `event: 'page.deleted'`, uppercase `deliveryId`, 63-char digest, `sentAt: '2026-12-13'`, or extra `tree` | Read via `readPageEvent` | Each refused with `page-event-malformed: ` naming the offending member |
| `VFY-4, EVT-2: pageTreeDigest equals core's digest of the same tree` | Same tree fixture and expected hex as core's `event.test.ts` | Digested | Equals core's expected hex digest |

### `packages/sdk/src/verify/client.test.ts` (unit)

WHJ3a (site receives event and rebuilds) and WHJ3b (forged or altered event is refused) name only `unit` statements (VFY-4, EVT-2). They are walked here because the e2e receiver is the test harness, not an SDK site.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `WHJ3a, VFY-4, EVT-2: a receiver verifies the event, fetches the tree it names and matches its digest` | Source serving registry, signed `home` tree (as in `TRD-2` tests), and matching signed event | `verifier.pageEvent(event)`, `verifier.pageTree(value.page)`, and `pageTreeDigest(tree.value)` run in order | Event and tree are `{ valid: true }`, and digest matches `treeDigest` |
| `WHJ3a, VFY-4, EVT-2: a receiver verifies the event, fetches the tree it names and matches its digest` | Source updated to serve a rebuilt tree with another value | Same walk runs against the earlier event | Resulting digest differs from the event's `treeDigest` |
| `WHJ3b, VFY-4: verifier.pageEvent verifies the envelope and reads the event, and refuses a forged one` | Registry with one subordinate key and valid signed event | `verifier.pageEvent` runs | Returns `{ valid: true, value }` equal to payload |
| `WHJ3b, VFY-4: verifier.pageEvent verifies the envelope and reads the event, and refuses a forged one` | Altered `page`, unknown key, and page tree envelope | `verifier.pageEvent` runs | Fails with `envelope-signature-invalid`, `key-unresolvable: …`, and `envelope-wrong-type: …` |

### `packages/core/e2e/webhooks.test.ts` (e2e)

These tests run in listed order in one file, sharing `packages/core/e2e/receiver.ts` and the page. WHJ2a resends NJ6c's record, WHJ2b builds again to create its record, and WHJ2c removes the receiver's origin last and deletes WHJ2b's record.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `NJ8a, PGE-18: a publisher sets a page's webhook URLs and they are kept` | Administrator on a page's node editor | Opens `Webhooks`, adds receiver URL, and saves | Shows `Webhook URLs saved`; after reload, dialog lists the URL |
| `NJ8b, PGE-18: a URL of an origin not listed is refused` | Administrator in the `Webhooks` dialog | Saves `https://not-listed.example/hook` | Shows `pages/webhook-origin-not-allowed: https://not-listed.example`; after reload, not listed |
| `PGE-18: a reader sees no Webhooks button` | User with `pages:read` and `pages:content_edit` only | Opens node editor | No `Webhooks` button exists |
| `NJ6b, TRE-6, EVT-1, EVT-3, DLV-1: building tells the receiver with a signed page event` | Page lists receiver answering 204 | Presses `Build` | Receiver gets `genoacms.pageWebhook.v1` POST verifying against storage key (`e2e/signing.ts`) with matching `page` and stored `treeDigest`; no warning, deliveries empty |
| `NJ6c, TRE-6, DLV-1: a failing receiver leaves the build built, and the editor says where to resend` | Receiver answering 503 and settings saved with `attempts: 1` | Presses `Build` | Stored tree is new; warning names URL, `status 503`, and `/configuration/webhooks` |
| `WHJ1a, HKS-4, HKS-5: an administrator saves the delivery settings` | Administrator on `/configuration/webhooks` | Sets `Attempts` to 2 and saves | Shows `Settings saved`; after reload, input shows 2 |
| `WHJ1b, HKS-4: the setting genoa.config declares is shown locked and is not saved` | E2E config declares `budgetSeconds: 8` | Opens `/configuration/webhooks` | `Budget (seconds)` shows 8 read-only with `Set in genoa.config`; `Save` submits no `budgetSeconds` input |
| `WHJ2a, HKS-6, DLV-3: resending a failed delivery reaches the receiver and clears the card` | NJ6c's failed record and receiver now answering 200 | Presses `Resend` | Shows `Delivered to every URL`, card gone, envelope keeps `deliveryId` with later `sentAt` |
| `WHJ2b, HKS-6, DLV-3: a resend that fails again shows the new reason` | Page built again with receiver answering 503, then switched to 500 | Presses `Resend` | Shows `Delivery failed for 1 of 1 URLs` and card shows `status 500` |
| `WHJ2c, HKS-6, DLV-4: deleting a failed delivery clears its card` | WHJ2b's record after removing receiver's origin on `/configuration/security` | Presses `Resend` on `/configuration/webhooks` | Shows `Delivery failed for 1 of 1 URLs` and `origin-not-allowed: <origin>`; 0 requests |
| `WHJ2c, HKS-6, DLV-4: deleting a failed delivery clears its card` | Same failed delivery card after origin removal | Presses `Delete` | Shows `Delivery deleted`, card is gone, and receiver gets 0 requests |
| `HKS-4: the configuration index shows Webhooks only to its holder` | Administrator and reader | Each opens `/configuration` | Only the administrator sees the `Webhooks` card |

## Steps

1. **Baseline.** Record `pnpm --filter @genoacms/core test:unit`, `pnpm --filter @genoacms/config test`, `pnpm --filter @genoacms/internal test`, `pnpm --filter @genoacms/sdk test` counts, and `node docs/tools/check-docs.mjs docs` (0 errors).
2. **Tests first.** A session that has not seen the implementation writes §Tests, marked `it.fails`, and commits them alone (`test(core,config,internal,sdk): page webhooks, expected failures (RFC-0065)`). The suites still pass.
3. **Vocabulary and config.** Implement `permissions.js`/`.d.ts`, `packages/config/src/webhooks.ts`, `config.ts`, `index.ts`, `load/webhooks.ts`, and `rules.ts`. Add host access to the `webhooks` stanza (HST-6, wired in §Implementation). Remove the markers of GRT-1 and LDR-23.
4. **Policy.** Add `webhookOrigins` to `policy.ts`, `policy.server.ts`, and the security screen. Add `webhookOrigins: []` to `ORIGINS`, `CONFIGURED`, and `policy.test.ts`'s `OTHERS` defaults (tests-first cannot add it while stored policies refuse the member). Remove POL-1's markers.
5. **Webhooks module.** Add `envelope.ts` types plus `webhooks/event.ts`, `delivery.server.ts`, `records.server.ts`, `settings.ts`, `settings.server.ts`, `pageBuilt.server.ts`, and `user.server.ts`. Remove the EVT-1, EVT-2, EVT-3, DLV-1, DLV-2, DLV-3, DLV-4, HKS-1, HKS-2, and HKS-3 markers.
6. **Pages and agents.** Update `entry/`, `webhookURLs.ts`, `page.server.ts`, `user.server.ts`, routes, `UpdateWebhookURLs.svelte`, and `NodeEditor.svelte`. Update MCP tools and the permission matrix. Remove the PGE-18, TRE-6, PGE-10, TOL-8, TOL-17, and TOL-30 markers.
7. **Screen, SDK, docs site.** Implement `/configuration/webhooks`, the index card, navigation, SDK (`pageEvent.ts`, `client.ts`, `index.ts`), docs pages, `e2e/receiver.ts`, and `e2e/webhooks.test.ts`. Remove remaining markers and commit the code alone with `commit-subject`.
8. **Documents to current.** In each `architecture` doc, drop `State: new (RFC-0065)` and **New** notes, add new `Test:` files, apply changed statements, and set `verified`. Update `docs/README.md`, run `node docs/tools/map.mjs docs`, set `status: auditing` with `commits`, and commit docs alone.
9. **Audit.** Run a falsification audit on all added or changed statements and a scenario audit on NJ6b, NJ6c, NJ8a, NJ8b, WHJ1a, WHJ1b, WHJ2a, WHJ2b, WHJ2c, WHJ3a, WHJ3b by an agent that wrote no code. Fix findings by amending this RFC (WORKFLOW §8.2), then set `status: implemented` with `audit`.
10. **Audit amendment.** Write the three tests of WHF2 to WHF4 as expected failures and commit them alone. Then apply §Implementation's audit amendment, remove their markers, and commit the code alone.

## Verification

```bash
pnpm --filter @genoacms/internal test
pnpm --filter @genoacms/config test
pnpm --filter @genoacms/sdk test
pnpm --filter @genoacms/core test:unit
pnpm --filter @genoacms/core check
pnpm --filter @genoacms/core build
node scripts/test-level.mjs e2e --target packages/core:e2e/webhooks.test.ts   # needs GCP, as every core e2e file; --list prints the targets
node scripts/test-level.mjs e2e --target packages/core:e2e/securityPolicy.test.ts
node scripts/test-level.mjs e2e --target packages/core:e2e/mcp.test.ts
node scripts/test-level.mjs e2e --target packages/core:e2e/pages.test.ts         # Build still toasts Saved
node docs/tools/check-docs.mjs docs
# each: exit 0; check-docs: 0 error(s)
```

Run a falsification audit of each added or changed statement and a scenario audit of each added scenario (WORKFLOW §6.3) by an agent that did not write the code. Record them as Verification entries in `webhooks.md` and `components.md` and name them in `audit`. Until they find nothing open, this RFC stays `auditing` and findings are fixed by amending it (WORKFLOW §8.2).
