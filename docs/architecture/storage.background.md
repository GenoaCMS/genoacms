---
type: background
---

# Storage in core: background

Why [`storage.md`](storage.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**Two layers: an unchecked storage service for the CMS, and a user layer that checks a permission before each operation (BUCKET-1, BUCKET-2).** Every function of the user layer takes the
principal's `AuthContext` first, so a route cannot call it without one.
*Why:* the CMS reads and writes its own state in the default bucket through the storage service,
during the bootstrap, before any principal exists. Checking there would make a copywriter need
bucket write to save a composition, and would make a fresh instance impossible to start. A check in the
layer users go through cannot be forgotten by a route, which a check at each route can.
*Cost:* the storage service itself is unchecked, so a route that imports it in place of the user
layer bypasses every permission; the two are told apart only by name (`getObject` against
`getUserObject`). Users of the default bucket reach the CMS's state through the user layer (F-1).

### D-2

**Permissions are per bucket: `storage:bucket:read`, `write` and `delete` (BUCKET-2, BUCKET-3).** A
move and a rename are writes.
*Why:* a move relocates rather than removes, so whoever may write may reorganize; only removing
needs `delete`.
*Cost:* nothing finer than a bucket can be granted: a directory, the CMS's state included, cannot be
protected from a user who may write its bucket (F-1).

### D-3

**The bucket list shows the buckets the principal holds any grant on (BUCKET-1).**
*Why:* there is no `storage:bucket:list` permission; it was removed as redundant. Filtering on `read`
alone would hide a bucket from a principal who may only upload to it.
*Cost:* a bucket the principal may only write is listed, and opening it fails, because listing needs
`read` (F-6).

### D-4

**Users read objects only through signed URLs minted with each listing (BUCKET-4), or for one object at a time (BUCKET-7, RFC-0041).** The user layer has no read of an object's content.
*Why:* the browser fetches objects straight from the store, so object bytes never pass through the
CMS. A server-side read for users would be a second path to gate.
*Cost:* every listing signs one URL per file, a request each on Cloud Storage under ADC
(`adapter-gcp/storage.md` GCP.F-8). A URL works for an hour after the listing for anyone who has it,
whatever happens to the user's grants meanwhile.

### D-5

**The browser hides controls the principal may not use; the user layer decides (BROWSER-4).**
*Why:* a control that always fails is noise, but a hidden control is no protection: the form actions
are reachable without the page.
*Cost:* the browser asks the same question as the service from data loaded with the layout, so a
grant changed meanwhile shows a control that fails, or hides one that would work, until the next load.

### D-6

**The selection lives as long as the tab, across directories and buckets (BROWSER-5, BROWSER-9).**
*Why:* moving is select, navigate, move here; a selection reset on every navigation would make a move
across directories impossible.
The selection is kept in the tab's `sessionStorage`, so a reload keeps it too.
*Cost:* a selection can hold items the current page does not show, and a delete deletes them too.
The confirmation counts them, but does not name them.

### D-7

**A picker selects files only (BROWSER-12).** The browser forbids directories in picker mode,
whatever the opener asked.
*Why:* a file field holds objects, and a directory is not one.
*Cost:* no field can reference a directory.

### D-8

**A directory's levels are joined in the URL with a delimiter, not with `/` (BROWSER-2).** The
delimiter is `storage.pathDelimiter`, `|->` by default, and each level keeps its trailing `/`.
*Why:* Cloud Storage accepts `/` inside a level: `a//b` is the object `b` in a directory with an
empty name inside `a/`. With `/` between levels, the path `a//b` could not tell that directory from
`a/` itself, and the router drops empty segments. A delimiter that names do not use keeps every level,
the empty one included.
*Cost:* a level whose name contains the delimiter cannot be opened (F-7), and the URLs look unusual.

### D-9

**Storage-service access denials map to HTTP 403 with a correlation ID, and keep provider detail in server logs only (U-6, F-11, CONTRACT.STORAGE-17, BROWSER-16, SHELL.PAGE-2).** Core's `handleError` and storage form actions recognize `isStorageAccessDenied(error)` (`contracts/storage.md` CONTRACT.STORAGE-17): they log the full error chain (including the provider `cause` carrying bucket, role or account detail) tagged with a per-request UUID `errorId`, answer HTTP 403 with a generic readable message plus `errorId` on page/remote errors (or `{ reason: 'storage-access-denied' }` for storage form actions), and do not record a CMS `permission.denied` activity entry (`activity.md` ACTIVITY.RECORD-4 records CMS authorization denials, not infrastructure IAM misconfigurations).
*Why:* exposing raw cloud IAM errors to browser users leaks infrastructure names (bucket names, service accounts, ARN roles), while showing SvelteKit's bare `Internal Error` hides a permission problem behind what looks like an outage or load bug (F-11).
*Cost:* operators must match the correlation ID in the server logs to diagnose which bucket or IAM role failed.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-10-18: `.genoacms/` in the default bucket is read-only for users. It is listed and its files open as any other's, under `storage:bucket:read`; the user layer refuses every write, move and delete that would change anything under it (F-1). Readable on purpose: the state helps debug the code, and lets a user debug their configuration. That every reader of the default bucket sees each user's subject, email and roles is intended. | BUCKET-5 |
| U-2 | 2026-10-18: a name a user types, a file's name on upload, a new directory's, a new name on rename, is one level: one that is empty, `.` or `..`, or contains `/` or the path delimiter, is refused, and names are appended to the directory as given, never through a path library (F-2). | BROWSER-13 |
| U-3 | 2026-10-18: a denied operation is a 403, not a 500: a listing shows a 403 page, an action fails with 403, and the browser keeps its generic failure messages (F-6). | BROWSER-16 |
| U-4 | 2026-10-18: an action on several items runs them one at a time, every one of them, and answers which failed; the selection keeps only the failed items (F-9). | BROWSER-14 |
| U-5 | 2026-10-18: a directory longer than one page shows its first page, and `Show more` loads the next into the same view (F-8). | BROWSER-15 |
| U-6 | 2026-10-28: a denial by the storage service itself, as against the CMS's own permission check (U-3), is a typed contract error, `StorageAccessDeniedError`, which each adapter raises for its provider's denial. Core answers it with 403 and a readable reason, and keeps the provider's detail (bucket, role, account) in the log, not on the page. An error no layer classifies shows its correlation ID, the one in the log line, instead of SvelteKit's bare `Internal Error` (F-11). | CONTRACT.STORAGE-17, BROWSER-16, SHELL.PAGE-2, RFC-0060 |
| U-7 | 2026-10-28: agents reach storage through MCP tools (`agent-access.md` AGENT.U-12), through the user layer, under the same permissions and the same read-only `.genoacms/` (U-1). That every agent that may read the default bucket sees each user's subject, email and roles is accepted, as it is for people. An agent reads an object through a signed URL for that one object. | D-4; BUCKET-7 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* **A user who may write or delete in the default bucket can replace or remove the CMS's own state.** The browser lists `.genoacms/` like any other directory (BROWSER-3), uploads replace an object of the same name without asking (BROWSER-6), and rename, move and delete act on it too. That state includes sessions, the authorization manifests, the key registry, the security policy and published pages. Signed state that is replaced fails its verification; unsigned state is taken as written. Found 2026-10-18 by reading at `de04f62`. | fixed, RFC-0038 |
| F-2 | *History.* **Names from the request are joined with Node's `path.join` (BROWSER-6 to BROWSER-8).** A file name, directory name or new name containing `..` resolves out of the current directory, within the same bucket; one containing `/` makes nested directories. An empty directory name sent without the form, in a subdirectory, creates `<prefix>/.folderPlaceholder` under a name ending in `/` (`contracts/storage.md` CONTRACT.F-48); at the root, `path.join` turns it into `.`. Found 2026-10-18 by reading. | fixed, RFC-0038 |
| F-3 | *History.* **Renaming a directory renames every directory that starts with its name (BROWSER-8).** The form sends the directory's name without its trailing `/`, so `moveDirectory` gets the prefix `photos/2024`: renaming it to `2025` also moves `photos/2024-old/x` to `photos/2025-old/x`, and any object whose name starts with `photos/2024`. Found 2026-10-18 by reading; not run. | fixed, RFC-0038 |
| F-4 | *History.* **Moving into the directory an item is already in is not skipped (BROWSER-9).** The action compares the raw route parameter, which holds the delimiter, with the item's parent as `photos`, without its `/`; they never match, so every selected item is moved onto its own name, or a directory into itself. What each adapter does with a move onto the same name was not run. Found 2026-10-18 by reading. | fixed, RFC-0038 |
| F-5 | *History.* **The `contents` field of move and delete is parsed without a check (BROWSER-9, BROWSER-10).** A value that is not JSON fails the action with a 500, not `fail(400)`, and its entries are not checked to be references. Found 2026-10-18 by reading. | fixed, RFC-0038 |
| F-6 | *History.* **A denied operation is a server error (BUCKET-2).** The routes do not map `PermissionDeniedError` to 403, as `authorization/enforce.ts` expects of them, and core has no `handleError`: a denied listing shows SvelteKit's 500 page, and a denied action shows the action's generic failure toast. Found 2026-10-18 by reading. | fixed, RFC-0038 |
| F-8 | *History.* **Only the first page of a directory is listed (BROWSER-3).** The browser passes no `limit` or `startAfter`, and a directory of more than 1000 entries shows the first 1000 with no sign that more exist (`contracts/storage.md` CONTRACT.F-46, `collections.md` COLLECTIONS.F-24). | fixed, RFC-0038 |
| F-9 | *History.* **Several items are acted on at once, and a failure hides what succeeded (BROWSER-6, BROWSER-9, BROWSER-10).** Uploads, moves and deletes of several items start together; the first failure fails the action, the others go on, and the user sees only `Upload failed`, `Move failed` or `Deletion failed`, with the selection kept. Found 2026-10-18 by reading. | fixed, RFC-0038 |
| F-10 | *History.* **The picker's confirm button is named `Select all` (BROWSER-12).** It sends the selection and closes the tab; the button that selects everything has the same name. Found 2026-10-18 by reading. | fixed, RFC-0038 |
| F-11 | *History.* **A denial by the storage service is an unexplained server error (BROWSER-3, BROWSER-16).** U-3 and RFC-0038 map only core's own `PermissionDeniedError` to 403. What a provider refuses, the adapter lets escape as its raw error: core has no `handleError` and no `+error.svelte`, so opening a directory the service account may not list shows SvelteKit's `Internal Error` page, and only the server log names the cause. The contract has no error for it. Found 2026-10-28 in use, on a directory of about 2000 objects, first suspected to be load; the log showed a permission error. Which adapter and the provider's exact error are not recorded. | fixed, RFC-0060 (`7b70d835`) |
| F-12 | *History.* **Text the CMS reads from an object is corrupted when a multibyte character spans two chunks (BUCKET-6).** The storage service, the session store and the authorization manifests read an object as text by turning each chunk of its stream into a string on its own and joining the strings. The two halves of a UTF-8 character split across chunks each become U+FFFD. Whether it happens depends on how the provider chunks the stream, not on the content alone: the memory storage of the unit tests yields one chunk and never shows it. A page edit reads its entry, changes it and writes it back, so the damage is written into the entry and grows with each save. Found 2026-10-28 in use, on core 0.3.0 on Cloud Storage: a Slovak page built with about 280 MCP edits stored 2,731 U+FFFD characters, `Návod na používanie aplikácie` having become `Návod na pou��ívanie aplik��������cie`. The MCP client sent correct UTF-8. | fixed, RFC-0040 |
| F-13 | **The object named `.genoacms` is not protected (BUCKET-5).** The rule matches `.genoacms/` and names under it, so an upload or a move to the bare name `.genoacms` passes; on a store with real directories it collides with the CMS's directory. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | fixed, RFC-0041 (`159aaffc`) |
| F-14 | *History.* **A failed `Show more` says nothing and keeps failing (BROWSER-15).** The rejection reaches nobody, so the user sees no message. SvelteKit answers a query asked again with the same argument from its cache, also when that answer was a failure, so a second click can repeat the failure without asking the server. Found 2026-12-21 while building the collection listing (`collections.md` COLLECTIONS.LIST-9), which asks again and reports. | fixed, RFC-0076 (`c147779b`) |

## Verification

Every statement names the tests that carry its ID (RFC-0038):

- **`unit`, in Node:** the user layer with the storage service stubbed, and, for BUCKET-4, with only
  the adapter stubbed; the route's actions with the user layer real (`actions.test.ts`); the pure path,
  name and message modules; the permission matrix (`packages/core/evidence/`), which covers the two
  new checks.
- **`unit`, in Chromium:** the shared selection behind BROWSER-5 and BROWSER-12.
- **`e2e`:** `packages/core/e2e/storage.test.ts` serves core built with `genoa.config/e2e.ts`, with an
  administrator, a principal who reads `test`, and `e2e-dan`, who may only read the bucket. Fixtures
  are written under `e2e-<run>/` through the GCP adapter and removed afterwards. A partial failure
  (BROWSER-14) is shown by answering the action in the browser, not by a failing adapter.

*History.* This document was written on 2026-10-18 from the code at `de04f62`; its findings were found
by reading it, and RFC-0038 fixed them (F-7 mitigated).

**S-1.** BUCKET-6 is checked in unit tests over an adapter that splits every object into 3-byte chunks:
the storage service, a manifest and twenty MCP page edits, and `streamToString` itself, under any split
(property-based). No test reads a large non-ASCII object through a real provider's stream. A falsification audit on 2026-10-28, by an agent that did not write the code, found no counterexample. It found the session store unpinned, its own tests stubbing the decoding; a session-family test now covers it. Not stated, and not tested: chunk types other than strings and byte arrays, which `Buffer.concat` refuses; a stream closed without an error, which fails the read with `ERR_STREAM_PREMATURE_CLOSE`; a stream that never ends, which never answers; and a size limit.

**S-2.** 2026-12-12, falsification audit of CONTRACT.STORAGE-15, CONTRACT.STORAGE-17, GCP.STORAGE-4, GCP.STORAGE-6, GCP.STORAGE-7, GCP.STORAGE-13, AWS.STORAGE-3,
AWS.STORAGE-10, AWS.STORAGE-11, AWS.STORAGE-12, MINIO.STORAGE-11, MINIO.STORAGE-13, BROWSER-16, SHELL.PAGE-2 and ACTIVITY.RECORD-4 as RFC-0060 changed them (`7b70d835`),
by a fresh agent on another model family that wrote none of the code, with 33 targeted mutations
(29 killed, 0 equivalent, 4 test gaps, 0 code defects). Closed all 4 surviving gaps in `a3d92c4f`:
non-`SigningError` `PERMISSION_DENIED` propagation (`adapter-gcp/src/storage/runtime.test.ts`),
plain-object batch `cause` JSON logging (`hooks.server.test.ts`), `null` error fallback on `+error.svelte`
(`+error.browser.test.ts`), and wrapped `StorageAccessDeniedError` in storage actions (`actions.test.ts`).

## History

*History.* The storage browser dates from 2024-01 (`4303719`). On 2026-08-17 (`77161e0`) the
user layer was split from the storage service to enforce bucket permissions on user operations
(D-1); `storage:bucket:list` was later removed as redundant (D-3). The selection and the picker's half of the protocol were shared with the collection listing
in 2026-10 (`collections.md` COLLECTIONS.D-11). Until 2026-10-18 nothing but the code described either. RFC-0038
(2026-10-18) made `.genoacms/` read-only for users, took typed names as one level, fixed renames and
moves, answered denials with 403, reported bulk actions per item, and paged the directory view.
RFC-0040 (2026-10-28) decoded objects the CMS reads as text whole, after a split character had
damaged a page in use (F-12), and specified it (BUCKET-6).
