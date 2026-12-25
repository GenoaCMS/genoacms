---
type: background
---

# AWS storage: S3: background

Why [`storage.md`](storage.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-21

**Versions are ETags (STORAGE-3, STORAGE-6).** S3 returns the ETag with every read and accepts `If-Match` and
`If-None-Match: *` on `PutObject`, which is exactly what core's optimistic concurrency needs.
*Cost:* conditional writes go through a single `PutObject`, not the multipart uploader, because
multipart evaluates the condition only at completion, after every part is uploaded. A single
`PutObject` takes at most 5 GB. Core writes conditionally only small JSON documents.

### D-22

**Directories are prefixes with a placeholder object, as on GCP (D-1; STORAGE-8, STORAGE-9).** S3 has no
directories. `createDirectory` writes `<name>/.folderPlaceholder`, the object the GCP adapter writes,
and listings hide it.
*Cost:* an object whose name ends in `.folderPlaceholder` is hidden from listings. Directories created
with S3's console, which writes an empty `name/` object, are listed but that object is not shown.

### D-23

**A move is a copy and a delete (STORAGE-7, STORAGE-11).** S3 has no rename.
*Cost:* `CopyObject` takes objects up to 5 GB; a larger one fails the move. A move that fails between
the copy and the delete leaves the object under both names. A directory move is not atomic: a failure
part-way leaves it partly moved, as on GCP (`adapter-gcp/storage.md` GCP.F-10).

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | **`moveObject`, `deleteDirectory` and `moveDirectory` are not implemented** (STORAGE-7, STORAGE-10, STORAGE-11). The contract requires them, and core's storage browser, component editor and publication call them. On AWS, renaming a file, removing a directory or unpublishing a component throws `TypeError`. | fixed, RFC-0026 |
| F-2 | **`getObject` swallows every error** (STORAGE-3). It logs it and resolves `undefined`, so a caller destructuring `{ data, version }` throws `TypeError`, and a denied permission reads like a missing object. | fixed, RFC-0026 |
| F-4 | **Listings differ from the contract's shape** (STORAGE-8). `directories` are strings, not `{ bucket, name }` references. A prefix holding only subdirectories lists as empty, because the result returns early when there are no files. The name is normalized with `path.join`, which collapses `//` and resolves `..`. | fixed, RFC-0026 |
| F-5 | **Directories are `name/` objects, created after a full read** (STORAGE-9). `createDirectory` first downloads `name` with `GetObject` to check it exists, and throws `Directory already exists` when an object of that name does, then writes `name/`, not the GCP adapter's placeholder. | fixed, RFC-0026 |
| F-6 | **`getPublicURL`, `getSignedURL` and `createDirectory` skip the bucket check** (STORAGE-2), so they act on buckets the config never assigned to the provider. | fixed, RFC-0026 |
| F-7 | **`ifAbsent` and `ifVersion` together send both conditions** (STORAGE-6). The GCP adapter lets `ifAbsent` win. | fixed, RFC-0026 |

## Verification

- **Established from AWS's documentation, not by experiment:** a failed `If-Match` answers 412; a failed `If-None-Match: *` answers 412, or 409 when a concurrent write to the same key is detected during the request. `StartAfter` is exclusive.

## History

*History.* Storage was the adapter's first service (2023-10). Conditional writes were added on
2026-08-16 for core's optimistic concurrency. RFC-0007 moved the bodies into the runtime unchanged,
except the bucket check, which now uses the host's resource list. RFC-0026 (2026-10-01) brought it to this Specification: the three missing methods, AWS errors unchanged, the GCP listing shape and placeholders, and paged directory operations (F-1 to F-7).
