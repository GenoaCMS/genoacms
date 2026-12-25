---
type: background
---

# Storage contract: background

Why [`storage.md`](storage.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-8

**A conditional write on one object is the contract's only concurrency primitive (STORAGE-6, STORAGE-7).** `uploadObject` takes `ifAbsent` or `ifVersion`, and a refused write throws
`PreconditionFailedError`.
*Why:* object storage offers no transaction across objects, and the CMS does not pretend to one.
What every store does offer is a conditional write on a single object, and that is enough for the
problem a storage-first CMS has: two writers that both read an object and both write it back, the
second silently erasing the first. Sessions, manifests, the key registry, the security policy and
publications rely on it.
*Cost:* a change spanning several objects can be left half done. A caller that loses the race must
read again and decide; for a document a person is editing that means reporting a conflict, never
replaying the write.

### D-9

**A version is an opaque token (STORAGE-6).** A GCS generation, an S3 or MinIO ETag.
*Why:* these are not comparable, orderable or meaningful across providers. Code that treats a
version as a number or a time works against one adapter and fails subtly against another.
*Cost:* a caller can only pass a version back to `uploadObject`; it cannot tell which of two versions
is newer.

### D-10

**A directory is a name prefix ending in `/`; how an empty one is kept is the adapter's (STORAGE-3, STORAGE-11, STORAGE-12).** The contract promises that a created directory is listed in its parent
while it holds nothing, and that a listing shows nothing the adapter wrote only to keep it. A store
that lists an empty directory needs nothing more; a store that lists a prefix only while an object
lies under it needs a placeholder object, which its adapter writes and hides. Cloud Storage is such a
store, and the GCP adapter writes `<name>.folderPlaceholder`; the AWS adapter writes the same name
(`adapter-aws/storage.md`, *Decisions*), so a bucket moved between the two keeps its empty
directories. MinIO lists an empty directory object `<name>` as a directory (`adapter-minio.md`).
*Why:* a placeholder exists only to work around a store, so the contract does not impose one on a
store that does not need it.
*Cost:* a bucket moved between adapters that keep empty directories differently shows the other's
placeholders as files, or loses its empty directories. An adapter that writes a placeholder never
lists a user's object of that name. Directory operations act on every object under the prefix and are
not atomic (STORAGE-13, STORAGE-14).

### D-11

**A refused conditional write is recognized by the error's name (STORAGE-8).**
`isPreconditionFailed` checks `name === 'PreconditionFailedError'`, not `instanceof`.
*Why:* an adapter may resolve its own copy of `@genoacms/contracts`, and an `instanceof` check would
then miss its errors and treat a lost race as a fault.
*Cost:* any error named `PreconditionFailedError` passes, from whatever source.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-5 | 2026-10-18: a missing object is a contract error of its own: `getObject` rejects with `ObjectNotFoundError`, `storage/not-found`, recognized as the precondition error is (F-44). | STORAGE-16 |
| U-8 | 2026-10-18: deleting a missing object fails, with the error of U-5, on every adapter (F-45). | STORAGE-16 |
| U-6 | 2026-10-18: `@genoacms/adapter-minio` is brought to this contract by an RFC, with a document of its own and a conformance run that runs (F-49). | [`adapter-minio.md`](../adapter-minio.md), RFC-0037 |
| U-7 | 2026-10-18: `gzip` is removed from `UploadOptions`. No caller passes it, and only one adapter honors it (F-47, U-1). It may return as an optional capability (D-1). | STORAGE-1, STORAGE-7, RFC-0037 |
| U-9 | 2026-10-18: a directory's name is `''`, the root, or ends in `/`, everywhere in the contract, as listings already return it. The four directory methods refuse any other name, and `createDirectory('photos/')` writes `photos/.folderPlaceholder` (F-48). | STORAGE-3, STORAGE-12, RFC-0037 |
| U-10 | 2026-10-18: a listing is continued with an opaque page token: `DirectoryContents.next`, absent when the listing is complete, passed back as `DirectoryListingParams.pageToken`. A last name passed as `startAfter` cannot continue a listing, because the store folds the objects under a listed directory back into it (F-46). | STORAGE-1, STORAGE-11, RFC-0037 |
| U-21 | 2026-12-12: a permission denial by the storage service itself is a typed contract error, `StorageAccessDeniedError`, `storage/access-denied`, recognized by name via `isStorageAccessDenied` as `PreconditionFailedError` and `ObjectNotFoundError` are (D-11), preserving the provider's error as `cause` (`storage.md` STORAGE.U-6, STORAGE.F-11). | STORAGE-17, RFC-0060 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-44 | *History.* **A missing object is not told apart from a failure, and adapters report it differently** (STORAGE-5). The GCP adapter resolves `getObject` and fails only when the stream is read; the AWS adapter rejects with S3's `NoSuchKey`; the conformance package's in-memory adapter throws `not found: <bucket>/<name>`. No error code is common to them, so core cannot tell a missing object from an outage: `collections.md` COLLECTIONS.F-29 is this finding seen from core. Found 2026-10-18 by reading the adapters at `de04f62`. | fixed, RFC-0037 |
| F-45 | *History.* **Deleting a missing object succeeds on AWS and fails on GCP** (STORAGE-10). `adapter-aws/storage.md` AWS.STORAGE-7 resolves it, as S3 answers it with success; `adapter-gcp/storage.md` GCP.STORAGE-7 propagates Cloud Storage's 404. Found 2026-10-18 by comparing the two Specifications. | fixed, RFC-0037 |
| F-46 | *History.* **A listing cannot be continued** (STORAGE-11). `limit` and `startAfter` exist, but a listing returns no sign that more entries remain, and Cloud Storage and S3 answer at most 1000 per request. A caller that passes no `limit` gets the first page and cannot know it is cut. Core passes neither (`collections.md` COLLECTIONS.F-24). | fixed, RFC-0037 |
| F-47 | *History.* **`gzip` is honored by the GCP adapter only** (STORAGE-6). It passes the option to the client's `save`; the AWS adapter and the MinIO adapter drop it. U-1 admits into the contract only what every adapter can do. Found 2026-10-18 by reading the adapters at `de04f62`. | fixed, RFC-0037 |
| F-48 | *History.* **The contract does not say whether a directory's name ends in `/`** (STORAGE-3, STORAGE-12). Listings return directories with a trailing `/`; `createDirectory` appends `/.folderPlaceholder`, so a name that already ends in `/` writes `<name>//.folderPlaceholder`, a subdirectory with an empty name (`collections.md` COLLECTIONS.F-23). | fixed, RFC-0037 |
| F-49 | *History.* **`@genoacms/adapter-minio` does not conform.** Found 2026-10-18 by reading `packages/adapter-minio/src/runtime.js` at `de04f62`; nothing was run, and its conformance run is not in CI (`docs/README.md`). (1) It has no `getPublicURL` (STORAGE-2). (2) The bucket check is not awaited, so an unregistered bucket's request is still sent and the check's rejection is unhandled, which ends a Node process (STORAGE-4). (3) It ignores `ifAbsent` and `ifVersion` and writes unconditionally, so every write core makes conditionally, sessions, manifests, the key registry, the security policy and publications included, can silently erase a concurrent one (STORAGE-6, D-8). (4) `getObject` returns no `version` (STORAGE-5). (5) It writes its placeholder, `.directoryPlaceholder`, with `path.join`, so a name ending in `/` loses it (STORAGE-3); which object keeps an empty directory is the adapter's own (D-10), and MINIO.STORAGE-10 uses MinIO's own directory object. (6) `listDirectory` normalizes the name with `path.join`, which resolves `..` and collapses `//`, and ignores `limit` (STORAGE-3, STORAGE-11). (7) `deleteDirectory` resolves before anything is deleted, and a failure is thrown inside a stream handler, where nothing can catch it (STORAGE-13). (8) `moveDirectory` copies every object at once, renames by replacing the first occurrence of the old name, so `$` patterns in the new name are expanded (as `adapter-gcp/storage.md` GCP.F-22 was), and removes the originals only after every copy (STORAGE-14). (9) A listing error becomes `Failed to list directory` and is written with `console.log` (STORAGE-15). | fixed, RFC-0037 |
| F-50 | *History.* **The storage suite checks 5 of this contract's 15 statements, and its own in-memory adapter does not conform.** `CONFORMANCE-2` uploads, lists, reads and deletes one object. Nothing in `@genoacms/conformance` checks conditional writes, versions, moves, directories or URLs, so an adapter can drop them unnoticed (F-49 went unnoticed this way). The in-memory adapter of `packages/conformance/test/memory.js` lists no directories, ignores `UploadOptions` and returns no version. Found 2026-10-18 by reading. | fixed, RFC-0037 |

## Verification

Every statement names the tests that carry its ID (RFC-0037). They check it from four sides:

- **`unit`:** each adapter's runtime against its mocked client (`adapter-gcp`, `adapter-aws`,
  `adapter-minio`), and `@genoacms/contracts`' own errors and types.
- **`conformance`:** the suite of CONFORMANCE-2, `packages/conformance/src/storage.js`, against the in-memory
  adapter, and against one mutant of it per test.
- **`contract`:** the same suite and each adapter's contract tests against real Cloud Storage and S3.
  The MinIO adapter runs the suite against RustFS (`adapter-minio.md` MINIO.S-1), opt-in and not in CI
  (MINIO.F-2).
- STORAGE-9's `getPublicURL` is checked for its form only, since serving needs a public bucket.
  STORAGE-13 and STORAGE-14's "lists before moving any" is checked through each adapter's mocked client.

*History.* The contract was written on 2026-10-18 from the types, the doc comments of
`packages/contracts/src/storage/`, the Specifications of the GCP and AWS adapters, and a reading of
the three adapters at `de04f62`. Where they disagreed, the statement followed the GCP and AWS
Specifications, and the disagreement became a finding (F-44 to F-50), all fixed by RFC-0037. On
2026-10-18 the contract runs passed against `genoacms-tests` (GCP, 42 tests) and
`genoacms-contract-724635704336` (AWS, 39 tests), and the MinIO adapter's against RustFS 1.0.3 (54).

## History

*History.* The contract lived in `@genoacms/cloudabstraction` from the monorepo's start; the 2026-09
redesign moved it into `@genoacms/contracts` with its signatures unchanged (RFC-0001,
[`configuration.md`](../configuration.md) History). Conditional writes (`ifAbsent`, `ifVersion`, the
version on reads and `PreconditionFailedError`) were added on 2026-08-16 for core's optimistic
concurrency. `ObjectPayload` named only a stream until the CMS's own writes of strings contradicted
it. Until 2026-10-18 the types were the only description of the contract. RFC-0037 (2026-10-18) added
the not-found error, fixed the form of a directory's name, paged listings, removed `gzip`, brought the
MinIO adapter to the contract and grew the suite to the whole contract.
