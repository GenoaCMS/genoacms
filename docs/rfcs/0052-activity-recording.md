---
type: rfc
number: 52
title: Core records activity through the logging contract
status: auditing
commits: [f3b6f4c1, 70476dcd, 8f4582dc, 2ee1e330, 0092680d, aecbd3e0, 995d411e]
audit: []
depends: [51, 53]
architecture: [architecture/activity.md, architecture/signing.md, architecture/storage.md]
changes: [ACTIVITY.RECORD-1 added, ACTIVITY.RECORD-2 added, ACTIVITY.RECORD-3 added, ACTIVITY.RECORD-4 added, ACTIVITY.RECORD-5 added, ACTIVITY.RECORD-6 added, ACTIVITY.LOG-1 added, ACTIVITY.LOG-2 added, ACTIVITY.LOG-3 added, SIGNING.ENVELOPE-1 compatible, STORAGE.BROWSER-9 compatible]
commit-subject: "feat(core): record activity through the logging contract (RFC-0052)"
---

# RFC-0052: Core records activity through the logging contract

## Summary

GenoaCMS has no server-side record of who changed components, pages, documents, storage,
configuration, signing keys or access, nor of sign-ins, sign-outs or permission denials
(`components/` COMPONENTS.F-13, COMPONENTS.F-22; `agent-access.md` AGENT.F-1; issue #32). RFC-0051 delivered the write-only
`logging` contract, the `logging` config stanza, `host.logging()`, and the Cloud Logging and
CloudWatch Logs adapters. This RFC wires core to record activity through `host.logging()`,
implementing `activity.md` ACTIVITY.RECORD-1 to ACTIVITY.RECORD-6 and ACTIVITY.LOG-1 to ACTIVITY.LOG-3. Failed sign-ins and refused MCP
tokens (ACTIVITY.RECORD-7) are not part of it: ACTIVITY.D-7 ties them to the sign-in and token limits
(`contracts/authentication.md` CONTRACT.SIGNIN-8 to CONTRACT.SIGNIN-11 / RFC-0031, `agent-access.md` AGENT.ENDPOINT-3). It
depends on RFC-0053, whose signing key cache (`activity.md` ACTIVITY.D-5) keeps a recorded write from
costing three secret-store round trips.

1. **Signing type:** add `genoacms.activityEntry.v1` to `DOCUMENT_TYPES` in `signing/envelope.ts`
   (SIGNING.ENVELOPE-1, ACTIVITY.LOG-1).
2. **Actor attribution:** carry optional `email` and `address` on `AuthContext` without mutating
   cached grant contexts, populated from the request in `hooks.server.ts` and `/mcp` (ACTIVITY.RECORD-6, ACTIVITY.D-4).
3. **Activity entry and emitter:** pure formatting, target bounding and `LogRecord` construction in
   `activity/entry.ts` (ACTIVITY.RECORD-6, ACTIVITY.LOG-1, ACTIVITY.LOG-2), and fail-open, 3,000 ms timeout-bounded signing and
   `logging.write` in `activity/record.server.ts` (ACTIVITY.RECORD-2, ACTIVITY.RECORD-5, ACTIVITY.LOG-3).
4. **Service-layer recording:** wrap every mutating `user.server.ts` / `agents/administration.server.ts`
   operation with post-write `recordChange` / `recordResultChange` (ACTIVITY.RECORD-1, ACTIVITY.RECORD-2), add service
   functions for the list screens' selections that record the whole selection with
   `recordSelection` (ACTIVITY.RECORD-2, ACTIVITY.U-14), record
   sign-in and sign-out in `auth/auth.server.ts` (ACTIVITY.RECORD-3), and record
   `PermissionDeniedError` once at each request / MCP boundary (ACTIVITY.RECORD-4).
5. **Tests:** unit tests for pure logic, timeout/fail-open, every service action, sessions and
   denials; end-to-end tests in `packages/core/e2e/activity.test.ts` covering ACTIVITY.J-1a to ACTIVITY.J-1d, ACTIVITY.J-2a
   and ACTIVITY.J-2c against real Cloud Logging (with signature verification against the instance's published
   key manifest) and a separate fail-open build.

**Amended after its falsification and scenario audit** (`activity.md` ACTIVITY.S-1; ACTIVITY.U-16, ACTIVITY.U-17):
- ACTIVITY.RECORD-4 says that each denial is recorded once, so a request meeting two records two (ACTIVITY.F-10, ACTIVITY.U-16);
- moving a selection checks write permission on every counted item before refusing any, so a
  person without it is denied (ACTIVITY.F-9, ACTIVITY.U-17; `storage.md` STORAGE.BROWSER-9);
- the e2e harness verifies the key manifest's root signature, refuses a revoked key and keeps an
  entry's metadata, and the scenario tests check what their scenarios record (ACTIVITY.F-8);
- tests for what no test checked: denials ending a request in `handleError`, `load` and
  `nextPage` (ACTIVITY.F-2), the wrappers and failed targets of ACTIVITY.RECORD-1 and ACTIVITY.RECORD-2 (ACTIVITY.F-3), the timeout and the
  fail-open of signing (ACTIVITY.F-4), the edges of ACTIVITY.LOG-1's bounds (ACTIVITY.F-5), ACTIVITY.RECORD-3's failed sign-in, awaiting
  and address (ACTIVITY.F-6), and ACTIVITY.RECORD-6's address and request identity (ACTIVITY.F-7).

**Amended after its first e2e run** (`activity.md` ACTIVITY.F-11 to ACTIVITY.F-13):
- ACTIVITY.RECORD-4 says that the request's error is logged as it would be without the record, and
  `handleError` logs what SvelteKit's default hook logged, which defining it had silenced (ACTIVITY.F-11);
- the e2e test of a denied page load checks that the page is refused, not that it answers 403,
  which ACCESS.F-6 leaves for its own RFC (ACTIVITY.F-12);
- the e2e test of an agent's denied operation expects the denial of `db:collection:read`, which
  `create_document` checks first (ACTIVITY.F-13).

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/signing/envelope.ts` | add `'genoacms.activityEntry.v1'` to `DOCUMENT_TYPES` (SIGNING.ENVELOPE-1, ACTIVITY.LOG-1) |
| `packages/core/src/lib/script/signing/envelope.test.ts` | verify `genoacms.activityEntry.v1` is accepted by `sign` and `verify` |
| `packages/core/src/lib/script/authorization/context.ts` | add optional `email?: string` and `address?: string` to `AuthContext`; export `withRequestIdentity` and `clientAddressOf` (ACTIVITY.D-4, ACTIVITY.RECORD-6) |
| `packages/core/src/lib/script/activity/entry.ts` | new: `ACTIVITY_ENTRY_TYPE`, `Actor`, `ActivityEntry`, `ActivityOutcome`, `ActivityTarget`, `buildActor`, `errorCodeOf`, `truncateUtf8`, `boundTarget`, `toLogRecord` (ACTIVITY.RECORD-6, ACTIVITY.LOG-1, ACTIVITY.LOG-2) |
| `packages/core/src/lib/script/activity/record.server.ts` | new: `ACTIVITY_TIMEOUT_MS = 3_000`, `SelectionOutcome`, `recordActivity`, `recordChange`, `recordResultChange`, `recordSelection`, `recordDenial`, `recordIfDenied` (ACTIVITY.RECORD-2, ACTIVITY.RECORD-4, ACTIVITY.RECORD-5, ACTIVITY.LOG-3) |
| `packages/core/src/lib/script/activity/entry.test.ts` | new, by §Tests |
| `packages/core/src/lib/script/activity/record.server.test.ts` | new, by §Tests |
| `packages/core/src/lib/script/activity/selections.ts` | new: `SelectionOutcome`, and the three ways a selection runs: `untilFirstFailure`, `eachInTurn`, `allAtOnce` (ACTIVITY.RECORD-2) |
| `packages/core/src/lib/script/activity/services.server.test.ts` | new: unit tests covering every ACTIVITY.RECORD-1 service action but the keys and the policy (succeeded, failed, denied), and the selections of ACTIVITY.RECORD-2 |
| `packages/core/src/lib/script/activity/keys.server.test.ts` | new: `key.rotate`, `key.revoke` and `policy.update` against the real key resolution and memory secrets, which `services.server.test.ts`'s mocks would replace |
| `packages/core/src/lib/script/activity/denials.server.test.ts` | new: ACTIVITY.RECORD-4 at the routes that answer a denial themselves, and a denial recorded once across a selection and `handleError`; by the second amendment, the error `handleError` logs (ACTIVITY.RECORD-4) |
| `packages/core/src/routes/(admin)/components/editor/[componentId]/save.remote.ts`, `packages/core/src/routes/(admin)/components/registrar/[componentId]/publish.remote.ts`, `packages/core/src/routes/(admin)/components/editor/+page.server.ts`, `packages/core/src/routes/(admin)/components/registrar/+page.server.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.server.ts` | await `recordIfDenied(ctx, error)` in the catch that answers the denial; the answer is unchanged (ACTIVITY.RECORD-4) |
| `packages/core/src/lib/script/activity/sessions.server.test.ts` | new: ACTIVITY.RECORD-3 sign-in and sign-out, with the session mocks of `auth.server.test.ts` |
| `packages/core/src/lib/script/components/componentHeader/user.server.ts` | wrap `registerUserComponentHeader`, `updateUserComponentHeader`, `undoUserComponentHeader`, `redoUserComponentHeader`, `deleteUserComponentHeader` with `recordChange` |
| `packages/core/src/lib/script/components/editor/user.server.ts` | wrap `createUserComponent`, `saveUserComponentBody`, `undoUserComponentBody`, `redoUserComponentBody`, `deleteUserComponent` with `recordChange` |
| `packages/core/src/lib/script/components/publication/user.server.ts` | wrap `publishUserComponent` with `recordChange` |
| `packages/core/src/lib/script/components/page/user.server.ts` | wrap `createUserPage`, `editUserNode`, `addUserChildNode`, `moveUserNode`, `removeUserNode`, `setUserValues`, `setUserPreviewURL`, `stepUserPage`, `generateUserReadablePageTree`, `deleteUserPage` with `recordChange`; new `deleteUserPages` |
| `packages/core/src/lib/script/database/user.server.ts` | wrap `createUserDocument`, `updateUserDocument`, `deleteUserDocument` with `recordChange`; new `deleteUserDocuments` |
| `packages/core/src/lib/script/storage/user.server.ts` | wrap `uploadUserObject`, `createUserDirectory`, `moveUserObject`, `moveUserDirectory`, `deleteUserObject`, `deleteUserDirectory` with `recordChange`; new `uploadUserObjects`, `moveUserItems`, `deleteUserItems`, recorded per bucket (ACTIVITY.U-15) |
| `packages/core/src/lib/script/storage/bulkResult.ts` | `actInTurn` is replaced by `bulkResultOf(outcome, nameOf)`, which logs `storage/item-failed: <name>` for each failed item and returns the `BulkResult` (STORAGE.BROWSER-14) |
| `packages/core/src/lib/script/components/page/edits.ts` | export `sentValues`, which names the values an edit sends, for `editUserNode`'s target |
| `packages/core/src/routes/(admin)/components/pages/+page.server.ts` | `deleteSelected` calls `deleteUserPages` and builds its `selection/partial` failure from the outcome |
| `packages/core/src/routes/(admin)/collections/[collectionName]/+page.server.ts` | `deleteDocuments` calls `deleteUserDocuments` and rethrows `failed[0].error` when there is one |
| `packages/core/src/routes/(admin)/collections/[collectionName]/page.server.test.ts` | the mock of `#lib/script/database/user.server.js` gives `deleteUserDocuments` in place of `deleteUserDocument`, resolving `{ done: ids, failed: [] }`; the test asserts the one call `deleteUserDocuments(ctx, collection, ids)` in place of one call per id. The response it asserts is unchanged |
| `packages/core/src/lib/script/authorization/administration.server.ts` | pass `existed: boolean` as second argument to `upsertAccount`'s callback so `upsertUserAccount` distinguishes `account.create` from `account.update` |
| `packages/core/src/lib/script/configuration/user.server.ts` | wrap `createUserRole`, `updateUserRole`, `deleteUserRole`, `upsertUserAccount`, `assignUserAccountRoles`, `removeUserAccount` with `recordResultChange` |
| `packages/core/src/lib/script/agents/administration.server.ts` | wrap `createAgent`, `updateAgent`, `reissueAgentToken`, `revokeAgent` with `recordChange` |
| `packages/core/src/lib/script/securityPolicy/user.server.ts` | wrap `updateUserSecurityPolicy` with `recordResultChange` |
| `packages/core/src/lib/script/signing/user.server.ts` | wrap `rotateUserSubordinateKey`, `revokeUserSubordinateKey` with `recordResultChange` (running post-write so `key.revoke` of the current key signs with the newly rotated key) |
| `packages/core/src/lib/script/auth/auth.server.ts` | `login(..., address: string)`, a required parameter, records `session.sign-in` `succeeded`; `logout(cookies, actor: Actor \| undefined)` records `session.sign-out` `succeeded` when `actor` is set (ACTIVITY.RECORD-3) |
| `packages/core/src/routes/login/+page.server.ts` | pass `clientAddressOf(event)` to `login` |
| `packages/core/src/lib/script/auth/auth.server.test.ts` | pass `'127.0.0.1'` to every `login` call and `undefined` to every `logout` call; its mock of `#lib/script/host.server.js` gains `logging: async () => undefined`; no assertion changes |
| `packages/core/src/lib/script/storage/user.server.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts` | their mocks of `#lib/script/host.server.js` gain `logging: async () => undefined`; no assertion changes |
| `packages/core/src/routes/+page.server.ts` | pass actor `{ subject, email, address }` from `locals.auth` and `clientAddressOf(event)` to `logout` |
| `packages/core/src/hooks.server.ts` | attach `email` and `address` via `withRequestIdentity`; export `handleError` recording unhandled `PermissionDeniedError` (ACTIVITY.RECORD-4, ACTIVITY.RECORD-6), and, by the second amendment, logging the error with `logServerError` (ACTIVITY.RECORD-4) |
| `packages/core/src/lib/script/serverErrors.server.ts` | new, by the second amendment: `logServerError` (ACTIVITY.RECORD-4) |
| `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/+page.server.ts` | `uploadObject`, `move` and `delete` call `uploadUserObjects`, `moveUserItems` and `deleteUserItems` in place of `actInTurn` over single items; `await recordDenial(ctx, caught)` before returning `fail(403)` / `error(403)` on `PermissionDeniedError` (ACTIVITY.RECORD-4) |
| `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/listing.remote.ts` | `await recordDenial(ctx, caught)` before `error(403)` on `PermissionDeniedError` (ACTIVITY.RECORD-4) |
| `packages/core/src/lib/script/mcp/protocol.ts` | required fourth param `options: { onDenied: (ctx: AuthContext, error: PermissionDeniedError) => Promise<void> }` on `handleMessage`, awaited when a tool throws `PermissionDeniedError` |
| `packages/core/src/lib/script/testing/mcp.ts` | the helper takes an optional `onDenied`, default `async () => {}`, and passes `{ onDenied }` to `handleMessage` |
| `packages/core/src/routes/mcp/+server.ts` | attach `address` via `withRequestIdentity` and pass `onDenied: recordDenial` to `handleMessage` (ACTIVITY.RECORD-4, ACTIVITY.RECORD-6) |
| `packages/core/src/lib/script/testing/host.ts` | add `setLoggingAdapter(adapter)` / `clearLoggingAdapter()` to `withDeclarations` so unit tests can capture `LogRecord`s |
| `packages/core/src/lib/script/testing/signingKeys.ts` | `testKeyResolution` gains `markSigningStateStale: () => {}`, which the key and policy services now import (RFC-0053) |
| `packages/core/evidence/permissionMatrix.ts`, `packages/core/evidence/permissionMatrix.test.ts` | the five selection operations join `matrixOperations`, with the permissions of their single-item twins in each role; each throws its first failure so a denial is seen |
| `packages/core/genoa.config/e2e.ts` | add `logging` stanza using `@genoacms/adapter-gcp/logging` with `projectId: process.env.GENOACMS_E2E_LOGGING_PROJECT ?? projectId` and `logName: process.env.GENOACMS_E2E_LOG_NAME ?? 'genoacms-e2e'` |
| `packages/core/e2e/build.ts`, `packages/core/e2e/globalSetup.ts`, `packages/core/e2e/server.ts` | generate a per-run `logName`, provide it to E2E tests, and build a second throwaway artifact (`.genoacms/build-failing-logging`) pointing at an unwritable GCP project for ACTIVITY.J-1c; remove it on teardown |
| `packages/core/e2e/activity.test.ts` | new: E2E tests covering ACTIVITY.J-1a, ACTIVITY.J-1b, ACTIVITY.J-1c, ACTIVITY.J-1d, ACTIVITY.J-2a, ACTIVITY.J-2c; by the second amendment, ACTIVITY.J-1d's denied load checks that the page is refused (ACTIVITY.F-12), and its agent's denial names `db:collection:read` (ACTIVITY.F-13) |
| `packages/core/e2e/activityLog.ts` | new: `verifiedEntries` and `settledEntries`, which read activity entries back from Cloud Logging and verify each against the published key manifest and key file (SIGNING.VERIFY-1) |
| `packages/core/e2e/client.ts` | new `signOut(server, cookie)`, which submits `?/logout` as the dashboard does |
| `packages/core/package.json` | add `@google-cloud/logging` `^11` to `devDependencies` for `e2e/activity.test.ts` read-back |
| `pnpm-lock.yaml` | updated lockfile for `@google-cloud/logging` in `@genoacms/core` devDependencies, and for the logging dependencies RFC-0051 added to the adapters |
| `.changeset/activity-recording.md` | `'@genoacms/core': minor`; one paragraph describing server-side signed activity recording |

```ts
// packages/core/src/lib/script/authorization/context.ts
interface AuthContext {
  subject: string
  grants: Grant[]
  fromDeclarationsOnly: boolean
  email?: string
  address?: string
}
function withRequestIdentity (
  ctx: AuthContext,
  identity: { email?: string, address?: string }
): AuthContext
function clientAddressOf (event: { getClientAddress?: () => string }): string

// packages/core/src/lib/script/activity/entry.ts
const ACTIVITY_ENTRY_TYPE = 'genoacms.activityEntry.v1' as const

type Actor =
  | { kind: 'person', subject: string, email: string, address: string }
  | { kind: 'agent', subject: string, address: string }
  | { kind: 'anonymous', email?: string, address: string }

type ActivityOutcome = 'succeeded' | 'failed' | 'denied'
type ActivityTarget = Record<string, string | string[] | number>

interface ActivityEntry {
  at: number
  actor: Actor
  action: string
  target: ActivityTarget
  outcome: ActivityOutcome
  error?: string
}

function buildActor (ctx: AuthContext): Actor
function errorCodeOf (error: unknown): string
function truncateUtf8 (value: string, maxBytes?: number): string
function boundTarget (
  target: ActivityTarget,
  meta: { at: number, actor: Actor, action: string, outcome: ActivityOutcome, error?: string, alg: AlgorithmName, keyId: string },
  maxBytes?: number
): ActivityTarget
function toLogRecord (entry: ActivityEntry, envelope: SignedEnvelope): LogRecord

// packages/core/src/lib/script/activity/record.server.ts
const ACTIVITY_TIMEOUT_MS = 3_000

async function recordActivity (
  actor: Actor,
  action: string,
  target: ActivityTarget,
  outcome: ActivityOutcome,
  error?: string
): Promise<void>

async function recordChange<T> (
  ctx: AuthContext,
  action: string,
  target: ActivityTarget | ((result: T) => ActivityTarget),
  failedTarget: ActivityTarget,
  fn: () => Promise<T>
): Promise<T>

async function recordResultChange<T extends { ok: true, value: unknown } | { ok: false, reason: string }> (
  ctx: AuthContext,
  action: string | (() => string),
  target: ActivityTarget,
  fn: () => Promise<T>
): Promise<T>

interface SelectionOutcome<T> {
  done: T[]
  failed: Array<{ item: T, error: unknown }>
}

async function recordSelection<T> (
  ctx: AuthContext,
  action: string,
  target: (items: T[]) => ActivityTarget,
  outcome: SelectionOutcome<T>
): Promise<void>

async function recordDenial (ctx: AuthContext, error: PermissionDeniedError): Promise<void>
async function recordIfDenied (ctx: AuthContext | undefined, error: unknown): Promise<void>

// packages/core/src/lib/script/components/page/user.server.ts
async function deleteUserPages (ctx: AuthContext, names: string[]): Promise<SelectionOutcome<string>>

// packages/core/src/lib/script/database/user.server.ts
async function deleteUserDocuments (ctx: AuthContext, collection: DocumentRef['collection'], ids: string[]): Promise<SelectionOutcome<string>>

// packages/core/src/lib/script/storage/user.server.ts
type Upload = { reference: ObjectReference, data: ObjectPayload }
type Move = { reference: ObjectReference, destination: string }
async function uploadUserObjects (ctx: AuthContext, uploads: Upload[]): Promise<SelectionOutcome<Upload>>
async function moveUserItems (ctx: AuthContext, directory: string, moves: Move[], refuse: (move: Move) => Error | undefined): Promise<SelectionOutcome<Move>>
async function deleteUserItems (ctx: AuthContext, references: ObjectReference[]): Promise<SelectionOutcome<ObjectReference>>

// packages/core/src/lib/script/storage/bulkResult.ts
function bulkResultOf<T> (outcome: SelectionOutcome<T>, nameOf: (item: T) => string): BulkResult
```

## Specification

The added statements are as `activity.md` (ACTIVITY.RECORD-1 to ACTIVITY.RECORD-6, ACTIVITY.LOG-1 to ACTIVITY.LOG-3) gives them at this RFC's
commit; their state becomes `new (RFC-0052)`. ACTIVITY.RECORD-7 stays `new (no RFC yet)` (ACTIVITY.D-7).

The changed statement, with the inserted text marked:

### `architecture/signing.md`

#### SIGNING.ENVELOPE-1 · The envelope (changed, compatible)

`… `type` is the versioned type of the document, defined with the document, such as
`genoacms.roles.v1` (`authorization.md`), `genoacms.pageTree.v1` (`components/`)<ins> or
`genoacms.activityEntry.v1` (`activity.md`)</ins>. …`
The rest of SIGNING.ENVELOPE-1 is unchanged.

### Amended by the audit

**ACTIVITY.RECORD-4**, by the amendment. The first two sentences become:

> Each `PermissionDeniedError` (`authorization.md` ACCESS.GRANT-5) that a request or MCP tool call meets
> writes `permission.denied`, outcome `denied`, target `{ permission, resource }`, `resource`
> omitted for an instance-scoped permission, once however many boundaries it passes: a request that
> meets two denials records two, and a selection records its first.

The rest of ACTIVITY.RECORD-4 is unchanged.

**ACTIVITY.RECORD-4**, by the second amendment (ACTIVITY.F-11). Its last sentence becomes:

> The write is awaited and fail-open, and the request is answered<ins>, and its error logged,</ins>
> as it would be without the record<ins>: an unexpected error is logged with its stack and the stack
> of each of its causes, and a remote function's invalid arguments with their issues</ins>.

### `architecture/storage.md`

#### STORAGE.BROWSER-9 · Moving here (changed, compatible), by the amendment

After `A directory moved into itself or below itself fails, as an item (STORAGE.BROWSER-14).`:
<ins>`Before moving anything, it needs write permission on every item it counts and on that item's
destination; without it, nothing moves and the request is denied.`</ins>
The rest of STORAGE.BROWSER-9 is unchanged.

### Details for the implementer

- **The move action**, by the amendment: in `routes/(admin)/storage/[bucketId]/[...path]/contents/+page.server.ts`,
  `requireUserWrites` takes every move, `moves`, not `allowed`; `allowed` goes. The refusal of
  an item below itself stays in `moveUserItems`'s `refuse`.
- **The e2e harness**, by the amendment: `verifiedActivity` in `e2e/activityLog.ts` verifies the
  stored manifest with the root key derived from the instance's root seed (read from the run's
  secrets file, as `e2e/signing.ts` reads secrets), refuses a key whose entry has `revokedAt`,
  and `readEntries` returns each entry's `labels`, `severity` and `timestamp` beside its data.
- **The error log**, by the second amendment: `handleError` in `hooks.server.ts` awaits
  `recordIfDenied`, then calls `logServerError` with its input, from the new
  `packages/core/src/lib/script/serverErrors.server.ts`:

  ```ts
  /** Logs a caught error as SvelteKit's default `handleError` does (ACTIVITY.RECORD-4). */
  function logServerError (caught: CaughtError): void
  ```

  For `kind: 'validation'` it calls `console.error('Remote function schema validation failed:', issues)`.
  For `kind: 'unknown'` it walks the error and its `cause` chain while each is an `Error`, calling
  `console.error(stack)` for each whose `stack` is neither undefined nor empty, then `console.error(String(rest))` for a
  truthy rest that is not an `Error`. For `app` and `framework` it logs nothing. `CaughtError` is
  the type `@sveltejs/kit/hooks` exports. A denial is logged as any unknown error is.

- **No mutation of cached `AuthContext`:** `getAuthContext(subject)` returns the object held in
  `GrantCache`. `withRequestIdentity` MUST return a fresh shallow copy so concurrent requests for
  the same subject from different addresses never overwrite each other's `address` or `email`.
- **No work without a logging provider:** `recordActivity` calls `await host.logging()` first; when
  it resolves `undefined`, it returns immediately without loading signing keys, signing, or logging
  anything (ACTIVITY.U-11, ACTIVITY.RECORD-1).
- **Test mocks of the host:** a unit test that mocks `#lib/script/host.server.js` and reaches a
  recording function gives `logging: async () => undefined`; `recordActivity` calls `host.logging()`
  as the host declares it, with no optional call, so a mock without it shows as an
  `[genoacms:activity] unrecorded:` line on stderr.
- **Timeout hygiene (ACTIVITY.LOG-3):** `recordActivity` races the full sign-and-write promise against a
  `setTimeout` of `ACTIVITY_TIMEOUT_MS` (3,000 ms) that rejects with `new Error('activity/timeout')`.
  Clear the timer in `finally` and attach a no-op `.catch(() => {})` on the sign-and-write promise
  so a late rejection after timeout never becomes an unhandled rejection in Node.
- **Fail-open stderr format (ACTIVITY.RECORD-5):** on any error (signing, `host.logging()`, `logging.write()`,
  or timeout), call `console.error(\`[genoacms:activity] unrecorded: ${action}: ${message}\`)` and
  resolve `undefined`. Never include any actor email, submitted password, or bearer token in the
  stderr line.
- **Target bounding (ACTIVITY.LOG-1, ACTIVITY.D-3):**
  1. `truncateUtf8(value, 512)` iterates code points (`for (const cp of value)`), keeping the
     longest prefix whose UTF-8 byte length is ≤ 509, and appends `'…'` (3 UTF-8 bytes) whenever
     `Buffer.byteLength(value, 'utf8') > 512`.
  2. Any array member `<name>` with `length > 50` keeps `arr.slice(0, 50)` and sets
     `<name>Total = arr.length`.
  3. Build a placeholder `LogRecord` whose `payload` is `{ alg, keyId, type: ACTIVITY_ENTRY_TYPE,
     payload: candidateEntry, signature: 'A'.repeat(base64Length) }` where `base64Length =
     Math.ceil(getAlgorithm(alg).lengths.signature / 3) * 4` (4,412 for ML-DSA-65). While
     `recordBytes(placeholder) > MAX_RECORD_BYTES` and at least one array member is non-empty, pop
     the last element of the longest array member and set `<name>Total` to its original length if
     not already set.
- **Service action mapping (ACTIVITY.RECORD-1, ACTIVITY.RECORD-2):**
  - `component.register`: `registerUserComponentHeader` (`{ component: h.uid, name: h.name }` on
    success, `{ name: creation.name }` on fail) and `createUserComponent` (`{ component: uid, name }`
    on success, `{ name }` on fail). Do NOT also wrap `registerUserComponent` (it delegates to
    those two).
  - `component.delete`: `deleteUserComponentHeader` (`{ component: name }`) and `deleteUserComponent`
    (`{ component: component.uid }`). Do NOT also wrap `deleteUserComponentByReference`.
  - `component.header.save` / `component.undo` / `component.redo`: `updateUserComponentHeader`,
    `undoUserComponentHeader` (`part: 'header'`), `redoUserComponentHeader` (`part: 'header'`).
  - `component.source.save` / `component.undo` / `component.redo`: `saveUserComponentBody`,
    `undoUserComponentBody` (`part: 'source'`), `redoUserComponentBody` (`part: 'source'`).
  - `component.publish`: `publishUserComponent` (`{ component: order.componentId }`).
  - `page.create`: `createUserPage` (`{ page: name }`).
  - `page.edit`: `editUserNode` (`{ page: name, node: uidOf(sent) }`), `addUserChildNode`
    (`{ page: name, node: applied.result.node }` on success, `{ page: name, node: order.parent }` on
    fail), `moveUserNode` (`{ page: name, node: order.node }`), `removeUserNode`
    (`{ page: name, node }`), `setUserValues` (`{ page: name, node }`).
  - `page.preview-url`: `setUserPreviewURL` (`{ page: name }`).
  - `page.undo` / `page.redo`: `stepUserPage` (`{ page: name }`). Do NOT also wrap
    `revertUserPageEntry` (`stepUserPage` calls it internally).
  - `page.build`: `generateUserReadablePageTree` (`{ page: page.name }`).
  - `page.delete`: `deleteUserPage` (`{ pages: [name] }`).
  - `document.create`: `createUserDocument` (`{ collection: reference.name, document: created.reference.id }`
    on success, `{ collection: reference.name }` on fail).
  - `document.update`: `updateUserDocument` (`{ collection: reference.collection.name, document: reference.id }`).
  - `document.delete`: `deleteUserDocument` (`{ collection: reference.collection.name, documents: [reference.id] }`).
  - `storage.upload`: `uploadUserObject` (`{ bucket: reference.bucket, items: [reference.name] }`).
  - `storage.create-directory`: `createUserDirectory` (`{ bucket: reference.bucket, directory: reference.name }`).
  - `storage.move`: `moveUserObject` and `moveUserDirectory` (`{ bucket: reference.bucket, items: [reference.name], destination: newPath }`).
  - `storage.delete`: `deleteUserObject` and `deleteUserDirectory` (`{ bucket: reference.bucket, items: [reference.name] }`).
  - `role.create` / `role.update` / `role.delete`: `createUserRole`, `updateUserRole`, `deleteUserRole` (`{ role }`).
  - `account.create` / `account.update` / `account.delete`: `upsertUserAccount` (`account.create`
    when subject was absent from stored users, `account.update` when it existed; `{ account: record.subject }`;
    its action is `() => existed ? 'account.update' : 'account.create'`, read once the change settles,
    because `existed` is learned while it runs and a change that throws leaves no result to read it from),
    `assignUserAccountRoles` (`account.update`, `{ account: subject }`), `removeUserAccount`
    (`account.delete`, `{ account: subject }`).
  - `agent.create` / `agent.update` / `agent.token` / `agent.revoke`: `createAgent`, `updateAgent`,
    `reissueAgentToken`, `revokeAgent` (`{ agent }`).
  - `policy.update`: `updateUserSecurityPolicy` (`{}`).
  - `key.rotate` / `key.revoke`: `rotateUserSubordinateKey` (`{}`), `revokeUserSubordinateKey` (`{ key: keyId }`).
  - Selections from the list screens record as **Selections** below gives. The route unit tests
    keep the responses they assert; only `collections/[collectionName]/page.server.test.ts`, which
    mocks the service, changes the call it asserts (§Files).
- **Selections (ACTIVITY.RECORD-2, ACTIVITY.U-14):** each single-item function's body moves into a module-private
  function (`deletePage`, `deleteDocument`, `uploadObject`, `moveItem`, `deleteItem`) that records
  nothing; the exported single-item function is `recordChange` around it, and the selection function
  runs it per item and then awaits `recordSelection` once. Each keeps the route's present order:
  - `deleteUserPages`: in turn, stopping at the first failure, so the pages after it are in neither
    list; the route builds `selection/partial: removed <done> of <total>; <message>` from
    `done.length` and `failed[0].error` exactly as today.
  - `deleteUserDocuments`: all at once with `Promise.allSettled`; the route rethrows
    `failed[0].error` (in the order of `ids`) when there is one, as `Promise.all` surfaced the
    first rejection.
  - `uploadUserObjects`, `moveUserItems`, `deleteUserItems`: in turn, carrying on past a failure
    and returning the `SelectionOutcome`, which keeps each failure's error; the route turns it into
    the same `BulkResult` with `bulkResultOf`, which logs `storage/item-failed: <name>` as
    `actInTurn` did (STORAGE.BROWSER-14). The permission matrix needs the errors to see a denial, which a
    `BulkResult` drops. `moveUserItems` takes the route's below-itself check as `refuse`, so that a move
    into itself fails as an item (`storage/below-itself`). The routes keep `requireUserWrites` /
    `requireUserDeletes` before the call.
  - Targets: `deleteUserPages` `{ pages }`, `deleteUserDocuments` `{ collection, documents }`,
    `uploadUserObjects` and `deleteUserItems` `{ bucket, items }`, `moveUserItems`
    `{ bucket, items, destination }` with `destination` the `directory` argument, the directory moved
    into, never derived from `moves`.
  - The three storage selections group the outcome by bucket, in the order the buckets first appear
    in the selection, and call `recordSelection` once per bucket with that bucket's `done` and
    `failed` (`recordPerBucket`), so each bucket gets the entries, and the denial, of a selection of
    its own (ACTIVITY.U-15). Moves and uploads only ever reach the route's bucket; a delete may reach several.
  - `recordSelection` writes the `succeeded` entry when `done` is non-empty, then the `failed`
    entry when `failed` holds an item whose error is not a `PermissionDeniedError`, with `error`
    `errorCodeOf` of the first such item. Items failed by a `PermissionDeniedError` are in neither
    entry; the first of them is recorded with `recordDenial` (ACTIVITY.RECORD-4), because a route that catches
    it ends no request with it.
  - MCP tools and single-item routes (rename, create directory) keep calling the single-item
    functions, one entry each.
- **No double-recording on denials (ACTIVITY.RECORD-4):** `recordChange` and `recordResultChange` rethrow
  `PermissionDeniedError` without calling `recordActivity`. Denials are recorded at the
  request/MCP boundaries: `hooks.server.ts` `handleError`, storage `+page.server.ts`, storage
  `listing.remote.ts`, `/mcp` via `handleMessage`'s `onDenied` hook, `recordSelection` for an item
  denied in a selection, and every route that answers a denial itself instead of throwing it:
  `save.remote.ts`, `publish.remote.ts`, the `deleteSelected` actions of the editor and the
  registrar, and the page layout's `load`, which answers 404. `recordDenial` keeps a
  `WeakSet` of the errors it recorded and records each at most once, so a denial a selection
  recorded and the route then rethrows (`collections/[collectionName]/+page.server.ts`) is not
  recorded again by `handleError`. `recordIfDenied(ctx | undefined, error)` records `error` when it
  is a `PermissionDeniedError` and `ctx` is set; `handleError` and those routes call it. Their
  answers are unchanged (found in review, 2026-11-29).
- **E2E fail-open server (ACTIVITY.J-1c):** `globalSetup.ts` first builds core with
  `GENOACMS_E2E_LOGGING_PROJECT=genoacms-unwritable-e2e-000000` and renames `.genoacms/build` to
  `.genoacms/build-failing-logging`, then runs the normal `buildCore()` with a unique
  `GENOACMS_E2E_LOG_NAME=genoacms-e2e-<runId>` into `.genoacms/build`. `globalSetup.ts` provides
  `logName` and `failingLoggingEntry` to tests and removes `.genoacms/build-failing-logging` in its
  teardown callback.

## Non-goals

- Failed sign-ins and refused MCP tokens (`activity.md` ACTIVITY.RECORD-7) and scenario `ACTIVITY.J-2b`, with the
  failed sign-in's email rule: ACTIVITY.D-7 ties them to RFC-0031 (`CONTRACT.SIGNIN-8` to `CONTRACT.SIGNIN-11`) and `AGENT.ENDPOINT-3`.
- Caching subordinate key derivation or throttling `governingPolicy()` due-rotation checks
  (`activity.md` ACTIVITY.D-5, `signing.md` SIGNING.POLICY-1): RFC-0053.
- Fixing `authorization.md` ACCESS.F-6 (converting unhandled `PermissionDeniedError` from 500 to 403 on
  non-storage routes): `handleError` records the denial without changing the HTTP status.
- Selections over MCP: every MCP tool acts on one item, and keeps one entry per call.
- Reading activity entries back in core, `/activity` UI, dashboard changes, MCP `list_activity`, or
  changes to `@genoacms/sdk`.

## Tests

- `packages/core/src/lib/script/signing/envelope.test.ts` (unit) › `SIGNING.ENVELOPE-1, ACTIVITY.LOG-1: genoacms.activityEntry.v1 signs and verifies`:
  given a payload and subordinate signing key, when signed as `genoacms.activityEntry.v1` and
  verified under the key's public key, then `verify` returns `{ valid: true, payload }`.
- `packages/core/src/lib/script/activity/entry.test.ts` (unit):
  - `ACTIVITY.RECORD-6: buildActor builds person and agent actors with fallback address`: given person and
    `agent:` `AuthContext`s with and without `address`, then `kind`, `subject`, `email`, and
    `address` (`'unknown'` when absent) match ACTIVITY.RECORD-6, and `withRequestIdentity` does not mutate the
    original context.
  - `ACTIVITY.LOG-1: errorCodeOf extracts coded prefixes and falls back to error`: given
    `'conflict/modified-since: details'`, `'permission-denied: …'`, `'Something broke'`, and
    `'UPPER/case: x'`, then the results are `'conflict/modified-since'`, `'permission-denied'`,
    `'error'`, and `'error'`.
  - `ACTIVITY.LOG-1: boundTarget truncates strings at 512 UTF-8 bytes on whole code points`: given a string
    of multi-byte emoji and `é` exceeding 512 UTF-8 bytes, then the result ends with `'…'`, has no
    lone surrogate, and has UTF-8 byte length ≤ 512.
  - `ACTIVITY.LOG-1: boundTarget caps arrays at 50 elements with <name>Total`: given `{ items: 75 names }`,
    then `items` has length 50 and `itemsTotal` is 75.
  - `ACTIVITY.LOG-1: boundTarget trims longest array until serialized LogRecord with reserved signature fits in 64 KiB`:
    given 50 strings full of quotes/control characters whose JSON expansion exceeds 65,536 bytes
    once the 4,412-byte ML-DSA-65 signature is reserved, then `boundTarget` drops trailing elements,
    sets `<name>Total`, and the signed `LogRecord` satisfies `recordBytes(record) <= MAX_RECORD_BYTES`.
  - `ACTIVITY.LOG-2: toLogRecord maps entry and signed envelope to LogRecord`: given a person entry and an
    anonymous entry, then `at`, `severity: 'notice'`, `category: 'activity'`, `labels` (`action`,
    plus `subject` only when non-anonymous) and `payload` (the `SignedEnvelope`) match ACTIVITY.LOG-2.
- `packages/core/src/lib/script/activity/record.server.test.ts` (unit):
  - `ACTIVITY.RECORD-1, ACTIVITY.LOG-3: without a logging provider nothing is signed or written`: given `host.logging()`
    resolving `undefined`, when `recordActivity` runs, then it resolves without calling
    `getCurrentSigningKey`.
  - `ACTIVITY.LOG-1, ACTIVITY.LOG-2, ACTIVITY.LOG-3: recordActivity signs with the current subordinate key and awaits write`:
    given a configured memory logging adapter, when `recordActivity` runs, then one `LogRecord` is
    written, `record.payload` verifies with `verify(..., 'genoacms.activityEntry.v1', publicKey)`,
    and `recordActivity` resolves only after `write` resolves.
  - `ACTIVITY.RECORD-5, ACTIVITY.LOG-3: a failing write logs to stderr without throwing or leaking email/token`: given a
    logging adapter whose `write` rejects, when `recordActivity` runs for a person actor, then it
    resolves without throwing, stderr contains `[genoacms:activity] unrecorded: <action>: <reason>`,
    and stderr contains neither the actor's email nor any token.
  - `ACTIVITY.RECORD-5, ACTIVITY.LOG-3: a write exceeding 3,000 ms times out cleanly without unhandled rejection`: given a
    logging adapter whose `write` never resolves (and one that rejects after 4,000 ms), using fake
    timers, when 3,000 ms elapse, then `recordActivity` resolves, logs `activity/timeout`, leaves no
    dangling timers, and triggers no unhandled rejection.
- `packages/core/src/lib/script/activity/services.server.test.ts` (unit):
  - `ACTIVITY.RECORD-1, ACTIVITY.RECORD-2: every change operation records succeeded with its documented action and target`:
    exercises every change action in ACTIVITY.RECORD-1 (components, pages, documents including `document.create`
    with assigned `document` id, storage, roles, accounts distinguishing `account.create` vs
    `account.update`, and agents; the keys and the security policy are in `keys.server.test.ts`)
    against memory adapters and asserts each emitted
    `LogRecord`'s `action`, `target`, `outcome: 'succeeded'`, and valid ML-DSA-65 signature.
  - `ACTIVITY.RECORD-2: a failed change records failed with its error code and rethrows`: given a stale version
    conflict on a page edit, a locked `createUserRole` returning `{ ok: false, reason }`, and a
    missing document update, then each emits `outcome: 'failed'` with the expected `error` code and
    returns/throws its original failure.
  - `ACTIVITY.RECORD-2, ACTIVITY.RECORD-4: a denied change records permission.denied once at the boundary, never as a failed change`:
    given a principal without permission calling a service through `handleMessage` with `onDenied`,
    then exactly one `permission.denied` record (`outcome: 'denied'`, `{ permission, resource? }`)
    is emitted and no `<action>` `failed` record is emitted.
  - `ACTIVITY.RECORD-2: a selection done whole writes one succeeded entry`: given three pages deleted with
    `deleteUserPages`, then exactly one `page.delete` record is written, `outcome: 'succeeded'`,
    `target: { pages: [the three names] }`.
  - `ACTIVITY.RECORD-2: a partly failed selection writes one succeeded and one failed entry`: given four storage
    items deleted with `deleteUserItems` where the second and fourth fail with
    `storage/not-found: …`, then exactly two `storage.delete` records are written: `succeeded` with
    `items` the first and third, and `failed` with `items` the second and fourth and
    `error: 'storage/not-found'`; and the outcome has `done` the first and third, and `failed` the
    second and fourth.
  - `ACTIVITY.RECORD-2: a selection that stops at a failure lists no item it never attempted`: given pages
    `a`, `b`, `c` where deleting `b` fails, when `deleteUserPages` runs, then the `succeeded`
    record lists `[a]`, the `failed` record lists `[b]`, and neither holds `c`.
  - `ACTIVITY.RECORD-2, ACTIVITY.RECORD-4: an item denied in a selection is a denial, not a failure`: given a selection of
    two documents where deleting the second throws `PermissionDeniedError`, when
    `deleteUserDocuments` runs, then a `succeeded` record lists the first, one `permission.denied`
    record is written, and no `failed` record is.
  - `ACTIVITY.RECORD-2, ACTIVITY.LOG-1: a selection of 75 items writes its first 50 names and the total`: given 75
    storage items deleted, then one `succeeded` record has 50 `items` and `itemsTotal: 75`.
  - `ACTIVITY.RECORD-2: a storage selection across buckets writes the entries of each bucket under its name`:
    given items `a` and `c` in bucket A and `b` in bucket B, deleted with `deleteUserItems` in the
    order `a`, `b`, `c`, where deleting `c` fails with `storage/not-found: …`, then three
    `storage.delete` records are written in order: `succeeded` `{ bucket: A, items: [a] }`, `failed`
    `{ bucket: A, items: [c] }` with `error: 'storage/not-found'`, and `succeeded`
    `{ bucket: B, items: [b] }`.
- `packages/core/src/lib/script/activity/denials.server.test.ts` (unit, real recorder, memory adapters):
  - `ACTIVITY.RECORD-4: saving code without components:code answers as before and records the denial`, and
    likewise `ACTIVITY.RECORD-4: publishing without components:modify answers as before and records the denial`:
    given a principal with only `components:read`, when the remote function runs, then it answers
    `{ status: 'fail' }` and one `permission.denied` record is written.
  - `ACTIVITY.RECORD-4: deleting selected code components without permission answers 409 and records the denial`,
    `ACTIVITY.RECORD-4: deleting selected components without permission answers 409 and records the denial`:
    given that principal and a confirmed selection of one component, when `deleteSelected` runs,
    then it answers 409 and one `permission.denied` record is written.
  - `ACTIVITY.RECORD-4: opening a page without pages:read answers 404 and records the denial`: given that
    principal, when the page layout loads, then it answers 404 and one record is written.
  - `ACTIVITY.RECORD-4: a denial a selection recorded is not recorded again when the request ends with it`:
    given two documents where deleting the second is denied, when the collection's `delete` action
    throws the denial and `handleError` receives it, then one `permission.denied` record is written.
- `packages/core/src/lib/script/activity/sessions.server.test.ts` (unit):
  - `ACTIVITY.RECORD-3: sign-in and sign-out record succeeded entries`: given a successful `login` and `logout`,
    then `session.sign-in` (`{ provider }`) and `session.sign-out` (`{}`) are written with the
    person actor and address.
- `packages/core/src/lib/script/activity/keys.server.test.ts` (unit): the `key.rotate`, `key.revoke`
  and `policy.update` cases of the first services test, against the real key resolution: each
  record is signed, and `key.revoke` of the current key verifies against the newly rotated key.
- `packages/core/e2e/activity.test.ts` (e2e, against built core and real Cloud Logging):
  - `ACTIVITY.J-2a, ACTIVITY.RECORD-3: signing in records a verified session.sign-in entry`: given an administrator signing
    in on `/login`, then Cloud Logging holds an entry under `logName` with
    `labels.genoacms_category="activity"` and `labels.genoacms_action="session.sign-in"` whose
    `jsonPayload` verifies against the instance's published key manifest (`SIGNING.VERIFY-1`).
  - `ACTIVITY.J-1a, ACTIVITY.RECORD-1, ACTIVITY.RECORD-2, ACTIVITY.RECORD-6, ACTIVITY.LOG-1, ACTIVITY.LOG-2: changes by a person and by an agent record verified entries`:
    given an administrator creating a document via the UI and an agent calling `create_component`
    over `/mcp`, then Cloud Logging holds verified `document.create` (with `{ collection, document }`)
    and `component.register` (`actor.kind: 'agent'`) entries matching the actors and targets.
  - `ACTIVITY.J-1b, ACTIVITY.RECORD-2, ACTIVITY.LOG-1: a failed change records a verified failed entry`: given a component the
    agent registered and saved once, when it saves again with the version it read before that save
    over `/mcp`, then the tool refuses with `conflict/modified-since` and Cloud Logging holds a
    verified `component.header.save` entry with `outcome: 'failed'` and
    `error: 'conflict/modified-since'`. The e2e agent is a Builder, with no database permission, so
    a document update would be denied, not fail.
  - `ACTIVITY.J-1d, ACTIVITY.RECORD-4: a denied operation records a verified permission.denied entry`: given a restricted
    user hitting a forbidden storage action (403) and an agent calling a forbidden MCP tool, then
    Cloud Logging holds verified `permission.denied` entries (one each, no duplicates).
  - `ACTIVITY.J-2c, ACTIVITY.RECORD-3: signing out records a verified session.sign-out entry`: given the signed-in user
    submitting logout, then the session ends and Cloud Logging holds a verified `session.sign-out`
    entry.
  - `ACTIVITY.J-1c, ACTIVITY.RECORD-5, ACTIVITY.LOG-3: a failing logging provider does not block sign-in or changes`: given the
    second server build pointed at an unwritable GCP logging project, when an administrator signs in
    and creates a document, then both succeed and server stderr contains
    `[genoacms:activity] unrecorded:` with no email or token.

By the amendment (ACTIVITY.S-1):
- `packages/core/src/lib/script/activity/denials.server.test.ts` (unit):
  - `ACTIVITY.RECORD-4: a denial that ends a request in handleError is recorded`: given a principal and a
    `PermissionDeniedError` nothing recorded, when `handleError` runs with it, then one
    `permission.denied` entry with that `permission` and `resource` is written.
  - `ACTIVITY.RECORD-4: a denial in the storage page's load is recorded once`: given a principal without
    `storage:read` on the bucket, when the contents page's `load` rejects and `handleError` runs
    with its error, then one entry is written.
  - `ACTIVITY.RECORD-4: a denial in nextPage is recorded once`: as above, for `listing.remote.ts`'s
    `nextPage`.
  - `ACTIVITY.RECORD-4: a request that meets two denials records two`: given a principal with neither
    `pages:read` nor `components:read`, when `/components/pages/<page>`'s layout `load` rejects
    and `handleError` runs with its error, then two entries are written, one per permission.
- `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts` (unit)
  › `ACTIVITY.RECORD-4, STORAGE.BROWSER-9: moving only items below themselves without write permission is denied`: given a
  principal with `storage:read` only and a selection of one directory moved into itself, when
  `move` runs, then it answers 403 with `permission-denied` and calls no storage service.
  Expected to fail until the code changes.
- `packages/core/src/lib/script/activity/services.server.test.ts` (unit):
  - `ACTIVITY.RECORD-1: deleting a component the user registered records component.delete`: given a component
    registered through `registerUserComponentHeader`, when `deleteUserComponent` resolves, then one
    `component.delete` entry with `{ component }` is written.
  - `ACTIVITY.RECORD-2: uploading a selection records storage.upload per bucket` and `ACTIVITY.RECORD-2: moving a selection
    records storage.move with its destination`: given two items, when `uploadUserObjects` and
    `moveUserItems` resolve, then one `succeeded` entry each, with both items, and for the move
    `destination` the directory.
  - `ACTIVITY.RECORD-1: a failed create records the target of a failure`: given each of `createUserDocument`,
    `registerUserComponentHeader`, `createUserComponent` and `addUserChildNode` failing after its
    permission check, then the `failed` entry's target is `{ collection }`, `{ name }`, `{ name }`
    and `{ page, node: <parent> }`.
  - `ACTIVITY.RECORD-2: a selection with nothing done writes no succeeded entry`: given a selection whose every
    item fails, then only a `failed` entry is written.
  - `ACTIVITY.RECORD-2: a selection's failed entry carries the first failure's code`: given two items failing
    with `storage/unavailable` and then `storage/not-found`, then the `failed` entry's `error`
    is `storage/unavailable`.
  - `ACTIVITY.RECORD-1: a read writes no entry`: given `getUserComponentHeader`, `listUserComponentCatalog`
    and `openUserPageEntry` resolving, then no entry is written.
- `packages/core/src/lib/script/activity/record.server.test.ts` (unit):
  - `ACTIVITY.LOG-3: a write is given 3000 ms`: given `logging.write` resolving after 2,999 ms, then the
    entry is recorded and nothing is logged; given 3,000 ms, then `[genoacms:activity] unrecorded:`
    is logged.
  - `ACTIVITY.LOG-3: a fast write leaves no timer`: given `logging.write` resolving at once, when
    `recordActivity` resolves, then `vi.getTimerCount()` is 0.
  - `ACTIVITY.RECORD-5, ACTIVITY.LOG-3: signing that does not answer is cut at the timeout`: given
    `getCurrentSigningKey` never resolving, when `recordActivity` runs, then it resolves after
    3,000 ms and the unrecorded line is logged.
  - `ACTIVITY.RECORD-5: signing that rejects is logged, not thrown`: given `getCurrentSigningKey` rejecting,
    then `recordActivity` resolves and the unrecorded line is logged.
- `packages/core/src/lib/script/activity/entry.test.ts` (unit), at each edge of ACTIVITY.LOG-1:
  - `ACTIVITY.LOG-1: error codes at the edge of the pattern`: `a/b` and `a-b/c` are kept; `foo/`, `a//b`,
    `/a` and `A/b` become `error`.
  - `ACTIVITY.LOG-1: a string of 512 bytes is kept, one of 513 is cut to 509 and …`.
  - `ACTIVITY.LOG-1: an array of 50 elements is kept without a total, one of 51 keeps 50 and its total`.
  - `ACTIVITY.LOG-1: an entry too large loses the last element of its longest array`: given two arrays, the
    longer one loses its last elements, in order, and the shorter one none.
- `packages/core/src/lib/script/activity/sessions.server.test.ts` (unit):
  - `ACTIVITY.RECORD-3: a failed sign-in writes no entry`: given wrong credentials, when `login` fails, then no
    entry is written.
  - `ACTIVITY.RECORD-3: sign-in and sign-out wait for their entries`: given `logging.write` held open, when
    `login` and then `logout` run, then neither resolves until its write is released.
  - `ACTIVITY.RECORD-3, ACTIVITY.RECORD-6: the sign-in route records the client's address`: given the login action with
    `getClientAddress()` answering `203.0.113.7`, then the entry's `actor.address` is
    `203.0.113.7`.
- `packages/core/src/lib/script/activity/entry.test.ts` (unit) › `ACTIVITY.RECORD-6: the client address`:
  `clientAddressOf` answers what `getClientAddress` answers, and `unknown` when it throws or
  the event has none; `withRequestIdentity` leaves out a member that is `undefined`.
- `packages/core/src/routes/mcp/server.test.ts` (unit) › `ACTIVITY.RECORD-6: an MCP call records the request's
  address`: given a tool call that records with `getClientAddress()` answering `203.0.113.7`, then
  the entry's `actor.address` is `203.0.113.7`.
- `packages/core/e2e/activity.test.ts` (e2e), by the amendment, with the harness of §Details:
  `ACTIVITY.J-1a`, `ACTIVITY.J-2a` and `ACTIVITY.J-2c` check that `actor.address` is an IP address, not `unknown`, and
  that each entry's labels hold `genoacms_category: activity` and its action and its severity is
  `NOTICE`; `ACTIVITY.J-1d` checks the exact `permission` and `resource`, for the agent's `create_document`
  `db:collection:read` on `test`, by the second amendment (ACTIVITY.F-13); `ACTIVITY.J-1c` checks that both the
  sign-in and the change were reported unrecorded; `ACTIVITY.J-2c` checks `target: {}`. And
  `ACTIVITY.J-1d, ACTIVITY.RECORD-4: a page whose load is denied records a verified permission.denied entry`: given a
  principal with `storage:bucket:read` only, when it opens `/collections/authors`, then the page
  is refused, its response not `ok`, by the second amendment (ACTIVITY.F-12), and one verified
  `permission.denied` entry names `db:collection:read` on `authors`.

By the second amendment (ACTIVITY.F-11), each running `hooks.server.ts`'s `handleError` with a principal
and `console.error` spied on:
- `packages/core/src/lib/script/activity/denials.server.test.ts` (unit):
  - `ACTIVITY.RECORD-4: an unexpected error is logged with the stack of each of its causes`: given an `Error`
    whose `cause` is another `Error`, when `handleError` runs with `kind: 'unknown'`, then
    `console.error` is called with the error's stack and then the cause's, and nothing else, and
    `handleError` returns `undefined`, leaving the answer as it is.
  - `ACTIVITY.RECORD-4: a thrown value that is not an Error is logged as a string`: given `kind: 'unknown'` and
    the error `42`, then `console.error` is called once with `'42'`.
  - `ACTIVITY.RECORD-4: a cause that is not an Error ends the chain, logged as a string, and a stack empty or
    undefined is not logged`: given an `Error` whose cause is an `Error` with `stack` `''`, whose
    cause is an `Error` with `stack` `undefined` and cause `42`, then
    `console.error` is called with the first error's stack and then `'42'`, and nothing else.
  - `ACTIVITY.RECORD-4: a denial that ends a request is recorded and logged`: given a `PermissionDeniedError`
    with `kind: 'unknown'`, then one `permission.denied` entry is written and `console.error` is
    called with the denial's stack.
  - `ACTIVITY.RECORD-4: a remote function's invalid arguments are logged with their issues`: given
    `kind: 'validation'` and issues `[{ message: 'Expected string' }]`, then `console.error` is
    called once with `'Remote function schema validation failed:'` and those issues.
  - `ACTIVITY.RECORD-4: an app or framework error is not logged`: given `kind: 'app'` with
    `{ status: 403, message: 'permission-denied' }`, and `kind: 'framework'` with
    `{ status: 404, message: 'Not Found' }`, then `console.error` is not called.
- `packages/core/e2e/collections.test.ts` (e2e): `COLLECTIONS.J-1d, COLLECTIONS.CATALOG-2, COLLECTIONS.CATALOG-7: an unsigned dynamic
  definition is refused with collection/unverifiable` and `COLLECTIONS.J-1d, COLLECTIONS.CATALOG-2: a name that resolves to
  nothing fails with collection/not-found`, unchanged, pass again: the server's output holds the
  error's code.

## Steps

1. **Baseline.** Run `pnpm --filter @genoacms/core test:unit`, `pnpm --filter @genoacms/core check`,
   and `pnpm run docs:check`; record counts before starting. Confirm RFC-0051 and RFC-0053 are implemented.
2. **Tests first.** In a session that has not seen an implementation, write every unit and E2E test
   of §Tests marked `it.fails` (and `packages/core/src/lib/script/testing/host.ts` helper), and
   commit: `test: core activity recording tests, expected to fail (RFC-0052)`.
3. **Envelope & AuthContext.** Update `signing/envelope.ts` and `authorization/context.ts`. Remove
   markers on `envelope.test.ts`.
4. **Activity entry & emitter.** Implement `activity/entry.ts` and `activity/record.server.ts`.
   Remove markers on `entry.test.ts` and `record.server.test.ts`.
5. **Service layer, auth, and denial boundaries.** Wire all `user.server.ts` modules,
   `agents/administration.server.ts`, `authorization/administration.server.ts`, `auth/auth.server.ts`,
   `routes/login/+page.server.ts`, `routes/+page.server.ts`, `hooks.server.ts`, storage routes,
   `mcp/protocol.ts`, and `routes/mcp/+server.ts`. Remove markers on `services.server.test.ts`,
   `keys.server.test.ts` and `sessions.server.test.ts`.
6. **E2E wiring.** Update `genoa.config/e2e.ts`, `e2e/build.ts`, `e2e/globalSetup.ts`,
   `e2e/server.ts`, `packages/core/package.json` + `pnpm-lock.yaml`, and remove markers on
   `e2e/activity.test.ts`.
7. **Changeset & Verification.** Add `.changeset/activity-recording.md`, run §Verification, and
   commit the code with the subject of this RFC. Then, in a documents commit, bring `activity.md`
   ACTIVITY.RECORD-1 to ACTIVITY.RECORD-6 and ACTIVITY.LOG-1 to ACTIVITY.LOG-3 and `signing.md` SIGNING.ENVELOPE-1 to current with their `Test:` lines,
   and set this RFC `status: auditing` with `commits`.
8. **Audit.** Falsification audit of every statement this RFC adds or changes by an agent that did
   not write the code; findings amend this RFC (WORKFLOW §8.2). Then `status: implemented` with
   `audit` (done: `activity.md` ACTIVITY.S-1).
9. **Amendment.** The findings and decisions of ACTIVITY.S-1 in `activity.md`, then this RFC, separately.
   Then the tests of §Tests by the amendment and the e2e harness (`test(core): RFC-0052's audit
   tests`), the move test marked `it.fails`. Then the move action (`fix(core): moving a selection
   checks every item's permission first (RFC-0052)`). Then ACTIVITY.RECORD-4 and STORAGE.BROWSER-9 by §Amended by the
   audit, ACTIVITY.F-2 to ACTIVITY.F-10 fixed, the commits added to `commits`. The amended statements are audited
   again.
10. **Second amendment.** ACTIVITY.F-11 to ACTIVITY.F-13 in `activity.md`, then this RFC, separately. Then the tests
    of §Tests by the second amendment, the five unit tests that fail before the fix marked
    `it.fails`, and the two e2e assertions of ACTIVITY.J-1d (`test(core): RFC-0052's error log tests`). Then
    `serverErrors.server.ts` and `handleError`, the markers removed (`fix(core): handleError logs
    what SvelteKit's default hook logged (RFC-0052)`). Then ACTIVITY.RECORD-4 by §Amended by the audit, ACTIVITY.F-11
    to ACTIVITY.F-13 fixed, the commits added to `commits`. ACTIVITY.RECORD-4 is audited again.

## Verification

```bash
pnpm --filter @genoacms/core run check
# 0 errors
pnpm --filter @genoacms/core run lint
# 0 errors
pnpm --filter @genoacms/core run test:unit
# all pass, including envelope.test.ts, entry.test.ts, record.server.test.ts, services.server.test.ts,
# keys.server.test.ts, sessions.server.test.ts
node scripts/test-level.mjs e2e
# with GCP E2E credentials: all pass, including packages/core/e2e/activity.test.ts
pnpm -r run build
pnpm run docs:check
# 0 error(s), 0 warning(s)
```

A falsification audit of each statement this RFC adds or changes (WORKFLOW §6.3), by an agent that
did not write the code, recorded as a Verification entry and named in `audit`. Until it finds nothing
open, this RFC is `auditing`, and its findings are fixed by amending it (WORKFLOW §8.2).

## Critique

**Pros**
- Recording inside the permission-checked `user.server.ts` layer covers both admin screens and
  `/mcp` uniformly in one place with zero wrapper layer and zero route/tool duplication.
- Handling both throwing services (`recordChange`) and `{ ok, reason }` result-returning services
  (`recordResultChange`) prevents configuration/policy/key refusals from being mislogged as
  `succeeded`.
- Leaving ACTIVITY.RECORD-7 to its own RFC keeps anonymous traffic from costing signatures and billed writes
  before RFC-0031 and AGENT.ENDPOINT-3 bound it (ACTIVITY.D-7).
- A selection costs at most two signatures and two writes, and at most two timeouts when the provider
  stalls, whatever its size; its array targets and their bound (ACTIVITY.D-3) are used as designed.
- Depending on RFC-0053, the release that lets operators turn the record on does not add secret
  round trips to every write.
- `withRequestIdentity` preserves `GrantCache` immutability so concurrent requests for one subject
  never clobber each other's client address.
- Building a separate throwaway artifact for ACTIVITY.J-1c lets the E2E suite verify real Cloud Logging
  fail-open behavior without mocking or touching the main E2E build.

**Cons & trade-offs**
- Five new service functions and a split of each single-item function into a recorded export and
  an unrecorded private body, where per-item recording would have touched only the existing ones.
- A selection's entries are written after the whole selection, so a request that dies midway (the
  instance stopped) leaves the items it did unrecorded; per-item entries would have recorded them.
- RFC-0052 cannot land before RFC-0053.
- The e2e tests written first as expected failures (step 2) each wait out their 60 s read-back
  before failing as expected, so the e2e run is minutes longer until step 6.
- Adding a second `vite build` in `e2e/globalSetup.ts` adds ~10–15 s to the E2E suite startup.
- By the second amendment, core holds 20 lines that copy SvelteKit's default hook, where a hook
  that only recorded would have needed none had SvelteKit exported its default.

**Blindspots & missed edge cases**
- By the second amendment, `logServerError` copies SvelteKit's default hook, which is internal and
  not exported; a SvelteKit release that changes what its default logs is not followed until
  someone notices it.
- By the second amendment, a denial that ends a request outside storage is still answered 500
  (ACCESS.F-6). The e2e test of ACTIVITY.J-1d checks only that it is refused, so it will not notice ACCESS.F-6's fix
  turning it into 403, nor a regression from 403 back to 500 after it.
- By the amendment, a person who may write the items but not a destination below one of them is
  now denied the whole move, where an item below itself used to fail alone.
- By the amendment, the e2e harness derives the root key from the run's secrets file; a run whose
  instance keeps its root seed elsewhere needs the harness changed.
- `packages/core/src/routes/(admin)/storage/.../contents/+page.server.ts` calls `requireUserWrites`
  and `requireUserDeletes` *before* the selection functions. When a selection is denied there,
  `refusalOf` catches `PermissionDeniedError` and records one `permission.denied`. `recordDenial`
  must be called in both `load` and `refusalOf` and in `listing.remote.ts`, or a storage denial
  path is missed.
- `deleteUserDocuments` changes `Promise.all` to `Promise.allSettled`: today the action rejects at
  the first rejection while the other deletions run on; now it waits for all of them before
  rethrowing. The response is the same, a little later.
- In `upsertUserAccount`, if `upsertAccount` fails *before* reading `users.json` (e.g., locked by
  configuration or `roles.json` unreadable), the callback never runs, so `created` defaults to
  `true` (`account.create` `failed`) even if the subject already existed. That is an acceptable edge
  case since the store could not be inspected.
- In `routes/+page.server.ts`, if a user posts to `?/logout` with an expired/invalid cookie
  (`locals.auth === undefined`), `logout` still clears the cookie and skips recording
  `session.sign-out` because there is no verified actor.
- In `record.server.ts`, `host.logging()` itself could throw (e.g. missing `secret()` credential
  for the logging adapter); placing `host.logging()` inside the same `try/catch` and timeout ensures
  even a misconfigured logging provider fails open cleanly without breaking CMS writes.
