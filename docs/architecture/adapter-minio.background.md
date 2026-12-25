---
type: background
---

# S3-compatible storage adapter (adapter-minio): background

Why [`adapter-minio.md`](adapter-minio.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**A conditional write is one `PUT` with the condition as a header (STORAGE-7).** `If-None-Match: *`
for `ifAbsent`, `If-Match: <version>` for `ifVersion`. A stream is read into memory first, so its
size is known and the client sends one request rather than a multipart upload.
*Why:* a multipart upload checks a condition only when it completes, after every part is sent, and
the client library chooses multipart for a stream of unknown size. The CMS writes conditionally only
small JSON documents, as on AWS (`adapter-aws/storage.md`, *Decisions*).
*Cost:* a conditional write of a large stream is held in memory whole.

### D-2

**The version is the ETag, read with `statObject` before the object (STORAGE-4).**
*Why:* `getObject` of the client library returns the body stream without the response's headers.
*Cost:* every read is two requests, and the version can belong to a newer write than the bytes
read when a write lands between them; the conditional write that follows is then refused, never
lost.

### D-3

**An empty directory is MinIO's own directory object, with no placeholder (STORAGE-10; `contracts/storage.md` CONTRACT.D-10).** `createDirectory('dir/')` writes the empty object `dir/`, which
MinIO lists in the parent as the directory `dir/` while nothing else lies under it.
*Why:* MinIO keeps an empty directory itself; a placeholder would only work around a store that does
not.
*Cost:* a bucket written by the GCP or AWS adapter shows their `.folderPlaceholder` objects as files
when MinIO serves it, and a bucket written here loses its empty directories when they serve it.

### D-4

**Listings hide the old placeholder (STORAGE-9).** Directories created before RFC-0037 hold
`.directoryPlaceholder`; listings hide objects ending in it.
*Why:* existing buckets keep looking as they did without a migration.
*Cost:* a user's object ending in `.directoryPlaceholder` is never listed.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-10-18: the adapter is brought to the storage contract, keeping the `minio` client library (`contracts/storage.md` CONTRACT.U-6). | STORAGE-3 to STORAGE-13 |
| U-2 | 2026-10-18: with open-source MinIO archived (F-3), the adapter serves any S3-compatible server and keeps its name and package, to avoid publishing a new one. It is tested against a maintained server, RustFS (S-1). | Role, F-2 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* **The adapter does not conform to the storage contract.** The nine defects are `contracts/storage.md` CONTRACT.F-49. | fixed, RFC-0037 |
| F-2 | *History.* **No conformance run happens in CI.** The MinIO server images on Docker Hub and quay.io now require registry authentication, so CI has no MinIO (`docs/README.md`, known gaps). The opt-in run needs a server the operator provides; RustFS's image pulls without authentication (S-1). | fixed: CI starts RustFS, pinned by digest, and the conformance level runs the suite against it (author, 2026-10-18) |

## Verification

**S-1, spike of RFC-0037 step 2, 2026-10-18, by experiment.** Through `minio` 8.0.7's `putObject`
with a known size, against RustFS 1.0.3 (`docker.io/rustfs/rustfs`), Garage 2.1.0
(`docker.io/dxflrs/garage:v2.1.0`) and SeaweedFS (`docker.io/chrislusf/seaweedfs`, latest), each in
podman on 127.0.0.1. MinIO itself could not be obtained (F-3).

| Check | RustFS 1.0.3 | Garage 2.1.0 | SeaweedFS |
| :-- | :-- | :-- | :-- |
| `If-None-Match: *` on an existing key | refused, `code` `PreconditionFailed` | ignored, overwritten | refused, `PreconditionFailed` |
| `If-Match` stale | refused, `PreconditionFailed` | ignored, overwritten | refused, `PreconditionFailed` |
| `If-Match` on a missing key | `NoSuchKey` | written | `PreconditionFailed` |
| one `PUT` of known size, headers on the wire | yes (traced) | not traced | not traced |
| empty object `dir/` | listed in the root as the directory `dir/`, not a file; listing `dir/` returns it as a file of size 0; still listed after `dir/f` is added and removed | same | same |
| missing key | `statObject` `NotFound`, `getObject` `NoSuchKey` | same | same |
| `removeObject` of a missing key | succeeds | succeeds | succeeds |
| 5 objects, `maxKeys` 2 | pages 2, 2, 1; each once; opaque tokens | same | same; the token is the last key |

Across all three: the client's `S3Error` has no HTTP status, only `code`; `statObject` and
`putObject` give the ETag without quotes, which `If-Match` accepts; Garage needs `region: 'garage'`.
RustFS is chosen for tests: one container, credentials from two variables, MinIO's own error codes,
and an image built the day before.

## History

*History.* The adapter was written in 2024 against an earlier storage contract and kept its bodies
through the 2026-09 redesign (RFC-0008), which moved it onto `defineRuntime` and the provider's
bucket list. It never gained conditional writes, versions or `getPublicURL` when the contract did
(2026-08-16). RFC-0037 (2026-10-18) rewrote the runtime to the contract, for any S3-compatible
server that honors conditional writes (U-2).
