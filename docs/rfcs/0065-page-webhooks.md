---
type: rfc
number: 65
title: Page webhooks
status: draft
commits: []
audit: []
depends: [64]
architecture: [architecture/webhooks.md, architecture/components.md, architecture/signing.md, architecture/authorization.md, architecture/agent-access.md, architecture/configuration.md, architecture/host.md, architecture/activity.md]
changes: [PGE-1 compatible, PGE-10 compatible, TOL-8 compatible, TOL-17 compatible, AGT-5 compatible, GRT-1 compatible, ENF-3 compatible, POL-1 compatible, CFG-3 compatible, HST-6 compatible, ACT-1 compatible]
commit-subject: "feat(core,config,internal,sdk): page webhooks: signed page events on build, delivery settings and resend (RFC-0065)"
---

# RFC-0065: Page webhooks

## Summary

Issue #31. A consuming site that renders ahead of time has no way to learn that a page was built,
short of polling. The author settled the design on 2026-12-13 (`webhooks.md` WHU1 to WHU9,
`components.md` NU18, `signing.md` YU7, `authorization.md` ZU20, `agent-access.md` TU19,
`configuration.md` KU14, `activity.md` AU18):

1. **A page lists webhook URLs** (`PGE-18`, `PGE-1`). Beside its preview URL, a page entry holds
   `webhookURLs`, at most 16, set by the node editor's new `Webhooks` dialog through the form action
   `changeWebhookURLs`, as `changePreviewURL` sets the preview URL: conditional on `version`, no undo
   step. Setting them needs `pages:read` and `pages:publish` (`PGE-10`); only a holder of
   `pages:publish` sees them (`ND28`). Agents get `set_webhook_urls` (`TOL-30`, `TOL-17`), and
   `get_page` shows the URLs to such an agent only (`TOL-8`).
2. **Allowed destinations are in the security policy** (`POL-1`). A new member `webhookOrigins`,
   bounded as `fetchOrigins` is, empty by default, seeded by `security.webhookOrigins` and edited on
   `/configuration/security` in a list of its own. A URL whose origin is not listed is refused when it
   is set, and sent nothing when an event goes out (`WHD3`).
3. **Building sends a signed event** (`TRE-6`, `EVT-1` to `EVT-3`, `DLV-1`, `DLV-2`). After the tree is
   written, the build signs one envelope of the new type `genoacms.pageWebhook.v1` (`event`,
   `deliveryId`, `page`, `treeDigest`, `sentAt`) with the current subordinate key and POSTs it to every
   URL at once, inside the request, with bounded attempts within a total time. A failure never fails
   the build: the build answers `{ webhooks: { delivered, failed } }` and the editor warns, pointing
   to `/configuration/webhooks`. A delivery record is written before the first request and deleted
   once every URL has the event.
4. **Delivery settings** (`HKS-1` to `HKS-3`, `LDR-23`, `CFG-3`). `attempts`, `attemptTimeoutSeconds`,
   `backoffMilliseconds` and `budgetSeconds`, declarable in a new `webhooks` stanza of `genoa.config`,
   which binds, and otherwise stored in `.genoacms/configuration/webhooks.json`, a new signed document
   `genoacms.webhookSettings.v1`, falling back to the defaults.
5. **The webhooks screen** (`HKS-4` to `HKS-6`, `DLV-3`, `DLV-4`). `/configuration/webhooks`, under the new
   permission `config:webhooks:manage` (`GRT-1`, `ENF-3`), beyond an agent's ceiling (`AGT-5`), edits
   the settings (declared ones locked) and lists the failed deliveries with `Resend`, which signs the
   same event again with a new `sentAt`, and `Delete`, which drops a delivery whose receiver is gone.
6. **The SDK verifies an event** (`VFY-4`): `verifier.pageEvent(candidate)` and `pageTreeDigest(tree)`.
7. **The activity record** (`ACT-1`) records `page.webhook-urls`, `webhooks.settings.update`,
   `webhooks.resend` and `webhooks.delete`.

A page deletion event is not part of this RFC.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/internal/src/authorization/permissions.js`, `permissions.d.ts`, `permissions.test.js` | Add `config:webhooks:manage` (`configuration`, `instance`) to the vocabulary and the `Permission` union (GRT-1). |
| `packages/core/src/lib/script/authorization/permissions.test.ts` | Its count of the vocabulary becomes 20 (GRT-1). |
| `packages/config/src/webhooks.ts` | **New.** `WebhookSetting`, `WebhookSettings`, `WEBHOOK_SETTINGS`, `WEBHOOK_SETTING_BOUNDS`, `WEBHOOK_SETTING_DEFAULTS`, `isWebhookSetting`, `webhookSettingRefusal` (HKS-1). |
| `packages/config/src/config.ts`, `packages/config/src/index.ts` | `SecurityConfig.webhookOrigins?: string[]`; `type WebhooksConfig = Partial<WebhookSettings>`; `Config.webhooks?: WebhooksConfig`; export the new values and types (CFG-3). |
| `packages/config/src/host/index.ts`, `packages/config/src/host/host.test.ts` | `Host.webhooks`, read from the manifest on every access, `{}` when absent (HST-6). |
| `packages/core/genoa.config/e2e.ts` | Declare `webhooks: { budgetSeconds: 8 }`, so the e2e suite meets a declared setting (WHJ1b). |
| `packages/config/src/load/webhooks.ts` | **New.** `webhookIssues(ctx)`: the issues of LDR-23. |
| `packages/config/src/load/rules.ts` | Add `webhookRules` (`// LDR-23`) to `RULES`. |
| `packages/config/src/load/loader.test.ts` | LDR-23 tests. |
| `packages/core/src/lib/script/securityPolicy/policy.ts`, `policy.server.ts`, `policy.test.ts`, `policy.server.test.ts` | `webhookOrigins` in `SecurityPolicy`, `POLICY_FIELDS`, the origin check generalised to both lists, `MAX_WEBHOOK_ORIGINS = 64`; `parseSecurityPolicy` copies `webhookOrigins` as it copies `fetchOrigins` (`[...list]`, not the payload's array); `defaultPolicy()` adds `webhookOrigins: host.security.webhookOrigins ?? []`; a stored payload without `webhookOrigins` takes `defaultPolicy().webhookOrigins` (POL-1): `parseSecurityPolicy(payload, defaults)` completes an omitted `webhookOrigins` as it completes an omitted sign-in limit (AUTHN-11), from `defaults.webhookOrigins`, `[]` when no defaults are given (its second parameter becomes `PolicyDefaults = SignInLimitDefaults & { webhookOrigins: readonly string[] }`); a present `webhookOrigins` that is not an array of origins is refused as `fetchOrigins` is. `policy.test.ts` (`ORIGINS`) and `policy.server.test.ts` (`CONFIGURED`) fixtures gain `webhookOrigins: []`; a test of a stored policy without the member strips it from its fixture explicitly. |
| `packages/core/src/lib/script/securityPolicy/user.server.test.ts`, `packages/core/src/lib/script/testing/securityPolicies.ts`, `packages/core/src/lib/script/testing/signingKeys.ts`, `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/signing/user.server.test.ts`, `packages/core/evidence/permissionMatrix.test.ts` | Each policy fixture gains `webhookOrigins: []` beside `fetchOrigins`, so it is a whole `SecurityPolicy`; `user.server.test.ts`'s bounds test leaves `webhookOrigins` out as it leaves `fetchOrigins` out (POL-1). No assertion changes. |
| `packages/core/src/routes/(admin)/configuration/security/+page.server.ts`, `+page.svelte`, `OriginList.svelte` | Submit and show `webhookOrigins` in a second `OriginList` titled `Webhook origins`; `OriginList` takes its field name, label and texts as props and derives its input's `id` from `name` (POL-1). |
| `packages/core/src/lib/script/signing/envelope.ts` | Add `genoacms.pageWebhook.v1` and `genoacms.webhookSettings.v1` to `DOCUMENT_TYPES` (EVT-1, HKS-3). |
| `packages/core/src/lib/script/webhooks/event.ts`, `event.test.ts` | **New.** `PAGE_EVENT_DOCUMENT`, `PageEvent`, `PageEventBody`, `newDeliveryId`, `pageTreeDigest`, `signPageEvent` (EVT-1, EVT-2). |
| `packages/core/src/lib/script/webhooks/delivery.server.ts`, `delivery.server.test.ts` | **New.** `sendPageEvent`, `deliverEvent`, `postEvent`, `failEvery`, `DeliveryOutcome` (EVT-3, DLV-1). |
| `packages/core/src/lib/script/webhooks/records.server.ts`, `records.server.test.ts` | **New.** The record's path, `WebhookError`, `isDeliveryId`, `DeliveryRecord`, `ListedRecord`, `parseDeliveryRecord`, `writePendingRecord`, `settleRecord`, `listDeliveryRecords`, `resendDelivery`, `deleteDelivery` (DLV-2 to DLV-4). |
| `packages/core/src/lib/script/webhooks/settings.ts`, `settings.test.ts` | **New.** `parseStoredSettings`, `effectiveSettings`, `declaredSettings` (HKS-1, HKS-2). |
| `packages/core/src/lib/script/webhooks/settings.server.ts`, `settings.server.test.ts` | **New.** `readStoredSettings`, `deliverySettings`, `writeStoredSettings` (HKS-3). |
| `packages/core/src/lib/script/webhooks/pageBuilt.server.ts`, `pageBuilt.server.test.ts` | **New.** `tellPageBuilt(page, urls, tree)`: record, deliver, settle (TRE-6, DLV-2). |
| `packages/core/src/lib/script/webhooks/user.server.ts`, `user.server.test.ts` | **New.** `readUserWebhookScreen`, `saveUserWebhookSettings`, `resendUserDelivery`, `deleteUserDelivery` (HKS-4 to HKS-6, DLV-4, ENF-3, ACT-1). |
| `packages/core/src/lib/script/components/page/entry/types.ts`, `entry/index.ts` | `PageEntry.webhookURLs?: string[]`, kept by `deserializePageEntry` and `serializePageEntry` (PGE-1). |
| `packages/core/src/lib/script/components/page/webhookURLs.ts`, `webhookURLs.test.ts` | **New.** `MAX_WEBHOOK_URLS = 16`, `MAX_WEBHOOK_URL_LENGTH = 2048`, `isWebhookURL(url)`, `webhookURLsRefusal(urls, origins)` (PGE-18, DLV-1). |
| `packages/core/src/lib/script/components/page/page.server.ts` | `generateReadablePageTree` returns `BuildOutcome` after `tellPageBuilt` (TRE-6); `setWebhookURLs` (PGE-18). |
| `packages/core/src/lib/script/components/page/user.server.ts`, `user.server.test.ts`, `pages.test.ts` | `setUserWebhookURLs`; `generateUserReadablePageTree` returns `BuildOutcome` (PGE-10, PGE-18, TRE-6). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.server.ts`, `+layout.svelte`, `UpdateWebhookURLs.svelte` (**new**) | Leave `webhookURLs` out of the editor's data without `pages:publish`; the `Webhooks` button and dialog (PGE-18). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/+page.server.ts`, `NodeEditor.svelte` | Action `changeWebhookURLs`; `updateAndGenerateTree` answers `{ webhooks }`; `build-form`'s own enhance, still sending the current node and invalidating `pageEditorData`, toasting `Saved` or the warning (PGE-18, TRE-6). `packages/core/e2e/pages.test.ts`, which waits for `Saved` after `Build`, is unchanged. |
| `packages/core/src/routes/(admin)/components/pages/actions.test.ts` | Action tests (PGE-18, TRE-6). |
| `packages/core/src/lib/script/mcp/tools/pages.server.ts`, `registry.server.ts`, `pages.test.ts`, `components.test.ts`, `packages/core/src/lib/script/mcp/protocol.test.ts` | `set_webhook_urls`; `get_page` shows `webhookURLs` to `pages:publish`; `build_page` answers `{ built, webhooks }` (TOL-8, TOL-17, TOL-30). |
| `packages/core/e2e/mcp.test.ts` | Add `set_webhook_urls` to `TOOLS`, the list `tools/list` answers (TOL-30). |
| `packages/core/src/lib/script/agents/ceiling.test.ts` | AGT-5 covers `config:webhooks:manage`. |
| `packages/core/src/lib/script/activity/services.server.test.ts` | ACT-1's new actions. |
| `packages/core/src/routes/(admin)/configuration/+page.svelte`, `packages/core/src/routes/(admin)/pages.ts` | The `Webhooks` card; `config:webhooks:manage` in the navigation's `anyOf` (HKS-4). |
| `packages/core/src/routes/(admin)/configuration/webhooks/+page.server.ts`, `+page.svelte`, `DeliverySettings.svelte`, `FailedDelivery.svelte`, `page.server.test.ts`, `DeliverySettings.browser.test.ts`, `FailedDelivery.browser.test.ts` | **New.** The screen (HKS-4 to HKS-6). |
| `packages/core/evidence/permissionMatrix.ts`, `permissionMatrix.test.ts` | Add `setUserWebhookURLs`, `readUserWebhookScreen`, `saveUserWebhookSettings`, `resendUserDelivery`, `deleteUserDelivery` with their expectations: `Publisher` gains `setUserWebhookURLs`, a new `WebhookAdministrator` holding `config:webhooks:manage` is allowed the four others. The test gains their runners, which import the new functions when called, and mocks of `setWebhookURLs`, `governingPolicy`, and the storage functions of `settings.server.ts` and `records.server.ts`. Its markers are the set `awaitingRFC0065`, the `settled` filters it drives, and the `.fails` of the tests it names. |
| `packages/core/e2e/receiver.ts`, `packages/core/e2e/webhooks.test.ts`, `packages/core/e2e/securityPolicy.test.ts` | **New** receiver and suite; the webhook origins list (POL-1). |
| `packages/sdk/src/verify/pageEvent.ts`, `pageEvent.test.ts`, `client.ts`, `client.test.ts`, `index.ts` | **New** `PAGE_EVENT_DOCUMENT`, `readPageEvent`, `pageTreeDigest`; `Verifier.pageEvent` (VFY-4). |
| `packages/docs/src/routes/guide/webhooks/+page.md` (**new**), `packages/docs/src/routes/guide/authorization/+page.md`, `packages/docs/src/routes/guide/agents/+page.md`, `packages/docs/src/routes/reference/mcp/+page.md`, `packages/docs/vite.config.ts` | A guide for receivers, listed in the guide's sidebar under `Operations` as `Page webhooks` (`/guide/webhooks/`); the new permission; `set_webhook_urls`. |
| `docs/architecture/*.md`, `docs/README.md`, `docs/MAP.md` | The update to current (step 8). |

## Specification

### Added statements

Every statement added is in its document with `State: new (RFC-0065)`, and is not repeated here:
`webhooks.md` EVT-1 to EVT-3, DLV-1 to DLV-4, HKS-1 to HKS-6; `components.md` PGE-18, TRE-6;
`signing.md` VFY-4; `agent-access.md` TOL-30; `configuration.md` LDR-23. So are the use cases and
scenarios: `webhooks.md` WHJ1 to WHJ3 with WHJ1a, WHJ1b, WHJ2a, WHJ2b, WHJ2c, WHJ3a, WHJ3b; `components.md`
NJ6b, NJ6c, and NJ8 with NJ8a, NJ8b.

### Changed statements

The full new text of each statement this RFC changes. Each keeps its `Test:` line and adds the files
§Tests names for it.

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

Each operation requires, before it writes:

| Operation | Permission |
| :-- | :-- |
| listing pages, reading an entry | `pages:read` |
| creating a page (PGE-2), adding a child node (PGE-5) | `pages:structure_edit` |
| editing the values of a node (PGE-4), the preview URL (PGE-6) | `pages:content_edit` |
| changing a slot of a node (PGE-4) | `pages:structure_edit` |
| undo and redo (PGE-7) | `pages:content_edit` and `pages:structure_edit` |
| building (TRE-1), and so telling its webhooks (TRE-6) | `pages:content_edit` and `pages:publish` |
| setting the webhook URLs (PGE-18) | `pages:publish` |
| adding a reference into a collection (PGE-14) | `db:collection:read` on that collection, besides the edit's own |
| reading the documents a node references (PGE-15) | `pages:read` alone |
| deleting (PGE-8) | `pages:delete` |

Every action on an existing page reads its entry first, and so also requires `pages:read`.
Opening `/components/pages/<name>` also requires `components:read` (PUB-7). Opening
`/components/pages` requires `pages:read` alone; without `components:read` it records no denial
(ACT-4) and offers no component to create a page from.

- Level: unit

#### TOL-8 · Reading pages (`agent-access.md`)

`list_pages()` returns `[{ name, lastModified, built }]`, `built` saying whether a published tree
exists. `get_page({ name })` returns:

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

Only nodes reachable from the root are listed. An unknown page fails with
`pages/no-such-page: <name>`.

- Level: unit

#### TOL-17 · Tool permissions (`agent-access.md`)

Each tool requires the permissions of the operation it performs, checked by the same services:

| Tool | Permissions |
| :-- | :-- |
| `list_components`, `get_component` | `components:read` |
| `create_component`, `delete_component` | `components:register` |
| `update_component` | `components:modify` |
| `get_component_source`, `save_component_source` | `components:code` |
| `publish_component` | as `components.md` CMP-11 |
| `list_pages`, `get_page` | `pages:read` |
| `create_page`, `add_node`, `move_node`, `remove_node` | `pages:read`, `pages:structure_edit` |
| `set_values` | `pages:read`, `pages:content_edit`, and `db:collection:read` on the collection of each reference it adds (`components.md` PGE-14) |
| `set_preview_url` | `pages:read`, `pages:content_edit` |
| `set_webhook_urls` | `pages:read`, `pages:publish` |
| `build_page` | `pages:read`, `pages:content_edit`, `pages:publish` |
| `delete_page` | `pages:delete` |

- Level: unit

#### AGT-5 · The ceiling (`agent-access.md`)

An agent holds no permission of the `configuration` domain (`config:users:manage`,
`config:roles:manage`, `config:keys:manage`, `config:security:manage`, `config:webhooks:manage`) and
no grant whose permission is the wildcard `*`. A role exceeds the ceiling when one of its grants does.

| Where | Refusal |
| :-- | :-- |
| the config, at load: an agent assigned a declared role that exceeds it | the server does not start: `authorization/agent-ceiling: <subject> is assigned <role>, which grants permissions an agent cannot hold.` |
| administration: assigning such a role to an agent, or changing a role an agent holds so it exceeds it | refused with the same message |
| resolution: an agent whose roles exceed it anyway, such as a declared assignment of a stored role | the agent resolves with no grants, every tool call is denied, and the error is logged |

- Level: unit

#### GRT-1 · The vocabulary (`authorization.md`)

These twenty strings are the permissions, and nothing else is one. A string is a permission only
if it is one of them exactly; a name every object inherits, such as `constructor`, is not.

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
| creating an account with no roles, replacing an account with the same set of roles, removing an account | `config:users:manage` |
| creating an account with roles, replacing an account with another set of roles, changing an account's roles | `config:users:manage` and `config:roles:manage` |
| reading or changing the security policy | `config:security:manage` |
| reading or changing the webhook delivery settings, listing the failed deliveries, resending or deleting one (`webhooks.md` HKS-4 to HKS-6, DLV-3, DLV-4) | `config:webhooks:manage` |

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

- Level: unit

#### POL-1 · The policy document (`signing.md`)

`.genoacms/security/policy.json` holds the security policy: an envelope signed by the root
with the type `genoacms.securityPolicy.v2`, whose payload has these members and no other, each an
integer within its bounds except `fetchOrigins` and `webhookOrigins`:

| Member | Bounds | Governs |
| :-- | :-- | :-- |
| `sequence` | at least 1 | POL-2 |
| `subordinateKeyRotationDays` | 1 to 365 | when the current key rotates as it is used (REG-7) |
| `accessTokenMinutes` | 1 to 1440 | the lifetime of an access token |
| `grantCacheSeconds` | 0 to 300 | how long resolved grants are cached (`authorization.md` RES-4) |
| `refreshTokenDays` | 1 to 365 | the lifetime of a session |
| `maxFuel` | 1000 to 1,000,000,000 | the guard ceilings compiled into a dynamic component |
| `maxDepth` | 8 to 10,000 | |
| `maxAllocation` | 1000 to 1,000,000,000 | |
| `fetchOrigins` | at most 64 origins, each scheme, host and optional port | the origins a dynamic component may fetch from |
| `webhookOrigins` | at most 64 origins, each scheme, host and optional port | the origins a page webhook may be sent to (`components.md` PGE-18, `webhooks.md` DLV-1) |
| `signInFailuresPerPair` | 1 to 100, default 5 | the failed sign-ins of one email from one address before refusal (`contracts/authentication.md` AUTHN-8) |
| `signInFailuresPerAddress` | 1 to 10,000, default 50 | the failed sign-ins from one address before refusal |
| `signInWindowMinutes` | 1 to 1,440, default 15 | how long a failed sign-in counts |

An origin is a string with the scheme `https:` or `http:` that equals the origin a URL parser reads
from it; a list naming one origin twice is refused. A stored document that omits any of
`signInFailuresPerPair`, `signInFailuresPerAddress` or `signInWindowMinutes` remains valid and takes
the omitted values from `host.security` or the defaults (`contracts/authentication.md` AUTHN-11). A
stored document that omits `webhookOrigins` remains valid and takes it from
`host.security.webhookOrigins`, or `[]`. The security screen, `/configuration/security`, edits
`webhookOrigins` in a list of its own, `Webhook origins`, as it edits `fetchOrigins` under `Allowed
origins`.

When nothing is stored at the path and the mark (POL-2) is absent or 0, the instance writes the
policy of the `security` stanza of `genoa.config`, with sequence 1, only if still nothing is there.
When nothing is stored and the mark is above 0, the policy is damaged (POL-3) with
`policy-absent: nothing is stored, but the mark is <mark>`. Any other failure to read it propagates.

- Level: unit, e2e

#### CFG-3 · The config's shape (`configuration.md`)

`@genoacms/config` exports these types. `authorization`, `security` and `webhooks` are typed as
`AuthorizationConfig`, `SecurityConfig` and `WebhooksConfig`, also exported; what they mean is
specified where they are used ([`authorization.md`](../architecture/authorization.md),
[`signing.md`](../architecture/signing.md), [`webhooks.md`](../architecture/webhooks.md)).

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

Under `tsc --strict`, a bucket or database naming a provider that is not a key of its `providers`
is an error, and so is a `deployment.default` naming no target.

- Level: unit

In `configuration.md` the links are written relative to it (`authorization.md`, `signing.md`,
`webhooks.md`). The paragraph under `### The loader's rules` in `configuration.md` then reads
"applies LDR-1 to LDR-14, LDR-22, LDR-23 and the agent rules …".

#### HST-6 · The config's data (`host.md`)

These members are read from the manifest on every access, never copied: `authorization`, `security`,
`webhooks` (`{}` when absent), `cookieName` (`authentication.cookieName`), `agents`
(`authentication.agents`, unresolved, `{}` when absent), `defaultBucket`, `pathDelimiter`
(`storage.pathDelimiter`, `'|->'` when absent), `buckets` and `databases` (their names in key
order), `collections` (every collection of every database, databases in key order, collections in
array order), and `authenticationProviderKeys` (in key order). Reading them constructs nothing.

- Level: unit

#### ACT-1 · What is recorded (`activity.md`)

With a logging provider configured (LOG-4), each operation in this table writes an entry
with its action and target, whether a person reaches it in the admin interface or an agent through
`/mcp`. Names are as the operation receives them; a target member a table cell lists in brackets is
an array.

| Action | Target | Operations |
| :-- | :-- | :-- |
| `component.register` | `{ component, name }` on `succeeded`; `{ name }` on `failed` | `components.md` CMP-6, `agent-access.md` TOL-3 |
| `component.header.save` | `{ component }` | CMP-8, TOL-4 |
| `component.source.save` | `{ component }` | SRC-4, TOL-5 |
| `component.undo`, `component.redo` | `{ component, part }`, `part` `header` or `source` | HIS-1 |
| `component.publish` | `{ component }` | PUB-1, TOL-6 |
| `component.delete` | `{ component }` | CMP-9, TOL-7 |
| `page.create` | `{ page }` | PGE-2, TOL-9 |
| `page.edit` | `{ page, node }` | PGE-4, PGE-5, PGE-12, TOL-10 to TOL-13 |
| `page.preview-url` | `{ page }` | PGE-6, TOL-14 |
| `page.webhook-urls` | `{ page }` | PGE-18, TOL-30 |
| `page.undo`, `page.redo` | `{ page }` | PGE-7 |
| `page.build` | `{ page }` | TRE-1, TRE-6, TOL-15 |
| `page.delete` | `{ [pages] }` | PGE-8, TOL-15 |
| `document.create` | `{ collection, document }` on `succeeded`; `{ collection }` on `failed` | `collections.md` DOC-5, TOL-21 |
| `document.update` | `{ collection, document }` | DOC-5, TOL-22 |
| `document.delete` | `{ collection, [documents] }` | DOC-6, DOC-7, TOL-23 |
| `storage.upload` | `{ bucket, [items] }` | `storage.md` BRW-6, TOL-26 |
| `storage.create-directory` | `{ bucket, directory }` | BRW-7, TOL-28 |
| `storage.move` | `{ bucket, [items], destination }` | BRW-8, BRW-9, TOL-27, TOL-28 |
| `storage.delete` | `{ bucket, [items] }` | BRW-10, TOL-27, TOL-28 |
| `role.create`, `role.update`, `role.delete` | `{ role }` | `authorization.md` ROL-5, ADM-2 |
| `account.create`, `account.update`, `account.delete` | `{ account }` | ADM-3, ENF-3 |
| `agent.create`, `agent.update`, `agent.token`, `agent.revoke` | `{ agent }` | AGT-3 |
| `policy.update` | `{}` | `signing.md` POL-2, written from the security screen |
| `key.rotate` | `{}` | KEY-3 |
| `key.revoke` | `{ key }` | KEY-4 |
| `webhooks.settings.update` | `{}` | `webhooks.md` HKS-5 |
| `webhooks.resend` | `{ delivery }` | `webhooks.md` DLV-3, HKS-6 |
| `webhooks.delete` | `{ delivery }` | `webhooks.md` DLV-4, HKS-6 |
| `session.sign-in`, `session.sign-out`, `mcp.token-refused` | ACT-3, ACT-7 | |
| `permission.denied` | ACT-4 | |

`items` are object names, and directory names ending in `/`. A `page.edit` `node` is the node edited;
adding a child names the added node on `succeeded` and its parent on `failed`, and a target names no
`node` when the edit has none. A `storage.move` `destination` is the new name of the item for a
single item and the destination directory for a selection. `account` and `agent` are subjects,
`key` a key id, `delivery` a `deliveryId`. Nothing else writes an entry: not a read, a refresh of a
session, an automatic rotation or issuance of a key, root rotation (`signing.md` REG-5), the creation
of absent manifests or policy (`authorization.md` MAN-2, POL-1), a quarantine (MAN-3), or the
requests that send a page's events while it is built (`webhooks.md` DLV-1), which its `page.build`
covers. Without a logging provider, no operation writes anything and every operation behaves as it
would without this document.

- Level: unit, e2e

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

Building a page (`components.md` NJ6a), with what NJ6b adds when every URL is delivered:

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

And what NJ6c adds when a URL fails:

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
    G-->>U: built; a warning naming the URL and its reason, and /configuration/webhooks (TRE-6)
  end
```

### Types, signatures and messages

**`packages/config/src/webhooks.ts`** (exported from `@genoacms/config`):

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

**`packages/config/src/load/webhooks.ts`:** `webhookIssues(ctx: { config: Record<string, unknown> }):
ConfigIssue[]`, every issue with the code `config/invalid-webhooks`, in this order: `webhooks` not a
plain object (path `webhooks`, `must be an object`); then each own key in key order, an unknown one
(`webhooks.<key>`, `is not a webhook setting`) or one `webhookSettingRefusal` refuses
(`webhooks.<key>`, its message). Absent `webhooks` gives none.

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

`sendPageEvent` runs, stopping at the first failure: `governingPolicy()` (`securityPolicy/policy.server.ts`),
a throw answering `failEvery(urls, 'security-policy/unreachable: <message>')` and `{ ok: false }`
answering `failEvery(urls, 'security-policy/damaged')`; then `deliverySettings()`; then
`signPageEvent(body, deliveryId)`, a throw answering `failEvery(urls, 'unsigned: <message>')`; then
`deliverEvent(envelope, urls, settings, policy.policy.webhookOrigins, sleep)`. Neither the policy nor
the key is touched for an empty `urls`, which answers `{ delivered: [], failed: [] }`.

`deliverEvent` first keeps the first 16 distinct URLs of `urls` (`[...new Set(urls)]`), failing
each later one with `too-many-urls`, then checks each kept URL in turn: `isWebhookURL(url)` (`components/page/webhookURLs.ts`) false
is `invalid-url`, then `new URL(url).origin` not in `origins` is `origin-not-allowed: <origin>`;
neither sends anything nor throws. It then runs DLV-1's loop for every other URL at once
(`Promise.all`), with `deadline = Date.now() + budgetSeconds × 1000`, each attempt
`postEvent(url, body, min(attemptTimeoutSeconds × 1000, deadline − Date.now()))`, and stops without
calling `sleep` when `Date.now() + delay >= deadline`. `sleep` defaults to a `setTimeout` promise.
Both lists keep the order of `urls`. An `AbortSignal.timeout`
abort is `timeout`; a `TypeError` from `fetch` is `network: <cause message, or the error's>`. A
response's body is cancelled unread (`response.body?.cancel()`). `redirect: 'manual'` gives an
`opaqueredirect` response in browsers; in Node (undici) it gives the 3xx response itself; the reason
is `redirect <status>` either way, and `redirect 0` for an `opaqueredirect`.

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

`parseDeliveryRecord` answers the record only when every rule holds: `value` is a plain object whose
own keys are exactly `deliveryId`, `event`, `createdAt` and `outstanding`; `value.deliveryId` is a
string, `isDeliveryId` holds for it, and it equals the `deliveryId` argument; `value.event` is a plain
object whose own keys are exactly `event`, `page` and `treeDigest`, with `event === 'page.built'`,
`page` a non-empty string and `treeDigest` matching `/^[0-9a-f]{64}$/`; `createdAt` is an instant;
and `outstanding` is a non-empty array of plain objects whose own keys are exactly `url`, `reason`
and `at`, each a string, `at` an instant. A string is an **instant** when `Date.parse` does not answer
`NaN` for it and `new Date(value).toISOString()` equals it; the `NaN` check comes first, since
`toISOString` throws for an invalid date.

`listDeliveryRecords` lists `deliveryRecordsPath` (a listing that fails propagates), and reads each
file with `getInternalObjectStringVersioned`: `isNotFound` leaves the file out, any other failure
propagates. A file whose text `JSON.parse` refuses, or whose value `parseDeliveryRecord(value,
<name without .json>)` refuses, is `{ ok: false, name }`, with `deliveryId` set to the name without
`.json` when `isDeliveryId` holds for it.

`resendDelivery(id)`, in order:

1. `isDeliveryId(id)` false throws `WebhookError('webhooks/no-such-delivery', 'webhooks/no-such-delivery: <id>')`
   before any storage call.
2. `getInternalObjectStringVersioned(deliveryRecordPath(id))` gives `{ text, version }`; `isNotFound`
   throws the same `WebhookError`; any other failure propagates.
3. `JSON.parse(text)` inside `try`, then `parseDeliveryRecord(value, id)`; a `SyntaxError` or
   `undefined` throws `WebhookError('webhooks/unreadable-delivery', 'webhooks/unreadable-delivery: <id>')`.
   (`getInternalObjectJSONVersioned` is not used: it lets the `SyntaxError` escape.)
4. `outcome = await sendPageEvent(record.event, id, record.outstanding.map(entry => entry.url))`.
5. With `outcome.failed` empty: `current` is `(await getInternalObjectStringVersioned(path)).version`,
   or `undefined` when that read fails with `isNotFound`; `requireCurrent('delivery <id>', version,
   current)` (`components/conflict.ts`) throws `ConflictError` (`conflict/modified-since: …`) when they
   differ, a record gone included, and `UnversionedError` when the first read gave no version; then
   `deleteInternalObject(path)`, `isNotFound` there answered as success.
6. Otherwise: `writeConditionally(options => uploadInternalObjectJSON(path, { ...record, outstanding:
   outcome.failed.map(({ url, reason }) => ({ url, reason, at: now.toISOString() })) }, options),
   'delivery <id>', version)`, which throws `ConflictError` on a lost race.
7. Answers `outcome`.

A throw in step 5 or 6 comes after the requests were sent. The window between step 5's read and its
delete is WHF1's.

`deleteDelivery(id)` throws the same `WebhookError('webhooks/no-such-delivery', …)` when
`isDeliveryId(id)` is false, before any storage call, then `deleteInternalObject(deliveryRecordPath(id))`,
with `isNotFound` answered as success.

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

`readStoredSettings` reads with `getInternalObjectStringVersioned`, so a document that is not JSON
still has its version: `isNotFound` is `absent`; any other read failure is `unreachable` with the
error's message; a `SyntaxError` from `JSON.parse`, an envelope that does not verify or is of another
type, and a payload `parseStoredSettings` refuses are `damaged`, each with the version read.
`writeStoredSettings` uploads `sign('genoacms.webhookSettings.v1', settings, await
getCurrentSigningKey())` with
`{ ifAbsent: true }` when `version` is `undefined` or `''`, and `{ ifVersion: version }` otherwise. It
does not use `writeConditionally`, which throws `UnversionedError` for an empty version: an error for
which `isPreconditionFailed` holds, from either condition, becomes
`new ConflictError('webhook settings', version || 'none')`, so its message starts with
`conflict/modified-since:`; any other error propagates.

`declaredSettings` reads `host.webhooks` (`#lib/script/host.server.js`), the new member of HST-6,
added to the `Host` interface and `createHost` in `packages/config/src/host/index.ts` beside
`security`: `get webhooks () { return config.webhooks ?? {} }`.

**`packages/core/src/lib/script/webhooks/pageBuilt.server.ts`:**

```ts
/** TRE-6, DLV-2: nothing for an empty list. */
async function tellPageBuilt (page: string, urls: string[], tree: ReadablePageNode): Promise<DeliveryOutcome>
```

Order, for a non-empty `urls`: `newDeliveryId()`; body `{ event: 'page.built', page, treeDigest:
pageTreeDigest(tree) }`; `writePendingRecord(deliveryId, body, urls)`, a throw answering
`failEvery(urls, 'record-unwritten: <message>')` with nothing read, signed or sent, and no settling;
then `outcome = await sendPageEvent(body, deliveryId, urls)`, which reads the policy before the
settings and both before signing (DLV-1); then `settleRecord(record, outcome)`, which runs whatever
`outcome` holds, so a policy that could not be read or was damaged, and an envelope that could not be
signed, leave their reason on every URL of the record (DLV-2). `tellPageBuilt` never throws for any of
these. `resendDelivery` calls the same `sendPageEvent` with the record's event and `deliveryId`, and so
reads in the same order.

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

Each demands `config:webhooks:manage` with `requirePermission` before any storage call, and lets
`PermissionDeniedError` propagate. `readUserWebhookScreen` answers `{ ok: false, reason }` when
`readStoredSettings()` is `unreachable` (its reason) or `listDeliveryRecords()` throws (the error's
message), and otherwise `{ ok: true, value }`, `damaged` set to the reason of damaged stored settings,
whose `settings` then take nothing from them. It records nothing.

`saveUserWebhookSettings` runs in `recordResultChange(ctx, 'webhooks.settings.update', {}, …)`
(`activity/record.server.ts`), as `updateUserSecurityPolicy` does, so a refusal is recorded `failed`
with its reason's code. Inside: the permission; then it drops every member of `submitted` that is not
in `WEBHOOK_SETTINGS` or is declared (`declaredSettings()`); then the first remaining setting, in
`WEBHOOK_SETTINGS`' order, that `webhookSettingRefusal` refuses answers `{ ok: false, reason:
'webhooks/invalid-setting: <setting> <refusal>' }` with nothing written; then
`writeStoredSettings(remaining, version)`, a `ConflictError` answering `{ ok: false, reason:
error.message }`; any other error propagates.

`resendUserDelivery` runs in `recordChange(ctx, 'webhooks.resend', { delivery: deliveryId }, {
delivery: deliveryId }, …)`, and `deleteUserDelivery` in `recordChange(ctx, 'webhooks.delete', {
delivery: deliveryId }, { delivery: deliveryId }, …)`: both throw their refusals, which `recordChange`
records `failed`.

**Pages.** `packages/core/src/lib/script/components/page/webhookURLs.ts`:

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

`page.server.ts` adds `setWebhookURLs(name, version, urls)`, which reads the stored entry
(`readStoredPageEntry`) and saves `{ ...stored, webhookURLs: urls }` with `savePageEntry` (ND15), and
changes `generateReadablePageTree` to:

```ts
interface BuildOutcome { webhooks: DeliveryOutcome }
const generateReadablePageTree = async (page: PageEntry<boolean>, readHeader?: ComponentHeaderReader): Promise<BuildOutcome>
```

which uploads the tree, then returns `{ webhooks: await tellPageBuilt(page.name, page.webhookURLs ?? [], readableTree) }`.

`user.server.ts` adds:

```ts
/** PGE-18, PGE-10 */
const setUserWebhookURLs = async (ctx: AuthContext, name: string, version: string, urls: string[]): Promise<string | undefined>
```

in `recordChange(ctx, 'page.webhook-urls', { page: name }, { page: name }, …)`: `requirePermission(ctx,
'pages:read')`, `requirePermission(ctx, 'pages:publish')`, then `governingPolicy()`; a damaged policy
throws `PageEditError('security-policy/damaged', 'security-policy/damaged: <reason>')`; a refusal of
`webhookURLsRefusal` throws `PageEditError(code, message)`; then `setWebhookURLs`.

**Routes.** `[nodeUid]/+page.server.ts` adds:

```ts
changeWebhookURLs: async ({ request, params, locals }) => {
  // urls: JSON.parse of the field; not a string array → fail(400, { reason: 'pages/invalid-webhook-urls' })
  // missing urls or version → fail(400, { reason: 'no-diff' })
  // setUserWebhookURLs; errors through answerFor (PageEditError → 400, conflict → 409)
}
```

and `buildTree` returns `generateUserReadablePageTree`'s `BuildOutcome`, so `updateAndGenerateTree`
answers `{ webhooks }`. In `NodeEditor.svelte`, `enhanceAction` gains an optional fifth parameter
`warningOf?: (data: unknown) => string | undefined`: on success, after `invalidate(pageEditorData)`
when `reload`, a string it answers is toasted with `toastWarning` instead of `toastSuccess(succeeded)`.
`build-form` takes its own `enhanceBuild = sendingCurrentNode(enhanceAction('Saving', 'Saved', 'Error
saving', true, webhookWarning))`, so it still sends the current node and re-fetches the editor, and
still toasts `Saved` when every URL was delivered or there were none; `webhookWarning` answers
TRE-6's text when `data.webhooks.failed` is non-empty, `<sent>` being `delivered.length +
failed.length`, and `undefined` otherwise. `update-form` keeps `enhanceUpdate`.

`[pageName]/+layout.server.ts`'s `editorData` drops `webhookURLs` from `page` unless
`hasPermission(ctx, 'pages:publish')`. `+layout.svelte` adds, in the right snippet,
`<PermissionGate permission="pages:publish"><UpdateWebhookURLs urls={data.page.webhookURLs ?? []} /></PermissionGate>`.
`UpdateWebhookURLs.svelte` is a button (`aria-label="Webhooks"`, icon `bi bi-broadcast`) opening
`<Modal title="Webhook URLs">` with the list (each `<code>` and `Remove`), an `Input` with `Add`, a
hidden `urls` field holding `JSON.stringify(list)`, the hidden `version`, and `Save` posting
`?/changeWebhookURLs`; success toasts `Webhook URLs saved` and invalidates `pageEditorData`, a
failure toasts the reason. Svelte 5 runes only, the list as `$state` seeded on open, no `$effect`.

**MCP.** `registry.server.ts`: `tool('set_webhook_urls', 'Sets the webhook URLs of a page.',
object({ page: identifier, version, urls: { type: 'array', items: text } }, ['page', 'version',
'urls']), pages.setWebhookUrls)`. The input schema carries no `maxItems`: the protocol layer would
then answer a 17th URL with `tools/invalid-arguments` before the tool runs (`mcp/protocol.ts`), and
TOL-30 answers it with PGE-18's `pages/too-many-webhook-urls: at most 16`. `pages.server.ts`:
`setWebhookUrls` returns `{ version }`;
`getPage` adds `webhookURLs` when `hasPermission(ctx, 'pages:publish')`; `buildPage` returns
`{ built: page, ...(await generateUserReadablePageTree(…)) }`.

**Screen.** `/configuration/webhooks/+page.server.ts`: `load` calls `readUserWebhookScreen(ctx)` and
answers `error(503, result.reason)` when `!result.ok`, as the security screen's `load` does, and
`result.value` otherwise; a `PermissionDeniedError` propagates to the boundary. Actions, through
`withPermissionActions`: `save` builds `submitted` from `WEBHOOK_SETTINGS` alone, never from the
form's keys: for each setting, `form.get(setting)` that is `null` leaves it out; one that is a string
whose `trim()` is `''` leaves it out too, so the stored settings no longer hold it; one that is not
a string is `Number.NaN`; any other string is `Number(field)`, so a non-numeric field is refused by
`webhookSettingRefusal` (`NaN` is not an integer) and is never 0. With
`version` (the string, `''` when the form sent none), it answers `{ success: true }` or `fail(409, {
reason })`. `resend` reads `deliveryId`; empty → `fail(400, { reason: 'webhooks/delivery-id-required'
})`; a `WebhookError` or a `ConflictError` → `fail(409, { reason: error.message })`; otherwise `{
delivered, failed }`. `delete` reads `deliveryId` as `resend` does; a `WebhookError` → `fail(409, {
reason: error.message })`; otherwise `{ deleted: true }`. Any other error propagates. `DeliverySettings.svelte` takes the props `{ settings, damaged, version }` (`WebhookScreen`'s members) and `FailedDelivery.svelte` the prop `{ delivery }`, one `ListedRecord`. `FailedDelivery.svelte`
renders `Resend` and `Delete` for `{ ok: true }`, and for `{ ok: false }` the name with `unreadable`,
no `Resend`, and `Delete` exactly when `deliveryId` is set. The page shows HKS-4 to HKS-6's texts
exactly.

**Security screen.** `OriginList.svelte` takes, besides `origins` and `maximum`, the props `name`,
`label`, `empty` and `fullNote`, whose defaults keep today's list exactly: `fetchOrigins`, `Allowed
origins`, today's empty text, and `Each one travels inside every published component.`, the sentence
after `<maximum> origins is the maximum.`. The hidden field is named `name`, and the draft input's
`id`, which the `Label`'s `for` names, is `` `${name}-draft` ``, so two lists on one page never share
an id. `+page.svelte` renders a second one with `name="webhookOrigins"`, `label="Webhook origins"`,
`empty="Empty, which permits nothing. No page webhook can be sent until an origin is added here."`
and `fullNote=""`. `+page.server.ts`'s `submitted` adds `webhookOrigins:
originsFrom(form.get('webhookOrigins'))`, and `load` returns `maxWebhookOrigins:
MAX_WEBHOOK_ORIGINS`.

**SDK.** `packages/sdk/src/verify/pageEvent.ts`:

```ts
const PAGE_EVENT_DOCUMENT = 'genoacms.pageWebhook.v1'
interface PageEvent { event: 'page.built', deliveryId: string, page: string, treeDigest: string, sentAt: string }
/** VFY-4: `page-event-malformed: <what>`, <what> naming the first member that fails, in EVT-1's order, or `unexpected member <name>`. */
function readPageEvent (payload: JsonValue): Read<PageEvent>
/** EVT-2 */
function pageTreeDigest (tree: ReadablePageNode): string
```

`Verifier.pageEvent(candidate: unknown): Promise<Verdict<PageEvent>>` is `verifyDocument(candidate,
PAGE_EVENT_DOCUMENT)` then `readPageEvent`. `deliveryId` must match
`/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`, `treeDigest`
`/^[0-9a-f]{64}$/`, `sentAt` a string for which `Date.parse` is not `NaN` and
`new Date(sentAt).toISOString()` returns it unchanged (the `NaN` check first, so an invalid date is
refused, never thrown), `page` a non-empty string.

## Non-goals

- An event when a page is deleted, or for any change but a build; an event when a component is
  published (WHU1).
- A queue, retries after the build's request ends, a scheduled resend, or any background work
  (WHU4).
- Resending from the page editor, or by an agent (WHU5).
- A shared secret, HMAC header or any authentication of the receiver beyond the signature.
- Signing the delivery record or the page entry (WHD7).
- Checking that a resolved address of a listed host is public: the origin list is the boundary
  (WHU2); DNS is not consulted.
- Changing `components.md` PGE-6 or the preview URL's permission.

## Tests

Every test is written first, marked `it.fails`, by a session that has not seen the code (WORKFLOW
§8.2). Unit tests that need HTTP start a `node:http` server on `127.0.0.1`, port 0, in the test
process; none mocks `fetch`.

**`@genoacms/internal`**

- `packages/internal/src/authorization/permissions.test.js` (unit) › `GRT-1: config:webhooks:manage is the twentieth permission, configuration-scoped to the instance`: given the vocabulary, when listed, then it has 20 permissions and `config:webhooks:manage` is `{ domain: 'configuration', scope: 'instance' }`.

**`@genoacms/config`**

- `packages/config/src/host/host.test.ts` (unit) › `HST-6: webhooks is the manifest's stanza, or {} when absent`: given a manifest with `webhooks: { attempts: 2 }` and one without, when `host.webhooks` is read, then `{ attempts: 2 }` and `{}`; changing the manifest's stanza after construction changes what is read.
- `packages/config/src/load/loader.test.ts` (unit) › `LDR-23: a webhooks stanza within the bounds loads`: given `webhooks: { attempts: 5, budgetSeconds: 1 }`, when loaded, then no issue, and the manifest carries the stanza.
- same file › `LDR-23: a webhooks stanza that is not an object, has an unknown member or a value out of bounds is refused`: given `webhooks: 3`, then `{ budget: 10 }`, then `{ attempts: 0 }`, `{ attempts: 2.5 }` and `{ backoffMilliseconds: 10001 }`, when loaded, then the issues are `config/invalid-webhooks` at `webhooks` (`must be an object`), at `webhooks.budget` (`is not a webhook setting`), and at each setting (`must be an integer from 1 to 5`, …, `from 0 to 10000`).

**`@genoacms/core`, security policy**

- `packages/core/src/lib/script/securityPolicy/policy.test.ts` (unit) › `POL-1: webhookOrigins is bounded as fetchOrigins is`: given payloads whose `webhookOrigins` has 65 origins, `https://a.test/path`, `ftp://a.test`, one origin twice, or is the string `https://a.test`, when parsed, then each is refused naming `policy.webhookOrigins`; with 64 distinct origins it is accepted. Given a payload with `['https://a.test']`, when parsed and the payload's array is then pushed to, then the policy still holds `['https://a.test']`. Given a payload without `webhookOrigins`, when parsed with defaults holding `['https://hooks.test']`, then the policy holds them; when parsed without defaults, `[]`.
- `packages/core/src/lib/script/securityPolicy/policy.server.test.ts` (unit) › `POL-1: a stored policy without webhookOrigins takes the stanza's`: given a stored, root-signed v2 policy without `webhookOrigins` and `host.security.webhookOrigins: ['https://hooks.test']`, when the governing policy is read, then it is trusted and `webhookOrigins` is `['https://hooks.test']`; with no stanza value, `[]`.
- `packages/core/e2e/securityPolicy.test.ts` (e2e) › `POL-1: the security screen saves the webhook origins`: given an administrator on `/configuration/security`, when `https://hooks.example` is added under `Webhook origins` and saved, then after a reload the list shows it and `Allowed origins` is unchanged.

**`@genoacms/core`, the event and delivery**

- `packages/core/src/lib/script/webhooks/event.test.ts` (unit) › `EVT-1: a page event is a genoacms.pageWebhook.v1 envelope with exactly the five members`: given a body and a delivery id, when signed with a stubbed current key (a real ML-DSA-65 key pair), then the envelope verifies with core's `verify` under that type, and its payload has exactly `event`, `deliveryId`, `page`, `treeDigest`, `sentAt`, `sentAt` the injected time's `toISOString()`.
- same file › `EVT-1: two signings of one delivery share the deliveryId and differ in sentAt`: when `newDeliveryId()` runs twice, then both are lowercase version 4 UUIDs and differ; given one body and id, when signed at two times, then both payloads carry the id and different `sentAt`.
- same file › `EVT-2: the tree digest is the SHA-256 of the tree's canonical form, in hex`: given a tree whose members are written in two key orders, when digested, then both give the same 64 lowercase hex characters, equal to SHA-256 of the RFC 8785 text written out in the test.
- `packages/core/src/lib/script/webhooks/delivery.server.test.ts` (unit) › `EVT-3: an event is one POST of the envelope as JSON`: given a receiver answering 204, when delivered, then it received one `POST` with `content-type: application/json` and a body that parses to the envelope, and the URL is `delivered`.
- same file › `EVT-3: a redirect is a failure and is not followed`: given a receiver answering 302 to a second receiver, when delivered with `attempts: 1`, then the URL fails with `redirect 302` and the second receiver got nothing.
- same file › `EVT-3: other statuses, silence and a refused connection fail with their reasons`: given receivers answering 500, never answering (`attemptTimeoutSeconds: 1`), and a closed port, when delivered with `attempts: 1`, then the reasons are `status 500`, `timeout` and one starting with `network: `.
- same file › `DLV-1: a URL is retried until it answers 2xx, waiting backoff then twice it`: given a receiver failing twice then answering 200, `attempts: 3`, `backoffMilliseconds: 100` and an injected `sleep` recording its argument, when delivered, then 3 requests arrived, the URL is `delivered`, and the waits were 100 and 200; given a receiver always answering 503 and the same settings, when delivered, then it received 3 requests, `sleep` was called twice, and the URL fails with `status 503`.
- same file › `DLV-1: no attempt starts after the budget`: given a receiver that never answers, `attempts: 5`, `attemptTimeoutSeconds: 30`, `budgetSeconds: 1`, when delivered, then it ends within 1.5 s, with one request received and `timeout`.
- same file › `DLV-1: every URL is sent at once`: given two receivers each answering after 800 ms, `budgetSeconds: 1`, when delivered, then both are `delivered`.
- same file › `DLV-1: when the next wait would reach the budget, it stops at once`: given a receiver answering 500 at once, `attempts: 5`, `backoffMilliseconds: 10000`, `budgetSeconds: 1` and an injected `sleep` recording its calls, when delivered, then it ends within 500 ms, with one request received, `sleep` never called, and the URL failing with `status 500`.
- same file › `DLV-1: a page is told at most 16 distinct URLs`: given 18 URLs of a listed origin, the second equal to the first, when delivered, then each of the first 16 distinct URLs got one request, the 17th distinct one got none and fails with `too-many-urls`, and the first URL appears once in the answer.
- same file › `DLV-1: an origin the policy does not list is sent nothing`: given only receiver A's origin listed, when delivered to A and B, then A is `delivered`, B fails with `origin-not-allowed: <B's origin>` and received nothing, and the lists keep the order given.
- same file › `DLV-1: a URL breaking PGE-18's rules is sent nothing and fails with invalid-url, before its origin is checked`: given only the receiver's origin listed, a second receiver whose origin is not listed, and the URLs `not a url`, `ftp://127.0.0.1:<port>/h`, `http://user:pw@127.0.0.1:<port>/h`, `http://127.0.0.1:<port>/` followed by 2049 − its length characters (`<port>` the second receiver's), and the first receiver's URL, when delivered, then it resolves, the first four fail with `invalid-url`, not `origin-not-allowed`, in the order given, the second receiver got nothing, and the first got exactly one request, which is `delivered`.
- `packages/core/src/lib/script/webhooks/pageBuilt.server.test.ts` (unit) › `DLV-1, DLV-2: an unreadable or damaged policy, or an unavailable key, sends nothing, and the record keeps the reason`: given in turn storage failing the policy read, a damaged policy, and a readable policy with a current key that cannot be loaded, when a page's event is told to a listening receiver, then the receiver got nothing, every URL fails with a reason starting `security-policy/unreachable: `, equal to `security-policy/damaged`, and starting `unsigned: `, and the record lists each URL with that reason.
- same file › `DLV-1: the policy is read before anything is signed`: given a damaged policy and a current key that cannot be loaded, when told, then every URL fails with `security-policy/damaged`, and the key was never asked for (spy count 0).
- `packages/core/src/lib/script/webhooks/records.server.test.ts` (unit, memory storage honoring preconditions) › `DLV-2: the record lists every URL as pending before the first request`: given a receiver that reads the record from storage when it is called, when a page's event is told, then the record it read lists both URLs with reason `pending`.
- same file › `DLV-2: a delivery that reached every URL leaves no record, and one that did not keeps only its failures`: given one receiver answering 200 and one 503, when told, then the record holds only the second, with `status 503`; given both 200, then no record exists.
- same file › `DLV-2: a record that cannot be written sends nothing`: given storage refusing the record's write, when told, then no receiver got a request and every URL fails with `record-unwritten: <message>`.
- same file › `DLV-2: a record that cannot be settled leaves the answer as it is`: given storage refusing the delete, when told with a receiver answering 200, then the answer is `delivered`, the record still lists the URL as `pending`, and `console.warn` got DLV-2's message.
- same file › `DLV-3: a resend signs the same event and deliveryId with a new sentAt, to the record's URLs only`: given a record with one outstanding URL, when resent, then the receiver got an envelope whose payload equals the record's event and id with a `sentAt` later than `createdAt`, and the record is gone.
- same file › `DLV-3: a resend that fails again keeps the record with the new reasons and its createdAt`: given a receiver answering 500, when resent, then the record lists the URL with `status 500` and the same `createdAt`.
- same file › `DLV-3: an absent, unreadable or changed record is refused`: given no record, a file holding `not json`, a file holding `{}`, a well-formed record whose `deliveryId` differs from its file's name, one whose `outstanding` is `[]`, and a record rewritten between the read and the write (storage stub bumping the version), when resent, then the errors are `webhooks/no-such-delivery: <id>`, `webhooks/unreadable-delivery: <id>` four times, and one starting with `conflict/modified-since:`; in the last case the requests were sent and the rewritten record is unchanged.
- same file › `DLV-3: an id that is not a version 4 UUID is refused before anything is read`: given `../security/policy`, `junk` and an uppercase UUID of an existing record, when resent, then each throws `webhooks/no-such-delivery: <id>`, storage was not read (spy count 0), and no receiver got a request.
- same file › `DLV-3: a resend that delivered everywhere does not delete a record changed or gone since it was read`: given a receiver answering 200 that, when called, rewrites the record through storage, and then one that deletes it, when resent, then each fails with an error starting `conflict/modified-since:` after the request arrived; the rewritten record is unchanged, and the deleted one is still absent.
- same file › `DLV-4: deleting removes the record and sends nothing`: given a record with one outstanding URL and a receiver, when deleted, then no record is left and the receiver got no request.
- same file › `DLV-4: an unreadable file is deleted too, and an absent one is not an error`: given a file `<uuid>.json` holding `{}`, when deleted, then it is gone; given no file for a UUID, when deleted, then it resolves and storage is unchanged.
- same file › `DLV-4: an id that is not a version 4 UUID touches nothing`: given `../security/policy`, `junk` and an uppercase UUID of an existing record, when deleted, then each throws `webhooks/no-such-delivery: <id>` and storage is unchanged.
- same file › `DLV-3: a resend checks the origins again`: given a record whose URL's origin is no longer in the policy, when resent, then nothing is sent and the record keeps the URL with `origin-not-allowed: <origin>`.

**`@genoacms/core`, settings**

- `packages/core/src/lib/script/webhooks/settings.test.ts` (unit) › `HKS-1: each setting is refused outside its bounds or when not an integer`: given each setting at min − 1, max + 1 and 1.5, when parsed as stored settings, then each is refused with `webhooks/invalid-setting: <setting> must be an integer from <min> to <max>`; at min and max it is accepted.
- same file › `HKS-2: a declared setting wins, a stored one fills, a default completes`: given declared `{ attempts: 1 }` and stored `{ attempts: 5, budgetSeconds: 60 }`, when effective, then `{ attempts: 1, budgetSeconds: 60, attemptTimeoutSeconds: 5, backoffMilliseconds: 1000 }`.
- `packages/core/src/lib/script/webhooks/settings.server.test.ts` (unit) › `HKS-3: stored settings are a signed genoacms.webhookSettings.v1 document`: given settings written by `writeStoredSettings`, when the object is read raw, then it is an envelope of that type that verifies, and `readStoredSettings` answers them with a version.
- same file › `HKS-3: damaged or unreachable settings fall back to the declared ones and the defaults, with a warning`: given a stored object that is not JSON, one signed as another type, one with a member `foo`, and storage failing the read with a non-not-found error, when `deliverySettings()` runs, then each answers the declared settings completed by the defaults and logs HKS-3's warning with its reason.
- same file › `HKS-5: an empty version writes only where nothing is stored, and a lost race of either condition is a conflict`: given nothing stored, when `writeStoredSettings` runs twice with version `''` and then once with `undefined`, then the first resolves, and the second and third throw an error starting `conflict/modified-since:` (not `storage/unversioned`), leaving the first's document; given a stored version and a write with an older one, the same error.

**`@genoacms/core`, the screen**

- `packages/core/src/lib/script/webhooks/user.server.test.ts` (unit) › `HKS-4, ENF-3: the screen and its actions need config:webhooks:manage`: given a principal with every other permission, when `readUserWebhookScreen`, `saveUserWebhookSettings`, `resendUserDelivery` and `deleteUserDelivery` run, then each throws `PermissionDeniedError` before any storage call (spy count 0).
- same file › `HKS-4: a declared setting is marked declared with its declared value`: given declared `{ budgetSeconds: 7 }` and stored `{ budgetSeconds: 60 }`, when read, then `budgetSeconds` is `{ value: 7, declared: true }` and the others `declared: false`.
- same file › `HKS-4: damaged stored settings give their reason, the declared values and the defaults, and their version`: given declared `{ budgetSeconds: 7 }` and a stored signed document with a member `foo`, when read, then `{ ok: true }` with `damaged` naming `foo`, the settings `budgetSeconds` 7 declared and the others at their defaults, and `version` the stored document's.
- same file › `HKS-4, HKS-6: unreachable settings or an unlistable deliveries directory answer not ok`: given storage failing the settings read with a non-not-found error, then failing the listing of `.genoacms/webhooks/deliveries/`, when read, then each is `{ ok: false, reason }` carrying the storage error's message.
- same file › `HKS-5: saving stores exactly the settings that are not declared`: given declared `{ attempts: 1 }`, when saved with `{ attempts: 4, budgetSeconds: 30 }`, then the stored payload is `{ budgetSeconds: 30 }`.
- same file › `HKS-5: an out-of-bounds value or a stale version writes nothing`: given `budgetSeconds: 500`, then a version older than the stored one, when saved, then `{ ok: false }` with `webhooks/invalid-setting: budgetSeconds …` and one starting with `conflict/modified-since:`, and the stored object is unchanged.
- same file › `HKS-5: saving replaces damaged settings, and a first save loses to one that landed first`: given a stored object that is not JSON and its version, when saved with that version and `{ attempts: 2 }`, then `{ ok: true }` and the stored document verifies with the payload `{ attempts: 2 }`; given nothing stored, when two saves run with version `''`, then the first is `{ ok: true }`, the second `{ ok: false }` with a reason starting `conflict/modified-since:`, and the stored payload is the first's.
- same file › `ACT-1, DLV-4: deleting a delivery is recorded`: given a logging stub, when deleted, then an entry `webhooks.delete` `{ delivery: <id> }`.
- `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts` (unit) › `HKS-6, DLV-4: delete answers deleted, and refuses a missing or malformed id`: given no `deliveryId`, then 400 `webhooks/delivery-id-required`; given `junk`, then 409 `webhooks/no-such-delivery: junk`; given a record's id, then `{ deleted: true }` and the record is gone.
- `packages/core/src/lib/script/webhooks/user.server.test.ts` › `ACT-1: saving the settings and resending are recorded, a refused save as failed`: given a logging stub, when saved, saved with `budgetSeconds: 500`, and resent, then entries `webhooks.settings.update` `{}` `succeeded`, `webhooks.settings.update` `{}` `failed` with the code `webhooks/invalid-setting`, and `webhooks.resend` `{ delivery: <id> }` `succeeded` are written.
- `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts` (unit) › `HKS-6: resend answers its outcome, and refuses a missing or unknown delivery`: given no `deliveryId`, then an unknown one, then a record whose receiver answers 200, when `resend` runs, then 400 `webhooks/delivery-id-required`, 409 `webhooks/no-such-delivery: <id>`, and `{ delivered: [<url>], failed: [] }`.
- same file › `HKS-4: unreachable stored settings answer 503`: given storage failing the settings read, when `load` runs, then it throws a 503 carrying the reason.
- same file › `HKS-6: a deliveries directory that cannot be listed answers 503`: given storage failing the listing, when `load` runs, then it throws a 503 carrying the reason.
- same file › `HKS-6: records list newest first, then each unreadable file by its name, with its deliveryId only when named by one`: given records created at t1 < t2, a file `junk.json`, and a file `<uuid>.json` holding `{}`, when `load` runs, then `deliveries` is t2, t1, then `{ ok: false, name: '<uuid>.json', deliveryId: '<uuid>' }` and `{ ok: false, name: 'junk.json' }` with no `deliveryId` member.
- same file › `HKS-5: a blank field restores the default, a non-numeric one is refused`: given stored `{ backoffMilliseconds: 500, attempts: 4 }`, when `save` runs with `backoffMilliseconds=` (blank) and `attempts=4`, then the stored settings are `{ attempts: 4 }` and the screen shows `backoffMilliseconds` 1000; when it runs with `attempts=abc`, then 409 `webhooks/invalid-setting: attempts must be an integer from 1 to 5` and nothing changes.
- `packages/core/src/routes/(admin)/configuration/webhooks/DeliverySettings.browser.test.ts` (unit, browser) › `HKS-4: damaged settings show their reason, and a declared setting is locked`: given `damaged: 'settings have unexpected fields: foo'` and `budgetSeconds` declared at 8, when mounted, then the card shows `The stored settings could not be read: settings have unexpected fields: foo. Delivery uses genoa.config and the defaults until they are saved here.`, `Budget (seconds)` shows 8 with `Set in genoa.config` and no input named `budgetSeconds`, and the other three are inputs.
- `packages/core/src/routes/(admin)/configuration/webhooks/FailedDelivery.browser.test.ts` (unit, browser) › `HKS-6: an unreadable file offers Delete only when named by a deliveryId, and never Resend`: given `{ ok: false, name: '<uuid>.json', deliveryId: '<uuid>' }`, then `{ ok: false, name: 'junk.json' }`, then a record, when each is mounted, then the first shows `unreadable` and `Delete` but no `Resend`, the second `unreadable` with neither button, and the record its page, event, `deliveryId`, `createdAt`, each URL with its reason, `Resend` and `Delete`.

**`@genoacms/core`, pages**

- `packages/core/src/lib/script/components/page/webhookURLs.test.ts` (unit) › `PGE-18: a list breaking a rule is refused with the first rule's reason`: given 17 URLs, a URL twice, `https://user:pw@a.test/h`, `ftp://a.test/h`, a URL of 2049 characters, `not a url`, and `https://b.test/h` with only `https://a.test` listed, when checked, then the reasons are, in that order of rules, `pages/too-many-webhook-urls: at most 16`, `pages/duplicate-webhook-url: <url>`, `pages/invalid-webhook-url: <url>` (three times, and for `not a url`), `pages/webhook-origin-not-allowed: https://b.test`; a list of 16 listed URLs and `[]` are accepted.
- `packages/core/src/lib/script/components/page/pages.test.ts` (unit) › `PGE-18, PGE-1: setting webhook URLs writes only webhookURLs, conditionally, without a step`: given an entry with history depth 2 and a node whose component has no header, when URLs are set with its version, then the stored entry differs only in `webhookURLs` and `lastModified`, history depth is still 2; with an older version it fails `conflict/modified-since:` and writes nothing.
- same file › `PGE-18: a damaged policy refuses setting webhook URLs`: given a damaged policy, when set, then it fails with a message starting with `security-policy/damaged:` and writes nothing.
- same file › `TRE-6: building tells every webhook URL once the tree is written`: given an entry listing a receiver answering 200, when built, then the receiver got a `page.built` event for the page whose `treeDigest` is the digest of the stored tree's payload, the tree was written before the request arrived, and the answer is `{ webhooks: { delivered: [<url>], failed: [] } }`.
- same file › `TRE-6: a failed webhook does not fail the build`: given a receiver answering 503, when built, then the build resolves, the tree is stored, and `failed` is `[{ url, reason: 'status 503' }]`.
- same file › `TRE-6: a page without webhook URLs is told nothing and writes no record`: given an entry without `webhookURLs`, when built, then the answer is `{ webhooks: { delivered: [], failed: [] } }` and `.genoacms/webhooks/deliveries/` is empty.
- same file › `TRE-6: a build that fails sends nothing`: given a slot under its `minItems` and a listening receiver, when built, then it fails with `pages/slot-under-minimum:` and the receiver got nothing.
- `packages/core/src/lib/script/components/page/user.server.test.ts` (unit) › `PGE-10, PGE-18: setting webhook URLs needs pages:read and pages:publish`: given principals without either, when `setUserWebhookURLs` runs, then each is denied before any read; with both and without `pages:content_edit`, it succeeds.
- `packages/core/src/routes/(admin)/components/pages/actions.test.ts` (unit) › `PGE-18: changeWebhookURLs answers its refusals`: given no `urls`, `urls=not-json`, `urls=[1]`, and an origin not listed, when the action runs, then 400 `no-diff`, `pages/invalid-webhook-urls` twice, and `pages/webhook-origin-not-allowed: <origin>`.
- same file › `PGE-18: the editor's data has webhook URLs only for pages:publish`: given an entry with URLs, when the layout loads for a principal with `pages:read` alone and for one with `pages:publish`, then the first's `page` has no `webhookURLs` member and the second's has the list.
- same file › `TRE-6: updateAndGenerateTree answers the webhooks outcome`: given a receiver answering 500, when the action runs, then its data is `{ webhooks: { delivered: [], failed: [{ url, reason: 'status 500' }] } }`.
- `packages/core/src/lib/script/mcp/tools/pages.test.ts` (unit) › `TOL-30: set_webhook_urls sets the URLs and returns the new version, with PGE-18's refusals`: given an agent with `pages:read` and `pages:publish`, when it sets a listed URL, then `{ version }` and `get_page` shows it; an unlisted origin fails with `pages/webhook-origin-not-allowed: <origin>`; the page's history depth is unchanged.
- same file › `TOL-8: get_page shows webhookURLs only to an agent holding pages:publish`: given two agents, when each gets the page, then only the publisher's view has `webhookURLs`.
- same file › `TRE-6: build_page answers built and webhooks`: given a page without URLs, when built, then `{ built: <page>, webhooks: { delivered: [], failed: [] } }`.
- `packages/core/src/lib/script/mcp/tools/components.test.ts` (unit) › `TOL-17: set_webhook_urls needs pages:read and pages:publish`: added as a row of the existing table-driven test.
- `packages/core/src/lib/script/agents/ceiling.test.ts` (unit) › `AGT-5: a role granting config:webhooks:manage exceeds the ceiling`: given such a role, when checked, then it exceeds.
- `packages/core/evidence/permissionMatrix.test.ts` (unit) › `$roleName $operation → allowed=$expected`, for the five new operations: given each role of the matrix, when the operation runs, then it is allowed exactly when the role lists it: `setUserWebhookURLs` for `Publisher`, the four webhook operations for `WebhookAdministrator`, and every one for `SuperAdmin`.
- same file › `covers every export of the webhooks service`: given `webhooks/user.server.ts`'s exports, then each is a matrix operation.
- same file › `refuses a principal with no grants at RFC-0065's service functions`: given `Nobody`, when each of the five runs, then each is denied.
- same file › `is permitted there too`: given a Tier-1 declared administrator, when each of the five runs, then none is denied.
- `packages/core/src/lib/script/activity/services.server.test.ts` (unit) › `ACT-1: setting webhook URLs is recorded as page.webhook-urls`: given a logging stub, when set, then an entry `page.webhook-urls` `{ page }` `succeeded`; when refused for an origin, `failed`.

**`@genoacms/sdk`**

- `packages/sdk/src/verify/pageEvent.test.ts` (unit) › `VFY-4: a payload breaking EVT-1 is refused as malformed`: given payloads missing each member in turn, with `event: 'page.deleted'`, a `deliveryId` in upper case, a 63-character digest, `sentAt: '2026-12-13'`, and an extra member `tree`, when read, then each is refused with `page-event-malformed: ` naming it.
- same file › `VFY-4, EVT-2: pageTreeDigest equals core's digest of the same tree`: given the tree fixture core's `event.test.ts` digests and its expected hex, when digested, then equal.
- `packages/sdk/src/verify/client.test.ts` (unit) › `WHJ3a, VFY-4, EVT-2: a receiver verifies the event, fetches the tree it names and matches its digest`: given a source serving the registry, a signed page tree for `home` (as the `TRD-2` tests sign one), and an event for `home` signed by the same subordinate key whose `treeDigest` is `pageTreeDigest` of that tree's payload, when `verifier.pageEvent(event)`, then `verifier.pageTree(value.page)`, then `pageTreeDigest(tree.value)` run in that order, then the event is `{ valid: true }`, the tree is `{ valid: true }`, and the digest equals the event's `treeDigest`; given the source then serving a tree built again with another value, the same walk answers a digest that differs.
- `packages/sdk/src/verify/client.test.ts` (unit) › `WHJ3b, VFY-4: verifier.pageEvent verifies the envelope and reads the event, and refuses a forged one`: given a registry with one subordinate key and an event signed by it, when verified, then `{ valid: true, value }` equal to the payload; given the payload's `page` changed after signing, `envelope-signature-invalid`; given a key not in the registry, `key-unresolvable: …`; given a page tree envelope, `envelope-wrong-type: …`.

**End to end, `packages/core/e2e/webhooks.test.ts`**, with `packages/core/e2e/receiver.ts` (a
`node:http` server on `127.0.0.1`, port 0, recording each request and answering a status the test
sets), the origin `http://127.0.0.1:<port>` added on `/configuration/security` in `beforeAll`:

- (e2e) › `NJ8a, PGE-18: a publisher sets a page's webhook URLs and they are kept`: given an administrator on a page's node editor, when `Webhooks` is opened, the receiver's URL added and saved, then `Webhook URLs saved` shows and, after a reload, the dialog lists it.
- (e2e) › `NJ8b, PGE-18: a URL of an origin not listed is refused`: when `https://not-listed.example/hook` is saved, then the reason `pages/webhook-origin-not-allowed: https://not-listed.example` shows and after a reload the dialog does not list it.
- (e2e) › `PGE-18: a reader sees no Webhooks button`: given a user with `pages:read` and `pages:content_edit` only, when the node editor opens, then no `Webhooks` button exists.
- (e2e) › `NJ6b, TRE-6, EVT-1, EVT-3, DLV-1: building tells the receiver with a signed page event`: given the page lists the receiver answering 204, when `Build` is pressed, then the receiver got one `POST` whose JSON body is a `genoacms.pageWebhook.v1` envelope that verifies with core's verifier against the key file the run reads from storage (`e2e/signing.ts`), whose `page` is the page and whose `treeDigest` is the digest of the stored tree's payload; no warning shows; the deliveries directory is empty.
- (e2e) › `NJ6c, TRE-6, DLV-1: a failing receiver leaves the build built, and the editor says where to resend`: given the receiver answering 503 and the settings saved with `attempts: 1`, when `Build` is pressed, then the stored tree is new, and a warning names the URL, `status 503` and `/configuration/webhooks`.
- (e2e) › `WHJ1a, HKS-4, HKS-5: an administrator saves the delivery settings`: given `/configuration/webhooks`, when `Attempts` is set to 2 and saved, then `Settings saved`, and after a reload the input shows 2.
- (e2e) › `WHJ1b, HKS-4: the setting genoa.config declares is shown locked and is not saved`: given the e2e config's declared `budgetSeconds: 8`, when `/configuration/webhooks` opens, then `Budget (seconds)` shows 8 read-only with `Set in genoa.config`, and no input named `budgetSeconds` is submitted by `Save`.
- (e2e) › `WHJ2a, HKS-6, DLV-3: resending a failed delivery reaches the receiver and clears the card`: given the record left by NJ6c and the receiver now answering 200, when `Resend` is pressed, then `Delivered to every URL`, the card is gone, and the receiver's last envelope has the same `deliveryId` as the failed one and a later `sentAt`.
- (e2e) › `WHJ2b, HKS-6, DLV-3: a resend that fails again shows the new reason`: given the page built again with the receiver answering 503, which leaves a failed record, and the receiver then answering 500, when `Resend` is pressed, then `Delivery failed for 1 of 1 URLs` and the card shows `status 500`.
- (e2e) › `WHJ2c, HKS-6, DLV-4: deleting a failed delivery clears its card`: given the record WHJ2b left and its URL's origin then removed from `Webhook origins` on `/configuration/security`, when `Resend` is pressed on `/configuration/webhooks`, then `Delivery failed for 1 of 1 URLs` shows, the card's URL shows `origin-not-allowed: <origin>`, and the receiver got no request; when `Delete` is pressed, then `Delivery deleted` shows, the card is gone, and the receiver got no request after the removal.
- (e2e) › `HKS-4: the configuration index shows Webhooks only to its holder`: given an administrator and a reader, when each opens `/configuration`, then only the administrator sees the `Webhooks` card.

WHJ3a and WHJ3b name only statements at `unit` (VFY-4, EVT-2), and are walked by the SDK's tests in
`client.test.ts`: the receiver of the e2e suite is the test, not a site using the SDK. Each carries
the scenario's ID beside the statement: `WHJ3a, VFY-4, EVT-2: …` for the walk through
`verifier.pageEvent`, `verifier.pageTree` and `pageTreeDigest`, and `WHJ3b, VFY-4: …` for the forged
event.

The e2e tests run in the order listed, in one file, sharing the receiver and the page: WHJ2a resends
the record NJ6c left; WHJ2b builds again to leave the record it resends; WHJ2c, last of those that
need the receiver's origin, removes it and deletes WHJ2b's record. Nothing after WHJ2c sends to the
receiver.

## Steps

1. **Baseline.** Record `pnpm --filter @genoacms/core test:unit`, `pnpm --filter @genoacms/config
   test`, `pnpm --filter @genoacms/internal test`, `pnpm --filter @genoacms/sdk test` counts, and
   `node docs/tools/check-docs.mjs docs` (0 errors).
2. **Tests first.** A session that has not seen the implementation writes §Tests, marked `it.fails`,
   and commits them alone (`test(core,config,internal,sdk): page webhooks, expected failures
   (RFC-0065)`). The suites still pass.
3. **Vocabulary and config.** `permissions.js`/`.d.ts`; `packages/config/src/webhooks.ts`,
   `config.ts`, `index.ts`, `load/webhooks.ts`, `rules.ts`; the host's access to the `webhooks`
   stanza (stop point in §Specification). Remove the markers of GRT-1 and LDR-23.
4. **Policy.** `webhookOrigins` in `policy.ts` and `policy.server.ts`, the security screen. Add
   `webhookOrigins: []` to the `ORIGINS` and `CONFIGURED` fixtures, and to `policy.test.ts`'s `OTHERS` defaults, which tests first cannot add while
   the stored policy refuses the member. Remove POL-1's markers.
5. **Webhooks module.** `envelope.ts` types; `webhooks/event.ts`, `delivery.server.ts`,
   `records.server.ts`, `settings.ts`, `settings.server.ts`, `pageBuilt.server.ts`, `user.server.ts`.
   Remove the EVT, DLV, HKS-1 to HKS-3 markers.
6. **Pages and agents.** `entry/`, `webhookURLs.ts`, `page.server.ts`, `user.server.ts`, the routes and
   `UpdateWebhookURLs.svelte`, `NodeEditor.svelte`; MCP tools; the permission matrix. Remove the
   PGE-18, TRE-6, PGE-10, TOL markers.
7. **Screen, SDK, docs site.** `/configuration/webhooks`, the index card and navigation; the SDK's
   `pageEvent.ts`, `client.ts`, `index.ts`; the docs pages; `e2e/receiver.ts` and
   `e2e/webhooks.test.ts`. Remove every remaining marker. Commit the code alone with the
   `commit-subject`.
8. **Documents to current.** Each architecture document of `architecture`: drop `State: new
   (RFC-0065)` and the **New** notes, name the test files, write the changed statements' text above
   with their new `Test:` files, set `verified`; `docs/README.md`'s Documents and Coverage rows; run
   `node docs/tools/map.mjs docs`. Set `status: auditing` with `commits`. Commit the documents alone.
9. **Audit.** Falsification audit of every statement added or changed, and scenario audit of NJ6b,
   NJ6c, NJ8a, NJ8b, WHJ1a, WHJ1b, WHJ2a, WHJ2b, WHJ2c, WHJ3a, WHJ3b, by an agent that wrote none of the
   code; its findings amend this RFC (WORKFLOW §8.2), then `status: implemented` with `audit`.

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

A falsification audit of each statement this RFC adds or changes, and a scenario audit of each
scenario it adds (WORKFLOW §6.3), by an agent that did not write the code, recorded as Verification
entries of `webhooks.md` and `components.md` and named in `audit`. Until they find nothing open,
this RFC is `auditing`, and their findings are fixed by amending it (WORKFLOW §8.2).

## Critique

**Pros**
- No new infrastructure: delivery runs in the build's request, on the storage, signing and policy the
  instance already has; nothing stays running (WHU4).
- One trust story: a receiver verifies an event exactly as it verifies a tree, with the root public
  key it already holds; no shared secret to rotate (WHD1).
- The SSRF boundary is the root-signed policy, checked both when a URL is set and when anything is
  sent, and redirects are refused, so an unsigned entry or record cannot widen it (WHD3, WHD4, WHD7).
- A delivery that the platform interrupts is still visible, because the record is written first
  (WHD6); the resend sends only to URLs the server holds.
- The settings follow the Tier-1/Tier-2 pattern operators already know from roles, with locked
  values on the screen (WHU3).
- The policy keeps its document type: a stored policy without `webhookOrigins` stays valid, as one
  without the sign-in limits did.

**Cons & trade-offs**
- A build with webhooks takes up to `budgetSeconds` longer (default 10 s), and the publisher waits. The default leaves the build 20 s of AWS Lambda's default 30 s timeout (`adapter-aws/deployment.md`); a budget above the deployment's request timeout has to raise that timeout too.
- Delivery is at least once: an interrupted delivery, or a record that could not be settled, is
  resent to URLs that may already have the event. Receivers must dedupe on `deliveryId`.
- Two precedence rules in one instance: the policy's stored values win over the stanza, the webhook
  settings' declared values win over the stored (WHD8).
- A receiver without the SDK must implement ML-DSA-65, RFC 8785 and the registry; a hosted deploy
  hook verifies nothing and depends on its URL staying secret, which ND28 protects only on the
  screens: the entry itself is readable by whoever can read `.genoacms/` in the default bucket.
- Saving the policy with the new member makes it unreadable to a core older than this RFC
  (`policy has unexpected fields`): rolling core back after a save damages the policy until it is
  saved again by the older core's screen.
- `webhookURLs` lives in the page entry, which is Flatted and unsigned; a bucket writer can add URLs,
  bounded by the origin check.
- Deleting a failed delivery (DLV-4) tells nobody: a receiver that still wants the event gets it
  only when the page is built again.

**Blindspots & missed edge cases**
- The storage contract has no conditional delete (`contracts/storage.md`), so DLV-3's "deletes the
  record provided it still has the version it read" is a check then a delete: a second resend landing
  between them loses its rewrite. The build's own settle (DLV-2) is unconditional, because
  `uploadObject` returns no version (`components.md` NF21), so a resend of a `pending` record while
  its build is still delivering can be overwritten by the build.
- A `budgetSeconds` above the platform's request timeout (Cloud Run functions default 60 s, Lambda's
  configured timeout) lets the platform end the request first: the build has already written the tree,
  but the editor sees a failed request, not the `{ webhooks }` answer. Nothing checks the budget
  against the deployment target's timeout.
- A listed host whose DNS name resolves to an address inside the deployment's network is reached:
  the origin list names hosts, not addresses. An administrator who lists `http://localhost:…` or an
  internal name opens exactly that.
- `http:` origins are allowed, as for `fetchOrigins`; an event over plain HTTP is still signed, but
  its URL (possibly a secret hook) crosses the network in clear.
- A page renamed does not exist (names are fixed), but a page deleted while its record is outstanding
  leaves a record whose resend announces a page that no longer exists (and a tree that does not).
- A URL removed from the page after a failed delivery is still resent to, from the record.
- Concurrent builds of one page send two events with two `deliveryId`s; their order at the receiver is
  not guaranteed, which is why the digest, not the arrival order, says which tree an event announced.
- The e2e build now declares `budgetSeconds: 8`, so every e2e delivery runs with that budget; a test
  that needs another budget cannot get it at `e2e`.
- A record listing is one read per file; a deliveries directory holding many records makes the screen slow, and one unreadable read (not an absence) answers 503 for the whole screen, settings included.
- `fetch` in Node accepts `redirect: 'manual'` and returns the 3xx response; another runtime that
  returns an opaque redirect gives `redirect 0`, a reason that names no status.
