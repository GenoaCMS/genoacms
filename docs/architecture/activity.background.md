---
type: background
---

# The activity record: background

Why [`activity.md`](activity.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**Recording happens post-write inside the service layer, awaited before responding.** RECORD-2,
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

### D-2

**Stateless per-entry write with a short timeout; no chains and no batch queue.** LOG-1,
LOG-3.
*Why:* on serverless runtimes containers are short-lived and scale independently, and removing a
whole chain or tail was already undetectable from the log alone. Dropping chains eliminates
per-process mutable state, monotonic clock clamping, serialized flush queues, cross-page cursor
stitching, and partial-batch failure handling. Bounding `write` with a 3-second timeout ensures a
stalled logging provider degrades quickly to stderr instead of hanging CMS saves.
*Cost:* deleting a single entry at the provider cannot be detected from the remaining entries alone;
deletion protection relies on provider IAM (an append-only runtime identity) and locked log buckets.
Each recorded event makes one call to the logging adapter.

### D-3

**Array targets are bounded so every record fits under the 64 KiB contract ceiling.** LOG-1,
LOG-2.
*Why:* bulk operations (`storage.delete`, `storage.move`, `document.delete`, `composition.delete`) may
operate on thousands of items, which would exceed provider per-entry size limits (256 KiB on Cloud
Logging and CloudWatch Logs). Capping array targets at 50 names of at most 512 bytes each, plus a
count, keeps every serialized `LogRecord` well under 64 KiB (`contracts/logging.md` CONTRACT.LOGGING-2).
*Cost:* bulk operations over more than 50 items record the first 50 names and the total count rather
than every name, and a name longer than 512 bytes is recorded cut.

### D-4

**`AuthContext` carries optional `email` and `address` for actor attribution.** RECORD-6.
*Why:* GenoaCMS threads `AuthContext` explicitly through every gated service and avoids ambient
request state (`authorization/context.ts`). Carrying optional `email` and `address` on `AuthContext`
gives every service the actor fields it needs without changing service signatures.
*Cost:* `AuthContext` carries two audit fields beyond pure authorization data; callers that omit
them (such as unit tests) default `address` to `unknown`.

### D-5

**Signing activity entries avoids uncached per-call policy and secret reads.** LOG-1.
*Why:* `getCurrentSigningKey()` today re-reads `.genoacms/security/policy.json`, verifies its root
signature, reads `GENOACMS_SECURITY_POLICY_SEQUENCE`, fetches the subordinate seed from the secret
store, and re-derives the ML-DSA-65 keypair on every call: three cloud round trips per signature,
estimated at 200 to 500 ms, not measured. Caching immutable subordinate keys by `keyId` and
throttling the due-rotation check keeps signing overhead to ~5–15 ms CPU per write (and speeds up
existing signed writes too).
*Cost:* automatic rotation triggers within the cache window after a key falls due rather than on the
exact millisecond; explicit rotation and revocation on `/configuration/keys` still invalidate caches
immediately. `signing.md` SIGNING.REGISTRY-7 states the cache and its window (SIGNING.U-4).

### D-6

**Revoking a key invalidates verification of entries it signed earlier.** LOG-1.
*Why:* GenoaCMS keeps one trust root and one key manifest (`signing.md` SIGNING.REGISTRY-1), where revocation is
retroactive so a leaked key cannot forge backdated documents. Reusing the same manifest avoids a
second key lifecycle. Because `key.revoke` records post-write after rotating the current key, the
revocation entry itself is signed by the new key and remains verifiable.
*Cost:* entries signed by a key before it was revoked fail standard `SIGNING.VERIFY-1` verification once that
key is revoked, though an offline verifier can still distinguish a revoked `keyId` listed in the
manifest from an unknown key or bad signature.

### D-7

**Anonymous entries rely on the sign-in and token limits.** RECORD-7.
*Why:* failed sign-ins and refused tokens are the evidence of an attempt to guess credentials, the
case a forensic trail exists for.
*Cost:* each costs a signature (5 to 15 ms of CPU) and a billed write at the provider, triggered by
anyone who can reach the instance. The limits bound it: `contracts/authentication.md` CONTRACT.SIGNIN-8 to
CONTRACT.SIGNIN-11, and `agent-access.md` AGENT.ENDPOINT-3, which is **New**. RECORD-7 is therefore implemented only with
those limits or after them.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-11-27: GenoaCMS records the changes made through it to pages and components, documents, storage, configuration, signing keys and access, so that an operator has forensic evidence of who did what and when (issue #32). Changes made directly in the operator's cloud are out of scope. This supersedes AGENT.U-10 and fixes `components/` COMPONENTS.F-13 and COMPONENTS.F-22 and `agent-access.md` AGENT.F-1: a build's entry attributes the tree, and COMPONENTS.TREE-1 is unchanged. | RECORD-1 |
| U-2 | 2026-11-28: the record is kept by a **logging** provider, an adapter of the service kind `logging` that the operator chooses: a managed logging service, a queue, or another external store. Core keeps no entries itself. | LOG-2, LOG-4, `contracts/logging.md` |
| U-3 | 2026-11-28: recording is post-write, awaited before responding, and fail-open. A change or sign-in is never blocked when the logging provider cannot be reached; failures are logged to stderr. Keeping operations available—and declared administrators able to sign in (`authorization.md` ACCESS.D-9)—outweighs pre-write blocking. | RECORD-2, RECORD-5, LOG-3 |
| U-4 | 2026-11-28: each entry is signed individually with the current subordinate key, with no hash chain between entries. Entry authenticity comes from ML-DSA-65 signatures; deletion resistance is the provider's responsibility (locked log buckets and append-only IAM permissions). | LOG-1 |
| U-5 | 2026-11-27: besides changes, the record holds sign-ins, sign-outs, failed sign-ins, refused MCP tokens and permission denials; never reads. A sign-in or MCP token refused by rate limits before evaluation is not recorded. | RECORD-3, RECORD-4, RECORD-7 |
| U-6 | 2026-11-27: an entry holds who, what, the target, when and the outcome, never the content or a diff of the change: the content is in the object and its history (`components/` COMPONENTS.HISTORY-1). | LOG-1 |
| U-7 | 2026-11-28: a failed sign-in's entry carries the client address, and records the submitted email only when it is at most 254 characters and matches basic email syntax, so accidentally pasted passwords never enter the audit log. | RECORD-7 |
| U-8 | 2026-11-28: core does not read the activity record back, and the dashboard's client-side recent-items list stays separate. Operators inspect entries in their external logging service; in-CMS reading can be added later as an optional logging capability (`contracts/README.md` CONTRACT.D-1) without changing the write contract or envelope format. | `contracts/logging.md` CONTRACT.U-19 |
| U-9 | 2026-11-27: how long entries are kept is the logging provider's. A logging adapter that can set its provider's retention takes it as an option; absent, the retention configured at the provider stands. Core prunes nothing. | `contracts/logging.md` CONTRACT.LOGGING-4 |
| U-10 | 2026-11-27: `genoa rotate-root` and automatic subordinate key rotations are not recorded. The record is for principals of lesser authority. Those who deploy GenoaCMS are the developers who deploy the consuming apps and hold more authority in their organization; a root rotation makes them redeploy those apps, so it is already in their Git. An automatic rotation is the instance's own, and the request that triggered it has its own entry. Rotating and revoking on the key registry screen are recorded as changes of configuration. | RECORD-1 |
| U-11 | 2026-11-27: the record is optional. Without a logging provider nothing is recorded and every operation behaves as it would without this document; COMPONENTS.F-13, COMPONENTS.F-22 and AGENT.F-1 then stay open on that instance. | RECORD-1, LOG-4 |
| U-12 | 2026-11-27: core signs every entry, whatever the logging provider, and a logging adapter only stores what it receives. A managed logging service is trusted to keep entries, not to vouch for who wrote them: on Google Cloud any workload of the project allowed to write logs can write to any log name. | LOG-1, LOG-2 |
| U-13 | 2026-11-28: the first logging adapters are Google Cloud Logging, in `@genoacms/adapter-gcp/logging`, and AWS CloudWatch Logs, in `@genoacms/adapter-aws/logging`. | `contracts/logging.md` |
| U-14 | 2026-11-28: an operation on a selection is recorded once for the whole selection, not once per item: one `succeeded` entry listing the items done and, when some failed, one `failed` entry listing those, with the first failure's code. One entry per item would cost a signature, a write and, with a stalled provider, a 3 s timeout per item, and would leave the array targets and their bound (D-3) without a use. | RECORD-2 |
| U-15 | 2026-11-29: a storage target names one bucket, and the storage delete action deletes every item a request names, in whatever bucket, where moving keeps only the items of the route's bucket. The browse screen selects within one bucket (`storage.md` STORAGE.BROWSER-10), so only a request made by hand reaches several. The delete is kept as it is, and a selection reaching several buckets writes the entries of U-14 once per bucket, so every bucket a delete reached is in the record under its own name. Attributing every item to the first item's bucket would misname the rest. | RECORD-2 |
| U-16 | 2026-11-29: each denial is recorded once, however many boundaries it passes, so one request that meets two denials, such as two reads run together, records two; a selection records its first denial. RECORD-4 says so (F-10). RFC-0052. | RECORD-4 |
| U-17 | 2026-11-29: moving a selection checks write permission on every item it counts and its destination before refusing any item, so a person without the permission is denied, never told that an item cannot move below itself (F-9). RFC-0052. | RECORD-4, `storage.md` STORAGE.BROWSER-9 |
| U-18 | 2026-12-13, RFC-0065. Setting a page's webhook URLs, saving the webhook delivery settings, resending a delivery and deleting one are changes, recorded as `page.webhook-urls`, `webhooks.settings.update`, `webhooks.resend` and `webhooks.delete`. Sending a page's events while building is part of the build, which `page.build` records; nothing records each request. | RECORD-1 |
| U-19 | 2026-12-15, RFC-0070: Whole-page saves from the page editor (`savePage`) record `page.edit` with `{ page, [nodes] }` on `succeeded` (sorted UIDs of added, changed, moved, or removed nodes, omitting `nodes` when none changed) and `{ page }` on `failed`; single-node MCP tools keep `{ page, node }`. | RECORD-1, `components/` COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | **No test would notice the loader treating `logging: null` as no stanza, or leaving `logging` out of the manifest.** Breaks nothing today, and leaves LOG-4 unchecked: a present stanza has exactly one provider, and the manifest carries it. Cause: `packages/config/src/load/loader.test.ts` gives `logging: {}` and `{ providers: null }` but never `logging: null`, and checks the manifest's adapters, not `manifest.config.logging`; `manifest.test.ts` does not check that `toRuntimeManifest` keeps `logging`. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CONTRACT.S-10). LOG-4, `configuration.md` CONFIG.LOADER-17. | fixed, RFC-0051 (`065208d0`) |
| F-2 | **No test would notice a denial that ends a request outside a form action going unrecorded, in the admin interface or end to end.** Breaks nothing today, and leaves RECORD-4 unchecked where most requests end. Cause: dropping `recordIfDenied` from `handleError` in `packages/core/src/hooks.server.ts` passes every test: `denials.server.test.ts` hands `handleError` only a denial a selection already recorded, and `J-1d` reaches only the storage form's refusal and the MCP tool's. A denial from the storage page's `load` or from `listing.remote.ts`'s `nextPage` is tested at no level. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (S-1). RECORD-4. | fixed, RFC-0052 (`8f4582dc`) |
| F-3 | **No test would notice deleting a component, uploading or moving a selection going unrecorded, or a failed change recorded under the target of a success.** Breaks nothing today, and leaves RECORD-1 and RECORD-2 unchecked for those operations. Cause: removing `recordChange` from `deleteUserComponent` (the test deletes only a prebuilt component), or `recordPerBucket` from `uploadUserObjects` or `moveUserItems`, passes every test, and so does a wrong failed target for `createUserDocument`, `registerUserComponentHeader`, `createUserComponent` and `addUserChildNode`. `recordSelection` writing a `succeeded` entry for an empty `done`, or taking the last failure's code instead of the first, passes; so does a read such as `getUserComponentHeader` writing an entry. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (S-1). RECORD-1, RECORD-2. | fixed, RFC-0052 (`8f4582dc`) |
| F-4 | **No test would notice the activity timeout changed from 3000 ms, a timer left running after a fast write, or signing escaping the timeout and the fail-open.** Breaks nothing today, and leaves LOG-3 and RECORD-5 unchecked. Cause: `record.server.test.ts` reads `ACTIVITY_TIMEOUT_MS` from the module it tests, checks the timer count only after a write that timed out, and never makes `getCurrentSigningKey` hang or reject. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (S-1). LOG-3, RECORD-5. | fixed, RFC-0052 (`8f4582dc`) |
| F-5 | **No test would notice the bounds of LOG-1 off by one: an error code `foo/` or `a//b` accepted, a string cut at 508 bytes, `<name>Total` added for exactly 50 elements, or the shortest array, or its first element, cut.** Breaks nothing today, and leaves LOG-1's bounds unchecked at their edges. Cause: `entry.test.ts` checks each rule on values far from its edge. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (S-1). LOG-1. | fixed, RFC-0052 (`8f4582dc`) |
| F-6 | **No test would notice a failed sign-in writing `session.sign-in`, a sign-in or sign-out answered before its entry is written, or the sign-in recording another address.** Breaks nothing today, and leaves RECORD-3 unchecked: a failed sign-in writes nothing here (RECORD-7), and the write is awaited. Cause: `sessions.server.test.ts` checks successful sign-ins and sign-outs only after they resolve, and neither it nor `J-2a` checks `actor.address`. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (S-1). RECORD-3. | fixed, RFC-0052 (`8f4582dc`, `2ee1e330`) |
| F-7 | **No test would notice the client address recorded as `unknown` for every request, or a request's identity left off the MCP route.** Breaks nothing today, and leaves RECORD-6 unchecked. Cause: `clientAddressOf` has no test, dropping `definedMembers` from `withRequestIdentity` passes, and so does dropping `withRequestIdentity` from `routes/mcp/+server.ts`, end to end included: `J-1a` does not check the agent's `actor.address`, and accepts `unknown` for the person's. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (S-1). RECORD-6. | fixed, RFC-0052 (`8f4582dc`) |
| F-8 | **The e2e tests accept entries that a consumer's verification would refuse, and check little of what the scenarios record.** Breaks LOG-2 as the scenarios test it: an entry verifies with the key manifest and its public key by `signing.md` SIGNING.VERIFY-1. Cause: `verifiedActivity` in `packages/core/e2e/activityLog.ts` reads `.genoacms/keys/public.json` without checking its root signature and does not refuse a revoked key, and `readEntries` drops the entry's metadata, so no e2e test checks `labels`, `severity` or `timestamp`. `J-1a`, `J-2a` and `J-2c` do not check `actor.address`; `J-1d` accepts any `permission` and no `resource`; `J-1c` does not check that both writes were reported unrecorded, and checks no MCP call; `J-2c` does not check `target: {}`. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (S-1). LOG-2, RECORD-3, RECORD-4, RECORD-5, RECORD-6; J-1a, J-1c, J-1d, J-2a, J-2c. | fixed, RFC-0052 (`8f4582dc`) |
| F-9 | **A person without write permission who moves only items into themselves is recorded as failing with `storage/below-itself`, not as denied.** Breaks RECORD-4: the denial is recorded. Cause: the `move` action of `routes/(admin)/storage/[bucketId]/[...path]/contents/+page.server.ts` checks write permission only on the items that can move, so when none can, `requireUserWrites` passes an empty list and `moveUserItems` records each refusal. Decided by U-17. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (S-1). RECORD-4, `storage.md` STORAGE.BROWSER-9. | fixed, RFC-0052 (`0092680d`) |
| F-10 | **One request to `/components/pages/<page>` by a person lacking both `pages:read` and `components:read` records two denials, where RECORD-4 speaks of the one that ends the request.** Breaks RECORD-4 as written; the code is what U-16 decides. Cause: `components/pages/[pageName]/+layout.server.ts` runs `openUserPageEntry`, which records its denial, together with `listUserComponentCatalog`, whose denial ends the request in `handleError`. Decided by U-16. Found 2026-11-29 by the falsification and scenario audit of RFC-0052 (S-1). RECORD-4. | fixed, RFC-0052 (RECORD-4 amended, `8f4582dc`) |
| F-11 | **A request that fails leaves nothing in the server log: no unexpected error, its causes or a remote function's invalid arguments are logged.** Breaks RECORD-4: the request is answered as it would be without the record, and the e2e tests of `collections.md` COLLECTIONS.CATALOG-2 and COLLECTIONS.CATALOG-7, which find `collection/not-found` and `collection/unverifiable` in the server's output. Cause: RFC-0052 defines `handleError` in `packages/core/src/hooks.server.ts` to record a denial, and a defined hook replaces SvelteKit's default one, which logged the stack of each unknown error and of its causes, and each validation failure's issues. Found 2026-12-04 in CI run 46297246660 at `9fd3e83f`. RECORD-4. | fixed, RFC-0052 (RECORD-4 amended, `995d411e`) |
| F-12 | **The e2e test of a denied page load fails whatever is recorded: it expects 403 where the page answers 500.** Breaks nothing in the code, and leaves a denial in a `load` outside storage unchecked end to end. Cause: RFC-0052's amendment has `J-1d, RECORD-4: a page whose load is denied records a verified permission.denied entry` expect `/collections/authors` to answer 403, but outside storage a denial propagates and SvelteKit answers 500 (`authorization.md` ACCESS.F-6, open), which RECORD-4 leaves as it is. Found 2026-12-04 in CI run 46297246660 at `9fd3e83f`. RECORD-4; J-1d. | fixed, RFC-0052 (`aecbd3e0`) |
| F-13 | **The e2e test of an agent's denied operation fails whatever is recorded: it expects the denial of `db:collection:write` where the agent is denied `db:collection:read`.** Breaks nothing in the code, and leaves an agent's denial unchecked end to end. Cause: RFC-0052's amendment has `J-1d, RECORD-4: a denied operation records a verified permission.denied entry` call `create_document` as an agent holding neither permission on `test`, and `create_document` checks `db:collection:read` first, to resolve the definition (`agent-access.md`). Found 2026-12-04 by running the e2e tests locally at `9fd3e83f`; CI run 46297246660 failed earlier in that test, on reading the log. RECORD-4; J-1d. | fixed, RFC-0052 (`aecbd3e0`) |
| F-14 | *History.* **A node moved to another slot of the same parent was not among the `nodes` of its `page.edit`.** Breaks RECORD-1. Only a change of the parent counted as a move, so the entry named the parent alone. Found 2026-12-25 while the statement was corrected. | fixed by amending RFC-0070 |

## Verification

**S-1.** 2026-11-29, falsification audit of RECORD-1 to RECORD-6, LOG-1 to LOG-3 and `signing.md` SIGNING.ENVELOPE-1,
and scenario audit of J-1a to J-1d, J-2a and J-2c, as RFC-0052 added them, at `6626c366`, by an
agent that wrote none of the code. 102 mutations: 67 fail a test, one is equivalent (`work.catch`
inside `withinTimeout`). Counterexamples: F-2 to F-10. It also found SIGNING.ENVELOPE-1 and RECORD-1 behind the
code, and three Level lines short of the tests named, corrected in `e2491a58`. The e2e tests were
read, not run.

## History

*History.* The first draft (2026-11-27) kept the record in the default bucket as one shared chain
across containers. Later the same day it moved to external activity sinks with per-instance chains,
an optional `ActivityReader`, an in-CMS `/activity` screen, dashboard integration, an MCP
`list_activity` tool, and pre-write `failClosed` (`attempted`/`failed`) recording. On 2026-11-28 it
was simplified to write-only external adapters, individually signed chainless entries, post-write
awaited fail-open recording in the service layer, and client-side dashboard recent items kept
separate (U-3, U-4, U-8, D-1, D-2); the service contract was also generalized to the `logging`
service kind (`contracts/logging.md`), keeping `SignedEnvelope` out of `@genoacms/contracts`.
