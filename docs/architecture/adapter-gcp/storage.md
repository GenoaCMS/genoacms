---
type: architecture
title: GCP storage: Cloud Storage
codes: [STORAGE]
verified: 7708ce8c
---

# GCP storage: Cloud Storage

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

`@genoacms/adapter-gcp/storage` serves GenoaCMS buckets from Cloud Storage. A provider serves the
buckets the config assigns to it (`configuration.md` CONFIG.FILE-3), and core's storage browser, media fields
and publication all go through it.

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-8 | **Signed URLs under ADC need `signBlob`** (STORAGE-8). Without a key, the client library signs through the IAM Credentials API as the runtime identity, which needs `iam.serviceAccounts.signBlob` on itself (README, IAM). Core's storage browser uses signed URLs, so without the grant file previews and downloads fail while everything else works. Whether the default compute account holds it depends on the project's grants. | documented; S-3 not run |

## Specification

### Descriptor

#### GCP.STORAGE-1 · Descriptor

Specifier `@genoacms/adapter-gcp/storage`, kind `storage`. Runtime specifier `@genoacms/adapter-gcp/storage/runtime`. Options `projectId: string` (required) and `credentials?: Secret<ServiceAccount>`, decoded as JSON. Validation follows SHARED-2 and SHARED-3.

- Test: `packages/adapter-gcp/src/storage/descriptor.test.ts`
- Level: unit

### Runtime

Two `Storage` clients per provider, both built with `{ projectId, credentials? }` (SHARED-4, STORAGE-2,
D-16): one with default retry options for metadata, listing, uploads, moves, deletes and signed
URLs, and one with `retryOptions: { autoRetry: false }` for object reads (STORAGE-14). The runtime
receives its bucket names in `ctx.resources`.

#### GCP.STORAGE-2 · ADC without credentials

One provider owns two `Storage` clients using the same credentials: a general client constructed
with `{ projectId, credentials? }` and a read client constructed with
`{ projectId, credentials?, retryOptions: { autoRetry: false } }` for reading object bytes (D-16,
STORAGE-14). Without `credentials`, neither client receives a `credentials` key and both use ADC.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`
- Level: unit

#### GCP.STORAGE-3 · Only registered buckets

Every method first checks the reference's bucket against `ctx.resources`. An unlisted bucket throws `bucket-unregistered` before any request. The directory methods then check the name (`contracts/storage.md` CONTRACT.STORAGE-3).

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`
- Level: unit

#### GCP.STORAGE-4 · Reads return the generation

`getObject({ bucket, name })` reads the object's metadata, then returns `{ data, version }`: `data`
is the object's read stream (STORAGE-14), and `version` its generation as a decimal string. When the
metadata call fails with 404, it rejects with `ObjectNotFoundError`. When it fails with HTTP 403
(STORAGE-13), it rejects with `StorageAccessDeniedError` before creating a read stream; when it fails
otherwise, `version` is `undefined` and the read still proceeds.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### GCP.STORAGE-5 · Public URL

`getPublicURL(ref)` returns `https://storage.googleapis.com/<bucket>/<encodeURIComponent(name)>`, so a `/` in the name appears as `%2F`. It does not check that the object is public: that is the bucket's configuration.

- Test: `packages/adapter-gcp/src/storage/urls.test.ts`
- Level: unit

#### GCP.STORAGE-6 · Conditional writes

`uploadObject(ref, stream, options)`: `ifAbsent: true` writes with `ifGenerationMatch: 0`; otherwise
`ifVersion` writes with `ifGenerationMatch: Number(ifVersion)`; otherwise the write is
unconditional. `save` receives only the precondition. When the service keeps failing to start
a conditional write, with a retriable status or a lost connection, the adapter asks 4 times in all and
then rejects with the service's error (F-46). When a later attempt succeeds, the data is stored once
and whole, whether it was given as a string, a buffer or a stream. HTTP 412 throws the contract's
`PreconditionFailedError`, whose message is `storage/precondition-failed: <bucket>/<name>: <reason>`,
with the reason `object already exists` when `ifAbsent` was set, else `object changed since it was
read`. HTTP 403 rejects with `StorageAccessDeniedError` (STORAGE-13). Other errors propagate.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/writes.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### GCP.STORAGE-7 · Moving and deleting an object

`moveObject(ref, newName)` renames within the same bucket. `deleteObject(ref)` deletes; a delete
answered with 404 rejects with `ObjectNotFoundError`. HTTP 403 from either rejects with
`StorageAccessDeniedError` (STORAGE-13). Other errors propagate.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### GCP.STORAGE-8 · Signed URL

`getSignedURL(ref, expires)` returns a **V2**-signed read URL, the client library's default version: `https://storage.googleapis.com/<bucket>/<name>?GoogleAccessId=<account>&Expires=<floor(expires / 1000)>&Signature=<base64>`, with `/` in the name kept. It is signed as the client's identity: locally with a key, through IAM `signBlob` under ADC (F-8).

- Test: `packages/adapter-gcp/src/storage/urls.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts` (unverified: the `signBlob` path under ADC, S-3)
- Level: unit, contract

#### GCP.STORAGE-9 · Listing one level

`listDirectory({ bucket, name }, { limit?, startAfter?, pageToken? })` makes one `getFiles` request:
prefix `name`, delimiter `/`, `autoPaginate: false`, `maxResults: limit`, `startOffset:
startAfter` and `pageToken`, each only when given. An object or prefix named exactly `startAfter`
is left out, so a page **MAY** hold one entry fewer than `limit` (F-21). `files` excludes objects
whose name ends in `.folderPlaceholder` and the object named exactly `name`. Each file has `name`,
`size` (bytes, `0` when unknown) and `lastModified` (the object's `updated` time). `directories`
are the returned prefixes other than `name`, as `{ bucket, name }` references. `next` is the
response's next page token, when there is one. `limit: 0` lists nothing and sends no request.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### GCP.STORAGE-10 · Creating a directory

`createDirectory({ bucket, name })` writes an empty object `<name>.folderPlaceholder` (`contracts/storage.md` CONTRACT.D-10).

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### GCP.STORAGE-11 · Deleting a directory

`deleteDirectory({ bucket, name })` deletes every object whose name starts with `name`, at every depth. It lists them page by page, lists a page only after every delete of the previous one has ended, and has at most 10 deletes in flight (D-7). After the first failed delete no further delete starts and no further page is listed; once the deletes already started have ended, it rejects with that first error. A listing error of any page rejects with that error likewise. An empty page that has a next page does not end the listing (F-29).

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### GCP.STORAGE-12 · Moving a directory

`moveDirectory({ bucket, name }, newName)` first lists every object whose name starts with `name`, at every depth and placeholders included, across all pages, then moves them one at a time, in name order as GCS lists them (D-7). Each moves to `newName` followed by the rest of its name after the leading `name`, taken literally (F-22). The first failed move rejects with that error, and no further object is moved.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### GCP.STORAGE-13 · Access denied

When Cloud Storage answers any service call (including `file.getMetadata()` in `getObject` and
`file.getSignedUrl()` under ADC) with HTTP 403 (`error.code === 403`, `error.status === 403`, or
`error.response?.status === 403`) or with a `SigningError` whose message names `signBlob` or
`PERMISSION_DENIED`, the adapter rejects with `StorageAccessDeniedError(reference, { cause: error })`
(`contracts/storage.md` CONTRACT.STORAGE-17). In `getObject`, this rejects before returning a read stream.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`
- Level: unit

#### GCP.STORAGE-14 · Reading an object's bytes

`getObject`'s `data` stream reads from the provider's read client (`retryOptions: { autoRetry: false }`,
STORAGE-2) and requests the object's bytes only when the consumer starts reading. Before the first byte
has reached the reader, the adapter retries up to 3 times, waiting 500 ms, 1 s and 2 s before the
first, second and third retry, on HTTP status `408`, `429`, `500`, `502`, `503` or `504`, or on
connection error code `ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`, `EPIPE` or `EAI_AGAIN`. Any other
failure, the failure of the last retry, or any failure after the first byte has reached the reader
ends `data` with the service's error unchanged (`contracts/storage.md` CONTRACT.STORAGE-15). Bytes are never
repeated and never silently cut short. Destroying `data` ends its request and any waiting retry.
Nothing is raised outside `data`, and a read emits no Node process warning (F-43 to F-45).

- Test: `packages/adapter-gcp/src/storage/reads.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-24 | Versions are GCS generations | STORAGE-4, STORAGE-6 | [why](storage.background.md#d-24) |
| D-25 | A missing generation does not fail a download | STORAGE-4 | [why](storage.background.md#d-25) |
| D-26 | Directories are prefixes with a placeholder object | STORAGE-9, STORAGE-10 | [why](storage.background.md#d-26) |
| D-7 | Directory operations are bounded and stop at the first failure | STORAGE-11, STORAGE-12 | [why](storage.background.md#d-7) |
| D-16 | A storage provider owns a separate read client with `autoRetry: false` and retries object reads itself before the first byte | STORAGE-2, STORAGE-14 | [why](storage.background.md#d-16) |
