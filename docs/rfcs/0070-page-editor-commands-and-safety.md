---
type: rfc
number: 70
title: Page editor unified working draft, remote commands, and editing safety
status: auditing
commits: [2f8b37a6, 52b315c8, 7611f15f, 0402b88f]
audit: []
depends: [69]
architecture: [architecture/components/README.md, architecture/activity.md]
changes: [COMPONENTS.HISTORY-2 compatible, COMPONENTS.COMPOSITION-3 compatible, COMPONENTS.COMPOSITION-4 breaking, COMPONENTS.COMPOSITION-5 breaking, COMPONENTS.COMPOSITION-6 breaking, COMPONENTS.COMPOSITION-7 breaking, COMPONENTS.COMPOSITION-10 compatible, COMPONENTS.COMPOSITION-13 compatible, COMPONENTS.COMPOSITION-14 compatible, COMPONENTS.COMPOSITION-15 compatible, COMPONENTS.COMPOSITION-16 compatible, COMPONENTS.COMPOSITION-17 compatible, COMPONENTS.COMPOSITION-18 breaking, COMPONENTS.COMPOSITION-19 added, COMPONENTS.COMPOSITION-20 added, COMPONENTS.PREVIEW-5 compatible, ACTIVITY.RECORD-1 compatible]
commit-subject: "feat(core): unified page working draft, remote commands, and editing safety (RFC-0070)"
---

# RFC-0070: Page editor unified working draft, remote commands, and editing safety

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

The page editor now keeps one unified in-memory working draft of the page where typing, adding,
removing, and reordering children all happen at 0 ms latency. Saves commit atomically through typed
remote commands while keeping `alertPending`. Switching nodes uses shallow routing with lazy
referenced-document queries and never discards unsaved work. Leaving the page guards unsaved
changes, shortcuts save or undo/redo, Build flags unpublished changes, and internal link pickers
receive the page list (fixing COMPONENTS.F-37). A command of the preview URL or webhook dialogs that throws now
says why (fixing COMPONENTS.F-49, found by the audit COMPONENTS.S-5).

Implements `components/` COMPONENTS.U-22 (page editor speed and safety), with COMPONENTS.D-37 (unified working draft
and remote commands), COMPONENTS.D-38 (shallow client-side node switching), and COMPONENTS.D-39 (exit guard, shortcuts,
and build status).

```ts
// before: deleting/reordering mutated local state while adding wrote to server (split-brain bug),
// and saving took 3 round trips (POST ?/update -> invalidate layout -> savedPageDraft)

// after: all edits mutate the working draft at 0 ms; Save sends 1 atomic remote command
const answer = await savePage({ page: 'home', version, contents: workingContents })
// answer: { ok: true, version, page, componentSchemas, canUndo, canRedo, built }
```

## Specification

This RFC adds COMPONENTS.COMPOSITION-19 (page editor remote commands and unified working draft) and COMPONENTS.COMPOSITION-20 (unsaved
changes guard, keyboard shortcuts, and build status) to `components/`. It also adds scenario COMPONENTS.J-5e
and updates COMPONENTS.J-5b, COMPONENTS.J-5c, and COMPONENTS.J-5d when implemented. It amends COMPONENTS.HISTORY-2 (conditional saves), COMPONENTS.COMPOSITION-3
(opening a page), COMPONENTS.COMPOSITION-4 (editing a node), COMPONENTS.COMPOSITION-5 (adding a child node), COMPONENTS.COMPOSITION-6 (preview URL), and
COMPONENTS.COMPOSITION-7 (undo and redo). It also amends COMPONENTS.COMPOSITION-10 (page permissions), COMPONENTS.COMPOSITION-13 (reading once), COMPONENTS.COMPOSITION-14
(document references), COMPONENTS.COMPOSITION-15 (referenced documents), COMPONENTS.COMPOSITION-16 (picking documents), COMPONENTS.COMPOSITION-17
(referenced documents UI), COMPONENTS.COMPOSITION-18 (webhook URLs), COMPONENTS.PREVIEW-5 (build record), and `activity.md` ACTIVITY.RECORD-1
(what is recorded).

### Amended statements

#### COMPONENTS.HISTORY-2 · Saves are conditional (`components/`)

As it stands, with this note: page editor remote commands (`savePage`, `buildPage`, `undoPage`,
`redoPage`, `setPreviewURL`, `setWebhookURLs`) carry `version` and return
`{ ok: false, status: 409, reason }` on conflict.

#### COMPONENTS.COMPOSITION-3 · Opening a page (`components/`)

As it stands, with this paragraph added:

Once `/components/pages/<name>/<nodeUid>` has opened, navigating to another `nodeUid` of the same
page uses shallow routing without re-running the page layout load or discarding unsaved edits. An
unknown `nodeUid` falls back to `rootNodeUid`.

#### COMPONENTS.COMPOSITION-4 · Editing a node (`components/`)

Replaces the form actions `update` and `updateAndGenerateTree` with the remote commands `savePage`
and `buildPage` (COMPONENTS.COMPOSITION-19, remote commands). Both accept `{ page, version, contents }`; missing
inputs return `{ ok: false, status: 400, reason: 'no-diff' }`.

The server checks `version` against the stored entry's current version first so stale saves always
answer 409 (`conflict/modified-since`) before diffing or checking permissions. For `buildPage`, the
server also requires `pages:content_edit` and `pages:publish` before writing the entry.

The server then validates `contents` against the stored entry before reading any new headers:
- `contents` must be an acyclic single-parent tree rooted at `stored.contents.rootNodeUid` with at
  most 200 newly added nodes (`pages/invalid-contents`).
- Every entry must satisfy `nodes[key].uid === key`. Existing node UIDs must keep their stored
  `entryReference`. Every new node UID must be a UUID, and its `entryReference` a component
  identifier (COMPONENTS.CATALOG-16) of at most 128 characters (`pages/invalid-contents`).
- The refusal of a new node ends in `<key>: a new node needs a uuid` or in
  `<key>: a new node needs a component identifier`.
- For every changed attribute value on an existing node, AGENT.TOOL-11 (setting values) and COMPONENTS.COMPOSITION-14
  (document references) apply; any changed non-slot value requires `pages:content_edit`.
- For every newly added node, its component must be stored and published
  (`pages/unpublished-component`).
- Attributes on a newly added node whose value equals its schema default skip AGENT.TOOL-11 (allowing
  unfinished nodes to be saved, matching existing add-node behavior). Non-default values run AGENT.TOOL-11
  and COMPONENTS.COMPOSITION-14 and require `pages:content_edit` plus `pages:structure_edit`.
- Slot `items.enum` and `maxItems` are checked only on slots that gained at least one child
  compared to `stored` (including added and moved nodes), so older tightened headers do not block
  unrelated edits.
- Any added, removed, moved, or reordered node requires `pages:structure_edit`.
- Removed nodes leave the page with their entire descendant subtrees.

On success, the server records one history step (COMPONENTS.HISTORY-1), writes conditionally on `version` (COMPONENTS.HISTORY-2),
rebuilds nodes from current headers (COMPONENTS.COMPOSITION-3), and returns the snapshot of COMPONENTS.COMPOSITION-19 (remote commands).
`buildPage` also includes `webhooks` (COMPONENTS.TREE-6, building tells webhooks) so the editor displays any
failed-webhook warning. When `buildPage` writes the entry and building fails (slot under minimum, deleted internal link,
signing error, or storage failure), it returns `{ ok: false, status: 400, reason, saved }`. The
`saved` snapshot lets the client advance `version` and avoid a false 409 on the next save.

Breaking: the form actions `update` and `updateAndGenerateTree` on
`/components/pages/<name>/<nodeUid>` are removed.

#### COMPONENTS.COMPOSITION-5 · Adding a child node (`components/`)

Removes the `addChildNode` form action on `/components/pages/<name>/<nodeUid>`. Adding a child
creates a node hydrated with `name` and `schema` from the component's header defaults and inserts
it locally at 0 ms (COMPONENTS.COMPOSITION-19). Removing a child removes the node and its entire descendant subtree
from the working copy (never leaving orphans). Both persist atomically on `savePage` (COMPONENTS.COMPOSITION-4).

Breaking: the form action `addChildNode` on `/components/pages/<name>/<nodeUid>` is removed.

#### COMPONENTS.COMPOSITION-6 · The preview URL and files (`components/`)

Replaces the form action `changePreviewURL` with the remote command `setPreviewURL` accepting
`{ page, version, value }`. URL validation, COMPONENTS.D-15 raw-node preservation, and conditional writes
without history steps are unchanged. On success, it returns `{ ok: true, version, previewURL }` and
updates only `version` and `previewURL` in client state without touching `workingContents` or
`dirty`.

Breaking: the form action `changePreviewURL` on `/components/pages/<name>/<nodeUid>` is removed.

#### COMPONENTS.COMPOSITION-7 · Undoing and redoing a page (`components/`)

Replaces the form actions `undo` and `redo` with remote commands `undoPage` and `redoPage`, each
accepting `{ page, version }`. History stepping (COMPONENTS.HISTORY-1), dual edit permissions (COMPONENTS.COMPOSITION-10), and
conditional writes (COMPONENTS.HISTORY-2) are unchanged. On success, each rebuilds nodes from headers (COMPONENTS.COMPOSITION-3) and
returns the snapshot of COMPONENTS.COMPOSITION-19 (remote commands).

Breaking: the form actions `undo` and `redo` on `/components/pages/<name>/<nodeUid>` are removed.

#### COMPONENTS.COMPOSITION-10 · Page permissions (`components/`)

As it stands, with this clarification for whole-page saves (COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19):
- Adding default-valued nodes, removing, moving, or reordering requires `pages:structure_edit`.
- Editing attribute values or introducing new nodes with non-default values requires
  `pages:content_edit` (plus `pages:structure_edit` if structure also changed).
- Saving contents that change nothing requires `pages:content_edit` or `pages:structure_edit`.
- Introducing any `documentReference` on a new node or adding one to an existing node requires
  `db:collection:read` on that collection (COMPONENTS.COMPOSITION-14).

#### COMPONENTS.COMPOSITION-13 · Opening a page reads each object once (`components/`)

As it stands, with this addition: the layout load also returns `built` (COMPONENTS.PREVIEW-5), `readableCollections`
(COMPONENTS.COMPOSITION-16), and `pages` (all entry names for COMPONENTS.COMPOSITION-12 internal links, fixing COMPONENTS.F-37) in parallel with
opening the entry. An unreadable or absent build record reads as `built: false` without failing page
open. Subsequent edits inside the editor never re-run the layout load or re-list
`composableComponents`.

#### COMPONENTS.COMPOSITION-14 · Saving document references (`components/`)

As it stands, with this clarification: on a whole-page save (COMPONENTS.COMPOSITION-4), every reference on a newly
added node counts as a new reference and is checked under COMPONENTS.COMPOSITION-14.

#### COMPONENTS.COMPOSITION-15 · Reading the referenced documents (`components/`)

As it stands, with this addition: switching to another node in the editor fetches stored referenced
documents lazily via the remote query `nodeReferencedDocuments({ page, nodeUid, version })` only
when that node holds `documentReference` attributes. The server reads the stored entry's node
(ignoring client values), requires `pages:read` alone, and returns `ReferencedDocument[]`.

#### COMPONENTS.COMPOSITION-16 · Picking documents (`components/`)

As it stands, with this clarification: the layout load also returns `readableCollections` in
catalog order. The editor computes pickable collections per attribute by filtering
`readableCollections` against `enum`, so client-side node switches always show the right
`Choose from <collection>` buttons.

#### COMPONENTS.COMPOSITION-17 · The referenced documents in the node editor (`components/`)

As it stands, with this note. References not yet saved, on a stored node or on an added one, read
through `pickedDocument` (the user's own collection permissions), while saved references read
through `nodeReferencedDocuments` (COMPONENTS.COMPOSITION-15).

#### COMPONENTS.COMPOSITION-18 · A page's webhook URLs (`components/`)

Replaces the form action `changeWebhookURLs` with the remote command `setWebhookURLs` accepting
`{ page, version, urls }`. Policy validation, `pages:publish` gating, raw-node preservation, and
conditional writes without history steps are unchanged. On success, it returns
`{ ok: true, version, webhookURLs }` without touching `workingContents` or `dirty`.

Breaking: the form action `changeWebhookURLs` on `/components/pages/<name>/<nodeUid>` is removed.

#### COMPONENTS.PREVIEW-5 · The build record (`components/`)

As it stands, with this clarification: the layout load (COMPONENTS.COMPOSITION-13) and page mutation commands (COMPONENTS.COMPOSITION-19)
also read the build record to compute `built: boolean` for the Build button status (COMPONENTS.COMPOSITION-20). If
writing the build record fails during `buildPage`, `built` is reported as `false`.

#### ACTIVITY.RECORD-1 · What is recorded (`activity.md`)

Amends the `page.edit` row for whole-page saves from the page editor (COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19):
- On `succeeded`: records `{ page, [nodes] }` with the sorted UIDs of every added, changed, moved,
  or removed node (omitting `nodes` if empty). A node put in another slot is moved, also when its parent
  stays the same.
- On `failed`: records `{ page }`.
- Single-node MCP tools (AGENT.TOOL-10, AGENT.TOOL-11, AGENT.TOOL-12, AGENT.TOOL-13) keep `{ page, node }`.

### New statements

#### COMPONENTS.COMPOSITION-19 · Page editor remote commands and unified working draft (`components/`)

```ts
interface PageSnapshot {
  version: string
  page: PageEntry                        // history: [], future: [], webhookURLs gated by COMPONENTS.COMPOSITION-18
  componentSchemas: ComponentHeader[]    // headers for every component on `page` (COMPONENTS.COMPOSITION-3)
  canUndo: boolean
  canRedo: boolean
  built: boolean                         // COMPONENTS.PREVIEW-5
}

type PageMutationAnswer<Extra = Record<string, never>> =
  | ({ ok: true } & PageSnapshot & Extra)
  | { ok: false, status: 400 | 404 | 409, reason: string, saved?: PageSnapshot }
// `buildPage` uses Extra = { webhooks: DeliveryOutcome } (COMPONENTS.TREE-6)
```

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Local edit (text, add, remove, reorder) | Any edit in editor | Clones and mutates `workingContents` in `$state.raw` at 0 ms; pushes previous snapshot onto `localHistory` (coalescing typing on one attribute within 1000 ms, capped at 50) and clears `localFuture` |
| `savePage` or `buildPage` succeeds | Command returns `ok: true` | Replaces `savedPage`, `workingContents`, `version`, `componentSchemas`, `canUndo`, `canRedo`, `built`; clears `localHistory`/`localFuture`, bumps `revision`, and shows COMPONENTS.TREE-6 webhook warning when present |
| `buildPage` writes entry then fails build | Command returns `ok: false` with `saved` | Applies `saved` to client state so `version` advances, clears local history, bumps `revision`, and shows build refusal toast |
| Command throws 403 or server error | Permission denial or transport error | Closes `alertPending`, shows error toast with the server message, and preserves `workingContents` |
| `setPreviewURL` or `setWebhookURLs` succeeds | Command returns `ok: true` | Updates `version` and `previewURL` or `webhookURLs` only; preserves `workingContents`, `localHistory`, `revision`, and `dirty` |
| Command running | Any remote command in flight | Shows `alertPending` and always closes it before inspecting the result |
| Active node absent after undo or redo | `workingContents.nodes` lacks active `nodeUid` | Switches active node to `workingContents.rootNodeUid` via shallow `replace` |
| Composable components catalog | Any mutation after page open | Reuses catalog loaded on page open; merges its headers into `componentSchemas` |

#### COMPONENTS.COMPOSITION-20 · Unsaved changes guard, keyboard shortcuts, and build status (`components/`)

`dirty` is derived by comparing canonical JSON of `workingContents` (node UIDs, `entryReference`,
and attribute values) against `savedPage.contents`.

| Trigger | Condition | Outcome |
| :-- | :-- | :-- |
| Leave `/components/pages/<name>` or close tab | `dirty` is `true` | `UnsavedChangesGuard` prompts before discarding unsaved edits; navigations whose destination stays on the same `pageName` are exempted |
| Switch to another node on the same page | Any | Updates URL via shallow routing (`goto(url, { shallow: true })`) while preserving `workingContents` with no prompt |
| `Ctrl+S` or `Cmd+S` | Not busy; user holds `pages:content_edit` or `pages:structure_edit` | Prevents browser save dialog and calls `savePage` |
| `Ctrl+Z` or `Cmd+Z` | Not busy; focus outside text inputs; when `dirty`, `localHistory` non-empty; when clean, `canUndo` with both edit permissions | Pops `localHistory` when `dirty` (0 ms); calls `undoPage` only when `dirty` is `false` |
| `Ctrl+Shift+Z`, `Cmd+Shift+Z`, or `Ctrl+Y` | Not busy; focus outside text inputs; when `dirty`, `localFuture` non-empty; when clean, `canRedo` with both edit permissions | Pops `localFuture` when `dirty` (0 ms); calls `redoPage` only when `dirty` is `false` |
| Undo / Redo buttons | User holds `pages:content_edit` or `pages:structure_edit` | Rendered for either edit role; enabled by the same `dirty`/local vs clean/server rules so server undo/redo never discards unsaved work |
| Save button | User holds `pages:content_edit` or `pages:structure_edit` | Rendered for either edit role; displays dirty badge (`data-dirty="true"`) when `dirty` |
| Build button | `built` is `false` (COMPONENTS.PREVIEW-5) | Displays unpublished-changes badge (`data-unpublished="true"`) |

A text input for shortcut gating is any `INPUT`, `TEXTAREA`, `SELECT`, `[contenteditable]`, or
`.cm-content` element.

### Scenario

**COMPONENTS.J-5e. An author edits a working page draft across nodes and saves in one round trip.** COMPONENTS.COMPOSITION-3,
COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, COMPONENTS.COMPOSITION-20.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Page editor
  participant S as Remote command
  participant B as Default bucket
  A->>E: remove a child, add a child, switch nodes, edit text (0 ms local)
  A->>E: press Ctrl+S (COMPONENTS.COMPOSITION-20)
  E->>E: show alertPending
  E->>S: savePage({ page, version, contents }) (COMPONENTS.COMPOSITION-19)
  S->>B: validate diff, permissions, and publications, write conditionally (COMPONENTS.HISTORY-2)
  S-->>E: { ok: true, version, page, componentSchemas, canUndo, canRedo, built } (COMPONENTS.COMPOSITION-19)
  E->>E: close alertPending, update state in place
```

## Non-goals

- Changing the storage contract's `uploadObject` to return a version (tracked separately as COMPONENTS.F-21).
- Removing the `alertPending` progress overlay during server commands.
- Tree outline, move/duplicate/paste UI, list sorting parity, and node summaries (RFC-0071).
- Replacing `savedPageDraft` with browser-signed delegated preview grants (RFC-0072; under RFC-0070
  `PreviewFrame` still reacts to `version` changes via `savedPageDraft`).
- Changing MCP agent tools or `/components/pages` page creation and deletion actions.

## Critique

**Pros**
- Eliminates the remove-without-saving-then-add split-brain bug permanently by putting every content and structural edit on one unified working copy.
- Makes adding, removing, reordering, node switching, and unsaved undo/redo instantaneous (0 ms), and cuts saving from three sequential round trips to one.
- Fixes COMPONENTS.F-37 (empty internal link picker) and guarantees newly added components never crash `ComponentNode` or fail inline rebuilds.
- Keeps `PreviewFrame` decoupled from `savePage` so RFC-0072 can replace `savedPageDraft` cleanly without dual-clock conflicts.

**Cons & trade-offs**
- Validating a whole `PageContents` diff on `savePage` is more logic than single-node `applyNodeEdit`, though it reuses existing helpers (`checkValue`, `referenceEdit`, `acceptanceRefusal`).
- Removing the per-node form actions is breaking for direct POST callers and requires migrating existing action tests to remote command tests.

**Blindspots & missed edge cases**
- Holding `savedPage` in a deep `$state` proxy would let typing mutate the saved baseline and break `dirty` detection; `savedPage` and `workingContents` MUST use `$state.raw` with cloned working updates.
- In SvelteKit 3.1.1, `pushState` is deprecated in favor of `goto(url, { shallow: true })`, and `page.shallow?.params?.nodeUid` carries the shallow target; browser Back across shallow entries updates `page.shallow` without losing `workingContents`.
- `PermissionGate` treats an array as logical AND, so the Save button MUST check `isPermitted(ctx, 'pages:content_edit') || isPermitted(ctx, 'pages:structure_edit')` rather than passing an array.
- A `contents` snapshot can name a component that was deleted concurrently or never published. The server checks the uids of new nodes, their component identifiers (COMPONENTS.CATALOG-16) and the node cap before it reads storage. Only then does it refuse with `pages/unpublished-component`.
- `buildPage` can write the entry and then fail building (`pages/slot-under-minimum`); returning `saved` inside the failure payload guarantees the client updates its `version` and never hits a false 409 on the next save.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Whole-page diff validator and hydration helper in `edits.ts`

Add `hydrateNode`, `precheckSubmittedContents`, and `applyPageContentsEdit` in `packages/core/src/lib/script/components/page/edits.ts`:

```ts
const MAX_ADDED_NODES_PER_SAVE = 200
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REFERENCE_PATTERN = /^[\w-]{1,128}$/

function hydrateNode (node: ComponentNode<boolean>, header: ComponentHeader): ComponentNode

interface ContentsPrecheck {
  ok: true
  rootNodeUid: string
  addedComponentUids: string[]
  nodes: Record<string, { uid: string, entryReference: string, values: Record<string, unknown> }>
}

function precheckSubmittedContents (
  storedRootUid: string,
  storedNodes: Record<string, ComponentNode<boolean>>,
  submitted: unknown
): ContentsPrecheck | Refusal

interface ContentsEditOutcome extends NodeEditOutcome {
  changedNodeUids: string[]
}

function applyPageContentsEdit (
  stored: Contents,
  checked: ContentsPrecheck,
  headers: Headers,
  published: ReadonlySet<string>
): EditResult & ContentsEditOutcome
```

`precheckSubmittedContents` runs **before** any storage header reads. It checks plain object shape,
`rootNodeUid === storedRootUid`, `nodes[key].uid === key`, and unchanged `entryReference` on
existing UIDs. It also enforces UUID format for new UIDs, `REFERENCE_PATTERN` for the
`entryReference` of new nodes, an acyclic single-parent tree with zero orphans, and at most
`MAX_ADDED_NODES_PER_SAVE` new nodes.

`applyPageContentsEdit` checks:
- Every new node's `entryReference` is in `published` (`pages/unpublished-component`) and has a header.
- Slot `items.enum` and `maxItems` are checked **only** for slots that gained at least one child compared to `stored` (including newly added and moved nodes).
- Existing node attribute values: unchanged values skip checks (`COMPONENTS.D-24`); changed values run `applyValueEdit` and set `outcome.content = true`.
- New node attribute values: missing attributes seed from `defaultValueOf` and extra attributes drop. Values equal to `defaultValueOf` skip `AGENT.TOOL-11`; non-default values run `checkedValue` (`AGENT.TOOL-11` + `COMPONENTS.COMPOSITION-14`), collect `addedReferences`, and set `outcome.content = true`.
- Structural diff (`stored` vs `next` node set or any slot order) sets `outcome.structure = true`.
- `changedNodeUids` collects sorted UIDs of all added, changed, moved, or removed nodes for `ACTIVITY.RECORD-1`.

### Rebuilt snapshot helper in `page.server.ts` and `user.server.ts`

In `packages/core/src/lib/script/components/page/page.server.ts`:
- `applyPageEdit` rebuilds `saved` via `deserializePageEntry(serializePageEntry(saved), readHeader)` (reusing `readHeader` cache) and returns `headers` alongside `{ version, result, page, readHeader }`.
- `recordBuild` returns `boolean` (`true` when `writeBuildRecord` succeeded, `false` when it logged a warning) so `generateReadablePageTree` returns `{ webhooks, built: boolean }`.
- `isPageBuilt(page)` catches unreadable build records and returns `false`.

In `packages/core/src/lib/script/components/page/user.server.ts`:
- Add `saveUserPageContents(ctx, name, version, submitted)` recorded with `page.edit` (`{ page, nodes }` on success, `{ page }` on failure). It reads the entry first, checks `currentVersion !== version` to throw 409 **before** diffing or checking permissions, then validates, writes conditionally, and returns `{ version, page, headers, readHeader }`.
- Add `buildUserPageContents(ctx, name, version, submitted)` that demands `pages:content_edit` and `pages:publish` **before** calling `saveUserPageContents`, then runs `generateUserReadablePageTree` inside `try/catch` so any build failure returns `{ saved, buildError }`.
- Update `stepUserPage` to return `{ version, page, headers }`.
- Register `saveUserPageContents` and `buildUserPageContents` in `packages/core/evidence/permissionMatrix.ts` and `permissionMatrix.test.ts`.

### Client editor state rune and read-only attribute editors

Create `packages/core/src/routes/(admin)/components/pages/[pageName]/editorState.svelte.ts`:

```ts
const MAX_LOCAL_HISTORY = 50
const TYPING_COALESCE_MS = 1000

class PageEditorState {
  savedPage = $state.raw<PageEntry>(...)
  workingContents = $state.raw<PageContents>(...)
  componentSchemas = $state.raw<Record<string, ComponentHeader>>(...)
  version = $state<string>(...)
  canUndo = $state<boolean>(...)
  canRedo = $state<boolean>(...)
  built = $state<boolean>(...)
  isBusy = $state<boolean>(false)
  revision = $state<number>(0)
  localHistory = $state.raw<PageContents[]>([])
  localFuture = $state.raw<PageContents[]>([])

  readonly dirty: boolean

  mutateWorking (next: PageContents, coalesceKey?: string): void
  addChild (parentUid: string, slotUid: string, header: ComponentHeader, position?: number): string | undefined
  removeNode (uid: string): void
  undoLocal (): boolean
  redoLocal (): boolean
  applySnapshot (snapshot: PageSnapshot): void
  applyPreviewURL (version: string, previewURL: string): void
  applyWebhookURLs (version: string, webhookURLs: string[]): void
  mergeSchemas (headers: ComponentHeader[]): void
}
```

Every attribute editor (`String`, `Text`, `Number`, `Boolean`, `Markdown`, `StorageResource`, `Links`, `Link`, `DocumentReference`, `Components`) treats `data.value` as read-only and emits plain non-proxied values via `onvalue` (no `bind:value={data.value}`, no direct mutation). `<NodeEditor>` is keyed on `${activeNodeUid}:${editorState.revision}` so `undoLocal`, `redoLocal`, and `applySnapshot` remount editors with fresh values without breaking focus during typing.

`UnsavedChangesGuard.svelte` adds optional `shouldGuard?: (navigation: BeforeNavigate) => boolean` (default `() => true`). `[pageName]/+layout.svelte` passes `shouldGuard={nav => nav.to?.route.id !== '/(admin)/components/pages/[pageName]/[nodeUid]' || nav.to?.params?.pageName !== pageName}`.

Active node UID is derived in `+layout.svelte` from `page.shallow?.params?.nodeUid ?? page.params.nodeUid` (falling back to `workingContents.rootNodeUid`). Node switching calls `goto(\`/components/pages/${pageName}/${uid}\`, { shallow: true })`.

### Remote commands module

Create `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.ts` exporting `savePage`, `buildPage`, `setPreviewURL`, `setWebhookURLs`, `undoPage`, `redoPage` (`command`), and `nodeReferencedDocuments` (`query`, accepting `{ page, nodeUid, version }`).

`editorCommands.ts` runs every remote command through `attempt`, which shows `<fallback>: <message>` as an error toast when the command throws. The fallbacks of `savePreviewURL` and `saveWebhookURLs` are `Edit failed` and `Webhook URLs not saved`.

### Shortcut helper

Create `packages/core/src/routes/(admin)/components/pages/[pageName]/shortcuts.ts`:

```ts
function isEditableTarget (target: EventTarget | null): boolean
function matchEditorShortcut (event: KeyboardEvent): 'save' | 'undo' | 'redo' | undefined
```

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/components/UnsavedChangesGuard.svelte` | Add optional `shouldGuard` predicate so same-page shallow navigations do not prompt. |
| `packages/core/src/lib/script/components/page/edits.ts` | Add `hydrateNode`, `precheckSubmittedContents`, and `applyPageContentsEdit`. |
| `packages/core/src/lib/script/components/page/page.server.ts` | Rebuild saved page nodes from headers in `applyPageEdit`, return `headers` and `built` from `generateReadablePageTree`, add `isPageBuilt`. |
| `packages/core/src/lib/script/components/page/user.server.ts` | Add `saveUserPageContents` and `buildUserPageContents`; return `{ version, page, headers }` from `stepUserPage`. |
| `packages/core/src/lib/script/components/page/editorData.ts` | Remove unused invalidation token once no page editor file calls `invalidate(pageEditorData)`. |
| `packages/core/evidence/permissionMatrix.ts` | Register `saveUserPageContents` and `buildUserPageContents` permission coverage. |
| `packages/core/evidence/permissionMatrix.test.ts` | Update permission matrix test for `saveUserPageContents` and `buildUserPageContents`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.server.ts` | Return `built`, `readableCollections`, and `pages` (fixing COMPONENTS.F-37) in parallel with opening the page. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.ts` | New remote commands (`savePage`, `buildPage`, `setPreviewURL`, `setWebhookURLs`, `undoPage`, `redoPage`) and `nodeReferencedDocuments` query. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/editorState.svelte.ts` | New `PageEditorState` context rune with `$state.raw` snapshots, coalesced capped local undo/redo, `revision`, and schema cache. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/shortcuts.ts` | Pure shortcut matcher and editable-target guard. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/editorCommands.ts` | **Audit amendment.** `savePreviewURL` and `saveWebhookURLs` show why a command threw (COMPONENTS.F-49). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/editorCommands.test.ts` | **Audit amendment.** New unit test of a command that throws (COMPONENTS.F-49). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/editorState.browser.test.ts` | **Audit amendment.** New test of the local undo steps. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.svelte` | Provide `PageEditorState`, shallow active-node routing, `UnsavedChangesGuard` with same-page exemption, shortcuts, and top-panel commands. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/SavePageContents.svelte` | Trigger `savePage`, show for either edit role, render dirty badge (`data-dirty`). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/Build.svelte` | Trigger `buildPage`, display COMPONENTS.TREE-6 webhook warnings, render unpublished-changes badge (`data-unpublished`). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/Undo.svelte` | Migrate to Svelte 5 `$props`; visible to either edit role; pop local undo when dirty, else call `undoPage` when clean. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/Redo.svelte` | Migrate to Svelte 5 `$props`; visible to either edit role; pop local redo when dirty, else call `redoPage` when clean. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/UpdatePreviewURL.svelte` | Call `setPreviewURL` and update `version` + `previewURL` only. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/UpdateWebhookURLs.svelte` | Call `setWebhookURLs` and update `version` + `webhookURLs` only. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/+page.server.ts` | Remove migrated form actions; keep `load` for initial SSR deep link. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/+page.svelte` | Render `NodeEditor` keyed on `${activeNodeUid}:${editorState.revision}`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/NodeEditor.svelte` | Remove hidden `<form>` tags; edit `workingContents` immutably through `PageEditorState`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/ComponentNode.svelte` | Look up `componentHeader` in `editorState.componentSchemas`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/Attribute.svelte` | Pass read-only attribute value and plain-value update callback. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/String.svelte` | Emit plain value via `onvalue` instead of `bind:value={data.value}`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Text.svelte` | Emit plain value via `onvalue` instead of `bind:value={data.value}`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Number.svelte` | Emit plain value via `onvalue` instead of `bind:value={data.value}`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Boolean.svelte` | Emit plain value via `onvalue` without mutating `data.value`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Markdown.svelte` | Emit plain value via `onvalue` without mutating `data.value`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/StorageResource.svelte` | Emit plain cloned array via `onvalue` without mutating `data.value`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Links.svelte` | Emit plain cloned array (never `$state` proxy) via `onvalue`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Link.svelte` | Emit plain cloned link object via `onvalue`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Components.svelte` | Call `editorState.addChild` (hydrating node) and `editorState.removeNode` (removing subtree) without mutating `data.value`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Subcomponent.svelte` | Navigate via shallow routing `goto(url, { shallow: true })`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.svelte` | Compute pickable collections from `readableCollections` + `enum`, load stored docs via `nodeReferencedDocuments({ page, nodeUid, version })`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Components.browser.test.ts` | Update mocks for `PageEditorState` and local `addChild`/`removeNode`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts` | Update mocks for `readableCollections` and `nodeReferencedDocuments`. |
| `packages/core/src/lib/script/components/page/edits.test.ts` | Unit tests for `hydrateNode`, `precheckSubmittedContents`, and `applyPageContentsEdit`. |
| `packages/core/src/lib/script/components/page/user.server.test.ts` | Unit tests for `saveUserPageContents`, `buildUserPageContents`, stale-version 409-before-diff, and `stepUserPage`. |
| `packages/core/src/lib/script/activity/services.server.test.ts` | Verify `saveUserPageContents` records `page.edit` with `{ page, nodes }` on success and `{ page }` on failure (ACTIVITY.RECORD-1). |
| `packages/core/src/lib/script/components/page/pages.test.ts` | Update tests touching layout load (`built`, `readableCollections`, `pages`). |
| `packages/core/src/lib/script/components/layout.test.ts` | Update references to removed node form actions if any. |
| `packages/core/src/lib/script/components/permissions.test.ts` | Update references from node form actions to remote commands. |
| `packages/core/src/lib/script/components/conflict.test.ts` | Update any node action conflict test to `page.remote.ts`. |
| `packages/core/src/lib/script/activity/denials.server.test.ts` | Update any node action denial test to `page.remote.ts`. |
| `packages/core/src/routes/(admin)/components/pages/actions.test.ts` | Keep `createPage`/`deleteSelected` tests; remove migrated node action tests. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts` | Unit tests for all remote commands, `saved` on any build failure, `webhooks`, and `nodeReferencedDocuments`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/shortcuts.browser.test.ts` | Browser tests for shortcut matching, editable-target suppression, and dirty-state redo gating. |
| `packages/core/e2e/pages.test.ts` | E2E tests for `COMPONENTS.J-5e`: remove-then-add on `maxItems: 1`, multi-node edit + single save, local+server undo/redo safety, exit guard, shortcuts, Build badge, and COMPONENTS.F-37 link picker. |
| `packages/core/e2e/webhooks.test.ts` | Verify `setWebhookURLs` preserves dirty working edits and `buildPage` displays webhook warnings. |
| `.changeset/page-editor-working-draft.md` | Changeset for `@genoacms/core` breaking form-action removal and working-draft editor. |

## Tests

### `packages/core/src/lib/script/components/page/edits.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19: precheckSubmittedContents rejects cycles, orphans, >200 added nodes, key mismatch, swapped entryReference, and non-UUID new uids` | Cyclic, orphan, oversized, key-mismatched, swapped-component, and non-UUID `contents` | `precheckSubmittedContents` runs on each | Refuses every invalid shape with `pages/invalid-contents` before reading headers |
| `COMPONENTS.COMPOSITION-4, COMPONENTS.CATALOG-16: a new node may name a component whose identifier is not a UUID, and no other text` | A new node with a UUID | Its `entryReference` is `Hero_card-2`, then `../hero`, `''`, 129 letters, and `hero` followed by one other character | The first is accepted and listed in `addedComponentUids`, each other is refused with `pages/invalid-contents`, naming `component identifier` |
| `COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-10: applyPageContentsEdit allows unfinished default new nodes, skips tightened untouched slots, and separates structure from content` | A page with an over-limit legacy slot and a new `Card` with `minLength: 1` default `''` | Adds default `Card`, then edits `heading` | Default new `Card` succeeds (`structure: true, content: false`), untouched legacy slot does not block, and edited `heading` sets `content: true` |
| `ACTIVITY.RECORD-1: a node moved to another slot of the same parent is among the changed nodes, and one that stays is not` | A `root` with two slots, `c1` and `c2` in the first | `applyPageContentsEdit` runs with `c1` in the second slot | `changedNodeUids` is `['c1', 'root']` |
| `COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-14: applyPageContentsEdit checks unpublished components, maxItems, and documentReference on new nodes` | New node with unpublished component, full slot, or new `documentReference` | `applyPageContentsEdit` runs on each | Refuses unpublished/full slot and collects `addedReferences` from new nodes for `COMPONENTS.COMPOSITION-14` |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19: savePage rebuilds added nodes from headers and returns componentSchemas` | A page with `Section`; working copy adds a `Card` node | `savePage` runs with current `version` | Returns `{ ok: true, version, page, componentSchemas, canUndo: true, canRedo: false, built: false }` where the new `Card` has `name: 'Card'` and populated `schema` |
| `COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, COMPONENTS.HISTORY-2: stale version returns 409 before diffing or checking permissions` | A page modified by another editor adding a node | Structure-lacking content editor submits old `version` with old node list | Returns `{ ok: false, status: 409, reason: 'conflict/modified-since...' }` instead of 403 |
| `COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, COMPONENTS.PREVIEW-5: buildPage checks publish before write and returns saved on any build failure` | A page with a deleted internal link or slot under `minItems` | `buildPage` runs without `pages:publish`, then with `pages:publish` | Without `pages:publish` writes nothing and throws 403; with `pages:publish` saves entry and returns `{ ok: false, status: 400, reason, saved }` |
| `COMPONENTS.COMPOSITION-10: saving contents that change nothing requires one of the two edit permissions` | The stored contents of `home` | `savePage` runs with `pages:read` alone, then with either edit permission besides | The first throws `PermissionDeniedError`, the others answer `ok: true` |
| `ACTIVITY.RECORD-1, COMPONENTS.COMPOSITION-19: saveUserPageContents records page.edit with sorted changed nodes on success and page alone on failure` | A page with two edited nodes | `saveUserPageContents` succeeds, then fails on stale version | Activity log receives `{ page, nodes: [...] }` on success and `{ page }` on failure |
| `COMPONENTS.COMPOSITION-6, COMPONENTS.COMPOSITION-18, COMPONENTS.COMPOSITION-19: setPreviewURL and setWebhookURLs update metadata conditionally and return new version` | A page with headerless node and allowed webhook policy | `setPreviewURL` and `setWebhookURLs` run with valid, invalid, and stale inputs | Valid updates return new `version`, invalid inputs return 400, and stale version returns 409 |
| `COMPONENTS.COMPOSITION-7, COMPONENTS.COMPOSITION-19: undoPage and redoPage rebuild headers and return updated flags` | A page with one saved edit | `undoPage` then `redoPage` run | Returns rebuilt `page`, `componentSchemas`, and toggled `canUndo`/`canRedo` |
| `COMPONENTS.COMPOSITION-15, COMPONENTS.COMPOSITION-19: nodeReferencedDocuments reads stored references by version with pages:read alone` | A node referencing a document in an unreadable collection | `nodeReferencedDocuments({ page, nodeUid, version })` runs with `pages:read` | Returns stored `ReferencedDocument[]` and 404s on missing page or node |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/editorCommands.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-6, COMPONENTS.COMPOSITION-18, COMPONENTS.COMPOSITION-19: a command that throws is shown, and the unsaved edits stay` | `setPreviewURL` and `setWebhookURLs` throw `the server is gone` | `savePreviewURL` and `saveWebhookURLs` run | Each answers `false`, shows its fallback with the message, closes the progress, and applies nothing to the editor |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/editorState.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-19: changes of one value less than 1000 ms apart are one undo step` | Three changes of one value 999 ms apart, and a fourth 1000 ms after the third | Every step is undone | The third value shows, then the first one before all changes |
| `COMPONENTS.COMPOSITION-19: another edit, an undo or a redo between two changes of a value makes them two undo steps` | Two changes of one value, with a change of another value, or an undo and a redo, between them | Every step is undone | Each change is a step of its own |
| `COMPONENTS.COMPOSITION-19: the last 50 undo steps are kept` | 60 edits | Every step is undone | 50 steps are undone, back to the state after the tenth edit |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/shortcuts.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-20: Ctrl/Cmd+S matches everywhere while undo/redo ignore editable targets` | Keydown events on `document.body`, `<input>`, `<textarea>`, and `.cm-content` | `matchEditorShortcut` evaluates save, undo, and redo | Save matches everywhere; undo/redo match only outside editable targets |
| `COMPONENTS.COMPOSITION-20: server redoPage is blocked while dirty after save -> server undo -> type` | Saved page stepped back once on server (`canRedo: true`), then user types (`dirty: true`, `localFuture: []`) | User presses `Ctrl+Shift+Z` | `redoPage` is NOT called and typed text stays intact |

### `packages/core/e2e/pages.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.J-5e, COMPONENTS.COMPOSITION-19, COMPONENTS.COMPOSITION-20, COMPONENTS.COMPOSITION-12: remove-then-add on maxItems 1, multi-node edit, single save, local+server undo, exit guard, and link picker` | A page with `maxItems: 1` slot and a second page for internal links | Removes child and immediately adds a new one, switches to new child, picks internal link (COMPONENTS.F-37), presses `Ctrl+S`, tests Build badge, tests local and server undo, and verifies exit guard when dirty | Remove-then-add succeeds without error, internal link picker lists pages, save completes in 1 request, Build badge clears on build |

## Steps

1. Baseline: record current `pnpm --filter @genoacms/core run test:unit`, `check`, and `lint` counts.
2. Tests: write the unit, browser, and e2e tests above from Specification as expected failures and commit before the code.
3. Implementation: implement `edits.ts`, `page.server.ts`, `user.server.ts`, `page.remote.ts`, `editorState.svelte.ts`, `shortcuts.ts`, and update the page editor components; remove expected-failure markers without altering assertions.
4. Run Verification, update `docs/architecture/components/` to current (marking COMPONENTS.F-37 fixed and removing `State: new (RFC-0070)`), and set `status: auditing` with `commits`.
5. Audit: run a falsification audit on every added/changed statement and scenario `COMPONENTS.J-5e`; fix any findings by amending this RFC, then set `status: implemented` with `audit`.

## Verification

```bash
pnpm --filter @genoacms/core run test:unit
# expected: all unit and browser tests pass

pnpm --filter @genoacms/core run check
# expected: 0 errors, 0 warnings

pnpm --filter @genoacms/core run lint
# expected: 0 errors

GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/pages.test.ts e2e/webhooks.test.ts
# expected: all e2e tests pass

pnpm run docs:check
# expected: 0 error(s)
```

Run a falsification audit on each statement added or changed, and a scenario audit on `COMPONENTS.J-5e`
(WORKFLOW §6.3), by an agent that did not write the code. Record the audit as a Verification entry
and name it in `audit`. Until the audit finds nothing open, this RFC stays `auditing` and its
findings are fixed by amending it (WORKFLOW §8.2).
