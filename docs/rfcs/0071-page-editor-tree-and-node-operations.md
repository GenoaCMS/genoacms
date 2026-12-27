---
type: rfc
number: 71
title: Page editor node operations, tree outline, list sorting, and node summaries
status: auditing
commits: [2f8b37a6, 52b315c8, 49a3a8b9]
audit: []
depends: [70]
architecture: [architecture/components/README.md]
changes: [COMPONENTS.COMPOSITION-5 compatible, COMPONENTS.COMPOSITION-10 compatible, COMPONENTS.COMPOSITION-12 compatible, COMPONENTS.COMPOSITION-14 compatible, COMPONENTS.COMPOSITION-16 breaking, COMPONENTS.COMPOSITION-17 compatible, COMPONENTS.COMPOSITION-19 compatible, COMPONENTS.COMPOSITION-21 added, COMPONENTS.COMPOSITION-22 added, COMPONENTS.COMPOSITION-23 added]
commit-subject: "feat(core): page tree outline, node move/duplicate/paste, list sorting, and node summaries (RFC-0071)"
---

# RFC-0071: Page editor node operations, tree outline, list sorting, and node summaries

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

Authors can move, duplicate, copy, and paste component subtrees at 0 ms latency inside the unified
working draft, insert children at an exact position, and navigate pages through a tabbed searchable
tree outline and breadcrumbs. Sibling nodes are distinguished by an automatic summary
subtitle (issue #58). Every ordered list attribute (`components`, `documentReference`,
`storageResource`, and `link`) now supports isolated drag-and-drop with a leading drag handle
and per-item removal without pickers destroying existing order (issue #57).

Implements `components/` COMPONENTS.U-23 (node operations, tree outline, list sorting, and node summaries),
with COMPONENTS.D-40 (validated subtree duplication and paste), COMPONENTS.D-41 (uniform sortable list controls), and
COMPONENTS.D-42 (automatic node summaries).

```text
Before (slot list):                 After (slot list & tree outline):
  Work #a1b2c                         Work · projects/acme-redesign
  Work #9f03e                         Work · projects/northwind
  Work #77d1a                         Hero · Build faster with GenoaCMS
```

## Specification

This RFC adds COMPONENTS.COMPOSITION-21 (moving, duplicating, and pasting nodes), COMPONENTS.COMPOSITION-22 (ordered list editing parity),
and COMPONENTS.COMPOSITION-23 (page tree outline, breadcrumbs, and node summaries) to `components/`, plus use case
COMPONENTS.J-10 and scenario COMPONENTS.J-10a. It amends COMPONENTS.COMPOSITION-5 (adding a child node), COMPONENTS.COMPOSITION-10 (page permissions), COMPONENTS.COMPOSITION-12
(editing a link), COMPONENTS.COMPOSITION-14 (saving document references), COMPONENTS.COMPOSITION-16 (picking documents), COMPONENTS.COMPOSITION-17
(referenced documents UI), and COMPONENTS.COMPOSITION-19 (working draft).

`components/` is the only architecture document that changes.

### Amended statements

#### COMPONENTS.COMPOSITION-5 · Adding a child node (`components/`)

Extends local child insertion (RFC-0070) with an optional 0-based `position?: number` clamped to
`[0, slot.length]` (appending when omitted). Tree outline items offer **Add above** and **Add
below** beside **Add child**.

#### COMPONENTS.COMPOSITION-10 · Page permissions (`components/`)

Clarifies permissions for tree operations persisted via `savePage` (COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19):

| Operation | Permission |
| :-- | :-- |
| moving, reordering, removing, or adding default-valued nodes (COMPONENTS.COMPOSITION-21) | `pages:read` and `pages:structure_edit` |
| duplicating or pasting nodes that carry non-default attribute values (COMPONENTS.COMPOSITION-21) | `pages:read`, `pages:structure_edit`, and `pages:content_edit` |
| duplicating or pasting nodes that hold `documentReference` values (COMPONENTS.COMPOSITION-14, COMPONENTS.COMPOSITION-21) | `db:collection:read` on each referenced collection, besides the above |

#### COMPONENTS.COMPOSITION-12 · Editing a link (`components/`)

As it stands, with this sentence added: each link row in a `link` attribute also offers isolated
drag reordering with a leading drag handle and a per-item remove button (COMPONENTS.COMPOSITION-22, ordered list
editing parity).

#### COMPONENTS.COMPOSITION-14 · Saving document references (`components/`)

As it stands, with this clarification: references introduced on duplicated or pasted nodes are new
references and are checked under COMPONENTS.COMPOSITION-14 when `savePage` runs.

#### COMPONENTS.COMPOSITION-16 · Picking documents (`components/`)

Changes the picker confirmation rule so existing item order is preserved (issue #57; supersedes
COMPONENTS.D-26's "moves to the end" cost):

| Picker outcome | Result on the attribute's value |
| :-- | :-- |
| Non-empty `selectionDone` for `<collection>` | References into other collections and still-selected references into `<collection>` stay in place; deselected ones are removed; newly selected `id`s append in selection order |
| Empty `selectionDone` | Unchanged |

Breaking: confirming a document picker no longer moves previously selected references of that
collection to the end of the list.

#### COMPONENTS.COMPOSITION-17 · The referenced documents in the node editor (`components/`)

As it stands, with this sentence added: the references of a `documentReference` attribute are
reorderable in place with an isolated leading drag handle (COMPONENTS.COMPOSITION-22, ordered list editing parity).

#### COMPONENTS.COMPOSITION-19 · Page editor remote commands and unified working draft (`components/`)

As it stands, with moving, duplicating, pasting, removing, and positioned adding included among the
0 ms local edits pushed onto `localHistory` and persisted atomically by `savePage`.

### New statements

#### COMPONENTS.COMPOSITION-21 · Moving, duplicating, and pasting nodes (`components/`)

All four structural operations run on the working copy of `page.contents` at 0 ms using pure tree
functions shared between client and server, push onto `localHistory`, and persist through
`savePage` (COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19):

```ts
interface SubtreeSnapshot {
  version: 1
  rootUid: string
  nodes: Record<string, {
    uid: string
    entryReference: string
    data: Record<string, { value: AttributeValue }>
  }>
}
```

| Operation | Arguments | Behavior and refusals |
| :-- | :-- | :-- |
| Move node | `{ node, parent, slot, position? }` | Detaches `node` first, then inserts at 0-based `position` (index after detach, or end); refuses root moves, cycles, missing nodes, unaccepted components, and full slots |
| Duplicate node | `{ node, parent?, slot?, position? }` | Deep-clones `node` and its subtree with fresh UUIDs; `parent` and `slot` must be given together or both omitted (defaulting to `node`'s slot at `index + 1`); refuses root or full slots |
| Paste subtree | `{ parent, slot, position?, snapshot }` | Validates `{ version: 1, rootUid, nodes }` (connected, acyclic, `<= 200` nodes, known published headers, slot `items.enum` / `maxItems`), drops removed attributes, seeds missing ones, remaps UUIDs, and inserts at `position` |
| Remove node | `{ node }` | Removes `node` and its descendant subtree; refuses root (`pages/invalid-move`) |

On `savePage` (COMPONENTS.COMPOSITION-4), the server validates the entire resulting diff against stored headers,
publications, AGENT.TOOL-11 value rules, COMPONENTS.COMPOSITION-14 reference rules, slot rules, and permissions (COMPONENTS.COMPOSITION-10).
Copying an unfinished node with empty default values succeeds locally; if any value violates AGENT.TOOL-11
(such as a non-empty `minLength` or `minItems`), the author fixes it before or on Save.

#### COMPONENTS.COMPOSITION-22 · Ordered list editing parity (`components/`)

Every ordered list attribute in the node editor (`components`, `documentReference`,
`storageResource`, and `link`) renders through one sortable list control. Each attribute instance
uses a unique drag zone `type` to prevent cross-list drops and renders a drag handle at the start
of each item:

| Capability | `components` | `documentReference` | `storageResource` | `link` |
| :-- | :-- | :-- | :-- | :-- |
| Isolated leading drag handle reorder | Yes | Yes | Yes | Yes |
| Per-item remove button | Yes (with confirm) | Yes | Yes | Yes |
| Picker preserves existing order | N/A | Yes (COMPONENTS.COMPOSITION-16) | Yes (kept files stay in place; new files append) | N/A |

In `storageResource`, the file list renders inside the attribute card beside a dedicated
`Choose files` button instead of wrapping the entire card in an anchor link. Duplicate
`{ bucket, name }` entries are ignored on merge.

#### COMPONENTS.COMPOSITION-23 · Page tree outline, breadcrumbs, and node summaries (`components/`)

Every node shown in a slot row or in the page tree outline displays its component name beside an
automatic summary subtitle. The subtitle is at most 48 characters including `…`
(`text.slice(0, 47) + '…'`) and uses the first matching rule:

| Priority | Condition | Subtitle |
| :-- | :-- | :-- |
| 1 | First `string` attribute (in header `attributeOrder`) with non-empty trimmed value | Trimmed value |
| 2 | First `text` or `markdown` attribute with non-empty text after stripping markdown syntax and collapsing whitespace | Stripped single-line text |
| 3 | First `documentReference` attribute with at least one `{ collection, id }` entry | `<collection>/<id>` of the first entry |
| 4 | None of the above | `#<first 5 chars of node.uid>` |

The page editor separates preview and editor with a resizable divider (minimum editor width is one
third). Skeleton **Tabs** toggle between **Component** (breadcrumbs and active editor) and
**Structure** (searchable outline driven by working `contents.nodes`). Slot rows show a leading drag handle, component name and summary, and **Edit**,
**Duplicate**, **Copy**, and **Delete** actions:

| Surface | Behavior |
| :-- | :-- |
| Split divider | Draggable vertical divider resizing the editor pane with the initial one-third width as minimum |
| Editor tabs | Switches the side panel between **Component** (active editor) and **Structure** (component outline) |
| Outline search input | Case-insensitive substring filter on component name or summary subtitle, keeping ancestors of matches visible |
| Component click (outline or breadcrumb) | Switches active component via shallow routing (COMPONENTS.COMPOSITION-19), keeping unsaved edits; outline click switches to **Component** tab |
| Drag component in outline | Reorders before/after siblings or drops into accepting slots via `moveNode` (gated on `pages:structure_edit`) with live drop indicators |
| Per-component menu | Offers **Add child**, **Add above**, **Add below**, **Duplicate**, **Copy**, **Paste into slot**, and **Delete** (root omits non-root actions) |
| Multi-slot targeting | When a component has several `components` slots, **Add child**, **Paste into slot**, and outline drops target each slot by attribute label |
| Clipboard | **Copy** stores `SubtreeSnapshot` in `localStorage` (working across tabs and pages) and clears on sign-out |

### Use case and scenario

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| COMPONENTS.J-10 | Organize a page's node tree | User | |

**COMPONENTS.J-10a. An author duplicates and moves a node through the tree outline.** COMPONENTS.COMPOSITION-19, COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-23.

```mermaid
sequenceDiagram
  actor A as Author
  participant T as Page tree outline
  participant S as Remote command
  participant B as Default bucket
  A->>T: choose Duplicate on Work · projects/acme, then drag into another slot (0 ms local)
  A->>T: press Ctrl+S (COMPONENTS.COMPOSITION-20)
  T->>S: savePage({ page, version, contents }) (COMPONENTS.COMPOSITION-19, COMPONENTS.COMPOSITION-21)
  S->>B: validate full tree diff, publications, and COMPONENTS.COMPOSITION-14, write entry (COMPONENTS.HISTORY-2)
  S-->>T: updated page snapshot and headers (COMPONENTS.COMPOSITION-19)
```

## Non-goals

- Author-editable per-node custom labels (`node.label` metadata in storage).
- New MCP agent tools for duplicating or pasting subtrees (`agent-access.md` stays unchanged).
- Multi-select bulk node operations in the tree outline.
- Live delegated browser-signed preview or click-to-select in the preview iframe (RFC-0072).

## Critique

**Pros**
- Closes issues #57 and #58 cleanly and brings all four ordered list attributes to full UX parity.
- Every tree operation (move, duplicate, paste, delete, add-at-position) runs at 0 ms inside the unified working draft with instant local undo/redo and atomic server validation on Save.
- Isolated `svelte-dnd-action` zone types prevent accidental cross-list drops, and stable client-side row IDs keep `Link` state intact while reordering.
- Cross-tab and cross-page copy/paste works out of the box via `localStorage` with cleanup on sign-out.

**Cons & trade-offs**
- Duplicating or pasting a node with non-default attribute values requires both `pages:structure_edit` and `pages:content_edit` on Save (prevents structure-only users from injecting arbitrary content).
- Drag-only reordering omits separate Move Up / Move Down buttons, keeping rows compact and putting a prominent drag handle at the start of every item.
- Placing the Page Tree in a dedicated tab trades off simultaneous side-by-side tree visibility for a cleaner node editing panel.

**Blindspots & missed edge cases**
- Each link row initializes its internal kind-switch draft once at mount; passing stable client-side row IDs ensures reordering moves the existing row instance instead of mis-pairing values with index keys.
- In `storageResource`, two buckets can hold the same filename, so merging keys items by `JSON.stringify([bucket, name])` and deduplicates.
- When `moveNode` reorders within the same slot, detaching first shifts indices after the original index; the tree and slot UI must compute `position` as the post-detach target index.
- If a user copies a subtree and later signs out on a shared computer, clearing the subtree clipboard key on sign-out prevents leaking page text to the next session.
- If a copied snapshot references a component that is not in `composableComponents` (unpublished or deleted), pasting is refused cleanly in the UI with a toast before mutating `workingContents`.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Pure subtree clone and paste helpers in `edits.ts`

Extend `packages/core/src/lib/script/components/page/edits.ts` (browser-safe pure module — uses only `crypto.randomUUID()` and `structuredClone`):

```ts
interface SubtreeNodeSnapshot {
  uid: string
  entryReference: string
  data: Record<string, { value: AttributeValue }>
}

interface SubtreeSnapshot {
  version: 1
  rootUid: string
  nodes: Record<string, SubtreeNodeSnapshot>
}

function duplicateNode (
  contents: Contents,
  node: string,
  headers: Headers,
  published: ReadonlySet<string>,
  target?: { parent: string, slot: string, position?: number }
): EditResult & { node?: string }

function pasteSubtree (
  contents: Contents,
  parent: string,
  slot: string,
  snapshot: unknown,
  headers: Headers,
  published: ReadonlySet<string>,
  position?: number
): EditResult & { node?: string }
```

`duplicateNode` rejects partial targets (one of `parent`/`slot` without the other) with
`pages/invalid-move`, and defaults omitted `target` to the source node's own slot at `index + 1`.
It rebuilds cloned nodes with `name` and `schema` from `headers` so client rendering works
immediately.

`pasteSubtree` checks `version === 1` and traverses strictly from `rootUid` with a visited set to
reject cycles, orphans, duplicate parents, and `> 200` nodes (`pages/invalid-subtree`). It verifies
every component is in `headers` and `published`, drops unknown attributes, and seeds missing ones
with `defaultValueOf`. Finally, it validates slot `items.enum` and `maxItems`, remaps every UID, and
returns the updated `contents` plus new `node` UID.

### Pure node summary, tree path, and clipboard helpers

Create `packages/core/src/lib/script/components/page/summary.ts`:

```ts
const MAX_SUMMARY_LENGTH = 48

function stripMarkdown (text: string): string
function summarizeNode (node: ComponentNode, attributeOrder?: string[]): string
function pathToNode (contents: PageContents, targetUid: string): ComponentNode[]
function extractSubtreeSnapshot (contents: PageContents, rootUid: string): SubtreeSnapshot | undefined
```

Create `packages/core/src/lib/script/components/page/clipboard.ts`:

```ts
const CLIPBOARD_KEY = 'genoacms:page-subtree-clipboard'
function writeSubtreeClipboard (snapshot: SubtreeSnapshot): void
function readSubtreeClipboard (): SubtreeSnapshot | undefined
function clearSubtreeClipboard (): void
```

Clear clipboard inside `packages/core/src/lib/components/Logout.svelte` on sign-out.

### Order-preserving picker merge helper

Create `packages/core/src/lib/script/components/page/listOrder.ts`:

```ts
function mergeOrderedSelection<T> (
  existing: readonly T[],
  selected: readonly T[],
  keyOf: (item: T) => string,
  isManaged?: (item: T) => boolean
): T[]
```

### `Sortable.svelte` API

```ts
interface Props<T> {
  data: Array<T>
  type: string
  item: Snippet<[T]>
  isId?: boolean
  keyOf?: (item: T, index: number) => string
  onorder: (d: Array<T>) => void
}
```

Passes `type` to `use:dragHandleZone={{ items, flipDurationMs, type }}` so zones are strictly isolated.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/components/page/edits.ts` | Add pure `duplicateNode` and `pasteSubtree` (shared between client and server). |
| `packages/core/src/lib/script/components/page/summary.ts` | New pure helpers: `summarizeNode`, `stripMarkdown`, `pathToNode`, `extractSubtreeSnapshot`. |
| `packages/core/src/lib/script/components/page/clipboard.ts` | New `localStorage` + in-memory fallback clipboard helpers for `SubtreeSnapshot`. |
| `packages/core/src/lib/script/components/page/listOrder.ts` | New pure `mergeOrderedSelection` helper for order-preserving picker updates. |
| `packages/core/src/lib/components/Logout.svelte` | Call `clearSubtreeClipboard()` on logout. |
| `packages/core/src/lib/components/Sortable.svelte` | Require unique `type` prop and add `keyOf` prop for isolated drag zones. |
| `packages/core/src/lib/components/DragHandle.svelte` | Reusable leading drag handle button using `use:dragHandle` (replaces `OrderControls.svelte`). |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/ComponentHeaderEditor.svelte` | Pass `type="component-header-attributes"` to `Sortable` so typecheck passes. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/editorState.svelte.ts` | Expose local `addChild`, `moveNode`, `removeNode`, `duplicateNode`, `pasteSubtree` helpers pushing onto `localHistory`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/PageTree.svelte` | Searchable component outline with live-validated HTML5 drag-and-drop (before/after sibling and into accepting slots), auto summaries, multi-slot submenus, per-component menu, and `onselect` callback. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/Breadcrumbs.svelte` | New breadcrumb trail from root node to active node using `pathToNode` and `summarizeNode`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/PageEditorLayout.svelte` | Integrate resizable preview/editor split divider and padded Skeleton `Tabs` switching between **Component** (breadcrumbs + editor) and **Structure**. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Components.svelte` | Pass unique `type` and Duplicate/Copy/Paste slot actions (no inline Add above/Add below on slot rows). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Subcomponent.svelte` | Place leading `DragHandle` at start of card, show `summarizeNode` subtitle (issue #58), and keep Edit/Duplicate/Copy/Delete actions. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.svelte` | Wrap list in `Sortable` with unique `type`, `keyOf`, leading `DragHandle`, and `mergeOrderedSelection` (issue #57). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/ReferencedDocument.svelte` | Render leading `DragHandle` snippet at start of row. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/StorageResource.svelte` | Replace whole-card link with `Choose files` button, `Sortable` with unique `type`, leading `DragHandle`, per-item remove, and `mergeOrderedSelection`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Links.svelte` | Track parallel stable client-side `rowIds`, wrap in `Sortable` with unique `type`, `keyOf`, leading `DragHandle`, and per-item remove. |
| `packages/core/src/lib/script/components/page/edits.test.ts` | Unit tests for `duplicateNode` and `pasteSubtree` (fresh UIDs, remapped slots, cycles, orphans, 200-node cap, partial targets, publications, `maxItems`). |
| `packages/core/src/lib/script/components/page/summary.test.ts` | Unit tests for `summarizeNode` priority order, 48-char truncation including `…`, `pathToNode`, and `extractSubtreeSnapshot`. |
| `packages/core/src/lib/script/components/page/listOrder.test.ts` | Unit tests for `mergeOrderedSelection` across single, deduplicated storage, and interleaved multi-collection lists. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts` | Unit tests verifying `savePage` enforces `pages:content_edit` + `pages:structure_edit` + `COMPONENTS.COMPOSITION-14` when persisting duplicated/pasted subtrees. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts` | Browser tests for leading drag handle reordering and order-preserving multi-collection picker confirm (issue #57). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/StorageResource.browser.test.ts` | Browser tests for `StorageResource` leading drag handle reordering, per-item remove, and order-preserving picker confirm. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Links.browser.test.ts` | Browser tests for `Links` leading drag handle reordering preserving alternate-kind state and per-item remove. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/PageTree.browser.test.ts` | Browser tests for tree outline rendering, auto summaries (issue #58), multi-slot menus, search filter, and breadcrumbs. |
| `packages/core/e2e/pages.test.ts` | E2E tests for `COMPONENTS.J-10a`: duplicate, copy/paste across pages, move, reorder references, and node summaries. |
| `.changeset/page-editor-tree-and-sorting.md` | Changeset for `@genoacms/core` tree outline, node operations, list sorting, and summaries. |

## Tests

### `packages/core/src/lib/script/components/page/edits.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-21: duplicateNode clones subtree with fresh UUIDs, rebuilds node metadata, and inserts right after source` | A `Section` holding `c1` (with nested child `g1`) and `c2` | `duplicateNode` runs on `c1` | Inserts cloned `c1'` at index 1 with fresh UIDs, remapped slot link, populated `name`/`schema`, and originals untouched |
| `COMPONENTS.COMPOSITION-21: duplicateNode refuses root, partial target, missing node, full slot, or unpublished descendant` | Page with `maxItems: 2` slot or unpublished child | `duplicateNode` runs for each invalid case | Refuses with `pages/invalid-move`, `pages/no-such-node`, `pages/slot-full`, or `pages/unpublished-component` |
| `COMPONENTS.COMPOSITION-21: pasteSubtree validates structure, version, orphans, cycles, 200-node cap, and remaps UUIDs` | Snapshots that are wrong version, cyclic, orphan, >200 nodes, or valid nested subtree | `pasteSubtree` runs on each | Refuses bad snapshots with `pages/invalid-subtree` and inserts valid subtree with remapped UIDs |

### `packages/core/src/lib/script/components/page/summary.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-23: summarizeNode follows string > text/markdown > documentReference > uid prefix and truncates to 48 chars including ellipsis` | Nodes covering all four priorities plus a 60-char string | `summarizeNode` runs on each | Picks first non-empty source, strips markdown, returns length `<= 48` ending with `…`, and falls back to `#<5-char uid>` |
| `COMPONENTS.COMPOSITION-23: pathToNode returns ancestor chain from root to target` | A 3-level nested page tree | `pathToNode` runs for leaf and unknown UID | Returns `[root, mid, leaf]` for leaf and `[]` for unknown UID |

### `packages/core/src/lib/script/components/page/listOrder.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-16, COMPONENTS.COMPOSITION-22: mergeOrderedSelection preserves interleaved order, deduplicates, and appends new selections` | Existing `[A/1, B/1, A/2]` | Picker for collection `A` confirms `[A/2, A/3]` then `[A/1, A/2, A/3]` | Returns `[B/1, A/2, A/3]` then `[A/1, B/1, A/2, A/3]` |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-10, COMPONENTS.COMPOSITION-14: savePage requires content_edit for non-default pasted nodes and db:collection:read for new references` | Working contents containing a pasted node with non-default text and a `secret` collection reference | Structure-only user or user without `db:collection:read` on `secret` calls `savePage` | Fails with 403 permission denial and writes nothing |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-16, COMPONENTS.COMPOSITION-17, COMPONENTS.COMPOSITION-22: document references render leading drag handles without arrow buttons and picker preserves interleaved order` | References `[A/1, B/1, A/2]` | Renders list, reorders via drag zone finalize, then confirms picker on `A` adding `A/3` | Shows leading drag handles without Move Up/Down buttons, emits `[B/1, A/1, A/2]` on reorder, and `[B/1, A/1, A/2, A/3]` after picker confirm |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/StorageResource.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-22: storage resources render leading drag handles, reorder, remove individually, and preserve order on picker confirm` | Two files `[b/1.png, b/2.png]` | Reorders via drag zone, removes one, then confirms picker keeping existing and adding `b/3.png` | Shows leading drag handles without Move Up/Down buttons and emits reordered, removed, and order-preserved lists |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Links.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-22, COMPONENTS.COMPOSITION-12: links render leading drag handles, reorder preserving per-row draft state, and remove individually` | Two links, second switched from local to external | Reorders via drag zone, then clicks Remove on the other | Shows leading drag handles without Move Up/Down buttons, swaps rows preserving alternate kind state, then removes row |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/PageTree.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-23: tree outline renders summaries, filters by search, shows multi-slot submenus, and navigates via breadcrumbs` | A page with two `Work` nodes referencing different documents and a multi-slot container | Renders `PageTree`, searches one document ID, opens menu on multi-slot node | Shows distinct `Work` subtitles (issue #58), filters with ancestors, and lists each slot |

### `packages/core/e2e/pages.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.J-10a, COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-22, COMPONENTS.COMPOSITION-23: duplicate, copy/paste across pages, move, reorder references, and view summaries` | Two pages with `Section` and `Work` components | Duplicates a `Work` node, moves it, saves, copies and pastes to second page, saves, reorders references, and verifies summaries | Every operation persists, survives reload, and undo reverts each step cleanly |

## Steps

1. Baseline: record current `pnpm --filter @genoacms/core run test:unit`, `check`, and `lint` counts.
2. Tests: write the unit, browser, and e2e tests above from Specification as expected failures and commit before the code.
3. Implementation: implement `edits.ts`, `summary.ts`, `clipboard.ts`, `listOrder.ts`, `Logout.svelte`, `Sortable.svelte`, tree outline, breadcrumbs, move modal, and list editor updates; remove expected-failure markers without altering assertions.
4. Run Verification, update `docs/architecture/components/` to current (removing `State: new (RFC-0071)`), and set `status: auditing` with `commits`.
5. Audit: run a falsification audit on every added/changed statement and scenario `COMPONENTS.J-10a`; fix any findings by amending this RFC, then set `status: implemented` with `audit`.

## Verification

```bash
pnpm --filter @genoacms/core run test:unit
# expected: all unit and browser tests pass

pnpm --filter @genoacms/core run check
# expected: 0 errors, 0 warnings

pnpm --filter @genoacms/core run lint
# expected: 0 errors

GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/pages.test.ts
# expected: all e2e tests pass

pnpm run docs:check
# expected: 0 error(s)
```

Run a falsification audit on each statement added or changed, and a scenario audit on `COMPONENTS.J-10a`
(WORKFLOW §6.3), by an agent that did not write the code. Record the audit as a Verification entry
and name it in `audit`. Until the audit finds nothing open, this RFC stays `auditing` and its
findings are fixed by amending it (WORKFLOW §8.2).
