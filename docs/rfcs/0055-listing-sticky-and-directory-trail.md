---
type: rfc
number: 55
title: Sticky collection listing columns and expandable directory trail
status: auditing
commits: [3cbd93a2, b8ca9d6b, 86588295, a23687bb]
audit: []
depends: []
architecture: [architecture/collections.md, architecture/storage.md]
changes: [COLLECTIONS.LIST-1 compatible, STORAGE.BROWSER-3 compatible]
commit-subject: "fix(core): sticky collection listing columns and expandable directory trail (RFC-0055)"
---

# RFC-0055: Sticky collection listing columns and expandable directory trail

## Summary

Retroactive specification record for two compatible UI refinements landed in `@genoacms/core` on
2026-11-01 after `@genoacms/core@0.5.1`:

1. **COLLECTIONS.LIST-1 (`collections.md`):** While the collection listing scrolls, its header row stays at the
   top and each row's checkbox and first column stay at the start (`3cbd93a2`).
2. **STORAGE.BROWSER-3 (`storage.md`):** A storage directory page is titled with its own level's name (or the
   bucket's name at the root) under a linked trail of the bucket and ancestor directories; in a top
   panel narrower than `44rem`, title and trail truncate to one line with a control to expand them
   (`b8ca9d6b`, `86588295`, `a23687bb`).

Both are additive UI refinements with no breaking contract or API change.

## Files

| File | Change |
| :-- | :-- |
| `packages/core/src/routes/(admin)/collections/[collectionName]/+page.svelte` | Sticky header row, checkbox gutter and first column |
| `packages/core/src/lib/script/selection/gutter.ts` | Sticky gutter alignment |
| `packages/core/e2e/collections.test.ts` | E2E coverage for sticky header and lead column (`COLLECTIONS.LIST-1`) |
| `packages/core/src/lib/components/TopPanel.svelte` | Responsive truncation and expand toggle |
| `packages/core/src/routes/(admin)/storage/[bucketName]/[...path]/contents/+page.svelte` | Directory title and ancestor trail (`STORAGE.BROWSER-3`) |
| `packages/core/e2e/storage.test.ts` | E2E coverage for bucket root title, directory trail and narrow-panel expand (`STORAGE.BROWSER-3`) |

## Specification

Already reflected in `docs/architecture/collections.md` (`COLLECTIONS.LIST-1`, `4ce6d498`) and
`docs/architecture/storage.md` (`STORAGE.BROWSER-3`, `8d2a2237`, `4512a48d`, `4eae0352`).

## Non-goals

- No changes to the database or storage contracts, or to any server route.

## Tests

Covered by `packages/core/e2e/collections.test.ts` (`COLLECTIONS.LIST-1`) and `packages/core/e2e/storage.test.ts`
(`STORAGE.BROWSER-3`).

## Steps

Already implemented in commits `3cbd93a2`, `b8ca9d6b`, `86588295`, and `a23687bb`.

## Verification

```sh
node docs/tools/check-docs.mjs docs
node docs/tools/check-release.mjs docs
```

## Critique

**Pros**
- Closes the release-impact gap for `COLLECTIONS.LIST-1` and `STORAGE.BROWSER-3` without altering already-verified code or
  tests.

**Cons & trade-offs**
- Retroactive RFC written after the commits landed rather than before.

**Blindspots & missed edge cases**
- Neither change has undergone a separate falsification audit yet (`status: auditing`).
