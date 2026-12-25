---
type: architecture
title: S3-compatible storage adapter (adapter-minio)
namespace: MINIO
codes: [STORAGE]
verified: 813d2b5
---

# S3-compatible storage adapter (adapter-minio)

## Overview

`@genoacms/adapter-minio` serves GenoaCMS buckets from any S3-compatible server for self-hosted
instances (core's `genoa.config/self-hosted.ts`). It keeps the name of the server it was written for,
MinIO, whose open-source edition is now archived (F-3). A provider serves the buckets the
configuration assigns to it, and implements the storage contract
([`contracts/storage.md`](contracts/storage.md)) through the `minio` client library, 8.x.

A server qualifies when it honors `If-None-Match: *` and `If-Match` on `PutObject`; one that ignores
them would silently lose conditional writes (F-4). The adapter is tested against RustFS (U-2).

The adapter conforms to the contract since RFC-0037 (F-1).

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-3 | **Open-source MinIO is archived.** On 2026-10-18 `dl.min.io` answers 410 Gone, saying the open-source MinIO Server, `mc` and KES are archived, with no security updates or advisories, and the GitHub repository `minio/minio` is archived (last push 2026-04-24). Both registries refuse anonymous pulls. | decided by U-2 |
| F-4 | **Garage ignores conditional writes.** Garage 2.1.0 accepts `PutObject` with `If-None-Match: *` on an existing key and with a stale `If-Match`, and overwrites the object (S-1). Served by this adapter, core's conditional writes would silently lose updates (`contracts/storage.md` CONTRACT.D-8). | open: Garage is not a qualifying server |
| F-5 | **RustFS refuses some names Cloud Storage and S3 accept.** RustFS 1.0.3 answers `InvalidArgument: Invalid object key` to a key with an empty level (`a//b`), or a `.` or `..` level, so such a name cannot be written through this adapter there (`contracts/storage.md` CONTRACT.STORAGE-3 allows a store to refuse it; `storage.md` STORAGE.D-8). Shown on 2026-10-18 by the RFC-0037 conformance run. | accepted, author 2026-10-18 |

## Specification

### Descriptor

#### MINIO.STORAGE-1 · Descriptor

Specifier `@genoacms/adapter-minio`, kind `storage`. Runtime specifier
`@genoacms/adapter-minio/runtime`. Options `endPoint` (required, a non-empty string), `port` (an
integer from 1 to 65535), `useSSL` (a boolean), `region`, and `accessKey` and `secretKey` (required,
secrets decoded as strings). Any other option is refused with `unknown option '<key>'`.

- Test: `packages/adapter-minio/src/descriptor.test.js`
- Level: unit

#### MINIO.STORAGE-2 · One client per provider

Each provider constructs its own client from its options, passing only the options that are
defined.

- Test: `packages/adapter-minio/src/runtime.test.js`
- Level: unit

### Runtime

#### MINIO.STORAGE-3 · Only registered buckets

Every method first checks the reference's bucket against the provider's buckets and throws
`bucket-unregistered` for any other, before any request. It asks the server nothing to check a
bucket. The directory methods then check the name (`contracts/storage.md` CONTRACT.STORAGE-3).

- Test: `packages/adapter-minio/src/runtime.test.js`
- Level: unit

#### MINIO.STORAGE-4 · Reading an object

`getObject(ref)` calls `statObject` and then `getObject`, and returns `{ data, version }`: the body
stream, and the ETag `statObject` reported. An S3 error code `NoSuchKey` or `NotFound` from either
call rejects with `ObjectNotFoundError` (CONTRACT.STORAGE-16); `AccessDenied` rejects with
`StorageAccessDeniedError` (CONTRACT.STORAGE-17); other errors propagate unchanged (D-2).

- Test: `packages/adapter-minio/src/runtime.test.js`, `packages/adapter-minio/test/conformance.test.js`
- Level: unit, conformance

#### MINIO.STORAGE-5 · Public URL

`getPublicURL(ref)` returns `<scheme>://<endPoint>[:<port>]/<bucket>/<encodeURIComponent(name)>`,
`https` when `useSSL` is true and `http` otherwise, the port only when configured. It does not check
that the object is public.

- Test: `packages/adapter-minio/src/runtime.test.js`
- Level: unit

#### MINIO.STORAGE-6 · Signed URL

`getSignedURL(ref, expires)` returns the client's presigned `GET` URL, valid for
`floor((expires − now) / 1000)` seconds. A lifetime the client refuses propagates its error.

- Test: `packages/adapter-minio/src/runtime.test.js`
- Level: unit

#### MINIO.STORAGE-7 · Writing an object

`uploadObject(ref, data, options)`: `ifAbsent: true` writes with the header `If-None-Match: *`;
otherwise `ifVersion` writes with `If-Match: <ifVersion>`; otherwise the write is unconditional. A
conditional write of a stream reads it into a buffer first (D-1). A conditional write refused with
the S3 code `PreconditionFailed`, or an `ifVersion` write answered `NoSuchKey` because the object
is gone, throws `PreconditionFailedError` with the reasons of CONTRACT.STORAGE-7 (S-1); `AccessDenied` rejects
with `StorageAccessDeniedError` (CONTRACT.STORAGE-17); other errors propagate unchanged.

- Test: `packages/adapter-minio/src/runtime.test.js`, `packages/adapter-minio/test/conformance.test.js`
- Level: unit, conformance

#### MINIO.STORAGE-8 · Moving and deleting an object

`moveObject(ref, newName)` copies the object to `newName` in the same bucket, then removes the
original; a failed copy removes nothing. `deleteObject(ref)` calls `statObject` first, rejects with
`ObjectNotFoundError` when it answers `NotFound` or `NoSuchKey`, and otherwise removes the object.

- Test: `packages/adapter-minio/src/runtime.test.js`, `packages/adapter-minio/test/conformance.test.js`
- Level: unit, conformance

#### MINIO.STORAGE-9 · Listing one level

`listDirectory({ bucket, name }, { limit?, startAfter?, pageToken? })` makes one
`listObjectsV2Query` with the prefix `name` as given, the delimiter `/`, `maxKeys` `limit` or 1000,
`startAfter` and the continuation token `pageToken`. `files` exclude the object named exactly `name`
and objects whose name ends in `.directoryPlaceholder` (D-4); `directories`
are the returned prefixes other than `name`, as `{ bucket, name }`. `next` is the response's
`nextContinuationToken` when it is truncated, and absent otherwise.

- Test: `packages/adapter-minio/src/runtime.test.js`, `packages/adapter-minio/test/conformance.test.js`
- Level: unit, conformance

#### MINIO.STORAGE-10 · Creating a directory

`createDirectory({ bucket, name })` writes the empty object `<name>`, MinIO's directory object (D-3).

- Test: `packages/adapter-minio/src/runtime.test.js`, `packages/adapter-minio/test/conformance.test.js`
- Level: unit, conformance

#### MINIO.STORAGE-11 · Deleting a directory

`deleteDirectory({ bucket, name })` lists every object whose name starts with `name`, at every
depth, page by page, and removes each page's objects with `removeObjects` before listing the next.
The first error, of a listing or of a removal, rejects with `StorageAccessDeniedError` on
`AccessDenied` (CONTRACT.STORAGE-17) or with that error unchanged otherwise, and nothing further is listed or
removed. A key `removeObjects` reports as failed in its answer rejects with
`StorageAccessDeniedError({ bucket, name: failure.Key ?? name }, { cause: failure })` when
`failure.Code === 'AccessDenied'`, or `storage/delete-failed: <bucket>/<key>: <code>` otherwise, as
on AWS (`adapter-aws/storage.md` AWS.STORAGE-10). It resolves only after every object is removed.

- Test: `packages/adapter-minio/src/runtime.test.js`, `packages/adapter-minio/test/conformance.test.js`
- Level: unit, conformance

#### MINIO.STORAGE-12 · Moving a directory

`moveDirectory({ bucket, name }, newName)` lists every object whose name starts with `name`, at
every depth, before moving any, then moves them one at a time as STORAGE-8, each to `newName` followed
by the rest of its name after `name`, taken literally. The first failure rejects with that failure,
and nothing further is moved.

- Test: `packages/adapter-minio/src/runtime.test.js`, `packages/adapter-minio/test/conformance.test.js`
- Level: unit, conformance

#### MINIO.STORAGE-13 · Failures propagate

Apart from STORAGE-3, STORAGE-4, STORAGE-7, STORAGE-8 and `AccessDenied` mapped to `StorageAccessDeniedError`
(`contracts/storage.md` CONTRACT.STORAGE-17), an error of the client library rejects the call unchanged. The
adapter writes nothing to the console.

- Test: `packages/adapter-minio/src/runtime.test.js`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | A conditional write is one `PUT` with the condition as a header | STORAGE-7 | [why](adapter-minio.background.md#d-1) |
| D-2 | The version is the ETag, read with `statObject` before the object | STORAGE-4 | [why](adapter-minio.background.md#d-2) |
| D-3 | An empty directory is MinIO's own directory object, with no placeholder | STORAGE-10 | [why](adapter-minio.background.md#d-3) |
| D-4 | Listings hide the old placeholder | STORAGE-9 | [why](adapter-minio.background.md#d-4) |
