---
type: architecture
title: GCP storage: Cloud Storage
codes: [STO]
verified: 7708ce8c
---

# GCP storage: Cloud Storage

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

## Design

### Role

`@genoacms/adapter-gcp/storage` serves GenoaCMS buckets from Cloud Storage. A provider serves the
buckets the config assigns to it (`configuration.md` CFG-3), and core's storage browser, media fields
and publication all go through it.

### Decisions

**Versions are GCS generations (STO-4, STO-6).** Core's optimistic concurrency needs a token that
changes on every write and a conditional write on it. GCS generations are exactly that, and
`ifGenerationMatch: 0` is GCS's atomic create, so no extra metadata is stored.
*Cost:* a version costs a metadata call on every read (STO-4).

**A missing generation does not fail a download (STO-4).** The generation costs a metadata call,
because the read stream is returned before the response is seen. If that call fails, the download
still proceeds without a version. Only a later conditional write becomes impossible.
*Cost:* a caller that then writes unconditionally loses the protection it expected, without an error.

**Directories are prefixes with a placeholder object (STO-9, STO-10).** GCS has no directories. An
empty directory would not exist, so `createDirectory` writes a hidden placeholder that listings
filter out.
*Cost:* an object whose name ends in `.folderPlaceholder` is hidden from listings (STO-9).

**GD7. Directory operations are bounded and stop at the first failure (GU8; STO-11, STO-12;
GF10).** A directory delete lists page by page and deletes at most 10 objects at a time; a directory
move lists the whole prefix first and then moves one object at a time. The first failure ends the
operation with its error.
*Why:* acting on every object at once issues as many requests as the directory holds, and a failure
part-way let every other request go on. GCS has no atomic operation on a prefix, so a bound and an
early stop are what can be had: a failure leaves less behind, and the error says where. A move lists
first because a move into its own subtree (`d/` to `d/x/`) would otherwise list the objects it has
just moved. The AWS adapter behaves the same (`adapter-aws/storage.md` OBJ-10, OBJ-11).
*Cost:* a large directory takes longer, a move most of all. A failure still leaves the directory
partly deleted or partly moved, now up to the failing object, and the operation is not resumed.

**GD16. A storage provider owns a separate read client with `autoRetry: false` and retries object
reads itself before the first byte (GU16; STO-2, STO-14; GF43, GF44).** (RFC-0073.) The
provider upgrades to `@google-cloud/storage` `^8.4.0` and builds two `Storage` clients with the same
credentials: one with default retries for metadata, listing, uploads, moves, deletes and signed URLs,
and one with `retryOptions: { autoRetry: false }` for object reads. The adapter retries transient
read failures up to 3 times (500 ms, 1 s, 2 s) only before the first byte reaches the reader.
*Why:* measured on 2026-12-21 against a local fake server, `@google-cloud/storage` 7.21, 7.22 and
8.4.0 with default retries crash the process with uncaught `ERR_STREAM_UNABLE_TO_PIPE` on a single
503 media response (GF43), and 7.x hangs forever when a connection cuts mid-body (GF44). Version
9.1.0 avoids the crash, but with default options repeats an unanswerable read about 500 times a
second (25,679 requests in 50 s) without settling. Metadata reads, listings and conditional writes loop
the same way on 9.0.0 and 9.1.0, so 9.x was rejected. Version 8.4.0 with
`autoRetry: false` rejects 503, gzip 503, 404, refused connections and mid-body cuts cleanly, while
metadata, listing, delete and upload operations already reject normally under 503 on 8.4.0.
A conditional write hands the client its data as a stream, because the client repeats a string or a
buffer at two levels, 16 requests in all (GF46).
*Cost:* each storage provider constructs two `Storage` clients instead of one, and the adapter
maintains its own retry loop for media reads. A mid-body failure after the first byte is not
retried and propagates to the reader.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| GF8 | **Signed URLs under ADC need `signBlob`** (STO-8). Without a key, the client library signs through the IAM Credentials API as the runtime identity, which needs `iam.serviceAccounts.signBlob` on itself (README, IAM). Core's storage browser uses signed URLs, so without the grant file previews and downloads fail while everything else works. Whether the default compute account holds it depends on the project's grants. | documented; GS3 not run |
| GF10 | **Directory operations are unbounded and not atomic** (STO-11, STO-12). They list the whole prefix and act on every object at once, in parallel. A large directory issues that many requests simultaneously, and a failure part-way leaves it half moved or half deleted. GD7 bounds them and stops at the first failure; atomicity stays out of reach. | fixed, RFC-0027 |
| GF12 | *History.* **Most of the runtime was untested.** STO-5 to STO-12 had no unit test, and the opt-in conformance suite covers only upload, read, list and delete. Conditional writes (STO-6), the precondition mapping and directory handling were verified by nothing. | fixed, RFC-0024 |
| GF15 | *History.* **Most storage statements have no contract test** (STO-6 to STO-12). Their level includes `contract`, but the GCP conformance run carries only STO-4, and `@genoacms/conformance` covers only upload, read, list and delete. Preconditions, moves, directories and signed URLs (GS3) are checked only against a mocked SDK. Until they exist, the results checker fails on every push to `main`, which is therefore not releasable (author, 2026-09-28: the level is kept, not lowered). | fixed, RFC-0025 |
| GF21 | **`startAfter` is inclusive** (STO-9). The runtime passes it to GCS as `startOffset`, which lists from the named object on, so the next page repeats the object named `startAfter`, while STO-9 starts after it. Found by RFC-0025's contract test (2026-09-30). Core passes no `startAfter`, so no user meets it today. | fixed, RFC-0027 |
| GF22 | **A directory moved to a name containing `$` patterns gets wrong object names** (STO-12). The new name is used as a replacement string, so `$&`, `` $` ``, `$'` and `$$` are expanded: moving `d/` to `n$&/` names `d/x` as `nd//x`. Found by GS6. | fixed, RFC-0027 |
| GF29 | **The client library's `deleteFiles` does not stop at the first failure** (STO-11, GS8). RFC-0027 first used `bucket.deleteFiles({ prefix })` of `@google-cloud/storage` 7.21 for GD7. It queues up to 1000 deletes before awaiting any, so a failed delete leaves the queued ones running; and while the listing is still streaming it rejects with `Premature close` and leaves the delete's own error as an unhandled rejection, which ends a Node process. Found before release; the runtime lists and deletes page by page itself. | fixed, RFC-0027 |
| GF24 | **The storage tests miss parts of their statements** (GS6). Tests pass when: a non-string `projectId` is accepted (COM-3); `ifVersion` wins over `ifAbsent`, or a non-412 error on a conditional write becomes `PreconditionFailedError` (STO-6); `deleteObject` swallows its errors (STO-7); the URL is signed for `write` (STO-8, unit level); any name containing `.folderPlaceholder` is hidden (STO-9); one failed delete or move is ignored (STO-11, STO-12). STO-11 and STO-12 also said "in parallel", which no test and no user can observe; GD7 replaced it. | fixed, RFC-0027 |
| GF38 | **Deleting a directory of more than one page never ends** (STO-11). With `autoPaginate: false`, `getFiles` of `@google-cloud/storage` 7.21 answers with a next query holding only `prefix` and `pageToken`. Passed back as it is, it lists with `autoPaginate` on, to the last page, and answers with its own query as the next one, so the runtime listed the same token forever. The unit tests passed because their mocked next query kept `autoPaginate: false`. Found 2026-10-18 by the storage e2e run's teardown, which deletes the 1001 objects of BRW-15. The runtime builds each page's query itself. | fixed |
| GF37 | *History.* **STO-3 is tested through `getObject` only** (GS14). A runtime in which any of the other nine methods skips the bucket check, or checks after its first request, passes every test. Found 2026-10-08 by GS14. || fixed, RFC-0033 |
| GF43 | **A single transient 503 on a media read crashes the Node process** (STO-4, STO-14). Measured 2026-12-21 against a local fake server (metadata OK, media failing) with real `@google-cloud/storage` 7.21, 7.22 and 8.4.0 under default retries: one 503 on `createReadStream()` or `download()`, even when a retry would succeed, throws uncaught `ERR_STREAM_UNABLE_TO_PIPE` because `teeny-request` pipes into a stream `retry-request` already destroyed. Metadata, listing, delete and uploads reject normally. Both `adapter-gcp` and `demo-support` are affected (issue #50). | fixed, RFC-0073 (`787a768b`) |
| GF44 | **A connection cut mid-body hangs an object read forever** (STO-14). Measured 2026-12-21 against a local fake server with `@google-cloud/storage` 7.x: cutting the TCP connection after partial body bytes neither ends nor errors the stream. On `@google-cloud/storage` 8.4.0 with `autoRetry: false`, the stream reports `ECONNRESET`. | fixed, RFC-0073 (`787a768b`) |
| GF45 | **Every read of an object over 64 KB prints two `MaxListenersExceededWarning`s** (STO-14). Measured 2026-12-21 with `@google-cloud/storage` 8.1.0 to 8.4.0, whose `teeny-request` 11 pipes the response through several streams: 12 listeners on one response, above Node's limit of 10. The number is constant, so it is no leak, but it fills the logs. 7.x and 9.x do not warn. The adapter raises the limit on the response it is given. | fixed, RFC-0073 (`787a768b`) |
| GF46 | **A conditional write during an outage takes about 52 s to fail** (STO-6). Measured 2026-12-21 against a local fake server answering 503: `@google-cloud/storage` 8.4.0 sends 16 requests in 52 to 54 s, 7.21.0 sends 4 in 13 s. The upload session asks 4 times, and `save` repeats the whole session 4 times when its data can be sent again, because the 8.x error carries the status `save` looks for. A stream cannot be sent again, so with one the client asks 4 times in 12 s, and a single 503 is still retried. | fixed, RFC-0073 (`7708ce8c`) |

### History

*History.* Storage was the adapter's first service (2023-10). The directory-listing format changed in
2025-03 to the current `files` and `directories` shape. Generation preconditions were added on
2026-08-16 for core's optimistic concurrency. RFC-0007 moved the bodies into the runtime unchanged,
except the bucket check, which now uses the host's resource list instead of reading the config.
RFC-0027 (2026-10-01) made `startAfter` exclusive, bounded the directory operations and stopped
them at the first failure (GD7), and took a moved directory's new name literally.

### Verification

- **GS3, for GF8: not run.** On the live instance, open a file in the storage browser with the runtime identity lacking `roles/iam.serviceAccountTokenCreator` on itself, then with it. Expected: the first fails with a permission error naming `signBlob`, the second previews the file.
- The opt-in conformance suite (`test/conformance.test.ts`, `GENOACMS_TEST_GCP=1`, with the operator's ADC and `GENOACMS_TEST_GCP_BUCKET`, `GENOACMS_TEST_GCP_PROJECT`) runs `@genoacms/conformance`'s storage cases against a real bucket.

## Specification

### Descriptor

#### STO-1 · Descriptor

Specifier `@genoacms/adapter-gcp/storage`, kind `storage`. Runtime specifier `@genoacms/adapter-gcp/storage/runtime`. Options `projectId: string` (required) and `credentials?: Secret<ServiceAccount>`, decoded as JSON. Validation follows COM-2 and COM-3.

- Test: `packages/adapter-gcp/src/storage/descriptor.test.ts`
- Level: unit

### Runtime

Two `Storage` clients per provider, both built with `{ projectId, credentials? }` (COM-4, STO-2,
GD16): one with default retry options for metadata, listing, uploads, moves, deletes and signed
URLs, and one with `retryOptions: { autoRetry: false }` for object reads (STO-14). The runtime
receives its bucket names in `ctx.resources`.

#### STO-2 · ADC without credentials

One provider owns two `Storage` clients using the same credentials: a general client constructed
with `{ projectId, credentials? }` and a read client constructed with
`{ projectId, credentials?, retryOptions: { autoRetry: false } }` for reading object bytes (GD16,
STO-14). Without `credentials`, neither client receives a `credentials` key and both use ADC.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`
- Level: unit

#### STO-3 · Only registered buckets

Every method first checks the reference's bucket against `ctx.resources`. An unlisted bucket throws `bucket-unregistered` before any request. The directory methods then check the name (`contracts/storage.md` STOR-3).

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`
- Level: unit

#### STO-4 · Reads return the generation

`getObject({ bucket, name })` reads the object's metadata, then returns `{ data, version }`: `data`
is the object's read stream (STO-14), and `version` its generation as a decimal string. When the
metadata call fails with 404, it rejects with `ObjectNotFoundError`. When it fails with HTTP 403
(STO-13), it rejects with `StorageAccessDeniedError` before creating a read stream; when it fails
otherwise, `version` is `undefined` and the read still proceeds.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### STO-5 · Public URL

`getPublicURL(ref)` returns `https://storage.googleapis.com/<bucket>/<encodeURIComponent(name)>`, so a `/` in the name appears as `%2F`. It does not check that the object is public: that is the bucket's configuration.

- Test: `packages/adapter-gcp/src/storage/urls.test.ts`
- Level: unit

#### STO-6 · Conditional writes

`uploadObject(ref, stream, options)`: `ifAbsent: true` writes with `ifGenerationMatch: 0`; otherwise
`ifVersion` writes with `ifGenerationMatch: Number(ifVersion)`; otherwise the write is
unconditional. `save` receives only the precondition. When the service keeps failing to start
a conditional write, with a retriable status or a lost connection, the adapter asks 4 times in all and
then rejects with the service's error (GF46). When a later attempt succeeds, the data is stored once
and whole, whether it was given as a string, a buffer or a stream. HTTP 412 throws the contract's
`PreconditionFailedError`, whose message is `storage/precondition-failed: <bucket>/<name>: <reason>`,
with the reason `object already exists` when `ifAbsent` was set, else `object changed since it was
read`. HTTP 403 rejects with `StorageAccessDeniedError` (STO-13). Other errors propagate.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/src/storage/writes.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### STO-7 · Moving and deleting an object

`moveObject(ref, newName)` renames within the same bucket. `deleteObject(ref)` deletes; a delete
answered with 404 rejects with `ObjectNotFoundError`. HTTP 403 from either rejects with
`StorageAccessDeniedError` (STO-13). Other errors propagate.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### STO-8 · Signed URL

`getSignedURL(ref, expires)` returns a **V2**-signed read URL, the client library's default version: `https://storage.googleapis.com/<bucket>/<name>?GoogleAccessId=<account>&Expires=<floor(expires / 1000)>&Signature=<base64>`, with `/` in the name kept. It is signed as the client's identity: locally with a key, through IAM `signBlob` under ADC (GF8).

- Test: `packages/adapter-gcp/src/storage/urls.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts` (unverified: the `signBlob` path under ADC, GS3)
- Level: unit, contract

#### STO-9 · Listing one level

`listDirectory({ bucket, name }, { limit?, startAfter?, pageToken? })` makes one `getFiles` request:
prefix `name`, delimiter `/`, `autoPaginate: false`, `maxResults: limit`, `startOffset:
startAfter` and `pageToken`, each only when given. An object or prefix named exactly `startAfter`
is left out, so a page **MAY** hold one entry fewer than `limit` (GF21). `files` excludes objects
whose name ends in `.folderPlaceholder` and the object named exactly `name`. Each file has `name`,
`size` (bytes, `0` when unknown) and `lastModified` (the object's `updated` time). `directories`
are the returned prefixes other than `name`, as `{ bucket, name }` references. `next` is the
response's next page token, when there is one. `limit: 0` lists nothing and sends no request.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### STO-10 · Creating a directory

`createDirectory({ bucket, name })` writes an empty object `<name>.folderPlaceholder` (`contracts/storage.md` CD10).

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### STO-11 · Deleting a directory

`deleteDirectory({ bucket, name })` deletes every object whose name starts with `name`, at every depth. It lists them page by page, lists a page only after every delete of the previous one has ended, and has at most 10 deletes in flight (GD7). After the first failed delete no further delete starts and no further page is listed; once the deletes already started have ended, it rejects with that first error. A listing error of any page rejects with that error likewise. An empty page that has a next page does not end the listing (GF29).

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### STO-12 · Moving a directory

`moveDirectory({ bucket, name }, newName)` first lists every object whose name starts with `name`, at every depth and placeholders included, across all pages, then moves them one at a time, in name order as GCS lists them (GD7). Each moves to `newName` followed by the rest of its name after the leading `name`, taken literally (GF22). The first failed move rejects with that error, and no further object is moved.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`, `packages/adapter-gcp/test/contract/storage.test.ts`
- Level: unit, contract

#### STO-13 · Access denied

When Cloud Storage answers any service call (including `file.getMetadata()` in `getObject` and
`file.getSignedUrl()` under ADC) with HTTP 403 (`error.code === 403`, `error.status === 403`, or
`error.response?.status === 403`) or with a `SigningError` whose message names `signBlob` or
`PERMISSION_DENIED`, the adapter rejects with `StorageAccessDeniedError(reference, { cause: error })`
(`contracts/storage.md` STOR-17). In `getObject`, this rejects before returning a read stream.

- Test: `packages/adapter-gcp/src/storage/runtime.test.ts`
- Level: unit

#### STO-14 · Reading an object's bytes

`getObject`'s `data` stream reads from the provider's read client (`retryOptions: { autoRetry: false }`,
STO-2) and requests the object's bytes only when the consumer starts reading. Before the first byte
has reached the reader, the adapter retries up to 3 times, waiting 500 ms, 1 s and 2 s before the
first, second and third retry, on HTTP status `408`, `429`, `500`, `502`, `503` or `504`, or on
connection error code `ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`, `EPIPE` or `EAI_AGAIN`. Any other
failure, the failure of the last retry, or any failure after the first byte has reached the reader
ends `data` with the service's error unchanged (`contracts/storage.md` STOR-15). Bytes are never
repeated and never silently cut short. Destroying `data` ends its request and any waiting retry.
Nothing is raised outside `data`, and a read emits no Node process warning (GF43 to GF45).

- Test: `packages/adapter-gcp/src/storage/reads.test.ts`
- Level: unit
