---
type: architecture
title: The activity record
namespace: ACTIVITY
codes: [RECORD, LOG]
verified: 7584051c
---

# The activity record

RECORD-7 is **New** (no RFC yet). LOG-4 came with RFC-0051, and RECORD-1 to RECORD-6 and LOG-1 to LOG-3 with RFC-0052.

## Overview

The **activity record** is GenoaCMS's server-side forensic trail of who did what through GenoaCMS,
and when: every change a person or an agent makes to components, compositions, documents, storage,
configuration, signing keys and access, every sign-in, failed sign-in, sign-out and refused MCP
token, and every permission denial. It exists as tamper-evident evidence of unauthorized or
malicious behavior by principals with less authority than the cloud operator: editors, content
managers and AI agents. Changes made outside GenoaCMS, directly in the operator's cloud, are out of
its reach, and so is what the operator does with the CLI.

After an operation finishes inside the service layer, core turns the event into an **entry**, signs
it individually with the current subordinate key ([`signing.md`](signing.md)), and hands it as the
payload of a `LogRecord` to the **logging** provider the operator configures—an external adapter
such as Google Cloud Logging or AWS CloudWatch Logs ([`contracts/logging.md`](contracts/logging.md)).
Core keeps no entries itself, maintains no hash chains or queues, and does not read the record back:
operators inspect and retain entries in their logging service, and any exported entry verifies
offline against the root public key and key manifest (`signing.md` SIGNING.VERIFY-1). Without a logging
provider nothing is recorded.

```mermaid
flowchart LR
  ops[Service-layer changes: components, compositions, documents, storage, configuration]
  sessions[Sign-in, sign-out, refused MCP tokens]
  denials[Permission denials]
  subgraph record [Activity record]
    emit[Sign and write: RECORD, LOG-1..3]
  end
  signing[Signing keys]
  logging[("Logging adapter (contracts/logging.md)")]
  ops & sessions & denials --> emit
  emit -->|sign: LOG-1| signing
  emit -->|write: CONTRACT.LOGGING-2| logging
  click signing "signing.md"
  click logging "contracts/logging.md"
```

The dashboard's client-side "recent activity" list (the last ten items the browser opened, kept in
local storage) stays separate: it is a navigation shortcut, not an audit log (U-8). Only a
publication previously named its publisher (`components/` COMPONENTS.PUBLICATION-4); nothing else was attributed on
the server (`components/` COMPONENTS.F-13, COMPONENTS.F-22; `agent-access.md` AGENT.F-1).

### Use cases

```mermaid
flowchart LR
  user[User]
  agent[AI agent]
  subgraph genoacms [GenoaCMS]
    J-1([Make a change, which the record holds])
    J-2([Sign in and out, which the record holds])
  end
  agent --- J-1
  user --- J-1 & J-2
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Make a change, which the record holds | User, AI agent | |
| J-2 | Sign in and out, which the record holds | User | |

### Open findings

None.

## Specification

### Recording

#### ACTIVITY.RECORD-1 · What is recorded

With a logging provider configured, LOG-4 (the config), each operation below writes an entry with its action and target, whether reached in the admin interface or through `/mcp`. Names are as the operation receives them; a target member in brackets is an array.

| Action | Target | Operations |
| :-- | :-- | :-- |
| `component.register` | `{ component, name }` on `succeeded`; `{ name }` on `failed` | COMPONENTS.CATALOG-6 (registering a component), AGENT.TOOL-3 (creating a component) |
| `component.header.save` | `{ component }` | COMPONENTS.CATALOG-8 (saving a header), AGENT.TOOL-4 (describing a component) |
| `component.source.save` | `{ component }` | COMPONENTS.CODE-4 (saving a body), AGENT.TOOL-5 (a component's source); alone, too, when an agent adds a target by saving its body |
| `component.target.add`, `component.target.remove` | `{ component, target }` | COMPONENTS.CODE-4 (saving a body), AGENT.TOOL-31 (targets in the tools) |
| `component.undo`, `component.redo` | `{ component, part }`, `part` `header` or `source` | COMPONENTS.HISTORY-1 (undo and redo) |
| `component.publish` | `{ component }` | COMPONENTS.PUBLICATION-1 (publishing), AGENT.TOOL-6 (publishing a component) |
| `component.delete` | `{ component }` | COMPONENTS.CATALOG-9 (deleting a component), AGENT.TOOL-7 (deleting a component) |
| `composition.create` | `{ composition }` | COMPONENTS.COMPOSITION-2 (creating a composition), AGENT.TOOL-9 (creating a composition) |
| `composition.edit` | `{ composition, [nodes] }` on `succeeded`; `{ composition }` on `failed` | COMPONENTS.COMPOSITION-4 (saving or building the composition in the editor) |
| `composition.edit` | `{ composition, node }` | AGENT.TOOL-10 (add node), AGENT.TOOL-11 (set values), AGENT.TOOL-12 (move node), AGENT.TOOL-13 (remove node) |
| `composition.preview-url` | `{ composition }` | COMPONENTS.COMPOSITION-6 (the preview URL), AGENT.TOOL-14 (the preview URL) |
| `composition.webhook-urls` | `{ composition }` | COMPONENTS.COMPOSITION-18 (a composition's webhook URLs), AGENT.TOOL-30 (the webhook URLs) |
| `composition.undo`, `composition.redo` | `{ composition }` | COMPONENTS.COMPOSITION-7 (undo and redo) |
| `composition.build` | `{ composition }` | COMPONENTS.TREE-1 (building a composition), COMPONENTS.TREE-6 (building tells webhooks), AGENT.TOOL-15 (building and deleting) |
| `composition.delete` | `{ [compositions] }` | COMPONENTS.COMPOSITION-8 (deleting a composition), AGENT.TOOL-15 (building and deleting) |
| `document.create` | `{ collection, document }` on `succeeded`; `{ collection }` on `failed` | COLLECTIONS.DOCUMENT-5 (creating and updating), AGENT.TOOL-21 (creating a document) |
| `document.update` | `{ collection, document }` | COLLECTIONS.DOCUMENT-5 (creating and updating), AGENT.TOOL-22 (updating a document) |
| `document.delete` | `{ collection, [documents] }` | COLLECTIONS.DOCUMENT-6 (deleting one), COLLECTIONS.DOCUMENT-7 (deleting several), AGENT.TOOL-23 (deleting a document) |
| `storage.upload` | `{ bucket, [items] }` | STORAGE.BROWSER-6 (uploading), AGENT.TOOL-26 (uploading an object) |
| `storage.create-directory` | `{ bucket, directory }` | STORAGE.BROWSER-7 (creating a directory), AGENT.TOOL-28 (directories) |
| `storage.move` | `{ bucket, [items], destination }` | STORAGE.BROWSER-8 (renaming), STORAGE.BROWSER-9 (moving here), AGENT.TOOL-27 (moving/deleting), AGENT.TOOL-28 (directories) |
| `storage.delete` | `{ bucket, [items] }` | STORAGE.BROWSER-10 (deleting), AGENT.TOOL-27 (moving/deleting), AGENT.TOOL-28 (directories) |
| `role.create`, `role.update`, `role.delete` | `{ role }` | ACCESS.SCREEN-5 (managing roles), ACCESS.CHANGE-2 (changing roles) |
| `account.create`, `account.update`, `account.delete` | `{ account }` | ACCESS.CHANGE-3 (changing accounts), ACCESS.CHECK-3 (configuration permissions) |
| `agent.create`, `agent.update`, `agent.token`, `agent.revoke` | `{ agent }` | AGENT.ACCOUNT-3 (administering agents) |
| `passkey.link` | `{ account }` | PASSKEYS.KEY-10 (making a setup link) |
| `passkey.add` | `{ account }` | PASSKEYS.KEY-9 (adding the passkey), PASSKEYS.KEY-12 (adding one's own) |
| `passkey.remove` | `{ account, passkey }` on `succeeded`; `{ account }` on `failed` | PASSKEYS.KEY-11 (removing one's own passkey) |
| `policy.update` | `{}` | SIGNING.POLICY-2 (sequence and mark), written from the security screen |
| `key.rotate` | `{}` | SIGNING.SCREEN-3 (rotating) |
| `key.revoke` | `{ key }` | SIGNING.SCREEN-4 (revoking) |
| `webhooks.settings.update` | `{}` | WEBHOOKS.SETTINGS-5 (saving the settings) |
| `webhooks.resend` | `{ delivery }` | WEBHOOKS.DELIVERY-3 (resending), WEBHOOKS.SETTINGS-6 (failed deliveries) |
| `webhooks.delete` | `{ delivery }` | WEBHOOKS.DELIVERY-4 (deleting a failed delivery), WEBHOOKS.SETTINGS-6 (failed deliveries) |
| `session.sign-in`, `session.sign-out`, `mcp.token-refused` | RECORD-3 (sessions and MCP auth), RECORD-7 (failed sign-ins and refused tokens) | |
| `permission.denied` | RECORD-4 (denials) | |

`items` are object names, and directory names ending in `/`. The `nodes` of a `composition.edit` are the sorted uids of every node added, changed, moved or removed, and are left out when there are none. Its `node` is the node edited. Adding a child names the added node on `succeeded` and its parent on `failed`, and a target omits `node` when the edit has none. A `storage.move` `destination` is the new name for a single item and the destination directory for a selection. `account` and `agent` are subjects, `key` is a key id, and `delivery` is a `deliveryId`. `passkey` is a passkey's `name`.

Nothing else writes an entry:

- Reads or session refreshes.
- Automatic key rotation, key issuance, or root rotation, SIGNING.REGISTRY-5 (what root rotation writes).
- A setup link that is not valid, PASSKEYS.KEY-8 (the setup page), and what the CLI does with passkeys, CLI.COMMAND-23 (making a link) and CLI.COMMAND-24 (resetting).
- Creating absent manifests or policy, ACCESS.MANIFEST-2 (absent manifest created signed) and SIGNING.POLICY-1 (the policy document), or a quarantine, ACCESS.MANIFEST-3 (rejected manifest quarantined).
- Requests sending a composition's webhook events while it is built, WEBHOOKS.DELIVERY-1 (delivering an event), which `composition.build` covers.

Without a logging provider, no operation writes anything and every operation behaves as it would without this document.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/keys.server.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`, `packages/core/src/lib/script/activity/services.server.test.ts`, `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts`, `packages/core/src/lib/script/components/composition/edits.test.ts`, `packages/core/src/routes/(admin)/components/compositions/[compositionName]/composition.remote.test.ts`
- Level: unit, e2e

#### ACTIVITY.RECORD-2 · Post-write recording in the service layer

An operation of RECORD-1 whose action is not `session.*`, `mcp.*` or `permission.denied` is a
**change**. The service function demands its permissions, runs the operation, and then writes one
entry and awaits it (LOG-3):

- when the operation succeeds: outcome `succeeded`, with its target (including server-assigned IDs
  such as `document.create`'s `document`);
- when the operation fails with any error other than `PermissionDeniedError`: outcome `failed`, with
  `error` set to the failure's code (LOG-1), before rethrowing the failure.

An operation on a selection, which a person starts from a list screen (`composition.delete`, `document.delete`,
`storage.upload`, `storage.move`, `storage.delete`), writes these entries for the whole selection
instead of one per item (U-14):

- one with outcome `succeeded`, whose array member lists the items done, written when any was;
- one with outcome `failed`, whose array member lists the items that failed and whose `error` is the
  code of the first failure, written when any failed.

An item the operation never attempted, because it stopped at an earlier failure, is in neither.
A storage selection whose items lie in more than one bucket is recorded as one selection per bucket,
in the order the buckets first appear in it, each naming its bucket in its target (U-15).

A `PermissionDeniedError` is recorded only as `permission.denied` (RECORD-4), never as a failed change.
For `key.revoke` of the current key (`signing.md` SIGNING.SCREEN-4), recording runs after rotation and
revocation complete, so the entry is signed by the newly minted current key.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/keys.server.test.ts`, `packages/core/src/lib/script/activity/services.server.test.ts`
- Level: unit, e2e

#### ACTIVITY.RECORD-3 · Sessions and MCP authentication

| Event | Entry | Recorded |
| :-- | :-- | :-- |
| a sign-in admits an identity (`contracts/authentication.md` CONTRACT.SIGNIN-5) | `session.sign-in`, outcome `succeeded`, target `{ provider }`, the provider's key | after the identity is admitted, awaited before returning the response; fail-open (RECORD-5) |
| a sign-in fails | none (RECORD-7) | |
| a person signs out | `session.sign-out`, outcome `succeeded`, target `{}` | awaited; fail-open; the session ends either way |

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/sessions.server.test.ts`, `packages/core/src/routes/page.server.test.ts`
- Level: unit, e2e

#### ACTIVITY.RECORD-4 · Denials

Each `PermissionDeniedError` (`authorization.md` ACCESS.GRANT-5) that a request or MCP tool call meets
writes `permission.denied`, outcome `denied`, target `{ permission, resource }`, `resource` omitted
for an instance-scoped permission, once however many boundaries it passes: a request that meets two
denials records two, and a selection records its first. A gate that hides an element (ACCESS.CHECK-4) is not
a denial. The write is awaited and fail-open, and the request is answered, and its error logged, as
it would be without the record (`shell.md` SHELL.PAGE-2): an unexpected error or storage-service access
denial is logged with a correlation ID header (`[genoacms:error] [<errorId>]`) followed by its stack
and the stack of each of its causes, and a remote function's invalid arguments with that correlation
ID prefix and their issues.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/denials.server.test.ts`, `packages/core/src/lib/script/activity/services.server.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts`
- Level: unit, e2e

#### ACTIVITY.RECORD-5 · When the entry cannot be stored

Every write is fail-open (U-3). When signing fails, `logging.write` rejects, or the write
exceeds its timeout (LOG-3), core logs `[genoacms:activity] unrecorded: <action>: <reason>` and the
operation returns its own result or failure unchanged. No log line holds an email or a token.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`
- Level: unit, e2e

#### ACTIVITY.RECORD-6 · The actor

An entry names who acted:

```ts
type Actor =
  | { kind: 'person', subject: string, email: string, address: string }
  | { kind: 'agent', subject: string, address: string }
  | { kind: 'anonymous', email?: string, address: string }
```

`AuthContext` carries optional `email` and `address`, populated at request entry and on `/mcp`
(D-4). A person's `subject` is their provider-scoped principal key `<provider>:<sub>`
(`authorization.md` ACCESS.RESOLUTION-1) and their `email` is that of the session's access token. An agent's
subject starts with `agent:` (`agent-access.md` AGENT.ACCOUNT-4). The actor of
`passkey.add` is the person the passkey is for. A failed `passkey.add` from the setup page is recorded only for a valid link. One from `My passkeys` is
recorded whenever the record of its session could be read. `anonymous` is the actor of the entries of
RECORD-7, which says when it carries `email`. `address` is the client address as
`contracts/authentication.md` CONTRACT.SIGNIN-10 takes it, `unknown` when the hosting layer reports none.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/entry.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`
- Level: unit, e2e

#### ACTIVITY.RECORD-7 · Failed sign-ins and refused MCP tokens

**New.** Implemented only with the limits of D-7, or after them.

| Event | Entry | Recorded |
| :-- | :-- | :-- |
| a sign-in fails with `invalid-credentials` | `session.sign-in`, outcome `failed`, target `{}` | awaited; fail-open (RECORD-5) |
| a sign-in fails with `too-many-attempts` or `sign-in-unavailable` | none | |
| `/mcp` refuses a token that matches no agent (`agent-access.md` AGENT.ENDPOINT-2) | `mcp.token-refused`, outcome `failed`, target `{}` | awaited; fail-open; a request without `Authorization` and a request answered 429 (AGENT.ENDPOINT-3) write nothing |

The actor of both is `anonymous` (RECORD-6). On a failed sign-in, `email` is included only when the
submitted string is at most 254 characters and matches `^[^\s@]+@[^\s@]+\.[^\s@]+$`; otherwise
`email` is omitted (U-7). `mcp.token-refused` omits `email`.

- Test: none yet
- Level: unit, e2e
- State: new (no RFC yet)

### The log

#### ACTIVITY.LOG-1 · An entry

An entry is an envelope (`signing.md` SIGNING.ENVELOPE-1) of the type `genoacms.activityEntry.v1`,
signed by the current subordinate key, whose payload has exactly these members, an optional one
omitted when unset (SIGNING.ENVELOPE-2):

```ts
interface ActivityEntry {
  at: number                                              // milliseconds since the Unix epoch
  actor: Actor                                            // RECORD-6
  action: string                                          // RECORD-1
  target: Record<string, string | string[] | number>
  outcome: 'succeeded' | 'failed' | 'denied'
  error?: string                                          // with 'failed' (RECORD-2)
}
```

`error` is the part of the failure's message before its first `:` when that part matches
`^[a-z][a-z-]*(/[a-z][a-z-]*)*$`, and `error` otherwise. An entry never holds the content or a diff
of what was changed.

Core bounds `target` before signing (D-3):

1. Every string in `target`, an array's elements included, whose UTF-8 encoding exceeds 512 bytes
   is cut to its longest prefix of whole code points of at most 509 bytes, followed by `…`.
2. Every array member `<name>` with more than 50 elements keeps its first 50, and the member
   `<name>Total` is added, the number of elements it had.
3. While the `LogRecord` (LOG-2), serialized as JSON in UTF-8 with the signing algorithm's base64
   signature length reserved (4,412 bytes for ML-DSA-65, `signing.md` SIGNING.ENVELOPE-3), exceeds 65,536 bytes,
   the last element of the longest array member is removed; `<name>Total` is added when absent.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/entry.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`, `packages/core/src/lib/script/activity/services.server.test.ts`, `packages/core/src/lib/script/signing/envelope.test.ts`
- Level: unit, e2e

#### ACTIVITY.LOG-2 · The record the logging adapter receives

Each signed entry reaches the logging adapter as a `LogRecord`
(`contracts/logging.md` CONTRACT.LOGGING-1):

| Field | Value |
| :-- | :-- |
| `at` | the entry payload's `at` |
| `severity` | `'notice'` |
| `category` | `'activity'` |
| `labels` | `{ action: payload.action }`, plus `subject: payload.actor.subject` when the actor is not `anonymous` |
| `payload` | the signed envelope (`signing.md` SIGNING.ENVELOPE-1) |

An offline verifier checks an exported record's `payload` (the `SignedEnvelope`) against the root
public key and key manifest (`signing.md` SIGNING.VERIFY-1) and reads all authoritative fields from the signed
`ActivityEntry` inside it.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/entry.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`
- Level: unit, e2e

#### ACTIVITY.LOG-3 · Writing and timeout

Core signs each entry and calls `logging.write(record)` (`contracts/logging.md` CONTRACT.LOGGING-2)
directly, with no in-process queue or chain state, awaiting the result before the operation finishes.
If signing or `logging.write` has not settled within 3,000 ms, core treats it as failed with
`activity/timeout` and handles it by RECORD-5.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`
- Level: unit, e2e

#### ACTIVITY.LOG-4 · The config

`genoa.config` takes an optional stanza `logging?: { providers: Providers }`. When it is
absent, nothing is recorded (U-11). When it is present, `providers` has exactly one entry, whose
adapter is of the kind `logging`, or the issue `config/logging-provider-count` at
`logging.providers` reads `exactly one provider is allowed, found <n>`. The manifest carries the
stanza (`configuration.md` CONFIG.LOADER-17).

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | Recording happens post-write inside the service layer, awaited before responding | RECORD-2, LOG-3 | [why](activity.background.md#d-1) |
| D-2 | Stateless per-entry write with a short timeout; no chains and no batch queue | LOG-1, LOG-3 | [why](activity.background.md#d-2) |
| D-3 | Array targets are bounded so every record fits under the 64 KiB contract ceiling | LOG-1, LOG-2 | [why](activity.background.md#d-3) |
| D-4 | `AuthContext` carries optional `email` and `address` for actor attribution | RECORD-6 | [why](activity.background.md#d-4) |
| D-5 | Signing activity entries avoids uncached per-call policy and secret reads | LOG-1 | [why](activity.background.md#d-5) |
| D-6 | Revoking a key invalidates verification of entries it signed earlier | LOG-1 | [why](activity.background.md#d-6) |
| D-7 | Anonymous entries rely on the sign-in and token limits | RECORD-7 | [why](activity.background.md#d-7) |

## Scenarios

### ACTIVITY.J-1a · A change succeeds and is recorded

RECORD-1, RECORD-2, RECORD-6, LOG-1, LOG-2, LOG-3.

```mermaid
sequenceDiagram
  actor U as User or agent
  participant O as Service operation
  participant B as Bucket or database
  participant R as Activity record
  participant K as Logging adapter
  U->>O: a change, such as saving a composition or creating a document
  O->>O: demand permissions and validate
  O->>B: make the change
  B-->>O: stored
  O->>R: record "succeeded" with final target (RECORD-2)
  R->>R: sign entry with subordinate key (LOG-1)
  R->>K: write LogRecord (CONTRACT.LOGGING-2, LOG-3)
  K-->>R: stored
  O-->>U: the change's own answer
```

### ACTIVITY.J-1b · A change fails after authorization and is recorded

RECORD-2, LOG-1, LOG-3.

```mermaid
sequenceDiagram
  actor U as User or agent
  participant O as Service operation
  participant R as Activity record
  participant K as Logging adapter
  U->>O: a change
  O->>O: demand permissions
  O->>O: the change fails, such as a stale version
  O->>R: record "failed" with the error's code (RECORD-2)
  R->>K: write LogRecord (LOG-3)
  O-->>U: the change's own failure
```

### ACTIVITY.J-1c · The logging adapter cannot store the entry

RECORD-5, LOG-3.

```mermaid
sequenceDiagram
  actor U as User or agent
  participant O as Service operation
  participant B as Bucket or database
  participant R as Activity record
  participant K as Logging adapter
  U->>O: a change
  O->>B: make the change
  B-->>O: stored
  O->>R: record "succeeded"
  R->>K: write LogRecord
  K-->>R: rejected or timed out (CONTRACT.LOGGING-3, LOG-3)
  R->>R: log [genoacms:activity] unrecorded (RECORD-5)
  O-->>U: the change's own answer
```

### ACTIVITY.J-1d · A principal is denied

RECORD-4. One request and its response: no diagram.

### ACTIVITY.J-2a · A user signs in

RECORD-3, RECORD-5, LOG-3.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant R as Activity record
  participant K as Logging adapter
  U->>C: email and password
  C->>C: a provider admits the identity
  C->>R: record session.sign-in "succeeded" (RECORD-3)
  R->>K: write LogRecord (fail-open, RECORD-5)
  C-->>U: a session
```

### ACTIVITY.J-2b · A sign-in fails

RECORD-7, RECORD-6. The entry carries the client address, and the submitted
email only when it fits basic email syntax and length (U-7). A sign-in refused by the limits before
any provider is not recorded.

### ACTIVITY.J-2c · A user signs out

RECORD-3. The entry is written if it can be; the user is signed out either
way.
