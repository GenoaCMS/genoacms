---
type: architecture
title: Storage in core
namespace: STORAGE
codes: [BUCKET, BROWSER]
verified: ea57a18c
---

# Storage in core

## Overview

What core does with the storage service for its users: the permission-checked layer through which
every user operation on a bucket goes, and the storage browser at `/storage`, where users list
buckets and directories, open, upload, rename, move and delete files, and pick files for a document
field.

```mermaid
flowchart LR
  route[route] -->|AuthContext| user["user layer (BUCKET)<br/>read, write, delete, per bucket"]
  user --> service["storage service<br/>unchecked, also used for CMS state (D-1)"]
  service --> routing[host.storageForBucket]
  routing --> adapter[storage adapter]
  click routing "host.md"
  click adapter "contracts/storage.md"
```

The screens:

```mermaid
flowchart LR
  buckets["/storage<br/>buckets"] --> browser["/storage/&lt;bucket&gt;/&lt;path&gt;/contents<br/>(BROWSER)"]
  field["a files field<br/>(COLLECTIONS.PICKER)"] -->|"opens it in picker mode,<br/>?selectionId"| buckets
  browser -.->|"what was picked, over a<br/>BroadcastChannel"| field
  click field "collections.md"
```

Out of scope, and specified elsewhere or not yet at all: the storage contract every adapter
implements ([`contracts/storage.md`](contracts/storage.md)); how the host routes a bucket to a
provider and declares the default bucket ([`host.md`](host.md)); the field that opens a picker and
the picker protocol ([`collections.md`](collections.md) COLLECTIONS.PICKER-1 to COLLECTIONS.PICKER-4); the layout of the CMS's own
state under `.genoacms/`, written by the services that own it; the grant model behind the permissions
named here ([`authorization.md`](authorization.md)); the dashboard's list of recent directories.

### Use cases

```mermaid
flowchart LR
  user[User]
  field[Document editor]
  subgraph core [GenoaCMS core]
    J-1([Browse a bucket])
    J-2([Manage files and directories])
    J-3([Pick files for a field])
  end
  user --- J-1 & J-2 & J-3
  J-3 --- field
  J-2 -. extends .-> J-1
  J-3 -. extends .-> J-1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Browse a bucket | User | |
| J-2 | Manage files and directories | User | |
| J-3 | Pick files for a field | User, Document editor | |

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-7 | **A directory whose name contains the path delimiter cannot be opened (BROWSER-2).** The delimiter, `|->` by default, is removed everywhere in the route parameter, not only between levels. Found 2026-10-18 by reading. | open; mitigated by U-2, which refuses the delimiter in new names; names written outside the browser still cannot be opened |

## Specification

### The user layer

#### STORAGE.BUCKET-1 · The buckets a principal sees

The bucket list holds each bucket of the configuration, in its order, on which the principal holds
any `storage:bucket:*` grant (D-3).

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/lib/script/storage/user.server.test.ts`
- Level: unit

#### STORAGE.BUCKET-2 · A permission per operation

Each operation a user performs checks one permission on the reference's bucket before the adapter is
called:

| Operation | Permission |
| :-- | :-- |
| listing a directory, and signing its files' URLs (BUCKET-4) | `storage:bucket:read` |
| uploading an object, creating a directory, moving or renaming an object or a directory | `storage:bucket:write` |
| deleting an object or a directory | `storage:bucket:delete` |

A principal without it gets `PermissionDeniedError`, message
`permission-denied: '<subject>' lacks <permission> on '<bucket>'`, and the adapter is not called.

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/lib/script/storage/user.server.test.ts`
- Level: unit, e2e

#### STORAGE.BUCKET-3 · Grants do not carry

A grant on one bucket allows nothing on another, and no permission implies another: write allows
neither reading nor deleting, and delete allows no move.

- Test: `packages/core/src/lib/script/storage/user.server.test.ts`
- Level: unit

#### STORAGE.BUCKET-4 · A listing carries signed URLs

A directory's listing, as the browser receives it, gives each file its full `name`, `size`,
`lastModified`, its `filename` (the name after its last `/`), and a `signedURL` (`contracts/storage.md`
CONTRACT.STORAGE-9) that expires one hour after the listing. Directories are `{ bucket, name }`, as the adapter
lists them. The listing is one page of the adapter's (`contracts/storage.md` CONTRACT.STORAGE-11), and carries
its `next`; the next page is listed with `pageToken: next`.

- Test: `packages/core/src/lib/script/storage/user.server.test.ts`
- Level: unit

#### STORAGE.BUCKET-5 · The CMS's state is read-only for users

In the default bucket, the user layer refuses an upload, a directory creation, a move, a rename or a
delete when its name or its destination is `.genoacms` or starts with `.genoacms/`, or when it acts on a directory
that `.genoacms/` lies under, the root `` among them. It throws an `Error` with the message
`storage/internal-read-only: <name>`, naming the source when it is refused and the destination
otherwise, after the permission check (BUCKET-2), and the adapter is not called. Listing and signing
URLs under `.genoacms/` follow BUCKET-2. Other buckets, and names elsewhere in the default bucket, are
not affected, and neither is the CMS's own access (D-1).

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/lib/script/storage/user.server.test.ts`
- Level: unit, e2e

#### STORAGE.BUCKET-7 · Signing one object's URL

The user layer signs a URL for one object (`contracts/storage.md` CONTRACT.STORAGE-9), on `storage:bucket:read`
of its bucket (BUCKET-2), that expires one hour after it is signed. It does not check that the object
exists.

- Test: `packages/core/src/lib/script/storage/user.server.test.ts`
- Level: unit

### The CMS's own reads

#### STORAGE.BUCKET-6 · Objects read as text are decoded whole

When the CMS reads an object as text, it decodes the object's bytes as one UTF-8 sequence, never chunk
by chunk. This holds for every text read of the storage service (D-1), the internal documents it reads
as text, JSON or flatted, composition entries among them, and for the session store and the authorization
manifests. The text is the same however the adapter splits the object's stream into chunks, a split
inside a multibyte character included; a chunk that is a string counts as its UTF-8 bytes. Bytes that
are not valid UTF-8 decode to U+FFFD, and a leading byte order mark is kept as U+FEFF. A stream that
fails fails the read with the stream's error.

- Test: `packages/core/src/lib/script/utils.server.test.ts`, `packages/core/src/lib/script/storage/storage.server.test.ts`
- Level: unit

### The browser

#### STORAGE.BROWSER-1 · Pages

| Path | Shows |
| :-- | :-- |
| `/storage` | the buckets of BUCKET-1, titled `Buckets`, each a link to its root |
| `/storage/<bucket>` | redirects, 307, to `/storage/<bucket>/contents` |
| `/storage/<bucket>/<path>/contents` | the directory `<path>` (BROWSER-2) |

Every link to a bucket or a directory keeps the page's query string, so a picker's `selectionId`
follows the user into buckets and directories. The back control does not keep it.

- Test: `packages/core/e2e/storage.test.ts`
- Level: e2e

#### STORAGE.BROWSER-2 · A directory in the path

The configuration's `storage.pathDelimiter`, `|->` by default, separates the levels of `<path>`, and
each level carries its trailing `/`: the directory `photos/2024/` is
`/storage/<bucket>/|->photos/|->2024//contents`, and the root is `/storage/<bucket>/contents`. The
directory's name is `<path>` with every occurrence of the delimiter removed. The back control leads
to the parent directory, and from the root to `/storage`.

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/lib/script/storage/browserPaths.test.ts`
- Level: e2e

#### STORAGE.BROWSER-3 · A directory

The page is titled with the directory's own level's name, its trailing `/` removed, under a trail
of the bucket's name and the name of each level above it, each linking to its directory, the bucket's
to its root; at the root, whose name is empty, with the bucket's name alone. In a top panel narrower
than 44rem, the title and the trail are each cut to one line, and a control shows them whole; in a
wider one, they wrap. It shows the directories loaded, then the files loaded (BROWSER-15), each in the
order the adapter lists them (`contracts/storage.md` CONTRACT.STORAGE-11). A directory shows its own level's
name, its trailing `/` removed, and opens it. A file shows its `filename` and opens its signed URL
in a new tab.

- Test: `packages/core/e2e/storage.test.ts`
- Level: e2e

#### STORAGE.BROWSER-4 · The toolbar

From left to right: move here (BROWSER-9) and delete (BROWSER-10), each shown only when the selection is not
empty; the selection control (BROWSER-5); create directory (BROWSER-7) and upload (BROWSER-6). Move, create
directory and upload are shown only to a principal holding `storage:bucket:write` on the bucket,
delete only to one holding `storage:bucket:delete`. Each file and directory has a context menu whose
`Rename` (BROWSER-8) is shown on the same terms as move. What is shown decides nothing (D-5).

- Test: `packages/core/e2e/storage.test.ts`
- Level: e2e

#### STORAGE.BROWSER-5 · Selecting

Each file and directory has a checkbox, named `select-<name>`. The selection control reads
`Select all` when the selection is empty, and adds every file and directory of the directory shown;
otherwise it reads `Unselect all` and empties the selection. The selection holds references, keeps
the order of selecting, and lasts until the tab closes or a move or delete succeeds, across
directories and buckets (D-6).

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/lib/script/selection/Selection.test.ts`
- Level: unit, e2e

#### STORAGE.BROWSER-6 · Uploading

`Upload object` opens `Upload files`, with a file input taking several files. Each file is written,
without a condition, to the directory's name followed by the file's name (BROWSER-13); an existing
object of that name is replaced. While it runs the browser shows `Uploading`; then `Upload
successful` and the directory reloads, or a failure as BROWSER-14 and BROWSER-16 say. A submission without
files does nothing.

- Test: `packages/core/e2e/storage.test.ts`
- Level: e2e

#### STORAGE.BROWSER-7 · Creating a directory

`Create directory` opens a dialog of that title, with a required `Directory name:`. The directory
created is the directory's name followed by the name given and `/` (BROWSER-13; `contracts/storage.md`
CONTRACT.STORAGE-12). The browser shows `Creating`, then `Directory created` and reloads, or `Failed to create
directory`.

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts`
- Level: e2e

#### STORAGE.BROWSER-8 · Renaming

`Rename` opens `Rename` with `New name:`, filled with the current name. The item keeps its directory
and takes the new name (BROWSER-13): a file `<directory><name>` moves to `<directory><newName>` by
`moveObject`; a directory `<directory><name>/` moves, with every object under it, to
`<directory><newName>/` by `moveDirectory`, and nothing outside it moves. The browser shows
`Renaming`, then `Renamed` and reloads, or `Renaming failed` with the dialog open again.

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts`
- Level: e2e

#### STORAGE.BROWSER-9 · Moving here

Move here moves each selected item of the bucket shown into the directory shown, under its own last
level's name. An item whose parent is the directory shown, and an item of another bucket, are left
where they are and are not counted. A directory moved into itself or below itself fails, as an item
(BROWSER-14). Before moving anything, it needs write permission on every item it counts and on that
item's destination; without it, nothing moves and the request is denied. The browser shows `Moving`, then `Moved`, empties the selection and reloads, or a failure
as BROWSER-14 and BROWSER-16 say.

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts`
- Level: unit, e2e

#### STORAGE.BROWSER-10 · Deleting

Delete asks `Do you want to delete <directories> and <files>?`, where each part reads `one
directory` or `<n> directories`, `one file` or `<n> files`, and is left out, with the `and`, when its
count is 0. It counts every selected item (D-6), a name ending in `/` as a directory. On confirmation
it deletes each item, a directory with everything under it, and shows `Deleting`, then `Deleted`,
empties the selection and reloads, or a failure as BROWSER-14 and BROWSER-16 say. Cancelling deletes
nothing.

- Test: `packages/core/e2e/storage.test.ts`
- Level: e2e

#### STORAGE.BROWSER-11 · Malformed submissions

A form action with a missing or malformed field fails with status 400 and a `reason`, without
calling the user layer:

| Action | Missing or invalid | `reason` |
| :-- | :-- | :-- |
| create directory | `directoryName` missing | `missing-directory-name` |
| move | `contents` missing | `missing-file-name` |
| rename | `name`, `newName` missing | `missing-name`, `missing-new-name` |
| delete | `contents` missing | `missing-contents` |
| move, delete | `contents` that is not a JSON array of objects with a string `bucket` and a string `name`, or an empty array | `invalid-contents` |
| upload, create directory, rename | a name BROWSER-13 refuses | `invalid-name` |

- Test: `packages/core/src/lib/script/storage/browserPaths.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts`
- Level: unit

#### STORAGE.BROWSER-12 · The browser as a picker

Opened with `?selectionId=<id>`, the browser joins the picker protocol of `collections.md` COLLECTIONS.PICKER-2 on
that channel: it takes `maxItems` and the current value from the opener, shows no checkbox on
directories (D-7), and selects nothing more once `maxItems` items are selected, while a selected
item can still be unselected. While the selection is not empty, the selection control is a button
named `Confirm selection`, which sends the selection and closes the tab once the opener
acknowledges. Without `selectionId`, nothing of this is shown.

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/lib/script/selection/Selection.test.ts`
- Level: e2e

#### STORAGE.BROWSER-13 · Names a user types

A file's name on upload, a new directory's name and a new name on rename are each one level. A name
that is empty, is `.` or `..`, or contains `/` or the path delimiter (BROWSER-2) is refused: the action
fails with 400 and the reason `invalid-name`, and nothing is written. An accepted name is appended
to the directory's name as given, without normalization: a new directory `<name>` in `photos/` is
`photos/<name>/`.

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/lib/script/storage/browserPaths.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts`
- Level: unit, e2e

#### STORAGE.BROWSER-14 · Acting on several items

Uploading several files, moving several items and deleting several items act on them one at a time,
in the order given, and go on after a failure. When every item succeeds, the browser shows the
action's success message (BROWSER-6, BROWSER-9, BROWSER-10). Otherwise the action fails with status 500 and
`{ done, failed }`: the number of items that succeeded, and the names of those that failed. The
browser then shows `<done> of <n> <past participle>. Failed: <names>`, with `uploaded`, `moved` or
`deleted`, the names joined by `, `, and keeps only the failed items selected. A request that the
user layer refuses as a whole (BROWSER-16) acts on no item.

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/lib/script/storage/bulkResult.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts`
- Level: unit, e2e

#### STORAGE.BROWSER-15 · Showing more

A directory shows the first page of its listing (`contracts/storage.md` CONTRACT.STORAGE-11). While the listing
has a next page, a button `Show more` below the entries loads it and appends its directories and
files to those shown. Select all (BROWSER-5) selects what is shown. When loading fails, the entries shown
stay, `Show more` can be clicked again and asks the server again, and the error `Failed to load more
entries` is reported. A response that arrives after the directory was left or its listing reloaded is
dropped.

- Test: `packages/core/e2e/storage.test.ts`
- Level: e2e

#### STORAGE.BROWSER-16 · Denials

A listing the principal may not read answers 403. A storage-service access denial
(`StorageAccessDeniedError`, `contracts/storage.md` CONTRACT.STORAGE-17) during a listing or remote page load
answers HTTP 403 through `handleError` (`shell.md` SHELL.PAGE-2) with a readable message and correlation
`errorId`, keeping provider details in the server log. An action that the user layer refuses, for a
missing permission (BUCKET-2) or for `.genoacms/` (BUCKET-5), fails with 403 and the reason
`permission-denied` or `internal-read-only`, and acts on nothing: an action on several items checks
every item before acting on any. An action that meets a `StorageAccessDeniedError` outside a
per-item bulk loop logs the full error chain with a correlation ID and fails with 403 and the reason
`storage-access-denied`. The browser shows the action's failure message, as for any failure.

- Test: `packages/core/e2e/storage.test.ts`, `packages/core/src/hooks.server.test.ts`, `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/actions.test.ts`
- Level: unit, e2e

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | Two layers: an unchecked storage service for the CMS, and a user layer that checks a permission before each operation | BUCKET-1, BUCKET-2 | [why](storage.background.md#d-1) |
| D-2 | Permissions are per bucket: `storage:bucket:read`, `write` and `delete` | BUCKET-2, BUCKET-3 | [why](storage.background.md#d-2) |
| D-3 | The bucket list shows the buckets the principal holds any grant on | BUCKET-1 | [why](storage.background.md#d-3) |
| D-4 | Users read objects only through signed URLs minted with each listing (BUCKET-4), or for one object at a time | BUCKET-4, BUCKET-7 | [why](storage.background.md#d-4) |
| D-5 | The browser hides controls the principal may not use; the user layer decides | BROWSER-4 | [why](storage.background.md#d-5) |
| D-6 | The selection lives as long as the tab, across directories and buckets | BROWSER-5, BROWSER-9 | [why](storage.background.md#d-6) |
| D-7 | A picker selects files only | BROWSER-12 | [why](storage.background.md#d-7) |
| D-8 | A directory's levels are joined in the URL with a delimiter, not with `/` | BROWSER-2 | [why](storage.background.md#d-8) |
| D-9 | Storage-service access denials map to HTTP 403 with a correlation ID, and keep provider detail in server logs only | CONTRACT.STORAGE-17, BROWSER-16, SHELL.PAGE-2, ACTIVITY.RECORD-4 | [why](storage.background.md#d-9) |

## Scenarios

### STORAGE.J-1a · A user opens a bucket and walks its directories

BUCKET-1, BROWSER-1, BROWSER-2, BROWSER-3.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Storage browser
  participant L as User layer
  participant A as Adapter
  U->>B: /storage
  B->>L: the buckets of the configuration
  L-->>B: those the principal holds a grant on (BUCKET-1)
  B-->>U: Buckets, each linking to its root (BROWSER-1)
  U->>B: a bucket, then a directory
  B->>L: list the directory, storage:bucket:read (BUCKET-2)
  L->>A: list one page
  A-->>L: directories, files, next
  L-->>B: files with signed URLs (BUCKET-4)
  B-->>U: the title under its trail, directories then files (BROWSER-2, BROWSER-3)
  U->>B: a file
  B-->>U: its signed URL in a new tab (BROWSER-3)
```

### STORAGE.J-1b · A long directory shows more

BROWSER-15. `Show more` lists the next page with `pageToken:
next` and appends it to what is shown.

### STORAGE.J-2a · A user uploads files

BROWSER-4, BROWSER-6, BROWSER-13, BROWSER-14.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Storage browser
  participant L as User layer
  participant A as Adapter
  B-->>U: the toolbar the principal's permissions allow (BROWSER-4)
  U->>B: Upload object, two files
  B->>B: refuse a name of more than one level (BROWSER-13)
  B->>L: upload each, storage:bucket:write (BUCKET-2)
  loop each file, in order (BROWSER-14)
    L->>A: write <directory><filename>, replacing one of that name (BROWSER-6)
  end
  B-->>U: Uploading, then Upload successful, and the directory reloads (BROWSER-6)
```

### STORAGE.J-2b · A user creates a directory

BROWSER-7, BROWSER-13. A name with `/` is refused with
`invalid-name`; an accepted one becomes `<directory><name>/`, and the browser shows `Directory
created`.

### STORAGE.J-2c · A user renames a directory

BROWSER-8. Every object under `<directory><name>/` moves to
`<directory><newName>/`, and a sibling whose name only starts with the same characters stays.

### STORAGE.J-2d · A user selects across directories and moves the selection here

BROWSER-5, BROWSER-9.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Storage browser
  participant L as User layer
  U->>B: select items in one directory (BROWSER-5)
  U->>B: open another directory, the selection kept (BROWSER-5)
  U->>B: Move here
  B->>L: move each item of this bucket not already here (BROWSER-9)
  L-->>B: done
  B-->>U: Moving, then Moved, the selection emptied, the directory reloaded (BROWSER-9)
```

### STORAGE.J-2e · A user deletes the selection

BROWSER-10.

```mermaid
sequenceDiagram
  actor U as User
  participant B as Storage browser
  participant L as User layer
  U->>B: Delete
  B-->>U: Do you want to delete one directory and 2 files? (BROWSER-10)
  alt confirmed
    B->>L: delete each, a directory with everything under it, storage:bucket:delete (BUCKET-2)
    B-->>U: Deleting, then Deleted, the selection emptied (BROWSER-10)
  else cancelled
    B-->>U: nothing deleted (BROWSER-10)
  end
```

### STORAGE.J-2f · Some items of an action fail

BROWSER-14. The action answers 500 with `{ done, failed }`; the
browser shows `<done> of <n> <past participle>. Failed: <names>` and keeps only the failed items
selected.

### STORAGE.J-2g · A principal without the permission is refused

BUCKET-2, BROWSER-16. The user layer checks every
item before acting on any; the action answers 403 `permission-denied`, and nothing changes.

### STORAGE.J-2h · A user writes into the CMS's own state

BUCKET-5, BROWSER-16. `.genoacms/` lists as any
directory; an upload into it answers 403 `internal-read-only`, and the adapter is not called.

### STORAGE.J-3a · A files field picks files through the browser

BROWSER-12, COLLECTIONS.PICKER-2.

```mermaid
sequenceDiagram
  actor U as User
  participant F as Files field (document editor)
  participant B as Storage browser
  U->>F: Select files
  F->>B: open /storage?selectionId=<id> in a new tab (COLLECTIONS.PICKER-2)
  B->>F: ready, on the channel <id>
  F-->>B: maxItems and the current value (BROWSER-12)
  U->>B: walk directories, select files, no checkbox on directories (BROWSER-12)
  U->>B: Confirm selection
  B->>F: the selection (COLLECTIONS.PICKER-2)
  F-->>B: acknowledged
  B-->>U: the tab closes (BROWSER-12)
```
