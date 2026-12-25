---
type: architecture
title: The activity record
prefix: A
codes: [ACT, LOG]
verified: 0402b88f
---

# The activity record

ACT-7 is **New** (no RFC yet). LOG-4 came with RFC-0051, and ACT-1 to ACT-6 and LOG-1 to LOG-3 with RFC-0052.

## Design

### Role

The **activity record** is GenoaCMS's server-side forensic trail of who did what through GenoaCMS,
and when: every change a person or an agent makes to components, pages, documents, storage,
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
offline against the root public key and key manifest (`signing.md` VFY-1). Without a logging
provider nothing is recorded.

```mermaid
flowchart LR
  ops[Service-layer changes: components, pages, documents, storage, configuration]
  sessions[Sign-in, sign-out, refused MCP tokens]
  denials[Permission denials]
  subgraph record [Activity record]
    emit[Sign and write: ACT, LOG-1..3]
  end
  signing[Signing keys]
  logging[("Logging adapter (contracts/logging.md)")]
  ops & sessions & denials --> emit
  emit -->|sign: LOG-1| signing
  emit -->|write: LOGS-2| logging
  click signing "signing.md"
  click logging "contracts/logging.md"
```

The dashboard's client-side "recent activity" list (the last ten items the browser opened, kept in
local storage) stays separate: it is a navigation shortcut, not an audit log (AU8). Only a
publication previously named its publisher (`components.md` PUB-4); nothing else was attributed on
the server (`components.md` NF13, NF22; `agent-access.md` TF1).

### Use cases

```mermaid
flowchart LR
  user[User]
  agent[AI agent]
  subgraph genoacms [GenoaCMS]
    AJ1([Make a change, which the record holds])
    AJ2([Sign in and out, which the record holds])
  end
  agent --- AJ1
  user --- AJ1 & AJ2
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| AJ1 | Make a change, which the record holds | User, AI agent | |
| AJ2 | Sign in and out, which the record holds | User | |

### Scenarios

**AJ1a. A change succeeds and is recorded.** ACT-1, ACT-2, ACT-6, LOG-1, LOG-2, LOG-3.

```mermaid
sequenceDiagram
  actor U as User or agent
  participant O as Service operation
  participant B as Bucket or database
  participant R as Activity record
  participant K as Logging adapter
  U->>O: a change, such as saving a page or creating a document
  O->>O: demand permissions and validate
  O->>B: make the change
  B-->>O: stored
  O->>R: record "succeeded" with final target (ACT-2)
  R->>R: sign entry with subordinate key (LOG-1)
  R->>K: write LogRecord (LOGS-2, LOG-3)
  K-->>R: stored
  O-->>U: the change's own answer
```

**AJ1b. A change fails after authorization and is recorded.** ACT-2, LOG-1, LOG-3.

```mermaid
sequenceDiagram
  actor U as User or agent
  participant O as Service operation
  participant R as Activity record
  participant K as Logging adapter
  U->>O: a change
  O->>O: demand permissions
  O->>O: the change fails, such as a stale version
  O->>R: record "failed" with the error's code (ACT-2)
  R->>K: write LogRecord (LOG-3)
  O-->>U: the change's own failure
```

**AJ1c. The logging adapter cannot store the entry.** ACT-5, LOG-3.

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
  K-->>R: rejected or timed out (LOGS-3, LOG-3)
  R->>R: log [genoacms:activity] unrecorded (ACT-5)
  O-->>U: the change's own answer
```

**AJ1d. A principal is denied.** ACT-4. One request and its response: no diagram.

**AJ2a. A user signs in.** ACT-3, ACT-5, LOG-3.

```mermaid
sequenceDiagram
  actor U as User
  participant C as Core
  participant R as Activity record
  participant K as Logging adapter
  U->>C: email and password
  C->>C: a provider admits the identity
  C->>R: record session.sign-in "succeeded" (ACT-3)
  R->>K: write LogRecord (fail-open, ACT-5)
  C-->>U: a session
```

**AJ2b. A sign-in fails.** ACT-7, ACT-6. The entry carries the client address, and the submitted
email only when it fits basic email syntax and length (AU7). A sign-in refused by the limits before
any provider is not recorded.

**AJ2c. A user signs out.** ACT-3. The entry is written if it can be; the user is signed out either
way.

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| AU1 | 2026-11-27: GenoaCMS records the changes made through it to pages and components, documents, storage, configuration, signing keys and access, so that an operator has forensic evidence of who did what and when (issue #32). Changes made directly in the operator's cloud are out of scope. This supersedes TU10 and fixes `components.md` NF13 and NF22 and `agent-access.md` TF1: a build's entry attributes the tree, and TRE-1 is unchanged. | ACT-1 |
| AU2 | 2026-11-28: the record is kept by a **logging** provider, an adapter of the service kind `logging` that the operator chooses: a managed logging service, a queue, or another external store. Core keeps no entries itself. | LOG-2, LOG-4, `contracts/logging.md` |
| AU3 | 2026-11-28: recording is post-write, awaited before responding, and fail-open. A change or sign-in is never blocked when the logging provider cannot be reached; failures are logged to stderr. Keeping operations available—and declared administrators able to sign in (`authorization.md` ZD9)—outweighs pre-write blocking. | ACT-2, ACT-5, LOG-3 |
| AU4 | 2026-11-28: each entry is signed individually with the current subordinate key, with no hash chain between entries. Entry authenticity comes from ML-DSA-65 signatures; deletion resistance is the provider's responsibility (locked log buckets and append-only IAM permissions). | LOG-1 |
| AU5 | 2026-11-27: besides changes, the record holds sign-ins, sign-outs, failed sign-ins, refused MCP tokens and permission denials; never reads. A sign-in or MCP token refused by rate limits before evaluation is not recorded. | ACT-3, ACT-4, ACT-7 |
| AU6 | 2026-11-27: an entry holds who, what, the target, when and the outcome, never the content or a diff of the change: the content is in the object and its history (`components.md` HIS-1). | LOG-1 |
| AU7 | 2026-11-28: a failed sign-in's entry carries the client address, and records the submitted email only when it is at most 254 characters and matches basic email syntax, so accidentally pasted passwords never enter the audit log. | ACT-7 |
| AU8 | 2026-11-28: core does not read the activity record back, and the dashboard's client-side recent-items list stays separate. Operators inspect entries in their external logging service; in-CMS reading can be added later as an optional logging capability (`contracts/README.md` CD1) without changing the write contract or envelope format. | `contracts/logging.md` CU19 |
| AU9 | 2026-11-27: how long entries are kept is the logging provider's. A logging adapter that can set its provider's retention takes it as an option; absent, the retention configured at the provider stands. Core prunes nothing. | `contracts/logging.md` LOGS-4 |
| AU10 | 2026-11-27: `genoa rotate-root` and automatic subordinate key rotations are not recorded. The record is for principals of lesser authority. Those who deploy GenoaCMS are the developers who deploy the consuming apps and hold more authority in their organization; a root rotation makes them redeploy those apps, so it is already in their Git. An automatic rotation is the instance's own, and the request that triggered it has its own entry. Rotating and revoking on the key registry screen are recorded as changes of configuration. | ACT-1 |
| AU11 | 2026-11-27: the record is optional. Without a logging provider nothing is recorded and every operation behaves as it would without this document; NF13, NF22 and TF1 then stay open on that instance. | ACT-1, LOG-4 |
| AU12 | 2026-11-27: core signs every entry, whatever the logging provider, and a logging adapter only stores what it receives. A managed logging service is trusted to keep entries, not to vouch for who wrote them: on Google Cloud any workload of the project allowed to write logs can write to any log name. | LOG-1, LOG-2 |
| AU13 | 2026-11-28: the first logging adapters are Google Cloud Logging, in `@genoacms/adapter-gcp/logging`, and AWS CloudWatch Logs, in `@genoacms/adapter-aws/logging`. | `contracts/logging.md` |
| AU14 | 2026-11-28: an operation on a selection is recorded once for the whole selection, not once per item: one `succeeded` entry listing the items done and, when some failed, one `failed` entry listing those, with the first failure's code. One entry per item would cost a signature, a write and, with a stalled provider, a 3 s timeout per item, and would leave the array targets and their bound (AD3) without a use. | ACT-2 |
| AU15 | 2026-11-29: a storage target names one bucket, and the storage delete action deletes every item a request names, in whatever bucket, where moving keeps only the items of the route's bucket. The browse screen selects within one bucket (`storage.md` BRW-10), so only a request made by hand reaches several. The delete is kept as it is, and a selection reaching several buckets writes the entries of AU14 once per bucket, so every bucket a delete reached is in the record under its own name. Attributing every item to the first item's bucket would misname the rest. | ACT-2 |
| AU16 | 2026-11-29: each denial is recorded once, however many boundaries it passes, so one request that meets two denials, such as two reads run together, records two; a selection records its first denial. ACT-4 says so (AF10). RFC-0052. | ACT-4 |
| AU17 | 2026-11-29: moving a selection checks write permission on every item it counts and its destination before refusing any item, so a person without the permission is denied, never told that an item cannot move below itself (AF9). RFC-0052. | ACT-4, `storage.md` BRW-9 |
| AU18 | 2026-12-13, RFC-0065. Setting a page's webhook URLs, saving the webhook delivery settings, resending a delivery and deleting one are changes, recorded as `page.webhook-urls`, `webhooks.settings.update`, `webhooks.resend` and `webhooks.delete`. Sending a page's events while building is part of the build, which `page.build` records; nothing records each request. | ACT-1 |
| AU19 | 2026-12-15, RFC-0070: Whole-page saves from the page editor (`savePage`) record `page.edit` with `{ page, [nodes] }` on `succeeded` (sorted UIDs of added, changed, moved, or removed nodes, omitting `nodes` when none changed) and `{ page }` on `failed`; single-node MCP tools keep `{ page, node }`. | ACT-1, `components.md` PGE-4, PGE-19 |

**AD1. Recording happens post-write inside the service layer, awaited before responding.** ACT-2,
LOG-3.
*Why:* admin screens and `/mcp` call the same permission-checked services, so recording in the
service layer covers every caller in one place with no extra wrapper layer. Post-write recording
emits one entry per operation with its real outcome (`succeeded` or `failed`) and final target IDs
(such as `document.create`'s database-assigned ID), and lets `key.revoke` of the current key rotate
first so the revocation entry is signed by the newly minted key. Awaiting `write` before responding
is required on Cloud Run Functions and AWS Lambda, which freeze CPU as soon as the HTTP response
completes.
*Cost:* a process crash, OOM, or serverless timeout in the window between committing a write and
finishing `logging.write` leaves the change unrecorded. Writes pay one ML-DSA-65 sign plus one
logging round-trip; reads and page loads pay 0 ms.

**AD2. Stateless per-entry write with a short timeout; no chains and no batch queue.** LOG-1,
LOG-3.
*Why:* on serverless runtimes containers are short-lived and scale independently, and removing a
whole chain or tail was already undetectable from the log alone. Dropping chains eliminates
per-process mutable state, monotonic clock clamping, serialized flush queues, cross-page cursor
stitching, and partial-batch failure handling. Bounding `write` with a 3-second timeout ensures a
stalled logging provider degrades quickly to stderr instead of hanging CMS saves.
*Cost:* deleting a single entry at the provider cannot be detected from the remaining entries alone;
deletion protection relies on provider IAM (an append-only runtime identity) and locked log buckets.
Each recorded event makes one call to the logging adapter.

**AD3. Array targets are bounded so every record fits under the 64 KiB contract ceiling.** LOG-1,
LOG-2.
*Why:* bulk operations (`storage.delete`, `storage.move`, `document.delete`, `page.delete`) may
operate on thousands of items, which would exceed provider per-entry size limits (256 KiB on Cloud
Logging and CloudWatch Logs). Capping array targets at 50 names of at most 512 bytes each, plus a
count, keeps every serialized `LogRecord` well under 64 KiB (`contracts/logging.md` LOGS-2).
*Cost:* bulk operations over more than 50 items record the first 50 names and the total count rather
than every name, and a name longer than 512 bytes is recorded cut.

**AD4. `AuthContext` carries optional `email` and `address` for actor attribution.** ACT-6.
*Why:* GenoaCMS threads `AuthContext` explicitly through every gated service and avoids ambient
request state (`authorization/context.ts`). Carrying optional `email` and `address` on `AuthContext`
gives every service the actor fields it needs without changing service signatures.
*Cost:* `AuthContext` carries two audit fields beyond pure authorization data; callers that omit
them (such as unit tests) default `address` to `unknown`.

**AD5. Signing activity entries avoids uncached per-call policy and secret reads.** LOG-1.
*Why:* `getCurrentSigningKey()` today re-reads `.genoacms/security/policy.json`, verifies its root
signature, reads `GENOACMS_SECURITY_POLICY_SEQUENCE`, fetches the subordinate seed from the secret
store, and re-derives the ML-DSA-65 keypair on every call: three cloud round trips per signature,
estimated at 200 to 500 ms, not measured. Caching immutable subordinate keys by `keyId` and
throttling the due-rotation check keeps signing overhead to ~5–15 ms CPU per write (and speeds up
existing signed writes too).
*Cost:* automatic rotation triggers within the cache window after a key falls due rather than on the
exact millisecond; explicit rotation and revocation on `/configuration/keys` still invalidate caches
immediately. `signing.md` REG-7 states the cache and its window (YU4).

**AD6. Revoking a key invalidates verification of entries it signed earlier.** LOG-1.
*Why:* GenoaCMS keeps one trust root and one key manifest (`signing.md` REG-1), where revocation is
retroactive so a leaked key cannot forge backdated documents. Reusing the same manifest avoids a
second key lifecycle. Because `key.revoke` records post-write after rotating the current key, the
revocation entry itself is signed by the new key and remains verifiable.
*Cost:* entries signed by a key before it was revoked fail standard `VFY-1` verification once that
key is revoked, though an offline verifier can still distinguish a revoked `keyId` listed in the
manifest from an unknown key or bad signature.

**AD7. Anonymous entries rely on the sign-in and token limits.** ACT-7.
*Why:* failed sign-ins and refused tokens are the evidence of an attempt to guess credentials, the
case a forensic trail exists for.
*Cost:* each costs a signature (5 to 15 ms of CPU) and a billed write at the provider, triggered by
anyone who can reach the instance. The limits bound it: `contracts/authentication.md` AUTHN-8 to
AUTHN-11, and `agent-access.md` MCP-3, which is **New**. ACT-7 is therefore implemented only with
those limits or after them.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| AF1 | **No test would notice the loader treating `logging: null` as no stanza, or leaving `logging` out of the manifest.** Breaks nothing today, and leaves LOG-4 unchecked: a present stanza has exactly one provider, and the manifest carries it. Cause: `packages/config/src/load/loader.test.ts` gives `logging: {}` and `{ providers: null }` but never `logging: null`, and checks the manifest's adapters, not `manifest.config.logging`; `manifest.test.ts` does not check that `toRuntimeManifest` keeps `logging`. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CS10). LOG-4, `configuration.md` LDR-17. | fixed, RFC-0051 (`065208d0`) |
| AF2 | **No test would notice a denial that ends a request outside a form action going unrecorded, in the admin interface or end to end.** Breaks nothing today, and leaves ACT-4 unchecked where most requests end. Cause: dropping `recordIfDenied` from `handleError` in `packages/core/src/hooks.server.ts` passes every test: `denials.server.test.ts` hands `handleError` only a denial a selection already recorded, and `AJ1d` reaches only the storage form's refusal and the MCP tool's. A denial from the storage page's `load` or from `listing.remote.ts`'s `nextPage` is tested at no level. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (AS1). ACT-4. | fixed, RFC-0052 (`8f4582dc`) |
| AF3 | **No test would notice deleting a component, uploading or moving a selection going unrecorded, or a failed change recorded under the target of a success.** Breaks nothing today, and leaves ACT-1 and ACT-2 unchecked for those operations. Cause: removing `recordChange` from `deleteUserComponent` (the test deletes only a prebuilt component), or `recordPerBucket` from `uploadUserObjects` or `moveUserItems`, passes every test, and so does a wrong failed target for `createUserDocument`, `registerUserComponentHeader`, `createUserComponent` and `addUserChildNode`. `recordSelection` writing a `succeeded` entry for an empty `done`, or taking the last failure's code instead of the first, passes; so does a read such as `getUserComponentHeader` writing an entry. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (AS1). ACT-1, ACT-2. | fixed, RFC-0052 (`8f4582dc`) |
| AF4 | **No test would notice the activity timeout changed from 3000 ms, a timer left running after a fast write, or signing escaping the timeout and the fail-open.** Breaks nothing today, and leaves LOG-3 and ACT-5 unchecked. Cause: `record.server.test.ts` reads `ACTIVITY_TIMEOUT_MS` from the module it tests, checks the timer count only after a write that timed out, and never makes `getCurrentSigningKey` hang or reject. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (AS1). LOG-3, ACT-5. | fixed, RFC-0052 (`8f4582dc`) |
| AF5 | **No test would notice the bounds of LOG-1 off by one: an error code `foo/` or `a//b` accepted, a string cut at 508 bytes, `<name>Total` added for exactly 50 elements, or the shortest array, or its first element, cut.** Breaks nothing today, and leaves LOG-1's bounds unchecked at their edges. Cause: `entry.test.ts` checks each rule on values far from its edge. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (AS1). LOG-1. | fixed, RFC-0052 (`8f4582dc`) |
| AF6 | **No test would notice a failed sign-in writing `session.sign-in`, a sign-in or sign-out answered before its entry is written, or the sign-in recording another address.** Breaks nothing today, and leaves ACT-3 unchecked: a failed sign-in writes nothing here (ACT-7), and the write is awaited. Cause: `sessions.server.test.ts` checks successful sign-ins and sign-outs only after they resolve, and neither it nor `AJ2a` checks `actor.address`. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (AS1). ACT-3. | fixed, RFC-0052 (`8f4582dc`, `2ee1e330`) |
| AF7 | **No test would notice the client address recorded as `unknown` for every request, or a request's identity left off the MCP route.** Breaks nothing today, and leaves ACT-6 unchecked. Cause: `clientAddressOf` has no test, dropping `definedMembers` from `withRequestIdentity` passes, and so does dropping `withRequestIdentity` from `routes/mcp/+server.ts`, end to end included: `AJ1a` does not check the agent's `actor.address`, and accepts `unknown` for the person's. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (AS1). ACT-6. | fixed, RFC-0052 (`8f4582dc`) |
| AF8 | **The e2e tests accept entries that a consumer's verification would refuse, and check little of what the scenarios record.** Breaks LOG-2 as the scenarios test it: an entry verifies with the key manifest and its public key by `signing.md` VFY-1. Cause: `verifiedActivity` in `packages/core/e2e/activityLog.ts` reads `.genoacms/keys/public.json` without checking its root signature and does not refuse a revoked key, and `readEntries` drops the entry's metadata, so no e2e test checks `labels`, `severity` or `timestamp`. `AJ1a`, `AJ2a` and `AJ2c` do not check `actor.address`; `AJ1d` accepts any `permission` and no `resource`; `AJ1c` does not check that both writes were reported unrecorded, and checks no MCP call; `AJ2c` does not check `target: {}`. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (AS1). LOG-2, ACT-3, ACT-4, ACT-5, ACT-6; AJ1a, AJ1c, AJ1d, AJ2a, AJ2c. | fixed, RFC-0052 (`8f4582dc`) |
| AF9 | **A person without write permission who moves only items into themselves is recorded as failing with `storage/below-itself`, not as denied.** Breaks ACT-4: the denial is recorded. Cause: the `move` action of `routes/(admin)/storage/[bucketId]/[...path]/contents/+page.server.ts` checks write permission only on the items that can move, so when none can, `requireUserWrites` passes an empty list and `moveUserItems` records each refusal. Decided by AU17. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (AS1). ACT-4, `storage.md` BRW-9. | fixed, RFC-0052 (`0092680d`) |
| AF10 | **One request to `/components/pages/<page>` by a person lacking both `pages:read` and `components:read` records two denials, where ACT-4 speaks of the one that ends the request.** Breaks ACT-4 as written; the code is what AU16 decides. Cause: `components/pages/[pageName]/+layout.server.ts` runs `openUserPageEntry`, which records its denial, together with `listUserComponentCatalog`, whose denial ends the request in `handleError`. Decided by AU16. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (AS1). ACT-4. | fixed, RFC-0052 (ACT-4 amended, `8f4582dc`) |
| AF11 | **A request that fails leaves nothing in the server log: no unexpected error, its causes or a remote function's invalid arguments are logged.** Breaks ACT-4: the request is answered as it would be without the record, and the e2e tests of `collections.md` COL-2 and COL-7, which find `collection/not-found` and `collection/unverifiable` in the server's output. Cause: RFC-0052 defines `handleError` in `packages/core/src/hooks.server.ts` to record a denial, and a defined hook replaces SvelteKit's default one, which logged the stack of each unknown error and of its causes, and each validation failure's issues. Found 2026-12-04 in CI run 46297246660 at `9fd3e83f`. ACT-4. | fixed, RFC-0052 (ACT-4 amended, `995d411e`) |
| AF12 | **The e2e test of a denied page load fails whatever is recorded: it expects 403 where the page answers 500.** Breaks nothing in the code, and leaves a denial in a `load` outside storage unchecked end to end. Cause: RFC-0052's amendment has `AJ1d, ACT-4: a page whose load is denied records a verified permission.denied entry` expect `/collections/authors` to answer 403, but outside storage a denial propagates and SvelteKit answers 500 (`authorization.md` ZF6, open), which ACT-4 leaves as it is. Found 2026-12-04 in CI run 46297246660 at `9fd3e83f`. ACT-4; AJ1d. | fixed, RFC-0052 (`aecbd3e0`) |
| AF13 | **The e2e test of an agent's denied operation fails whatever is recorded: it expects the denial of `db:collection:write` where the agent is denied `db:collection:read`.** Breaks nothing in the code, and leaves an agent's denial unchecked end to end. Cause: RFC-0052's amendment has `AJ1d, ACT-4: a denied operation records a verified permission.denied entry` call `create_document` as an agent holding neither permission on `test`, and `create_document` checks `db:collection:read` first, to resolve the definition (`agent-access.md`). Found 2026-12-04 by running the e2e tests locally at `9fd3e83f`; CI run 46297246660 failed earlier in that test, on reading the log. ACT-4; AJ1d. | fixed, RFC-0052 (`aecbd3e0`) |
| AF14 | *History.* **A node moved to another slot of the same parent was not among the `nodes` of its `page.edit`.** Breaks ACT-1. Only a change of the parent counted as a move, so the entry named the parent alone. Found 2026-12-25 while the statement was corrected. | fixed by amending RFC-0070 |

### History

*History.* The first draft (2026-11-27) kept the record in the default bucket as one shared chain
across containers. Later the same day it moved to external activity sinks with per-instance chains,
an optional `ActivityReader`, an in-CMS `/activity` screen, dashboard integration, an MCP
`list_activity` tool, and pre-write `failClosed` (`attempted`/`failed`) recording. On 2026-11-28 it
was simplified to write-only external adapters, individually signed chainless entries, post-write
awaited fail-open recording in the service layer, and client-side dashboard recent items kept
separate (AU3, AU4, AU8, AD1, AD2); the service contract was also generalized to the `logging`
service kind (`contracts/logging.md`), keeping `SignedEnvelope` out of `@genoacms/contracts`.

### Verification

**AS1.** 2026-11-29, falsification audit of ACT-1 to ACT-6, LOG-1 to LOG-3 and `signing.md` ENV-1,
and scenario audit of AJ1a to AJ1d, AJ2a and AJ2c, as RFC-0052 added them, at `6626c366`, by an
agent that wrote none of the code. 102 mutations: 67 fail a test, one is equivalent (`work.catch`
inside `withinTimeout`). Counterexamples: AF2 to AF10. It also found ENV-1 and ACT-1 behind the
code, and three Level lines short of the tests named, corrected in `e2491a58`. The e2e tests were
read, not run.

## Specification

### Recording

#### ACT-1 · What is recorded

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
| `page.edit` | `{ page, [nodes] }` on `succeeded`; `{ page }` on `failed` | PGE-4 (saving or building the page in the editor) |
| `page.edit` | `{ page, node }` | TOL-10 (add node), TOL-11 (set values), TOL-12 (move node), TOL-13 (remove node) |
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
| `passkey.link` | `{ account }` | PKY-10 (making a setup link) |
| `passkey.add` | `{ account }` | PKY-9 (adding the passkey), PKY-12 (adding one's own) |
| `passkey.remove` | `{ account, passkey }` on `succeeded`; `{ account }` on `failed` | PKY-11 (removing one's own passkey) |
| `policy.update` | `{}` | POL-2 (sequence and mark), written from the security screen |
| `key.rotate` | `{}` | KEY-3 (rotating) |
| `key.revoke` | `{ key }` | KEY-4 (revoking) |
| `webhooks.settings.update` | `{}` | HKS-5 (saving the settings) |
| `webhooks.resend` | `{ delivery }` | DLV-3 (resending), HKS-6 (failed deliveries) |
| `webhooks.delete` | `{ delivery }` | DLV-4 (deleting a failed delivery), HKS-6 (failed deliveries) |
| `session.sign-in`, `session.sign-out`, `mcp.token-refused` | ACT-3 (sessions and MCP auth), ACT-7 (failed sign-ins and refused tokens) | |
| `permission.denied` | ACT-4 (denials) | |

`items` are object names, and directory names ending in `/`. The `nodes` of a `page.edit` are the sorted uids of every node added, changed, moved or removed, and are left out when there are none. Its `node` is the node edited. Adding a child names the added node on `succeeded` and its parent on `failed`, and a target omits `node` when the edit has none. A `storage.move` `destination` is the new name for a single item and the destination directory for a selection. `account` and `agent` are subjects, `key` is a key id, and `delivery` is a `deliveryId`. `passkey` is a passkey's `name`.

Nothing else writes an entry:

- Reads or session refreshes.
- Automatic key rotation, key issuance, or root rotation, REG-5 (what root rotation writes).
- A setup link that is not valid, PKY-8 (the setup page), and what the CLI does with passkeys, CLI-23 (making a link) and CLI-24 (resetting).
- Creating absent manifests or policy, MAN-2 (absent manifest created signed) and POL-1 (the policy document), or a quarantine, MAN-3 (rejected manifest quarantined).
- Requests sending a page's webhook events while it is built, DLV-1 (delivering an event), which `page.build` covers.

Without a logging provider, no operation writes anything and every operation behaves as it would without this document.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/keys.server.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`, `packages/core/src/lib/script/activity/services.server.test.ts`, `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`, `packages/core/src/lib/script/configuration/passkeyAccounts.server.test.ts`, `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts`
- Level: unit, e2e

#### ACT-2 · Post-write recording in the service layer

An operation of ACT-1 whose action is not `session.*`, `mcp.*` or `permission.denied` is a
**change**. The service function demands its permissions, runs the operation, and then writes one
entry and awaits it (LOG-3):

- when the operation succeeds: outcome `succeeded`, with its target (including server-assigned IDs
  such as `document.create`'s `document`);
- when the operation fails with any error other than `PermissionDeniedError`: outcome `failed`, with
  `error` set to the failure's code (LOG-1), before rethrowing the failure.

An operation on a selection, which a person starts from a list screen (`page.delete`, `document.delete`,
`storage.upload`, `storage.move`, `storage.delete`), writes these entries for the whole selection
instead of one per item (AU14):

- one with outcome `succeeded`, whose array member lists the items done, written when any was;
- one with outcome `failed`, whose array member lists the items that failed and whose `error` is the
  code of the first failure, written when any failed.

An item the operation never attempted, because it stopped at an earlier failure, is in neither.
A storage selection whose items lie in more than one bucket is recorded as one selection per bucket,
in the order the buckets first appear in it, each naming its bucket in its target (AU15).

A `PermissionDeniedError` is recorded only as `permission.denied` (ACT-4), never as a failed change.
For `key.revoke` of the current key (`signing.md` KEY-4), recording runs after rotation and
revocation complete, so the entry is signed by the newly minted current key.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/keys.server.test.ts`, `packages/core/src/lib/script/activity/services.server.test.ts`
- Level: unit, e2e

#### ACT-3 · Sessions and MCP authentication

| Event | Entry | Recorded |
| :-- | :-- | :-- |
| a sign-in admits an identity (`contracts/authentication.md` AUTHN-5) | `session.sign-in`, outcome `succeeded`, target `{ provider }`, the provider's key | after the identity is admitted, awaited before returning the response; fail-open (ACT-5) |
| a sign-in fails | none (ACT-7) | |
| a person signs out | `session.sign-out`, outcome `succeeded`, target `{}` | awaited; fail-open; the session ends either way |

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/sessions.server.test.ts`, `packages/core/src/routes/page.server.test.ts`
- Level: unit, e2e

#### ACT-4 · Denials

Each `PermissionDeniedError` (`authorization.md` GRT-5) that a request or MCP tool call meets
writes `permission.denied`, outcome `denied`, target `{ permission, resource }`, `resource` omitted
for an instance-scoped permission, once however many boundaries it passes: a request that meets two
denials records two, and a selection records its first. A gate that hides an element (ENF-4) is not
a denial. The write is awaited and fail-open, and the request is answered, and its error logged, as
it would be without the record (`shell.md` SHL-2): an unexpected error or storage-service access
denial is logged with a correlation ID header (`[genoacms:error] [<errorId>]`) followed by its stack
and the stack of each of its causes, and a remote function's invalid arguments with that correlation
ID prefix and their issues.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/denials.server.test.ts`, `packages/core/src/lib/script/activity/services.server.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts`
- Level: unit, e2e

#### ACT-5 · When the entry cannot be stored

Every write is fail-open (AU3). When signing fails, `logging.write` rejects, or the write
exceeds its timeout (LOG-3), core logs `[genoacms:activity] unrecorded: <action>: <reason>` and the
operation returns its own result or failure unchanged. No log line holds an email or a token.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`
- Level: unit, e2e

#### ACT-6 · The actor

An entry names who acted:

```ts
type Actor =
  | { kind: 'person', subject: string, email: string, address: string }
  | { kind: 'agent', subject: string, address: string }
  | { kind: 'anonymous', email?: string, address: string }
```

`AuthContext` carries optional `email` and `address`, populated at request entry and on `/mcp`
(AD4). A person's `subject` is their provider-scoped principal key `<provider>:<sub>`
(`authorization.md` RES-1) and their `email` is that of the session's access token. An agent's
subject starts with `agent:` (`agent-access.md` AGT-4). The actor of
`passkey.add` is the person the passkey is for. A failed `passkey.add` from the setup page is recorded only for a valid link. One from `My passkeys` is
recorded whenever the record of its session could be read. `anonymous` is the actor of the entries of
ACT-7, which says when it carries `email`. `address` is the client address as
`contracts/authentication.md` AUTHN-10 takes it, `unknown` when the hosting layer reports none.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/entry.test.ts`, `packages/core/src/lib/script/passkeys/setup.server.test.ts`, `packages/core/src/lib/script/passkeys/own.server.test.ts`
- Level: unit, e2e

#### ACT-7 · Failed sign-ins and refused MCP tokens

**New.** Implemented only with the limits of AD7, or after them.

| Event | Entry | Recorded |
| :-- | :-- | :-- |
| a sign-in fails with `invalid-credentials` | `session.sign-in`, outcome `failed`, target `{}` | awaited; fail-open (ACT-5) |
| a sign-in fails with `too-many-attempts` or `sign-in-unavailable` | none | |
| `/mcp` refuses a token that matches no agent (`agent-access.md` MCP-2) | `mcp.token-refused`, outcome `failed`, target `{}` | awaited; fail-open; a request without `Authorization` and a request answered 429 (MCP-3) write nothing |

The actor of both is `anonymous` (ACT-6). On a failed sign-in, `email` is included only when the
submitted string is at most 254 characters and matches `^[^\s@]+@[^\s@]+\.[^\s@]+$`; otherwise
`email` is omitted (AU7). `mcp.token-refused` omits `email`.

- Test: none yet
- Level: unit, e2e
- State: new (no RFC yet)

### The log

#### LOG-1 · An entry

An entry is an envelope (`signing.md` ENV-1) of the type `genoacms.activityEntry.v1`,
signed by the current subordinate key, whose payload has exactly these members, an optional one
omitted when unset (ENV-2):

```ts
interface ActivityEntry {
  at: number                                              // milliseconds since the Unix epoch
  actor: Actor                                            // ACT-6
  action: string                                          // ACT-1
  target: Record<string, string | string[] | number>
  outcome: 'succeeded' | 'failed' | 'denied'
  error?: string                                          // with 'failed' (ACT-2)
}
```

`error` is the part of the failure's message before its first `:` when that part matches
`^[a-z][a-z-]*(/[a-z][a-z-]*)*$`, and `error` otherwise. An entry never holds the content or a diff
of what was changed.

Core bounds `target` before signing (AD3):

1. Every string in `target`, an array's elements included, whose UTF-8 encoding exceeds 512 bytes
   is cut to its longest prefix of whole code points of at most 509 bytes, followed by `…`.
2. Every array member `<name>` with more than 50 elements keeps its first 50, and the member
   `<name>Total` is added, the number of elements it had.
3. While the `LogRecord` (LOG-2), serialized as JSON in UTF-8 with the signing algorithm's base64
   signature length reserved (4,412 bytes for ML-DSA-65, `signing.md` ENV-3), exceeds 65,536 bytes,
   the last element of the longest array member is removed; `<name>Total` is added when absent.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/entry.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`, `packages/core/src/lib/script/activity/services.server.test.ts`, `packages/core/src/lib/script/signing/envelope.test.ts`
- Level: unit, e2e

#### LOG-2 · The record the logging adapter receives

Each signed entry reaches the logging adapter as a `LogRecord`
(`contracts/logging.md` LOGS-1):

| Field | Value |
| :-- | :-- |
| `at` | the entry payload's `at` |
| `severity` | `'notice'` |
| `category` | `'activity'` |
| `labels` | `{ action: payload.action }`, plus `subject: payload.actor.subject` when the actor is not `anonymous` |
| `payload` | the signed envelope (`signing.md` ENV-1) |

An offline verifier checks an exported record's `payload` (the `SignedEnvelope`) against the root
public key and key manifest (`signing.md` VFY-1) and reads all authoritative fields from the signed
`ActivityEntry` inside it.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/entry.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`
- Level: unit, e2e

#### LOG-3 · Writing and timeout

Core signs each entry and calls `logging.write(record)` (`contracts/logging.md` LOGS-2)
directly, with no in-process queue or chain state, awaiting the result before the operation finishes.
If signing or `logging.write` has not settled within 3,000 ms, core treats it as failed with
`activity/timeout` and handles it by ACT-5.

- Test: `packages/core/e2e/activity.test.ts`, `packages/core/src/lib/script/activity/record.server.test.ts`
- Level: unit, e2e

#### LOG-4 · The config

`genoa.config` takes an optional stanza `logging?: { providers: Providers }`. When it is
absent, nothing is recorded (AU11). When it is present, `providers` has exactly one entry, whose
adapter is of the kind `logging`, or the issue `config/logging-provider-count` at
`logging.providers` reads `exactly one provider is allowed, found <n>`. The manifest carries the
stanza (`configuration.md` LDR-17).

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit
