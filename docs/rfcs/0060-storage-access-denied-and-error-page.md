---
type: rfc
number: 60
title: StorageAccessDeniedError contract, adapter mapping, and core error page
status: auditing
commits: [7b70d835, a3d92c4f]
audit: [BS2]
depends: []
architecture: [architecture/contracts/storage.md, architecture/storage.md, architecture/shell.md, architecture/activity.md, architecture/adapter-gcp/storage.md, architecture/adapter-aws/storage.md, architecture/adapter-minio.md]
changes: [STOR-15 compatible, STOR-17 added, STO-4 compatible, STO-6 compatible, STO-7 compatible, STO-13 added, OBJ-3 compatible, OBJ-6 compatible, OBJ-7 compatible, OBJ-10 compatible, OBJ-11 compatible, OBJ-12 added, MIO-4 compatible, MIO-7 compatible, MIO-11 compatible, MIO-13 compatible, BRW-16 compatible, ACT-4 compatible, SHL-2 added]
commit-subject: "feat(contracts,adapters,core): add StorageAccessDeniedError, map provider 403s, and add core error page with correlation IDs (RFC-0060)"
---

# RFC-0060: `StorageAccessDeniedError` contract, adapter mapping, and core error page

## Summary

Closes `storage.md` `BF11` (decided in `BU6`, `CU21`, `VU2`):

1. **Contract error (`STOR-17`).** Export `StorageAccessDeniedError` (message
   `storage/access-denied: <bucket>/<name>`, preserving the provider error or batch failure entry as
   `cause`) and name-based `isStorageAccessDenied(error)` (walking `.cause` chains, `CD11`) from
   `@genoacms/contracts/storage`, and list it as an exception to `STOR-15`.
2. **All three storage adapters raise `StorageAccessDeniedError` on provider 403 / access denials.**
   - `@genoacms/adapter-gcp/storage` (`STO-13`): map GCS HTTP 403 (`code === 403`, `status === 403`,
     `response?.status === 403`) across all service calls (including `file.getMetadata()` in
     `getObject` before returning a stream) AND map `@google-cloud/storage`'s `SigningError`
     (`name === 'SigningError'` whose message names `signBlob` or `PERMISSION_DENIED`, which is how
     ADC `getSignedUrl()` surfaces missing `iam.serviceAccounts.signBlob` permissions) to
     `StorageAccessDeniedError(reference, { cause: error })`.
   - `@genoacms/adapter-aws/storage` (`OBJ-12`): map S3 HTTP 403 (`$metadata.httpStatusCode === 403`)
     or `name === 'AccessDenied'` (and per-key `Code === 'AccessDenied'` in `DeleteObjectsCommand`
     `response.Errors`, preserving `{ cause: failure }`) to `StorageAccessDeniedError`.
   - `@genoacms/adapter-minio` (`MIO-13`): map MinIO S3 `code === 'AccessDenied'` (and per-key
     `Code === 'AccessDenied'` in `removeObjects`, preserving `{ cause: failure }`) to
     `StorageAccessDeniedError`.
3. **Core error boundary and root error page (`BRW-16`, `ACT-4`, `SHL-2`).**
   - Augment `App.Error` in `packages/core/src/app.d.ts` with `errorId?: string` (SvelteKit 3
     already supplies `status` and `message`).
   - Update `logServerError` (`serverErrors.server.ts`) and `handleError` (`hooks.server.ts`) so:
     - CMS `PermissionDeniedError` still records `ACT-4` once, logs no server fault, and returns
       `{ status: 403, message: 'Forbidden' }` (`GRT-5`);
     - `isStorageAccessDenied(caught.error)` mints a UUID `errorId`, logs the full error chain
       (bucket, role, account, provider `cause`) prefixed with `[genoacms:error] [<errorId>]`, does
       **not** record a CMS `permission.denied` activity entry, and returns `{ status: 403,
       message: 'The storage service refused access. Ask an administrator to check the storage
       permissions.', errorId }`;
     - every other unclassified `unknown` error mints a UUID `errorId`, logs `[genoacms:error]
       [<errorId>]` followed by the error/cause stack chain, and returns `{ status: 500, message:
       'An unexpected error occurred.', errorId }`;
     - `validation` errors mint a UUID `errorId`, log `[genoacms:error] [<errorId>] Remote function
       schema validation failed:` with `caught.issues`, and return `{ errorId }`;
     - `app` and `framework` errors pass through unchanged with no extra fault log.
   - Update `refusalOf` in `/storage/[bucketId]/[...path]/contents/+page.server.ts` so a
     `StorageAccessDeniedError` thrown outside a per-item bulk loop logs with a UUID `errorId` and
     returns `fail(403, { reason: 'storage-access-denied' })`.
   - Add `packages/core/src/routes/+error.svelte` (Svelte 5 runes, `$app/state`) displaying HTTP
     status, error message, and `Reference: <errorId>` when `errorId` is present.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/contracts/src/storage/index.js` | Add and export `StorageAccessDeniedError` and cause-walking `isStorageAccessDenied` |
| `packages/contracts/src/storage/index.d.ts` | Declare and export `StorageAccessDeniedError` and `isStorageAccessDenied` |
| `packages/contracts/src/storage.test.js` | Unit tests for `StorageAccessDeniedError` and `isStorageAccessDenied` including wrapped `cause` chains and cycle safety (`STOR-17`) |
| `packages/adapter-gcp/src/storage/runtime.ts` | Add `isAccessDenied` (HTTP 403 + `SigningError` naming `signBlob` or `PERMISSION_DENIED`) and `rejectingAccessDenied`; apply to `getObject` (`getMetadata` before stream), `getSignedURL`, `uploadObject`, `moveObject`, `deleteObject`, `listDirectory`, `createDirectory`, `deleteDirectory`, `moveDirectory` |
| `packages/adapter-gcp/src/storage/runtime.test.ts` | Unit tests for `STOR-17` / `STO-13` across GCP methods, including real `SigningError` from `@google-cloud/storage`, `getObject` refusing before `createReadStream`, and non-403 propagation |
| `packages/adapter-aws/src/storage/runtime.ts` | Add `isAccessDenied` (HTTP 403 / `AccessDenied`) and `rejectingAccessDenied`; map `DeleteObjectsCommand` `Code === 'AccessDenied'` with `{ cause: failure }`; apply to all S3-calling methods |
| `packages/adapter-aws/src/storage/runtime.test.ts` | Unit tests for `STOR-17` / `OBJ-12` across S3-calling methods and `DeleteObjects` `AccessDenied` preserving `cause` |
| `packages/adapter-minio/src/runtime.js` | Add `isAccessDenied` (`code === 'AccessDenied'`) and `rejectingAccessDenied`; map `removeObjects` `Code === 'AccessDenied'` with `{ cause: failure }`; apply to all MinIO-calling methods |
| `packages/adapter-minio/src/runtime.test.js` | Unit tests for `STOR-17` / `MIO-13` across MinIO methods and `removeObjects` `AccessDenied` preserving `cause` |
| `packages/core/src/app.d.ts` | Augment `App.Error` with `errorId?: string` |
| `packages/core/src/lib/script/serverErrors.server.ts` | Export `logErrorWithId(error, errorId)` and update `logServerError(caught, errorId?)` to prefix logged output with `[genoacms:error] [<errorId>]` while preserving stack/cause chain logging |
| `packages/core/src/hooks.server.ts` | Map `isStorageAccessDenied(caught.error)` to `{ status: 403, message, errorId }`, unclassified `unknown` to `{ status: 500, message, errorId }`, `validation` to `{ errorId }`, keeping `PermissionDeniedError` and `app`/`framework` behavior |
| `packages/core/src/hooks.server.test.ts` | Unit tests for `handleError` covering `GRT-5`, `BRW-16`, `SHL-2` (including wrapped `StorageAccessDeniedError`, no provider details leaked, correlation ID logged) |
| `packages/core/src/lib/script/activity/denials.server.test.ts` | Update `ACT-4` `handleError` logging/return assertions for `[genoacms:error] [<errorId>]` prefix and `{ status: 500, message, errorId }` / `{ errorId }` return shapes |
| `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/+page.server.ts` | In `refusalOf`, map `isStorageAccessDenied(caught)` to `fail(403, { reason: 'storage-access-denied' })` after calling `logErrorWithId(caught, randomUUID())` |
| `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts` | Unit tests for `BRW-16` covering `StorageAccessDeniedError` propagating from `load` and returning `fail(403, { reason: 'storage-access-denied' })` from actions |
| `packages/core/src/routes/+error.svelte` | **New:** root Svelte 5 error page rendering `page.status`, `page.error?.message`, and `Reference: {page.error.errorId}` when present |
| `packages/core/src/routes/+error.browser.test.ts` | **New:** Chromium browser component test verifying `+error.svelte` renders status, message, and correlation ID (`SHL-2`) |

## Specification

### Normative statement changes

#### STOR-15 · Failures propagate (`docs/architecture/contracts/storage.md`)

Apart from `bucket-unregistered` (STOR-4), `NotADirectoryError` (STOR-3), `PreconditionFailedError`
(STOR-7), `ObjectNotFoundError` (STOR-16) and `StorageAccessDeniedError` (STOR-17), a method that
fails rejects with its service's error unchanged. It does not resolve in place of failing, does not
replace the error with one of its own, and writes nothing to the console.

#### STOR-17 · Access denied by the storage service (`docs/architecture/contracts/storage.md`)

```ts
declare class StorageAccessDeniedError extends Error {
  readonly name: 'StorageAccessDeniedError'
  readonly reference: ObjectReference
  constructor (reference: ObjectReference, options?: ErrorOptions)
}
declare function isStorageAccessDenied (error: unknown): boolean
```

When a storage service refuses an operation with HTTP 403 (`AccessDenied`, GCS HTTP 403, or a GCS
IAM `SigningError` naming `signBlob` or `PERMISSION_DENIED`), every adapter method that reaches the
service rejects with `StorageAccessDeniedError`, message `storage/access-denied: <bucket>/<name>`,
with the provider's error (or batch failure entry) preserved as `cause`. `getObject` rejects before
returning a stream. `@genoacms/contracts/storage` exports both `StorageAccessDeniedError` and
`isStorageAccessDenied`, which is true for any non-null object whose `name` is
`StorageAccessDeniedError` (or whose `cause` chain holds one), and false for everything else (CD11).
This is an exception to STOR-15.

#### STO-4 · Reads return the generation (`docs/architecture/adapter-gcp/storage.md`)

`getObject({ bucket, name })` reads the object's metadata, then returns `{ data, version }`: `data`
is the object's read stream, and `version` its generation as a decimal string. When the metadata
call fails with 404, it rejects with `ObjectNotFoundError`; when it fails with HTTP 403 (STO-13),
it rejects with `StorageAccessDeniedError` before creating a read stream; when it fails otherwise,
`version` is `undefined` and the read still proceeds.

#### STO-6 · Conditional writes (`docs/architecture/adapter-gcp/storage.md`)

`uploadObject(ref, stream, options)`: `ifAbsent: true` writes with `ifGenerationMatch: 0`; otherwise
`ifVersion` writes with `ifGenerationMatch: Number(ifVersion)`; otherwise the write is
unconditional. `save` receives only the precondition. HTTP 412 throws the contract's
`PreconditionFailedError`, whose message is `storage/precondition-failed: <bucket>/<name>: <reason>`,
with the reason `object already exists` when `ifAbsent` was set, else `object changed since it was
read`. HTTP 403 rejects with `StorageAccessDeniedError` (STO-13). Other errors propagate.

#### STO-7 · Moving and deleting an object (`docs/architecture/adapter-gcp/storage.md`)

`moveObject(ref, newName)` renames within the same bucket. `deleteObject(ref)` deletes; a delete
answered with 404 rejects with `ObjectNotFoundError`. HTTP 403 from either rejects with
`StorageAccessDeniedError` (STO-13). Other errors propagate.

#### STO-13 · Access denied (`docs/architecture/adapter-gcp/storage.md`)

When Cloud Storage answers any service call (including `file.getMetadata()` in `getObject` and
`file.getSignedUrl()` under ADC) with HTTP 403 (`error.code === 403`, `error.status === 403`, or
`error.response?.status === 403`) or with a `SigningError` whose message names `signBlob` or
`PERMISSION_DENIED`, the adapter rejects with `StorageAccessDeniedError(reference, { cause: error })`
(`contracts/storage.md` STOR-17). In `getObject`, this rejects before returning a read stream.

#### OBJ-3 · Reading an object (`docs/architecture/adapter-aws/storage.md`)

`getObject({ bucket, name })` sends `GetObject` and returns `{ data, version }`: `data` is the
response body stream, and `version` is the response's `ETag`, quotes included, as S3 sends it. S3's
`NoSuchKey` rejects with `ObjectNotFoundError`, HTTP 403 / `AccessDenied` rejects with
`StorageAccessDeniedError` (OBJ-12), and every other error propagates unchanged (WD2).

#### OBJ-6 · Conditional writes (`docs/architecture/adapter-aws/storage.md`)

`uploadObject(ref, data, options)`: `ifAbsent: true` sends `PutObject` with `IfNoneMatch: '*'`;
otherwise `ifVersion` sends `PutObject` with `IfMatch: ifVersion`; otherwise the write is
unconditional, through the SDK's multipart `Upload`. HTTP 412 or 409 on a conditional write throws
the contract's `PreconditionFailedError`, whose message is
`storage/precondition-failed: <bucket>/<name>: <reason>`, with the reason `object already exists`
when `ifAbsent` was set, else `object changed since it was read`. HTTP 403 / `AccessDenied` rejects
with `StorageAccessDeniedError` (OBJ-12). Other errors propagate unchanged.

#### OBJ-7 · Moving and deleting an object (`docs/architecture/adapter-aws/storage.md`)

`moveObject(ref, newName)` sends `CopyObject` to `newName` in the same bucket, with `CopySource`
`<bucket>/<encodeURIComponent(name)>`, then `DeleteObject` of the original; a failed copy deletes
nothing. `deleteObject(ref)` sends `HeadObject` first: HTTP 404 rejects with `ObjectNotFoundError`
and sends nothing more; otherwise it sends `DeleteObject`. HTTP 403 / `AccessDenied` rejects with
`StorageAccessDeniedError` (OBJ-12). Other errors propagate unchanged.

#### OBJ-10 · Deleting a directory (`docs/architecture/adapter-aws/storage.md`)

`deleteDirectory({ bucket, name })` lists every object whose name starts with `name`, at every
depth, following continuation tokens, and deletes them with `DeleteObjects`, at most 1000 keys per
request. When `Errors` reports a key with `Code === 'AccessDenied'`, it rejects with
`StorageAccessDeniedError({ bucket, name: failure.Key ?? name }, { cause: failure })` (OBJ-12); any
other key in `Errors` throws `storage/delete-failed: <bucket>/<key>: <code>`. HTTP 403 /
`AccessDenied` on listing or deleting rejects with `StorageAccessDeniedError` (OBJ-12); other errors
propagate unchanged. A failure part-way leaves the directory partly deleted.

#### OBJ-11 · Moving a directory (`docs/architecture/adapter-aws/storage.md`)

`moveDirectory({ bucket, name }, newName)` moves, as OBJ-7 does, every object whose name starts with
`name`, at every depth, to `newName` followed by the rest of its name after `name`. It lists them
first, following continuation tokens, and stops at the first failure, which rejects with
`StorageAccessDeniedError` on HTTP 403 / `AccessDenied` (OBJ-12) or propagates unchanged otherwise,
leaving the directory partly moved.

#### OBJ-12 · Access denied (`docs/architecture/adapter-aws/storage.md`)

When S3 answers any service call with HTTP 403 (`error.$metadata?.httpStatusCode === 403`) or
`error.name === 'AccessDenied'`, or when `DeleteObjects` reports a key with `Code === 'AccessDenied'`,
the adapter rejects with `StorageAccessDeniedError(reference, { cause: error })` (`contracts/storage.md`
STOR-17). Note: on S3, `HeadObject` and `GetObject` return HTTP 403 instead of 404 for absent keys
unless the caller holds `s3:ListBucket` on the bucket (README, IAM).

#### MIO-4 · Reading an object (`docs/architecture/adapter-minio.md`)

`getObject(ref)` calls `statObject` and then `getObject`, and returns `{ data, version }`: the body
stream, and the ETag `statObject` reported. An S3 error code `NoSuchKey` or `NotFound` from either
call rejects with `ObjectNotFoundError` (STOR-16); `AccessDenied` rejects with
`StorageAccessDeniedError` (STOR-17); other errors propagate unchanged (MD2).

#### MIO-7 · Writing an object (`docs/architecture/adapter-minio.md`)

`uploadObject(ref, data, options)`: `ifAbsent: true` writes with the header `If-None-Match: *`;
otherwise `ifVersion` writes with `If-Match: <ifVersion>`; otherwise the write is unconditional. A
conditional write of a stream reads it into a buffer first (MD1). A conditional write refused with
the S3 code `PreconditionFailed`, or an `ifVersion` write answered `NoSuchKey` because the object
is gone, throws `PreconditionFailedError` with the reasons of STOR-7 (MS1); `AccessDenied` rejects
with `StorageAccessDeniedError` (STOR-17); other errors propagate unchanged.

#### MIO-11 · Deleting a directory (`docs/architecture/adapter-minio.md`)

`deleteDirectory({ bucket, name })` lists every object whose name starts with `name`, at every
depth, page by page, and removes each page's objects with `removeObjects` before listing the next.
The first error, of a listing or of a removal, rejects with `StorageAccessDeniedError` on
`AccessDenied` (STOR-17) or with that error unchanged otherwise, and nothing further is listed or
removed. A key `removeObjects` reports as failed in its answer rejects with
`StorageAccessDeniedError({ bucket, name: failure.Key ?? name }, { cause: failure })` when
`failure.Code === 'AccessDenied'`, or `storage/delete-failed: <bucket>/<key>: <code>` otherwise, as
on AWS (`adapter-aws/storage.md` OBJ-10). It resolves only after every object is removed.

#### MIO-13 · Failures propagate (`docs/architecture/adapter-minio.md`)

Apart from MIO-3, MIO-4, MIO-7, MIO-8 and `AccessDenied` mapped to `StorageAccessDeniedError`
(`contracts/storage.md` STOR-17), an error of the client library rejects the call unchanged. The
adapter writes nothing to the console.

#### BRW-16 · Denials (`docs/architecture/storage.md`)

A listing the principal may not read answers 403. A storage-service access denial
(`StorageAccessDeniedError`, `contracts/storage.md` STOR-17) during a listing or remote page load
answers HTTP 403 through `handleError` (`shell.md` SHL-2) with a readable message and correlation
`errorId`, keeping provider details in the server log. An action that the user layer refuses, for a
missing permission (STS-2) or for `.genoacms/` (STS-5), fails with 403 and the reason
`permission-denied` or `internal-read-only`, and acts on nothing: an action on several items checks
every item before acting on any. An action that meets a `StorageAccessDeniedError` outside a
per-item bulk loop logs the full error chain with a correlation ID and fails with 403 and the reason
`storage-access-denied`. The browser shows the action's failure message, as for any failure.

#### ACT-4 · Denials (`docs/architecture/activity.md`)

Each `PermissionDeniedError` (`authorization.md` GRT-5) that a request or MCP tool call meets
writes `permission.denied`, outcome `denied`, target `{ permission, resource }`, `resource` omitted
for an instance-scoped permission, once however many boundaries it passes: a request that meets two
denials records two, and a selection records its first. A gate that hides an element (ENF-4) is not
a denial. The write is awaited and fail-open, and the request is answered, and its error logged, as
it would be without the record (`shell.md` SHL-2): an unexpected error or storage-service access
denial is logged with a correlation ID header (`[genoacms:error] [<errorId>]`) followed by its stack
and the stack of each of its causes, and a remote function's invalid arguments with that correlation
ID prefix and their issues.

#### SHL-2 · Error page and correlation ID (`docs/architecture/shell.md`)

`App.Error` extends SvelteKit's error body with optional `errorId?: string`. When `handleError`
catches an error:

- a CMS `PermissionDeniedError` (`kind: 'unknown'`) records the denial once (`activity.md` ACT-4),
  logs no server fault, and returns `{ status: 403, message: 'Forbidden' }` (`authorization.md`
  GRT-5);
- a `StorageAccessDeniedError` (`kind: 'unknown'`, matched by `isStorageAccessDenied` including
  wrapped `cause` chains, `contracts/storage.md` STOR-17) generates a UUID `errorId`, logs the full
  error chain (including `cause`) prefixed with `[genoacms:error] [<errorId>]`, and returns
  `{ status: 403, message: 'The storage service refused access. Ask an administrator to check the storage permissions.', errorId }`,
  with no bucket name, account, role or provider message in the returned body;
- any other `kind: 'unknown'` error generates a UUID `errorId`, logs the full error chain prefixed
  with `[genoacms:error] [<errorId>]`, and returns
  `{ status: 500, message: 'An unexpected error occurred.', errorId }`;
- a `kind: 'validation'` error generates a UUID `errorId`, logs
  `[genoacms:error] [<errorId>] Remote function schema validation failed:` with `caught.issues`, and
  returns `{ errorId }`;
- `kind: 'app'` and `kind: 'framework'` errors pass through unchanged without extra error logging.

The root error page (`packages/core/src/routes/+error.svelte`) displays the HTTP status, the error
message, and — whenever `errorId` is present — the correlation ID (`Reference: <errorId>`).

### Implementation details

1. **`packages/contracts/src/storage/index.js`:**
   ```js
   class StorageAccessDeniedError extends Error {
     /**
      * @param {import('./types.d.ts').ObjectReference} reference
      * @param {ErrorOptions} [options]
      */
     constructor (reference, options) {
       super(`storage/access-denied: ${reference.bucket}/${reference.name}`, options)
       this.name = 'StorageAccessDeniedError'
       this.reference = reference
     }
   }

   /** @param {unknown} error */
   function isStorageAccessDenied (error) {
     const seen = new Set()
     let current = error
     while (typeof current === 'object' && current !== null && !seen.has(current)) {
       if (isErrorNamed(current, 'StorageAccessDeniedError')) return true
       seen.add(current)
       current = /** @type {{ cause?: unknown }} */ (current).cause
     }
     return false
   }
   ```
2. **GCP (`packages/adapter-gcp/src/storage/runtime.ts`):**
   ```ts
   const HTTP_FORBIDDEN = 403
   const SIGNING_DENIAL = /signBlob|PERMISSION_DENIED/i

   function isAccessDenied (error: unknown): boolean {
     if (typeof error !== 'object' || error === null) return false
     const e = error as { name?: unknown, message?: unknown, code?: unknown, status?: unknown, response?: { status?: unknown } }
     if (e.code === HTTP_FORBIDDEN || e.status === HTTP_FORBIDDEN || e.response?.status === HTTP_FORBIDDEN) return true
     return e.name === 'SigningError' && typeof e.message === 'string' && SIGNING_DENIAL.test(e.message)
   }
   ```
   - `rejectingAccessDenied(reference, call)` rethrows `StorageAccessDeniedError` unchanged, wraps
     `isAccessDenied(error)` in `new StorageAccessDeniedError(reference, { cause: error })`, and
     rethrows everything else unchanged.
   - `getObject` checks `hasStatus(error, HTTP_NOT_FOUND)` then `isAccessDenied(error)` inside
     `file.getMetadata()`'s `catch`.
3. **AWS (`packages/adapter-aws/src/storage/runtime.ts`):**
   - `isAccessDenied(error)`: `httpStatus(error) === 403 || errorName(error) === 'AccessDenied'`.
   - `deleteBatch`: if `failure.Code === 'AccessDenied'`, throw
     `new StorageAccessDeniedError({ bucket, name: failure.Key ?? '' }, { cause: failure })`.
   - Wrap all S3-calling methods (`getObject`, `uploadObject`, `moveObject`, `deleteObject`,
     `listDirectory`, `createDirectory`, `deleteDirectory`, `moveDirectory`); `getPublicURL` and
     local `getSignedURL` do not call S3.
4. **MinIO (`packages/adapter-minio/src/runtime.js`):**
   - `isAccessDenied(error)`: `codeOf(error) === 'AccessDenied'`.
   - `removeAll`: if `failure.Code === 'AccessDenied'`, throw
     `new StorageAccessDeniedError({ bucket, name: failure.Key ?? '' }, { cause: failure })`.
   - Wrap all MinIO-calling methods (`getObject`, `uploadObject`, `moveObject`, `deleteObject`,
     `listDirectory`, `createDirectory`, `deleteDirectory`, `moveDirectory`).
5. **Core `app.d.ts`, `serverErrors.server.ts`, `hooks.server.ts`, `+error.svelte`:**
   - `packages/core/src/app.d.ts`: inside `namespace App`, declare `interface Error { errorId?: string }`.
   - `packages/core/src/lib/script/serverErrors.server.ts`:
     ```ts
     function logErrorWithId (error: unknown, errorId: string): void {
       console.error(`[genoacms:error] [${errorId}]`)
       logErrorChain(error)
     }

     function logServerError (caught: CaughtError, errorId?: string): void {
       if (caught.kind === 'validation') {
         const prefix = errorId === undefined ? '' : `[genoacms:error] [${errorId}] `
         console.error(`${prefix}Remote function schema validation failed:`, caught.issues)
       }
       if (caught.kind === 'unknown') {
         if (errorId !== undefined) console.error(`[genoacms:error] [${errorId}]`)
         logErrorChain(caught.error)
       }
     }
     ```
   - `packages/core/src/routes/+error.svelte`: Svelte 5 (`import { page } from '$app/state'`),
     displaying `page.status`, `page.error?.message ?? 'An error occurred.'`, and when
     `page.error?.errorId` is non-empty, `Reference: {page.error.errorId}`.

## Non-goals

- Do not add `StorageAccessDeniedError` tests to `@genoacms/conformance` (conformance buckets have
  full read/write/delete access and cannot trigger real provider 403 denials).
- Do not change `resolvePrincipal` Tier-1 fallback (`TIR-3`) or `accessPolicy()` outage fallback
  (`POL-3`).
- Do not change bulk storage action per-item failure reporting (`BRW-14` `fail(500, { done, failed })`).
- Do not map database, secrets, or logging provider permission errors in this RFC.

## Tests

- `packages/contracts/src/storage.test.js` (unit) › `STOR-17: StorageAccessDeniedError carries reference, message, and cause, and isStorageAccessDenied matches by name and cause chain`: verifies `name`, `message`, `reference`, `cause`, foreign `{ name: 'StorageAccessDeniedError' }`, wrapped `{ cause: denied }`, cyclic `cause` objects (no infinite loop), and `false` for `null`/primitives/plain `Error`/`ObjectNotFoundError`.
- `packages/adapter-gcp/src/storage/runtime.test.ts` (unit) › `STOR-17, STO-4, STO-6, STO-7, STO-13: provider 403 and SigningError reject with StorageAccessDeniedError preserving cause`: tests HTTP 403 (`{ code: 403 }`, `{ response: { status: 403 } }`) across all GCS methods (including `getObject` rejecting during `getMetadata` before calling `createReadStream`), a real `SigningError` from `@google-cloud/storage` naming `signBlob` / `PERMISSION_DENIED` on `getSignedURL` (and a non-permission `SigningError` still propagating), and non-403 errors propagating unchanged (`STOR-15`).
- `packages/adapter-aws/src/storage/runtime.test.ts` (unit) › `STOR-17, OBJ-3, OBJ-6, OBJ-7, OBJ-10, OBJ-11, OBJ-12: S3 403 and AccessDenied reject with StorageAccessDeniedError preserving cause`: tests `$metadata: { httpStatusCode: 403 }`, `{ name: 'AccessDenied' }`, and `DeleteObjects` `Errors: [{ Key, Code: 'AccessDenied' }]` preserving `{ cause: failure }`; non-403 errors propagate unchanged (`STOR-15`).
- `packages/adapter-minio/src/runtime.test.js` (unit) › `STOR-17, MIO-4, MIO-7, MIO-11, MIO-13: MinIO AccessDenied rejects with StorageAccessDeniedError preserving cause`: tests `{ code: 'AccessDenied' }` across MinIO-calling methods and `removeObjects` `[{ Key, Code: 'AccessDenied' }]` preserving `{ cause: failure }`; other errors propagate unchanged (`MIO-13`).
- `packages/core/src/hooks.server.test.ts` (unit) › `SHL-2, BRW-16: handleError maps StorageAccessDeniedError (direct and wrapped) to 403 with correlation ID and logs provider details only on the server`: verifies status 403, generic message, UUID `errorId`, no bucket/account/provider details in returned object, `[genoacms:error] [<errorId>]` + cause logged to `console.error`, and no `permission.denied` activity recorded.
- `packages/core/src/hooks.server.test.ts` (unit) › `SHL-2: handleError returns 500 with correlation ID for unclassified errors, errorId for validation, and leaves app/framework errors untouched`.
- `packages/core/src/lib/script/activity/denials.server.test.ts` (unit) › `ACT-4, SHL-2`: updated assertions verifying `[genoacms:error] [<errorId>]` header + stack/cause logging and returned `{ status: 500, message, errorId }` / `{ errorId }`.
- `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts` (unit) › `BRW-16: StorageAccessDeniedError propagates from load and returns 403 with storage-access-denied from actions`: verifies `load` rethrows for `handleError`, and actions return `fail(403, { reason: 'storage-access-denied' })` while logging `[genoacms:error] [<errorId>]`.
- `packages/core/src/routes/+error.browser.test.ts` (unit) › `SHL-2: error page renders status, message, and correlation ID when present`: verifies status, message, and `Reference: <errorId>` render in Chromium, and `Reference:` is omitted when `errorId` is absent.

## Steps

1. Baseline: run unit tests for `contracts`, `adapter-gcp`, `adapter-aws`, `adapter-minio`, and `core`.
2. Write the failing tests listed in §Tests, then implement contract, adapter mappings, `serverErrors.server.ts`, `hooks.server.ts`, storage route `refusalOf`, and `+error.svelte`.
3. Run §Verification (`test`, `check`, `lint`, `docs:check`).
4. Update architecture docs (all statements in `changes` current; `BF11` fixed) and mark this RFC `auditing` with `commits`.
5. Run cross-provider falsification audit (Swiss Cheese Slice 2), fix any findings, record audit entry, and mark `implemented`.

## Verification

```bash
pnpm --filter @genoacms/contracts run test
# passes including STOR-17 tests
pnpm --filter @genoacms/adapter-gcp run test
# passes including STO-13 / STOR-17 tests (real SigningError)
pnpm --filter @genoacms/adapter-aws run test
# passes including OBJ-12 / STOR-17 tests
pnpm --filter @genoacms/adapter-minio run test
# passes including MIO-13 / STOR-17 tests
pnpm --filter @genoacms/core run test:unit
# passes including hooks.server.test.ts, denials.server.test.ts, actions.test.ts, and +error.browser.test.ts
pnpm --filter @genoacms/core run check
# 0 errors
node docs/tools/map.mjs docs && node docs/tools/check-docs.mjs docs
# 0 error(s), 0 warning(s)
```

A falsification audit of `STOR-17`, `STO-13`, `OBJ-12`, `MIO-13`, `BRW-16`, `ACT-4`, and `SHL-2` by
an agent from a different model family that did not write the code, recorded in Verification and
named in `audit`.

## Critique

**Pros**
- Covers both GCS JSON API HTTP 403s and `@google-cloud/storage`'s `SigningError` on IAM `signBlob`
  denials (the most common Cloud Run storage browser failure mode).
- Walking `.cause` chains in `isStorageAccessDenied` ensures wrapped denials never silently degrade
  back into generic 500s.
- Keeps infrastructure details strictly in server logs while giving users a UUID `errorId` on
  `+error.svelte` that operators can grep directly.

**Cons & trade-offs**
- HTTP 403 on S3/GCS can also stem from non-IAM causes (e.g., `SignatureDoesNotMatch`, clock skew,
  or GCS retention/object-hold restrictions); all map to 403 with the operator-check message, while
  the exact provider cause stays in the server log.
- `StorageAccessDeniedError` cannot be exercised against real cloud buckets in `@genoacms/conformance`
  without provisioning a separate denied bucket, so verification relies on unit tests.

**Blindspots & missed edge cases**
- On AWS S3, a `HeadObject` or `GetObject` on a missing key returns HTTP 403 instead of 404 when
  the caller lacks `s3:ListBucket`; paired with `RFC-0031`, every first sign-in counter read on a
  bucket lacking `s3:ListBucket` fails closed with `sign-in-unavailable` (`adapter-aws/README.md`
  IAM already requires `s3:ListBucket` for the runtime role).
- On GCS, if an IAM policy is revoked after `getMetadata()` succeeds and while the read stream is
  already open, the stream emits a raw GCS error rather than `StorageAccessDeniedError`.
- Storage browser form actions show the existing generic failure toast (`BRW-16`), so the server
  logs the correlation ID for those actions without needing to change the storage action UI forms.
