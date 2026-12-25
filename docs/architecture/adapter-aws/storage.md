---
type: architecture
title: AWS storage: S3
codes: [STORAGE]
verified: 813d2b5
---

# AWS storage: S3

Part of the [AWS adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

`@genoacms/adapter-aws/storage` serves GenoaCMS buckets from S3. A provider serves the buckets the
config assigns to it (`configuration.md` CONFIG.FILE-3), and core's storage browser, media fields and
publication all go through it.

### Open findings

None.

## Specification

### Descriptor

#### AWS.STORAGE-1 · Descriptor

Specifier `@genoacms/adapter-aws/storage`, kind `storage`. Runtime specifier `@genoacms/adapter-aws/storage/runtime`. Options `region: string` (required) and `credentials?: Secret<AwsCredentials>`, decoded as JSON. Validation follows SHARED-2 and SHARED-3.

- Test: `packages/adapter-aws/src/storage/descriptor.test.ts`
- Level: unit

### Runtime

One `S3Client` per provider (SHARED-4). The runtime receives its bucket names in `ctx.resources`.

#### AWS.STORAGE-2 · Only registered buckets

Every method first checks the reference's bucket against `ctx.resources`. An unlisted bucket throws `bucket-unregistered` before any request. The directory methods then check the name (`contracts/storage.md` CONTRACT.STORAGE-3).

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`
- Level: unit

#### AWS.STORAGE-3 · Reading an object

`getObject({ bucket, name })` sends `GetObject` and returns `{ data, version }`: `data` is the
response body stream, and `version` is the response's `ETag`, quotes included, as S3 sends it. S3's
`NoSuchKey` rejects with `ObjectNotFoundError`, HTTP 403 / `AccessDenied` rejects with
`StorageAccessDeniedError` (STORAGE-12), and every other error propagates unchanged (D-2).

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`
- Level: unit, contract

#### AWS.STORAGE-4 · Public URL

`getPublicURL(ref)` returns `https://<bucket>.s3.<region>.amazonaws.com/<encodeURIComponent(name)>`, with the provider's `region`, so a `/` in the name appears as `%2F`. It does not check that the object is public: that is the bucket's policy.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`
- Level: unit

#### AWS.STORAGE-5 · Signed URL

`getSignedURL(ref, expires)` returns a Signature Version 4 presigned URL for `GetObject` of the object, valid for `floor((expires − now) / 1000)` seconds. It is signed with the client's credentials, so under an execution role it stops working when the role's session expires, which can be before `expires`. A lifetime over 604800 seconds (7 days) is refused by the presigner, and its error propagates; a shorter one, even 0 or negative, is signed as given, so the URL may already be expired.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`
- Level: unit, contract

#### AWS.STORAGE-6 · Conditional writes

`uploadObject(ref, data, options)`: `ifAbsent: true` sends `PutObject` with `IfNoneMatch: '*'`;
otherwise `ifVersion` sends `PutObject` with `IfMatch: ifVersion`; otherwise the write is
unconditional, through the SDK's multipart `Upload`. HTTP 412 or 409 on a conditional write throws
the contract's `PreconditionFailedError`, whose message is
`storage/precondition-failed: <bucket>/<name>: <reason>`, with the reason `object already exists`
when `ifAbsent` was set, else `object changed since it was read`. HTTP 403 / `AccessDenied` rejects
with `StorageAccessDeniedError` (STORAGE-12). Other errors propagate unchanged.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`
- Level: unit, contract

#### AWS.STORAGE-7 · Moving and deleting an object

`moveObject(ref, newName)` sends `CopyObject` to `newName` in the same bucket, with `CopySource`
`<bucket>/<encodeURIComponent(name)>`, then `DeleteObject` of the original; a failed copy deletes
nothing. `deleteObject(ref)` sends `HeadObject` first: HTTP 404 rejects with `ObjectNotFoundError`
and sends nothing more; otherwise it sends `DeleteObject`. HTTP 403 / `AccessDenied` rejects with
`StorageAccessDeniedError` (STORAGE-12). Other errors propagate unchanged.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`
- Level: unit, contract

#### AWS.STORAGE-8 · Listing one level

`listDirectory({ bucket, name }, { limit?, startAfter? })` sends one `ListObjectsV2` with `Prefix: name`, `Delimiter: '/'`, `MaxKeys: limit` and `StartAfter: startAfter` and `ContinuationToken: pageToken`, each only when given, and does not follow continuation tokens. `next` is `NextContinuationToken` when the response `IsTruncated`. `files` excludes objects whose name ends in `.folderPlaceholder` and the object named exactly `name`. Each file has `name`, `size` (bytes, `0` when absent) and `lastModified`. `directories` are the returned common prefixes other than `name`, as `{ bucket, name }` references, also when there are no files. `name` is used as given.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`
- Level: unit, contract

#### AWS.STORAGE-9 · Creating a directory

`createDirectory({ bucket, name })` writes an empty object `<name>.folderPlaceholder` with `PutObject`, without reading anything first (`contracts/storage.md` CONTRACT.D-10).

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`
- Level: unit, contract

#### AWS.STORAGE-10 · Deleting a directory

`deleteDirectory({ bucket, name })` lists every object whose name starts with `name`, at every
depth, following continuation tokens, and deletes them with `DeleteObjects`, at most 1000 keys per
request. When `Errors` reports a key with `Code === 'AccessDenied'`, it rejects with
`StorageAccessDeniedError({ bucket, name: failure.Key ?? name }, { cause: failure })` (STORAGE-12); any
other key in `Errors` throws `storage/delete-failed: <bucket>/<key>: <code>`. HTTP 403 /
`AccessDenied` on listing or deleting rejects with `StorageAccessDeniedError` (STORAGE-12); other errors
propagate unchanged. A failure part-way leaves the directory partly deleted.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`
- Level: unit, contract

#### AWS.STORAGE-11 · Moving a directory

`moveDirectory({ bucket, name }, newName)` moves, as STORAGE-7 does, every object whose name starts with
`name`, at every depth, to `newName` followed by the rest of its name after `name`. It lists them
first, following continuation tokens, and stops at the first failure, which rejects with
`StorageAccessDeniedError` on HTTP 403 / `AccessDenied` (STORAGE-12) or propagates unchanged otherwise,
leaving the directory partly moved.

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`, `packages/adapter-aws/test/contract/storage.test.ts`
- Level: unit, contract

#### AWS.STORAGE-12 · Access denied

When S3 answers any service call with HTTP 403 (`error.$metadata?.httpStatusCode === 403`) or
`error.name === 'AccessDenied'`, or when `DeleteObjects` reports a key with `Code === 'AccessDenied'`,
the adapter rejects with `StorageAccessDeniedError(reference, { cause: error })` (`contracts/storage.md`
CONTRACT.STORAGE-17). Note: on S3, `HeadObject` and `GetObject` return HTTP 403 instead of 404 for absent keys
unless the caller holds `s3:ListBucket` on the bucket (README, IAM).

- Test: `packages/adapter-aws/src/storage/runtime.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-21 | Versions are ETags | STORAGE-3, STORAGE-6 | [why](storage.background.md#d-21) |
| D-22 | Directories are prefixes with a placeholder object, as on GCP | STORAGE-8, STORAGE-9 | [why](storage.background.md#d-22) |
| D-23 | A move is a copy and a delete | STORAGE-7, STORAGE-11 | [why](storage.background.md#d-23) |
