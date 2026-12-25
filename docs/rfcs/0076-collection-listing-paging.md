---
type: rfc
number: 76
title: Collection listing pagination
status: auditing
commits: [57934083, 045df46b, 957e3d6b, c147779b]
audit: []
depends: []
architecture: [architecture/collections.md, architecture/storage.md]
changes: [COLLECTIONS.LIST-1 compatible, COLLECTIONS.LIST-3 compatible, COLLECTIONS.LIST-5 compatible, COLLECTIONS.LIST-7 compatible, COLLECTIONS.LIST-9 added, STORAGE.BROWSER-15 compatible]
commit-subject: "feat(core): paginate collection listing with Show more (RFC-0076)"
---

# RFC-0076: Collection listing pagination

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

The collection listing now loads 50 documents per page instead of reading the entire collection at
once, fixing COLLECTIONS.F-8 (unbounded listing read, issue #42). When more documents exist, a `Show more`
button appends the next page through a permission-checked remote query, matching the storage
browser's pagination pattern.

```text
Before:
  /collections/articles -> getUserCollection(ctx, ref) -> all documents -> "120 documents"

After:
  /collections/articles -> getUserCollection(ctx, ref, { limit: 50 }) -> "50 documents loaded" + [Show more]
  Click [Show more]     -> nextPage({ collectionName, pageToken })    -> "100 documents loaded" + [Show more]
  Click [Show more]     -> nextPage({ collectionName, pageToken })    -> "120 documents"
```

## Specification

This RFC amends COLLECTIONS.LIST-1 (the listing), COLLECTIONS.LIST-3 (selecting documents), COLLECTIONS.LIST-5 (the listing as a picker),
and COLLECTIONS.LIST-7 (filtering the listing) in `architecture/collections.md`. It adds COLLECTIONS.LIST-9 (showing more)
and scenario COLLECTIONS.J-1e (paging a long collection), implementing COLLECTIONS.U-12 and COLLECTIONS.D-18.

### Amended statements

#### COLLECTIONS.LIST-1 · The listing

`/collections/<name>` shows the heading `Collection: <name>`, a header row of field names, and one
row per loaded document. The count reads `<n> documents` (`1 document`) once everything is loaded,
or `<n> documents loaded` (`1 document loaded`) while there is a next page (COLLECTIONS.LIST-9). The initial
load reads the first page with `limit: 50` (CONTRACT.DATABASE-8, CONTRACT.DATABASE-10). Remaining column, cell, scroll, and
link rules stay unchanged.

#### COLLECTIONS.LIST-3 · Selecting documents

As it stands, with these clarifications: `Select all` adds the id of every loaded row shown (COLLECTIONS.LIST-7,
COLLECTIONS.LIST-9), and loading more pages keeps the current selection (COLLECTIONS.LIST-9).

#### COLLECTIONS.LIST-5 · The listing as a picker

As it stands, with this clarification: a preselected document that has not been loaded yet (COLLECTIONS.LIST-9)
stays selected and is included when confirmed; `Unselect all` clears it.

#### COLLECTIONS.LIST-7 · Filtering the listing

Filters the loaded rows only (COLLECTIONS.LIST-9). Count text by state (keeping the singular `1 document` rule):

| State | More pages exist | All pages loaded |
| :-- | :-- | :-- |
| Not filtering | `<n> documents loaded` | `<n> documents` |
| Filtering | `<shown> of <n> documents loaded` | `<shown> of <n> documents` |

`Show more` stays visible while filtering (COLLECTIONS.LIST-9).

#### STORAGE.BROWSER-15 · Showing more (`architecture/storage.md`)

Added after the implementation (STORAGE.F-14), to match COLLECTIONS.LIST-9:

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Load fails | Remote query rejects | Keeps the entries shown and reports `Failed to load more entries`; another click asks the server again |
| Stale response | Response arrives after the directory was left or its listing reloaded | Drops the response |

### New statement

#### COLLECTIONS.LIST-9 · Showing more

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Has next page | Listing holds a `next` token | Renders `Show more` below the rows |
| Load next page | User clicks `Show more` | Disables button, queries `limit: 50` and `pageToken: next`, appends new documents without repeating already-shown ids |
| Load fails | Remote query rejects | Keeps loaded rows, re-enables `Show more`, reports `Failed to load more documents` |
| Stale response | Response arrives after leaving the collection or reloading the listing | Drops the response |
| Reload | Listing reloads (such as after deletion, COLLECTIONS.LIST-4) | Resets to the first page |
| Permission check | Remote query runs on server | Checks `db:collection:read` (COLLECTIONS.DOCUMENT-1) and masks fields (COLLECTIONS.DOCUMENT-2); denial answers HTTP 403 `permission-denied` and records denial (ACTIVITY.RECORD-4) |

### New scenario

**COLLECTIONS.J-1e. A user pages through a long collection.** COLLECTIONS.LIST-1, COLLECTIONS.LIST-9.

```mermaid
sequenceDiagram
  actor U as User
  participant L as Listing
  participant Q as Remote query
  participant D as Document service
  participant A as Database adapter
  rect rgba(26,127,55,0.15)
  U->>L: /collections/<name>
  L->>D: read first page, limit 50 (COLLECTIONS.LIST-1, COLLECTIONS.DOCUMENT-1)
  D->>A: getCollection(collection, { limit: 50 })
  A-->>D: 50 documents, next token
  D-->>L: projected documents, next (COLLECTIONS.DOCUMENT-2)
  L-->>U: 50 documents loaded, Show more (COLLECTIONS.LIST-1, COLLECTIONS.LIST-9)
  U->>L: Show more
  L->>Q: nextPage({ collectionName, pageToken: next }) (COLLECTIONS.LIST-9)
  Q->>D: getUserCollection with limit 50 and pageToken (COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2)
  D->>A: getCollection(collection, { limit: 50, pageToken })
  A-->>D: remaining documents, no next
  D-->>Q: projected documents
  Q-->>L: appended without duplicates (COLLECTIONS.LIST-9)
  L-->>U: <n> documents, Show more hidden (COLLECTIONS.LIST-1, COLLECTIONS.LIST-9)
  end
```

## Non-goals

- Server-side searching or sorting across the whole collection.
- Computing or displaying a total document count before the last page.
- Numbered page navigation (Skeleton's `Pagination` requires a total count and jumps to page N).
- Changing MCP's `list_documents` tool.

## Critique

**Pros**
- Bounds initial collection load to 50 documents instead of reading unbounded collections (COLLECTIONS.F-8).
- Reuses the exact `Show more` pattern already proven in the storage browser (STORAGE.U-5, STORAGE.BROWSER-15).
- Preserves client-side filtering, selection, and picker preselection across loaded pages.

**Cons & trade-offs**
- Users cannot see the total document count until the last page is loaded.
- Filtering and `Select all` only cover documents loaded so far.

**Blindspots & missed edge cases**
- A document inserted or shifted between page fetches could appear on both page 1 and page 2;
  deduplicating by `String(doc.reference.id)` prevents duplicate Svelte `#each` keys and rows.
- Rapid collection switches or a deletion reload while `nextPage` is in flight must drop the stale
  response rather than appending rows from another collection or pre-delete state.
- If a picker receives preselected ids that lie on page 2, `DocumentSelection` already holds them
  independently of loaded rows so confirming preserves them and `Unselect all` clears them.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Constants and pure helpers (`packages/core/src/routes/(admin)/collections/[collectionName]/listing.ts`)

Add `PAGE_LIMIT = 50`, `appendDocuments`, and extend `documentCount`:

```ts
const PAGE_LIMIT = 50

function documentCount (shown: number, total: number, isFiltering: boolean, hasMore = false): string {
  const totalText = `${documents(total)}${hasMore ? ' loaded' : ''}`
  return isFiltering ? `${shown} of ${totalText}` : totalText
}

function appendDocuments<T extends { reference: { id: string | number } }> (
  existing: readonly T[],
  incoming: readonly T[]
): T[] {
  const seen = new Set(existing.map(doc => String(doc.reference.id)))
  const added = incoming.filter(doc => !seen.has(String(doc.reference.id)))
  return added.length === 0 ? [...existing] : [...existing, ...added]
}
```

### Server load (`packages/core/src/routes/(admin)/collections/[collectionName]/+page.server.ts`)

Pass `{ limit: PAGE_LIMIT }` to `getUserCollection` and return `next`:

```ts
const { documents, next } = await getUserCollection(ctx, collectionReference, { limit: PAGE_LIMIT })
return { collectionReference, documents, next }
```

### Remote query (`packages/core/src/routes/(admin)/collections/[collectionName]/listing.remote.ts`)

Mirror `storage/[bucketId]/[...path]/contents/listing.remote.ts`:

```ts
import { query, getRequestEvent } from '$app/server'
import { error } from '@sveltejs/kit'
import { getUserCollectionReference, getUserCollection } from '#lib/script/database/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { recordDenial } from '#lib/script/activity/record.server.js'
import { PAGE_LIMIT } from './listing.js'

interface NextPageRequest {
  collectionName: string
  pageToken: string
}

export const nextPage = query('unchecked', async ({ collectionName, pageToken }: NextPageRequest) => {
  const ctx = requireAuthContext(getRequestEvent().locals)
  try {
    const collectionReference = await getUserCollectionReference(ctx, collectionName)
    const { documents, next } = await getUserCollection(ctx, collectionReference, { limit: PAGE_LIMIT, pageToken })
    return { documents, next }
  } catch (caught) {
    if (caught instanceof PermissionDeniedError) {
      await recordDenial(ctx, caught)
      error(403, 'permission-denied')
    }
    throw caught
  }
})
```

### `ShowMore.svelte` and `+page.svelte`

Move the storage browser's `ShowMore.svelte` to `packages/core/src/lib/components/` and use it in both
listings (it renders `<Button preset="tonal" onclick={showMore}
disabled={isLoading}>Show more</Button>`).

In `packages/core/src/routes/(admin)/collections/[collectionName]/+page.svelte`:
- Track `more` keyed to `data.documents` (`of: data.documents`, `documents: []`, `next: data.next`),
  resetting automatically whenever `data.documents` changes (collection switch or `invalidateAll`).
- Compute `allDocuments = $derived(appendDocuments(data.documents, loaded.documents))`.
- Compute `count = $derived(documentCount(shownRows.length, rows.length, query.trim() !== '', loaded.next !== undefined))`.
- In `showMore()`: snapshot `const current = loaded`, call `nextPage({ collectionName:
  data.collectionReference.name, pageToken: current.next })`, check `if (loaded.of !== current.of)
  return` before updating `more` (dropping stale responses), and catch errors with
  `toastError('Failed to load more documents')`.
- Call `refresh()` on the query before awaiting it: SvelteKit answers a query asked again with the same
  argument from its cache, also when that answer was a failure.
- Render `<ShowMore onclick={showMore} />` below the rows inside the listing container whenever
  `loaded.next !== undefined`, independent of `query`.

### Asking again (`packages/core/src/lib/script/askAgain.ts`)

Both listings ask through one helper (COLLECTIONS.LIST-9, STORAGE.BROWSER-15):

```ts
async function askAgain<T> (request: RemoteQuery<T>): Promise<T> {
  await request.refresh()
  return await request
}
```

The storage browser's `showMore()` drops a stale response and reports a failure with
`toastError('Failed to load more entries')`, as the collection listing does.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/routes/(admin)/collections/[collectionName]/listing.ts` | Add `PAGE_LIMIT = 50`, `appendDocuments`, and `hasMore` parameter on `documentCount`. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/+page.server.ts` | Pass `{ limit: PAGE_LIMIT }` to `getUserCollection` and return `next`. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/listing.remote.ts` | New remote query `nextPage` checking `db:collection:read`, projecting fields, and recording denials. |
| `packages/core/src/lib/components/ShowMore.svelte` | The storage browser's `Show more` button, moved here and shared. |
| `packages/core/src/routes/(admin)/storage/[bucketId]/[...path]/contents/+page.svelte` | Import the shared `ShowMore`; ask again after a failure, report it, and drop a stale response (STORAGE.BROWSER-15). |
| `packages/core/src/lib/script/askAgain.ts` | The helper both listings ask through. |
| `packages/core/e2e/storage.test.ts` | Extend the `Show more` test with a failed load, and add the stale response (STORAGE.BROWSER-15). |
| `packages/core/src/routes/(admin)/collections/[collectionName]/+page.svelte` | Wire paged state, `appendDocuments`, `ShowMore`, stale-response guard, error toast, and `hasMore` count. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/listing.test.ts` | Add unit tests for `documentCount` with `hasMore` and `appendDocuments` deduplication. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/page.server.test.ts` | Add unit tests for `load` passing `{ limit: 50 }` and returning `next`. |
| `packages/core/src/routes/(admin)/collections/[collectionName]/listing.remote.test.ts` | New unit tests for `nextPage` (limit/token forwarding, field masking, 403 denial and `recordDenial`). |
| `packages/core/e2e/collections.test.ts` | Add e2e tests covering `COLLECTIONS.J-1e`, `COLLECTIONS.LIST-1`, `COLLECTIONS.LIST-3`, `COLLECTIONS.LIST-5`, `COLLECTIONS.LIST-7`, and `COLLECTIONS.LIST-9`. |

## Tests

### `packages/core/src/routes/(admin)/collections/[collectionName]/listing.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.LIST-1, COLLECTIONS.LIST-7: documentCount appends loaded while hasMore is true, keeping singular` | Counts for 1 and 50 documents, filtering and not | `documentCount` runs with `hasMore: true` and `false` | Produces `1 document loaded`, `50 documents loaded`, `2 of 50 documents loaded`, and omits `loaded` when `false` |
| `COLLECTIONS.LIST-9: appendDocuments appends new documents and skips already-shown ids` | Existing `[a, b]` and incoming `[b, c]` | `appendDocuments` runs | Returns `[a, b, c]` in order without repeating `b` |

### `packages/core/src/routes/(admin)/collections/[collectionName]/page.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.LIST-1: load requests the first page with limit 50 and returns next` | `getUserCollection` returns `{ documents, next: 'tok-2' }` | `load` runs for `articles` | Calls `getUserCollection(ctx, articles, { limit: 50 })` and returns `documents` and `next: 'tok-2'` |

### `packages/core/src/routes/(admin)/collections/[collectionName]/listing.remote.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.LIST-9, COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2: nextPage reads with limit 50 and pageToken through getUserCollection` | Authenticated context and mocked `getUserCollection` | `nextPage({ collectionName: 'articles', pageToken: 't2' })` runs | Calls `getUserCollection(ctx, articles, { limit: 50, pageToken: 't2' })` and returns `{ documents, next }` |
| `COLLECTIONS.LIST-9, COLLECTIONS.DOCUMENT-1, ACTIVITY.RECORD-4: nextPage records permission denial and answers 403 permission-denied` | `getUserCollectionReference` throws `PermissionDeniedError` | `nextPage` runs | Calls `recordDenial(ctx, error)` and throws HTTP 403 `permission-denied` |

### `packages/core/e2e/collections.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.J-1e, COLLECTIONS.LIST-1, COLLECTIONS.LIST-3, COLLECTIONS.LIST-7, COLLECTIONS.LIST-9: pages a collection of more than 50 documents with Show more` | Collection with 55 documents | Opens listing, filters, selects a row, clicks `Show more`, and triggers a failed load | Shows 50 loaded and `Show more`, reports `Failed to load more documents` on error, then appends 5, keeps selection, shows `55 documents` |
| `COLLECTIONS.LIST-5, COLLECTIONS.LIST-9: picker preserves and clears preselected documents that are not loaded yet` | Collection with 55 documents and picker preselected with an id on page 2 | Opens picker, confirms without loading page 2, then repeats and clicks `Unselect all` | Confirm sends the unloaded preselected id; `Unselect all` clears it |

### `packages/core/e2e/storage.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `STORAGE.J-1b, STORAGE.BROWSER-15: Show more loads the next page into the view` | A directory of 1001 files, and the first remote call fails | Clicks `Show more` twice | After the first click: `Failed to load more entries`, 1000 entries, `Show more` enabled. After the second: 1001 entries and no `Show more` |
| `STORAGE.BROWSER-15: a page that arrives after the directory was left is dropped` | The same directory, and the remote call is held | Clicks `Show more`, then opens another directory before the answer | The other directory shows only its own entries |

## Steps

1. Baseline: run `pnpm --filter @genoacms/core run test:unit`, `check`, and `lint`.
2. Tests: add the unit tests in `listing.test.ts`, `page.server.test.ts`, `listing.remote.test.ts`,
   and e2e tests in `e2e/collections.test.ts` as expected failures. The catalog test lists the new paged
   collection of the run.
3. Implementation: update `listing.ts`, `+page.server.ts`, `+page.svelte`, and add
   `listing.remote.ts` and `ShowMore.svelte`; remove expected-failure markers without changing
   assertions.
4. Run §Verification, update `docs/architecture/collections.md` to current (removing
   `State: new (RFC-0076)`), and set `status: auditing` with `commits`.

## Verification

```bash
pnpm --filter @genoacms/core run test:unit
# expected: all unit and browser tests pass

pnpm --filter @genoacms/core run check
# expected: 0 errors, 0 warnings

pnpm --filter @genoacms/core run lint
# expected: 0 errors

GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/collections.test.ts
# expected: all e2e tests pass, including COLLECTIONS.J-1e and COLLECTIONS.LIST-9

pnpm run docs:check
# expected: 0 error(s)
```

The falsification audit is skipped by the author's decision; this RFC ends in `status: auditing`
with `audit: []`.
