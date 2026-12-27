---
type: architecture
title: Storage contract
codes: [STORAGE]
verified: 813d2b5
---

# Storage contract

Part of the [service contracts](README.md). Markers, IDs and test references as defined there.

## Overview

The storage service keeps objects in buckets: the files users upload through core's storage browser
and media fields, published compositions, and the CMS's own state under `.genoacms/` in the default bucket
(sessions, manifests, keys, the security policy, collection definitions). Every storage adapter
implements the contract typed in `@genoacms/contracts/storage`, and core reaches it only through
`host.storageForBucket`, which routes a bucket to the provider the configuration assigns it to
([`host.md`](../host.md)).

This document specifies what every adapter promises. Each adapter specifies its own mapping onto it:
[`adapter-gcp/storage.md`](../adapter-gcp/storage.md) (Cloud Storage),
[`adapter-aws/storage.md`](../adapter-aws/storage.md) (S3),
[`adapter-minio.md`](../adapter-minio.md) (any S3-compatible server, tested against RustFS). What core does with the contract for users, the permission-checked layer and the storage
browser, is [`storage.md`](../storage.md).

```mermaid
flowchart LR
  core[Core] -->|"host.storageForBucket(bucket)"| provider["the bucket's one provider<br/>Adapter: 10 methods (STORAGE-2)"]
  provider --> gcs[(Cloud Storage)]
  provider --> s3[(S3)]
  provider --> minio[(MinIO)]
  click gcs "../adapter-gcp/storage.md"
  click s3 "../adapter-aws/storage.md"
  click minio "../adapter-minio.md"
```

Not part of the contract: cross-object atomicity, which no object store offers (D-8); creating or
configuring buckets, which is the operator's (`adapter-gcp/README.md`, `adapter-aws/README.md`);
object metadata other than size and modification time; access control on objects, which is the
bucket's configuration.

### Open findings

None.

## Specification

### Types

#### CONTRACT.STORAGE-1 · The types that cross the contract

```ts
type ObjectName = string

interface ObjectReference {
  bucket: string
  name: ObjectName
}

interface StorageObject {
  name: string
  size: number
  lastModified: Date
}

type ObjectPayload = string | Buffer | NodeJS.ReadableStream

type ObjectVersion = string

interface UploadOptions {
  ifVersion?: ObjectVersion
  ifAbsent?: boolean
}

interface ObjectData {
  data: NodeJS.ReadableStream
  version?: ObjectVersion
}

interface DirectoryListingParams {
  startAfter?: string
  limit?: number
  pageToken?: string
}

interface DirectoryContents {
  files: StorageObject[]
  directories: ObjectReference[]
  next?: string
}
```

`StorageObject.name` and a directory's `ObjectReference.name` are full names from the bucket's root.
`size` is in bytes.

- Test: `packages/contracts/src/storage/types.test-d.ts`
- Level: unit

#### CONTRACT.STORAGE-2 · The adapter

```ts
interface Adapter {
  getObject (reference: ObjectReference): Promise<ObjectData>
  getSignedURL (reference: ObjectReference, expires: Date): Promise<string>
  getPublicURL (reference: ObjectReference): Promise<string>
  uploadObject (reference: ObjectReference, data: ObjectPayload, options: UploadOptions): Promise<void>
  moveObject (reference: ObjectReference, destination: ObjectName): Promise<void>
  deleteObject (reference: ObjectReference): Promise<void>
  listDirectory (reference: ObjectReference, params?: DirectoryListingParams): Promise<DirectoryContents>
  createDirectory (reference: ObjectReference): Promise<void>
  deleteDirectory (reference: ObjectReference): Promise<void>
  moveDirectory (reference: ObjectReference, destination: ObjectName): Promise<void>
}
```

Every adapter implements all ten methods. A runtime's `create` returns the adapter for the buckets the
configuration assigns to it, given in `ctx.resources`.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`
- Level: unit, conformance

### Names and buckets

#### CONTRACT.STORAGE-3 · Names are used as given

An object's name is the whole key within its bucket. `/` separates directory levels: a directory is
the prefix of the names under it, ending in `/`, and the bucket's root is the empty prefix `''`. An
adapter neither normalizes nor resolves a name: `a//b`, `./a` and `a/../b` are names of their own.
A store **MAY** refuse such a name; its error then propagates (STORAGE-15), and nothing is written
under another name.

A **directory name** is `''` or a name ending in `/`. `listDirectory`, `createDirectory`,
`deleteDirectory` and `moveDirectory` take one, and `moveDirectory`'s destination is one; for any
other name they throw `NotADirectoryError`, message `storage/not-a-directory: <bucket>/<name>`,
after the bucket check (STORAGE-4) and before any request. `createDirectory`, `deleteDirectory` and
`moveDirectory` refuse `''` likewise.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`, `packages/contracts/src/storage.test.js`
- Level: unit, conformance

#### CONTRACT.STORAGE-4 · Only the provider's buckets

Every method first checks the reference's bucket against the buckets the runtime was given, and for
any other bucket throws an `Error` with the message `bucket-unregistered` before sending any
request. (`adapter-gcp/storage.md` GCP.STORAGE-3, `adapter-aws/storage.md` AWS.STORAGE-2.)

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`
- Level: unit

### Objects

#### CONTRACT.STORAGE-5 · Reading an object

`getObject(reference)` returns `{ data, version }`: `data` is a stream of exactly the object's bytes,
and `version` the object's current version (STORAGE-6), or `undefined` when the adapter cannot supply one.
(GCP.STORAGE-4, AWS.STORAGE-3.)

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`
- Level: unit, conformance, contract

#### CONTRACT.STORAGE-6 · Versions

A version is an opaque string (D-9). Every successful write to an object gives it a new version, and
a version read with `getObject` stays valid for `ifVersion` until the object is next written. A
caller never compares, orders or parses versions.

- Test: `packages/conformance/src/storage.js`
- Level: conformance, contract

#### CONTRACT.STORAGE-7 · Writing an object

`uploadObject(reference, data, options)` writes `data` as the object's whole content and resolves to
`undefined`:

| `options` | Writes when |
| :-- | :-- |
| `ifAbsent: true` | no object of that name exists. Of any number of racing callers, exactly one succeeds. `ifVersion` is then ignored. |
| `ifVersion: v` | the object's current version is `v` |
| neither | always, replacing any object of that name |

A refused condition throws `PreconditionFailedError` (STORAGE-8) with the reason `object already exists`
for `ifAbsent`, and `object changed since it was read` for `ifVersion`. (GCP.STORAGE-6, AWS.STORAGE-6, MINIO.STORAGE-7.)

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`
- Level: unit, conformance, contract

#### CONTRACT.STORAGE-8 · The precondition error

```ts
declare class PreconditionFailedError extends Error {
  readonly name: 'PreconditionFailedError'
  readonly reference: ObjectReference
  readonly reason: string
  constructor (reference: ObjectReference, reason: string)
}
declare function isPreconditionFailed (error: unknown): boolean
```

`@genoacms/contracts/storage` exports both. The error's message is
`storage/precondition-failed: <bucket>/<name>: <reason>`. `isPreconditionFailed` is true for any
non-null object whose `name` is `PreconditionFailedError`, and false for everything else (D-11).

- Test: `packages/conformance/src/storage.js`, `packages/contracts/src/storage.test.js`
- Level: unit

#### CONTRACT.STORAGE-9 · URLs

`getSignedURL(reference, expires)` returns a URL from which anyone can read the object without
credentials until `expires`, and not after; it **MAY** stop working earlier when the credentials that
signed it expire (`adapter-aws/storage.md` AWS.STORAGE-5). `getPublicURL(reference)` returns the URL at which
the object is served when the bucket allows public reads; it does not check that it does. Neither
checks that the object exists. (GCP.STORAGE-5, GCP.STORAGE-8, AWS.STORAGE-4, AWS.STORAGE-5.)

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`, `packages/adapter-gcp/src/storage/urls.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`, `packages/adapter-minio/src/runtime.test.js`
- Level: unit, contract

#### CONTRACT.STORAGE-10 · Moving and deleting an object

`moveObject(reference, destination)` gives the object the name `destination` in the same bucket, with
the same content, and the old name no longer exists. `deleteObject(reference)` removes the object.
Both resolve to `undefined`. (GCP.STORAGE-7, AWS.STORAGE-7.)

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`
- Level: unit, conformance, contract

### Directories

#### CONTRACT.STORAGE-11 · Listing one level

`listDirectory({ bucket, name }, { limit?, startAfter?, pageToken? })` lists the entries directly
under the directory `name`, one level deep, from one request:

- `files`: each object whose name starts with `name` and has no further `/` after it, except the
  object named exactly `name` and any object the adapter wrote only to keep an empty directory
  (STORAGE-12), with its `name`,
  `size` (`0` when unknown) and `lastModified`;
- `directories`: each prefix `name` + `<segment>/` under which at least one object exists, as
  `{ bucket, name }`, its name ending in `/`;
- `next`: present when the store has more entries after this page, absent when the listing is
  complete. It is opaque, and only passed back as `pageToken`.

With `pageToken`, the listing continues after the page that returned it; the other parameters are
the same as for that page. Every page holds at most `limit` entries, files and directories
together, or the store's own maximum without `limit`. Following `next` from the first page to the
last lists each entry exactly once. With `startAfter`, only entries whose name sorts after it are
listed, `startAfter` itself excluded. (GCP.STORAGE-9, AWS.STORAGE-8, MINIO.STORAGE-9.)

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`
- Level: unit, conformance, contract

#### CONTRACT.STORAGE-12 · Creating a directory

`createDirectory({ bucket, name })`, `name` a directory name other than `''` (STORAGE-3), writes the
directory `name`: it is listed in its parent while it holds nothing else, and no listing shows
anything it wrote as a file. How it is kept is the adapter's (D-10): the GCP and AWS adapters write
`<name>.folderPlaceholder` (GCP.STORAGE-10, AWS.STORAGE-9), the MinIO adapter the empty object `<name>` (MINIO.STORAGE-10).

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`
- Level: unit, conformance, contract

#### CONTRACT.STORAGE-13 · Deleting a directory

`deleteDirectory({ bucket, name })` deletes every object whose name starts with `name`, at every
depth, placeholders included, and resolves only after they are deleted. The first failure rejects
with that failure; no further delete starts, and the directory is left partly deleted. (GCP.STORAGE-11,
AWS.STORAGE-10.)

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`
- Level: unit, conformance, contract

#### CONTRACT.STORAGE-14 · Moving a directory

`moveDirectory({ bucket, name }, destination)` lists every object whose name starts with `name`, at
every depth, before moving any, then moves each as STORAGE-10 to `destination` followed by the rest of
its name after `name`, taken literally. The first failure rejects with that failure; no further move
starts, and the directory is left partly moved. (GCP.STORAGE-12, AWS.STORAGE-11.)

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`
- Level: unit, conformance, contract

### Failures

#### CONTRACT.STORAGE-15 · Failures propagate

Apart from `bucket-unregistered` (STORAGE-4), `NotADirectoryError` (STORAGE-3), `PreconditionFailedError`
(STORAGE-7), `ObjectNotFoundError` (STORAGE-16) and `StorageAccessDeniedError` (STORAGE-17), a method that
fails rejects with its service's error unchanged. It does not resolve in place of failing, does not
replace the error with one of its own, and writes nothing to the console.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`
- Level: unit

#### CONTRACT.STORAGE-16 · A missing object

```ts
declare class ObjectNotFoundError extends Error {
  readonly name: 'ObjectNotFoundError'
  readonly reference: ObjectReference
  constructor (reference: ObjectReference)
}
declare function isNotFound (error: unknown): boolean
```

`getObject` of an object that does not exist rejects with `ObjectNotFoundError`, message
`storage/not-found: <bucket>/<name>`, before it returns a stream; no adapter reports a missing object
any other way. `deleteObject` of an object that does not exist rejects with the same error, and deletes nothing. `@genoacms/contracts/storage` exports both. `isNotFound` is true for any non-null
object whose `name` is `ObjectNotFoundError`, and false for everything else, as D-11. This is an
exception to STORAGE-15.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`, `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/conformance/src/storage.js`, `packages/contracts/src/storage.test.js`
- Level: unit, conformance, contract

#### CONTRACT.STORAGE-17 · Access denied by the storage service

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
`StorageAccessDeniedError` (or whose `cause` chain holds one), and false for everything else (D-11).
This is an exception to STORAGE-15.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-minio/src/runtime.test.js`, `packages/contracts/src/storage.test.js`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-8 | A conditional write on one object is the contract's only concurrency primitive | STORAGE-6, STORAGE-7 | [why](storage.background.md#d-8) |
| D-9 | A version is an opaque token | STORAGE-6 | [why](storage.background.md#d-9) |
| D-10 | A directory is a name prefix ending in `/`; how an empty one is kept is the adapter's | STORAGE-3, STORAGE-11, STORAGE-12 | [why](storage.background.md#d-10) |
| D-11 | A refused conditional write is recognized by the error's name | STORAGE-8 | [why](storage.background.md#d-11) |
