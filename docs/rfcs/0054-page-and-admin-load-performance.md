---
type: rfc
number: 54
title: Page and admin load performance (single-pass reads, parallel waves, streamed pickers)
status: implemented
commits: [035607d6, e21aecff, e0258434]
audit: [NS1, NS2]
depends: [39, 52]
architecture: [architecture/components/README.md, architecture/authorization.md]
changes: [PUB-7 compatible, PGE-6 compatible, PGE-10 compatible, PGE-13 added]
commit-subject: "perf(core): deduplicate and parallelize page and admin storage reads (RFC-0054)"
---

# RFC-0054: Page and admin load performance (single-pass reads, parallel waves, streamed pickers)

## Summary

Opening a page or component screen in GenoaCMS currently pays avoidable cloud object-storage
round-trip waves, duplicate per-object GETs, and unnecessary HTML serialization without adding any
security or consistency guarantee:

1. **Duplicate and blocking catalog reads on page routes (`components.md` ND14, PUB-7, PGE-10,
   PGE-13).** `routes/(admin)/components/pages/+layout.server.ts` fetched all composable component
   headers on every `/components/pages/*` navigation while `[pageName]/+layout.server.ts` separately
   awaited `listUserComponentCatalog(ctx)` and `openUserPageEntry(ctx, pageName)` — reading every
   composable header twice, each used page header a third time, blocking SSR on all $M$ catalog
   headers before the page could render, and shipping the entire `history` and `future` diff arrays
   in the browser payload.
2. **Redundant reads on page mutations (`components.md` ND14, ND15, PGE-2, PGE-5, PGE-6, TRE-1).**
   `createPageEntry`, `addChildNode`, and `publishedReference` read a component's header and
   publication pointer sequentially; `addChildNode` then re-read the same header inside
   `applyPageEdit`; `setUserPreviewURL` rebuilt every node from its component header even though it
   only changes `previewURL`; and `updateAndGenerateTree` re-read every component header of the page
   when building the readable tree right after `editUserNode`.
3. **Sequential waves on component, IAM, and signing screens (`components.md` ND14, CMP-7, SRC-2;
   `authorization.md` ZD14, ADM-1, RES-4).** Opening `/components/editor/[componentId]` ran 5 GETs
   across 2 sequential waves (reading both header and definition twice) and recompiled the AJV
   definition validator on every read; `/components/registrar/[componentId]` awaited header before
   history depth and publication pointer; cold grant resolution read `roles.json`, `users.json`, and
   `agents.json` across 3 sequential waves instead of 2 (`roles.json`, then `users.json` +
   `agents.json` together, keeping `TIR-3` intact); `loadAdministrationState`, `/configuration/iam`,
   and `listUserSigningKeys` executed independent reads sequentially; and internal directory
   listings called a `listOrCreateDirectory` wrapper that wrote `.folderPlaceholder` when empty.

This RFC collapses those redundant reads and sequential waves while preserving every storage format,
conditional write (`HIS-2`), permission boundary (`CMP-11`, `PGE-10`, `ENF-1`), error precedence
(`PGE-2`, `PGE-5`, `TRE-2`, `CMP-7`, `ADM-1`, `TIR-3`), activity denial recording (`ACT-4`), and
multi-container concurrency invariant.

**Amended after its falsification audit** (`components.md` NS1; NF29 to NF32, `authorization.md` ZF18):
- browser tests mounting `CreatePage.svelte` and `Components.svelte` directly to cover the loading
  and failure states (NF29) and `items.enum` slot filtering (NF30);
- a unit test confirming a failed publications listing reaches the page editor as a rejected
  `composableComponents` promise rather than `[]` (NF31);
- flushing pending turns before asserting no `permission.denied` record on `/components/pages`
  (NF32);
- `TIR-3` tests with a valid signed `roles.json` and a rejected `users.json` (plus a failing
  `agents.json` read) so the second wave is actually exercised (ZF18);
- clarifying `<message>` in `PUB-7` against `handleError`, splitting the non-normative history
  stripping check out of the `PGE-13` test title, and listing the new test files on `CMP-11` and
  `ENF-3`.

**Second amendment after re-audit** (`components.md` NS2; NF33, NF34, `authorization.md` ZF19):
- `Components.browser.test.ts`: cover `items.enum: []` accepting all components and a prefix-sharing
  component name (`HeroBanner` beside `Hero`) to reject prefix matching (NF33);
- `permissions.test.ts`: use fake timers with `vi.runAllTimersAsync()` so delayed fire-and-forget
  denials are caught deterministically even when run with `-t` (NF34);
- `signedManifests.test.ts`: store a validly signed `agents.json` alongside valid `roles.json` and
  invalid `users.json`, asserting no stored agent is known (ZF19);
- update `Test:` / `Level:` lines on `TIR-3`, `ADM-1`, and `KEY-2` (and `authorization.md`
  Verification prose) to name the unit tests added by this RFC.

## Files

**Modify, create, or delete only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/utils.ts` | add and export `settle` and `settledValue` helpers returning `{ ok: true, value } \| { ok: false, error }` for dependent parallel reads |
| `packages/core/src/routes/(admin)/components/pages/+layout.server.ts` | delete: `composableComponents` moves into `+page.server.ts` and `[pageName]/+layout.server.ts` so opening a page no longer fetches the catalog twice |
| `packages/core/src/routes/(admin)/components/pages/+page.server.ts` | start `listUserComposableComponents(ctx)` alongside `await listUserPages(ctx)` when `hasPermission(ctx, 'components:read')`, else return `composableComponents: null` (no `ACT-4` denial); suppress unhandled rejection if `listUserPages` throws |
| `packages/core/src/routes/(admin)/components/pages/CreatePage.svelte` | handle `composableComponents === null` (render nothing without falsely showing `<NothingToCompose />`) and render picker states through the shared `ComposableComponentsState.svelte` helper |
| `packages/core/src/routes/(admin)/components/pages/ComposableComponentsState.svelte` | new: small shared Svelte 5 component rendering the pending (`Loading components...`) and rejected (`Could not load components: <message>`) states for both `CreatePage.svelte` and `Components.svelte` (PUB-7) |
| `packages/core/src/routes/(admin)/components/pages/ComposableComponentsState.browser.test.ts` | new: Vitest browser unit test verifying `PUB-7` loading and error states |
| `packages/core/src/routes/(admin)/components/pages/CreatePage.browser.test.ts` | new, by the amendment: Vitest browser unit test mounting `CreatePage.svelte` for `PGE-10` (`null`) and `PUB-7` loading/error/resolved states (NF29) |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Components.browser.test.ts` | new, by the amendment: Vitest browser unit test mounting `Components.svelte` for `PUB-7` loading/error states (NF29) and `items.enum` filtering (NF30) |
| `packages/core/src/lib/script/components/publication/index.ts` | `listComposableComponentHeaders(readHeader = getComponentHeader)` accepts an optional `ComponentHeaderReader`; delete unused `listComponentCatalog` and `ComponentCatalog` |
| `packages/core/src/lib/script/components/publication/user.server.ts` | `listUserComposableComponents(ctx, readHeader?)` checks `requirePermission(ctx, 'components:read')` synchronously and returns `listComposableComponentHeaders(readHeader)`; delete unused `listUserComponentCatalog` |
| `packages/core/src/lib/script/components/page/page.server.ts` | export `sharedHeaderReader(known?: ComponentHeader[])` and `readStoredPageEntry`; rename `listOrCreatePageList` to `listPageEntries` using `listWholeDirectory`; `openPageEntry(name, readHeader?)` returns `{ page, version, headers }`; `applyPageEdit` accepts `preloadedHeaders` and returns `readHeader` on `AppliedEdit<R>`; `generateReadablePageTree(page, readHeader?)` forwards `readHeader` |
| `packages/core/src/lib/script/components/page/user.server.ts` | `openUserPageEntry(ctx, name, readHeader?)` forwards `readHeader`; `addChildNode` fetches header and settled publication in parallel (checking `header === null` before rethrowing pointer errors) and seeds `applyPageEdit` with `[header]`; `setUserPreviewURL` calls `readStoredPageEntry(name)` directly (PGE-6); `generateUserReadablePageTree(ctx, page, readHeader?)` forwards `readHeader` |
| `packages/core/src/lib/script/components/page/entry/index.ts` | `createPageEntry` fetches `getComponentHeader` and settled `getPublishedComponent` in parallel, checking `component === null` before rethrowing pointer errors (PGE-2) |
| `packages/core/src/lib/script/components/page/tree/index.ts` | `publishedReference` fetches `reads.header` and settled `reads.publication` in parallel, returning `{ type: 'prebuilt' }` when `header === null` before rethrowing pointer errors (TRE-2); `pageEntryToReadableTree(page, readHeader?)` and `readsOfOneBuild(readHeader?)` reuse a caller-provided `ComponentHeaderReader` |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.server.ts` | share one `sharedHeaderReader()` between `openUserPageEntry` and streamed `listUserComposableComponents`; preserve `ACT-4` dual denial recording; strip `history: []` and `future: []` from returned `page`; return `componentSchemas: headers` and streamed `composableComponents` (PGE-13, PUB-7) |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/+page.server.ts` | forward `saved.readHeader` into `generateUserReadablePageTree` on `updateAndGenerateTree` |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Components.svelte` | consume streamed `page.data.composableComponents` with `{#await}` and `ComposableComponentsState.svelte`, showing `Loading components...` while pending and `Could not load components: <message>` on rejection (PUB-7) |
| `packages/core/src/lib/script/storage/storage.server.ts` | delete `listOrCreateDirectory` and any now-unused `isDirectoryExisting` / `createDirectory` imports |
| `packages/core/src/lib/script/components/componentHeader/io.server.ts` | call `listWholeDirectory` instead of `listOrCreateDirectory` |
| `packages/core/src/lib/script/components/publication/io.server.ts` | call `listWholeDirectory` instead of `listOrCreateDirectory` |
| `packages/core/src/lib/script/components/page/tree/dependents.server.ts` | call `listWholeDirectory` instead of `listOrCreateDirectory` |
| `packages/core/src/lib/script/components/editor/io.ts` | hoist `validateComponentDefinition = validator(componentDefinitionSchema)` to module scope; extract and export `asDynamicComponent(header, reference)` and `asComponent` from `getComponent` |
| `packages/core/src/lib/script/components/editor/user.server.ts` | add `openUserComponentSource(ctx, componentId)`: checks `components:read` then `components:code` synchronously, reads header, settled definition, and settled history depth in one parallel wave, validates dynamic header via `asDynamicComponent`, and computes signature via shared pure helper `signatureOf` |
| `packages/core/src/routes/(admin)/components/editor/[componentId]/+page.server.ts` | call `openUserComponentSource(ctx, componentId)` instead of 2 sequential waves |
| `packages/core/src/routes/(admin)/components/registrar/[componentId]/+page.server.ts` | load `getUserComponentHeaderVersioned` with settled `getUserComponentHeaderDepth` and settled `getUserPublishedComponent` in one parallel wave, checking `if (!read) error(404, 'No such component')` before rethrowing depth/pointer errors (CMP-7) |
| `packages/core/src/lib/script/authorization/resolution.server.ts` | read `roles.json` first (keeping `TIR-3` untouched); when accepted, read `users.json` and settled `agents.json` together, ignoring agents outcome if `users.json` is rejected and rethrowing an agents failure only when `users.json` is accepted (ZD14) |
| `packages/core/src/lib/script/authorization/administration.server.ts` | read `loadRoles`, `loadUsers`, and settled `readStoredAgentsForAdministration` in parallel in `loadAdministrationState`, preserving `!roles.ok` → `!users.ok` → agents error precedence (ADM-1, ZD14) |
| `packages/core/src/routes/(admin)/configuration/iam/+page.server.ts` | load `listUserRolesAndAccounts`, settled `listGrantableResources`, and (when `hasPermission(ctx, 'config:users:manage')`) settled `listAgents` in parallel, answering 503 on `!result.ok` before rethrowing resources or agents errors |
| `packages/core/src/lib/script/signing/user.server.ts` | load `getRegistry`, `getRootPublicKey`, and `governingPolicy().catch(() => undefined)` in parallel in `listUserSigningKeys` and compute rotation in `rotationFrom` (catching arithmetic/policy errors as `{}`) |
| `packages/core/evidence/permissionMatrix.ts` | replace `listUserComponentCatalog` with `listUserComposableComponents`; add `openUserComponentSource` to the component role definitions |
| `packages/core/evidence/permissionMatrix.test.ts` | replace `listUserComponentCatalog` with `listUserComposableComponents`; add `openUserComponentSource` row (`['components:read', 'components:code']`) |
| `packages/core/src/lib/script/activity/services.server.test.ts` | replace `listUserComponentCatalog` check with `listUserComposableComponents` |
| `packages/core/src/lib/script/components/componentHeader/io.server.test.ts` | update storage mock from `listOrCreateDirectory` to `listWholeDirectory` |
| `packages/core/src/lib/script/components/page/tree/dependents.server.test.ts` | update storage mock from `listOrCreateDirectory` to `listWholeDirectory` |
| `packages/core/src/lib/script/components/page/user.server.test.ts` | update mock for `listPageEntries` / `readStoredPageEntry` |
| `packages/core/src/lib/script/components/page/pages.test.ts` | add tests T1, T2, T3 and `updateAndGenerateTree` header-reuse test of §Tests |
| `packages/core/src/lib/script/components/permissions.test.ts` | mock `host.server` to check activity logging; split `PGE-10` screen test into editor vs list (T13) |
| `packages/core/src/lib/script/activity/denials.server.test.ts` | add dual-denial page-editor test (T5) |
| `packages/core/src/routes/(admin)/components/pages/actions.test.ts` | add corrupt-pointer fault-injection tests for `createPage` and `addChildNode` (T6) and `addChildNode` single-read guard |
| `packages/core/src/lib/script/components/page/tree/index.test.ts` | add corrupt-pointer fault-injection test for `publishedReference` (T7) |
| `packages/core/src/lib/script/components/catalog.test.ts` | add registrar 404-over-corrupt-pointer/history test (T8) and editor `SRC-2` / `CMP-11` tests (T9) |
| `packages/core/src/lib/script/authorization/signedManifests.test.ts` | add `TIR-3` non-read and fault-injection tests (T4) |
| `packages/core/src/lib/script/authorization/administration.test.ts` | add `ADM-1` refusal-before-agents-error test (T10) |
| `packages/core/src/routes/(admin)/configuration/iam/page.server.test.ts` | new: add IAM 503-before-agents/resources-error test (T11) |
| `packages/core/src/lib/script/signing/user.server.test.ts` | add `KEY-2` keys-listed-when-policy-rejects test (T12) |
| `packages/core/src/lib/script/storage/storage.server.test.ts` | add test confirming listing an empty internal prefix writes no object |
| `.changeset/page-and-admin-load-performance.md` | `'@genoacms/core': patch`; one paragraph summarizing the single-pass, parallelized page and admin loads |

```ts
// packages/core/src/lib/script/components/page/page.server.ts
const sharedHeaderReader: (known?: ComponentHeader[]) => ComponentHeaderReader
const readStoredPageEntry: (name: string) => Promise<{ stored: PageEntry<IsSerializable>, version?: string }>
const openPageEntry: (
  name: string,
  readHeader?: ComponentHeaderReader
) => Promise<{ page: PageEntry, version?: string, headers: ComponentHeader[] }>
interface AppliedEdit<R> {
  version: string | undefined
  result: R
  page: PageEntry<boolean>
  readHeader: ComponentHeaderReader
}
const generateReadablePageTree: (
  page: PageEntry<boolean>,
  readHeader?: ComponentHeaderReader
) => Promise<void>

// packages/core/src/lib/script/components/publication/index.ts
const listComposableComponentHeaders: (
  readHeader?: ComponentHeaderReader
) => Promise<ComponentHeader[]>

// packages/core/src/lib/script/components/publication/user.server.ts
const listUserComposableComponents: (
  ctx: AuthContext,
  readHeader?: ComponentHeaderReader
) => Promise<ComponentHeader[]>

// packages/core/src/lib/script/components/editor/user.server.ts
const openUserComponentSource: (
  ctx: AuthContext,
  componentId: ComponentHeaderReference
) => Promise<{
  component: Component
  componentDefinition: ComponentDefinition
  version: string
  signature: SignaturePreview
  historyLength: number
  futureLength: number
}>
```

## Specification

The added statement is `components.md` **PGE-13** as the document gives it at this RFC's commit
(`State: new (RFC-0054)`), alongside design decisions **ND14**, **ND15** (`components.md`) and
**ZD14** (`authorization.md`). `TIR-3` in `authorization.md` and `PGE-3` in `components.md` are
unchanged.

The changed statements, with inserted or replaced text marked (moved into `components.md` in the
"to current" commit after implementation lands):

### `architecture/components.md`

#### PUB-7 · Composable components (changed, compatible)

> The components a page may be composed from are the valid headers whose component has a pointer, in
> the catalog's order, of either kind. The page screens offer only these, filtered for a slot by its
> `items.enum` when that is a non-empty list.<ins> The page editor renders without waiting for the
> composable components. Until they arrive, the slot picker shows `Loading components...`; when they
> cannot be read, it shows `Could not load components: <message>`, where `<message>` is the error
> message that reaches the browser (`Internal Error` in production through `handleError`).</ins>

Level note: `unit, e2e (wanted e2e for the loading and failure states: no e2e fault injection reaches the picker stream)`.

#### PGE-6 · The preview URL and files (changed, compatible)

> The form action `changePreviewURL` reads `value` and `version` and writes `value` as the entry's
> `previewURL` conditionally on `version`, without recording a step; without them, it fails with 400
> `{ reason: 'no-diff' }`.<ins> It changes only `previewURL`: the nodes are written back as stored,
> and it succeeds on an entry with a node whose component has no header.</ins>

Also update NF9's row note in `components.md` to record that `changePreviewURL` still succeeds on a
page entry referencing a deleted component (reachable only via direct POST, agent tool, or concurrent
deletion, since opening the screen still answers 404).

#### PGE-10 · Page permissions (changed, compatible)

The final sentence changes from `Opening the page screens also requires components:read (PUB-7).` to:

> Opening `/components/pages/<name>` also requires `components:read` (PUB-7). Opening
> `/components/pages` requires `pages:read` alone; without `components:read` it records no denial
> (ACT-4) and offers no component to create a page from.

*(Drift note: the deleted `pages/+layout.server.ts` streamed `listUserComposableComponents(ctx)`,
so `/components/pages` previously let the page shell render with a rejected stream when
`components:read` was absent. Returning `composableComponents: null` makes the no-denial behavior
explicit and avoids an unhandled/failed catalog fetch.)*

### Details for the implementer

1. **Settling helper for dependent parallel reads.**
   Whenever a parallel wave reads a dependent object alongside a primary existence/refusal check,
   wrap the dependent promise into a settled discriminated union
   `{ ok: true, value: T } | { ok: false, error: unknown }` so a failure on the dependent read never
   preempts the primary check (`header === null`, `!roles.ok`, `!users.ok`, or `!result.ok`).
   Rethrow the dependent error only after the primary check passes.
2. **Per-request header reader (`page/page.server.ts`, `publication/index.ts`,
   `publication/user.server.ts`).**
   - `sharedHeaderReader(known: ComponentHeader[] = [])` seeds a `Map` by `header.uid`, delegating
     misses to `readingOnceEach(getComponentHeader)`.
   - `listComposableComponentHeaders(readHeader = getComponentHeader)` reads each composable
     reference through `readHeader`.
   - `listUserComposableComponents(ctx, readHeader?)` is non-`async` so `requirePermission(ctx,
     'components:read')` throws synchronously before any storage read or streaming promise begins.
   - Delete `listUserComponentCatalog` from `publication/user.server.ts` and update
     `evidence/permissionMatrix.test.ts` and `activity/services.server.test.ts` to cover
     `listUserComposableComponents`.
3. **Page list and editor routes (`pages/+layout.server.ts`, `pages/+page.server.ts`,
   `CreatePage.svelte`, `ComposableComponentsState.svelte`, `[pageName]/+layout.server.ts`,
   `Components.svelte`).**
   - Delete `routes/(admin)/components/pages/+layout.server.ts`.
   - In `pages/+page.server.ts`: when `hasPermission(ctx, 'components:read')`, start
     `composableComponents = listUserComposableComponents(ctx)` before awaiting `listUserPages(ctx)`
     (attaching `.catch(() => {})` if `listUserPages` rejects); otherwise set
     `composableComponents = null` so no `ACT-4` denial is recorded.
   - In `CreatePage.svelte`: when `page.data.composableComponents === null`, do not render
     `<NothingToCompose />`; hide the creation affordance (or show that component listing permission
     is required, per `ENF-4`). When a promise is present, use `ComposableComponentsState.svelte`
     for pending and error states.
   - In `[pageName]/+layout.server.ts`:
     - Create one `readHeader = sharedHeaderReader()`.
     - Start `readPromise = openUserPageEntry(ctx, pageName, readHeader).catch(async e => { console.log(e); await recordIfDenied(ctx, e); return null })` **before** calling
       `listUserComposableComponents(ctx, readHeader)`. If `listUserComposableComponents` throws
       synchronously, `await readPromise` before rethrowing so `ACT-4` records both denials.
     - If `await readPromise` is `null`, attach `.catch(() => {})` to `composableComponents` and
       return `error(404, { message: \`No page named "${pageName}"\` })`.
     - Return `page: { ...page, history: [], future: [] }`, `version: version ?? ''`,
       `componentSchemas: headers`, `composableComponents`, `canUndo: !!page.history.length`,
       `canRedo: !!page.future.length`.
   - In `Editor/types/Components.svelte`: await `page.data.composableComponents`, delegating the
     pending (`Loading components...`) and rejected (`Could not load components: <message>`) views
     to `ComposableComponentsState.svelte`, and computing `possibleSubcomponents` inside `{:then}`.
4. **Page writes and builds (`page/entry/index.ts`, `page/page.server.ts`, `page/user.server.ts`,
   `page/tree/index.ts`, `[nodeUid]/+page.server.ts`).**
   - `createPageEntry` runs `getComponentHeader` and settled `getPublishedComponent` in parallel;
     check `component === null` first (throwing `pages/unpublished-component`), then rethrow a
     pointer error if `!publishedResult.ok`, then check `publishedResult.value === null`.
   - `addChildNode` runs `getComponentHeader` and settled `getPublishedComponent` in parallel; check
     `header === null` first (throwing `pages/unpublished-component`), then rethrow a pointer error
     if `!publicationResult.ok`, then pass `[header]` as `preloadedHeaders` to `applyPageEdit`.
   - `setUserPreviewURL` calls `readStoredPageEntry(name)` directly (no `getPageEntryVersioned`
     union overload) and saves `{ ...stored, previewURL: url }` conditionally on `version`.
   - `applyPageEdit` returns `readHeader` on `AppliedEdit<R>`. `[nodeUid]/+page.server.ts` passes
     `saved.readHeader` into `generateUserReadablePageTree(ctx, saved.page, saved.readHeader)`.
   - `publishedReference` in `page/tree/index.ts` runs `reads.header` and settled `reads.publication`
     in parallel; if `header === null`, return `{ type: 'prebuilt' }` before inspecting
     `publishedResult`; otherwise rethrow a pointer error if `!publishedResult.ok`.
5. **Internal directory listings (`storage/storage.server.ts` and callers).**
   - Delete `listOrCreateDirectory` from `storage.server.ts` and remove unused `isDirectoryExisting`
     / `createDirectory` imports.
   - Replace its callers in `page/page.server.ts` (renaming `listOrCreatePageList` to
     `listPageEntries`), `componentHeader/io.server.ts`, `publication/io.server.ts`, and
     `page/tree/dependents.server.ts` with `listWholeDirectory`. Update the mocks in
     `componentHeader/io.server.test.ts` and `page/tree/dependents.server.test.ts`.
6. **Component editor & registrar (`editor/io.ts`, `editor/user.server.ts`,
   `editor/[componentId]/+page.server.ts`, `registrar/[componentId]/+page.server.ts`).**
   - Hoist `validateComponentDefinition = validator(componentDefinitionSchema)` to module scope and
     extract/export `asDynamicComponent(header, reference)` from `getComponent` in `editor/io.ts`.
   - Add `openUserComponentSource(ctx, componentId)` in `editor/user.server.ts`:
     - Call `requirePermission(ctx, 'components:read')` then `requirePermission(ctx, 'components:code')`
       synchronously before any storage read (`CMP-11`).
     - Run `getComponentHeader(componentId)`, settled `getComponentDefinitionVersioned(componentId)`,
       and settled `getComponentDefinitionDepth(componentId)` in one parallel wave.
     - Validate `const header = asDynamicComponent(rawHeader, componentId)` first (so missing or
       prebuilt components answer `NoSuchComponentError` before a missing-definition or depth error).
     - Rethrow definition or depth failure if either failed, then compute `signature` via a pure
       helper shared with `getUserComponentSignature`.
   - `editor/[componentId]/+page.server.ts` delegates its `load` directly to
     `openUserComponentSource(ctx, componentId)`.
   - `registrar/[componentId]/+page.server.ts` runs `getUserComponentHeaderVersioned`, settled
     `getUserComponentHeaderDepth`, and settled `getUserPublishedComponent` in one parallel wave;
     check `if (!read) error(404, 'No such component')` before rethrowing depth or pointer errors.
7. **Authorization and signing loads (`authorization/resolution.server.ts`,
   `authorization/administration.server.ts`, `configuration/iam/+page.server.ts`,
   `signing/user.server.ts`).**
   - `loadAuthorizationSource` reads `roles.json` first. If `!roles.ok`, immediately return
     `declarationsOnly` without touching `users.json` or `agents.json` (`TIR-3`). Only when
     `roles.ok`, run `loadManifest(users)` and settled `loadStoredAgents()` in parallel; if
     `!users.ok`, return `declarationsOnly` and discard the agents outcome (including a rejection);
     otherwise rethrow if agents rejected.
   - `loadAdministrationState` runs `loadRoles()`, `loadUsers()`, and settled
     `readStoredAgentsForAdministration()` in parallel, checking `!roles.ok`, then `!users.ok`, then
     agents error (`ADM-1`).
   - `configuration/iam/+page.server.ts` runs `listUserRolesAndAccounts(ctx)`, settled
     `listGrantableResources(ctx)`, and (when `hasPermission(ctx, 'config:users:manage')`) settled
     `listAgents(ctx)` in parallel, checking `if (!result.ok) error(503, result.reason)` before
     rethrowing resources or agents errors.
   - `listUserSigningKeys` runs `getRegistry()`, `getRootPublicKey()`, and
     `governingPolicy().catch(() => undefined)` in parallel; `rotationFrom` wraps the
     `rotationDueAt` computation in `try/catch` returning `{}` on error (`KEY-2`).

## Non-goals

- Moving a page's `history` and `future` out of its entry into an object of their own. That is its
  own architecture change and RFC, with a storage migration.
- Changing any storage layout, file format, or serialization (`CMP-1`, `PGE-1`, `MAN-1`), or
  changing `TIR-3`.
- Changing storage adapter contracts (`contracts/storage.md` `STOR-7` returning version from
  `uploadObject` for `NF21`; `adapter-gcp/storage.md` `STO-4` or `adapter-minio.md` `MIO-4`
  collapsing metadata and content reads). Those belong in adapter/contract RFCs of their own.
- Changing `signing/keyResolution.server.ts` (`REG-7` requires manifest read before policy read so a
  superseded manifest read does not trigger a policy read) or `agents/administration.server.ts`
  `create` (which must stay sequential after `loadKnownRoles` so absent `agents.json` creation does
  not race with reading its version).
- Changing `stepUserPage` (undo/redo must continue deserializing so `recordPageEdit` diffs
  deserialized contents against current headers) or `linkToURL` in `page/tree/index.ts`.
- Adding cross-request in-memory caching for pages, headers, or catalog lists.
- Fixing pre-existing `Links.svelte:42` reading `page.data.pages`, which no load under `[pageName]`
  provides.

## Tests

- `packages/core/src/routes/(admin)/components/pages/ComposableComponentsState.browser.test.ts` (unit, browser):
  - `PUB-7: shows Loading components... until the components arrive, then renders them`:
    given a pending `components` promise, when mounted, then `Loading components...` is visible;
    when the promise resolves with headers, then the rendered snippet shows them.
  - `PUB-7: shows Could not load components with the error message when reading fails`:
    given a rejected `components` promise, when mounted, then an alert displays
    `Could not load components: <message>`.
- `packages/core/src/lib/script/components/page/pages.test.ts` (unit):
  - `PGE-13: opening a page answers without waiting for the composable components`:
    given a stored page and a published-pointer listing held open so it never settles, when
    `pageLayout.load` runs, then it resolves with `page`, `version`, and `componentSchemas`.
  - `PGE-13, PUB-7: opening a page reads each header once across page and composable components, strips history and scopes componentSchemas`:
    given a page with multiple nodes using one published component `hero` and a second unused
    published component `other`, plus non-empty `history` and `future` on the stored entry, when
    `pageLayout.load` runs and `composableComponents` resolves, then `memory.reads(entryPath('home'))`
    is 1, `memory.reads(headerPath(hero.uid))` is 1, `memory.reads(headerPath(other.uid))` is 1,
    `componentSchemas` contains only `[hero]`, `page.history` and `page.future` are `[]`, `canUndo`
    and `canRedo` are `true`, and `await composableComponents` contains both `hero` and `other`.
  - `PGE-6: changing the preview URL writes back the stored nodes untouched`:
    given a stored page with a node holding a value for an attribute the header no longer has and a
    node whose component header is deleted, when `changePreviewURL` runs with the current version,
    then it succeeds without reading component headers, `previewURL` is updated, stored `contents`
    are deep-equal to before, and `history` is unchanged.
  - `TRE-1, PGE-4: updateAndGenerateTree reuses the headers read during the edit`:
    given a stored page referencing `hero`, when `updateAndGenerateTree` runs after recording
    baseline header read counts, then the readable tree is written and
    `memory.reads(headerPath(hero.uid))` increased by 1 (not 2).
- `packages/core/src/lib/script/components/permissions.test.ts` (unit):
  - `PGE-10: opening /components/pages/<name> requires components:read`:
    given a stored page, when `pageLayout.load` runs for a principal with `['pages:read']` alone, it
    is refused; with `['pages:read', 'components:read']`, it succeeds.
  - `PGE-10: /components/pages opens with pages:read alone and offers no component`:
    given a published component and a stored page, when `pagesList.load` runs for a principal with
    `['pages:read']` alone, then `pages` lists the page, `composableComponents` is `null`, and no
    `permission.denied` activity entry is written; with `['pages:read', 'components:read']`,
    `await composableComponents` lists the published component.
- `packages/core/src/lib/script/activity/denials.server.test.ts` (unit):
  - `ACT-4, PGE-10: opening a page editor without pages:read and components:read records both denials`:
    given a principal with neither permission, when `pageLayout.load` runs, then the `pages:read`
    denial is recorded before the load rejects with `components:read`, and once `handleError` runs
    on that rejection, both `pages:read` and `components:read` `permission.denied` entries are
    recorded.
- `packages/core/src/routes/(admin)/components/pages/actions.test.ts` (unit):
  - `PGE-2: a component with no header but a corrupt pointer is refused as unpublished`:
    given a component whose header is deleted and whose pointer object is invalid, when `createPage`
    runs, then it fails with 400 `{ reason: 'pages/unpublished-component' }`.
  - `PGE-5: adding a child with no header but a corrupt pointer is refused as unpublished`:
    given a stored page and a component whose header is deleted and whose pointer object is invalid,
    when `addChildNode` runs, then it fails with 400 `{ reason: 'pages/unpublished-component' }`.
  - `addChildNode reads the added component header once` (refactor guard, no statement ID):
    given a stored page and a published component, when `addChildNode` runs after recording baseline
    reads, then `memory.reads(headerPath(uid))` increased by 1.
- `packages/core/src/lib/script/components/page/tree/index.test.ts` (unit):
  - `TRE-2: a node whose header is gone is prebuilt and unpinned even when its pointer is corrupt`:
    given a page node whose component header is absent and whose publication pointer throws
    `Invalid publication record`, when `pageEntryToReadableTree` runs, then the node resolves as
    `type: 'prebuilt'` with neither `uid` nor `publicationId`.
- `packages/core/src/lib/script/components/catalog.test.ts` (unit):
  - `CMP-7: an unknown reference answers 404 even when its pointer is corrupt`:
    given a missing header uid whose pointer object is corrupt (a failed history read is already
    absorbed by `getComponentHeaderDepth`), when `registrarOne.load` runs, then it answers 404
    `No such component`.
  - `SRC-2: the editor answers 404 for a missing and for a prebuilt component`:
    given a principal holding `components:read` and `components:code`, when `editorOne.load` runs
    for a missing uid and for a prebuilt component (even with a missing definition), then both
    answer 404 with `components/no-such-component:`.
  - `CMP-11: opening a component's source checks both components:read and components:code before reading`:
    given a principal missing `components:read` or missing `components:code`, when
    `openUserComponentSource` runs, then it throws `PermissionDeniedError` with zero storage reads.
- `packages/core/src/lib/script/authorization/signedManifests.test.ts` (unit):
  - `TIR-3: users.json is neither read nor replaced when roles.json is rejected`:
    given invalid `roles.json` and invalid `users.json`, when resolution runs, then declarations
    alone apply, `memory.reads` for `users.json` is 0, and `users.json` is unchanged.
  - `TIR-3: declarations alone when users.json cannot be read`:
    given invalid `roles.json` and both reading and writing `users.json` made to throw (since a
    read failure alone is treated as absent and attempts creation), when resolution runs, then
    resolution succeeds with declarations alone.
- `packages/core/src/lib/script/authorization/administration.test.ts` (unit):
  - `ADM-1: an unverifiable roles.json is refused before an agents.json failure`:
    given unverifiable `roles.json` and an unparseable `agents.json` (which causes
    `readStoredAgentsForAdministration` to throw, whereas an absent/failed read yields empty), when
    `loadAdministrationState` runs, then it returns `{ ok: false }` naming `roles.json` rather than
    throwing.
- `packages/core/src/routes/(admin)/configuration/iam/page.server.test.ts` (unit):
  - `ENF-3, ADM-1: /configuration/iam answers 503 for unreadable manifests even when agents or resources fail`:
    given unreadable manifests and `listAgents` (or `listGrantableResources`) rejecting, when the IAM
    route `load` runs, then it answers 503 with the manifest reason rather than propagating the
    dependent error.
- `packages/core/src/lib/script/signing/user.server.test.ts` (unit):
  - `KEY-2: keys are listed without rotation when governingPolicy rejects`:
    given a valid registry and root key and `governingPolicy` rejecting, when `listUserSigningKeys`
    runs, then it succeeds with keys listed and `rotation` absent.
- `packages/core/src/lib/script/storage/storage.server.test.ts` (unit):
  - `listing an empty internal prefix writes no object` (refactor guard, no statement ID):
    given an empty default bucket, when `listWholeDirectory` lists `.genoacms/pages/entries/`, then
    no `.folderPlaceholder` object is created.

By the amendment (NF29 to NF32, `authorization.md` ZF18):
- `packages/core/src/routes/(admin)/components/pages/CreatePage.browser.test.ts` (unit, browser):
  - `PGE-10: CreatePage renders no creation control when components is null`:
    given `components={null}`, when mounted, then no `"Create page"` button is rendered.
  - `PUB-7, NF29: CreatePage shows Loading components... while pending and lists components on resolve`:
    given a pending `components` promise, when `"Create page"` is clicked, then
    `Loading components...` is visible; when resolved with headers, then their options appear.
  - `PUB-7, NF29: CreatePage shows Could not load components with the message when reading fails`:
    given a rejected `components` promise, when `"Create page"` is clicked, then an alert shows
    `Could not load components: <message>` and does not show `<NothingToCompose />`.
- `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Components.browser.test.ts` (unit, browser):
  - `PUB-7, NF29: Components slot picker shows Loading components... while pending and the error alert on failure`:
    given a pending `page.data.composableComponents`, when `"Add component"` is clicked, then
    `Loading components...` is visible; given a rejected promise, then an alert shows
    `Could not load components: <message>` (not `<NothingToCompose />`).
  - `PUB-7, NF30: Components slot picker filters offered components by items.enum`:
    given resolved composable components `[Hero, Card, Footer]` and `items.enum = ['Hero', 'Card']`,
    when `"Add component"` is clicked, then `Hero` and `Card` are offered and `Footer` is absent;
    when `items.enum` accepts none of them, then
    `None of the published components is accepted by this slot.` is shown; when `items.enum` is
    absent, all three are offered.
- `packages/core/src/lib/script/components/page/pages.test.ts` (unit):
  - `PUB-7, NF31: opening a page surfaces a failed composable components listing as a rejection`:
    given `listDirectory` rejecting for `.genoacms/components/publications`, when `pageLayout.load`
    runs, then `opened.composableComponents` rejects rather than resolving `[]`.
  - Split the non-normative `history`/`future` stripping and `componentSchemas` scoping assertions
    out of the `PGE-13, PUB-7` test into an unprefixed refactor-guard test.
- `packages/core/src/lib/script/components/permissions.test.ts` (unit):
  - `PGE-10` `/components/pages` test (NF32): flush queued macrotasks (`setTimeout(..., 0)`) after
    `pagesList.load` resolves before asserting no `permission.denied` record was written.
- `packages/core/src/lib/script/authorization/signedManifests.test.ts` (unit):
  - `TIR-3, ZF18: declarations alone when roles.json is valid and users.json is rejected`:
    given a validly signed `roles.json` holding role `Editor` and an invalid `users.json`, when
    `loadAuthorizationSource` runs, then `declarationsOnly` is `true` and stored role `Editor` is
    not present.
  - `TIR-3, ZF18: declarations alone when roles.json is valid, users.json is rejected and agents.json cannot be read`:
    given a validly signed `roles.json`, an invalid `users.json`, and `.genoacms/security/agents.json`
    marked unavailable (both reads and writes throw), when `loadAuthorizationSource` runs, then it
    resolves with `declarationsOnly: true` rather than throwing.

By the second amendment (NF33, NF34, `authorization.md` ZF19):
- `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Components.browser.test.ts` (unit, browser):
  - `PUB-7, CMP-3, NF30, NF33`: include `HeroBanner` alongside `Hero` in the catalog, assert
    `items.enum = ['Hero', 'Card']` excludes `HeroBanner`, and assert `items.enum = []` offers all
    four components.
- `packages/core/src/lib/script/components/permissions.test.ts` (unit):
  - `PGE-10, NF34`: run `/components/pages` without `components:read` under `vi.useFakeTimers()`
    and call `await vi.runAllTimersAsync()` before asserting no `permission.denied` record.
- `packages/core/src/lib/script/authorization/signedManifests.test.ts` (unit):
  - `TIR-3, ZF18, ZF19`: include a validly signed `agents.json` holding `agent:ci` with role
    `Editor` in the valid-`roles.json` / invalid-`users.json` test, and assert `source.users`
    contains no `agent:ci`.

## Steps

1. **Baseline.** Run `pnpm --filter @genoacms/core run check`, `pnpm --filter @genoacms/core run test:unit`,
   and `pnpm run docs:check`; record counts.
2. **Tests first.** Write the tests listed in §Tests from the Specification and this RFC (in a
   session that has not seen the implementation, marked as expected failures `it.fails` where they
   fail before the implementation) and commit before the code (`WORKFLOW.md` §8.2).
3. **Implementation.** Apply the changes listed in §Files and §Specification (*Details for the
   implementer*), remove expected-failure markers without altering assertions.
4. **Changeset and verification.** Add `.changeset/page-and-admin-load-performance.md`, run
   §Verification, and commit the code with this RFC's `commit-subject` after author approval. Then,
   in a separate documents commit, move `PUB-7`, `PGE-6`, `PGE-10`, and `PGE-13` to current with
   their `Test:` lines, update NF9, and set this RFC to `status: auditing` with `commits`
   (`WORKFLOW.md` §8.3).
5. **Audit.** Run a falsification audit of `PUB-7`, `PGE-6`, `PGE-10`, and `PGE-13` by an agent
   that did not write the code (`WORKFLOW.md` §6.3, §8.2); fix any findings by amending this RFC,
   then set `status: implemented` with `audit` (done: `components.md` NS1).
6. **Amendments.** Record `NS1`, `NF29` to `NF32`, and `authorization.md` `ZF18`, amend this RFC,
   add the amendment tests (`e21aecff`), update `PUB-7`, `CMP-11`, `PGE-10`, and `ENF-3` `Test:`
   lines, and re-audit (`components.md` `NS2`). Record `NS2`, `NF33`, `NF34`, and `authorization.md`
   `ZF19`, update `TIR-3`, `ADM-1`, and `KEY-2` `Test:` lines, add the second-amendment tests
   (`e0258434`), mark all findings fixed, and set `status: implemented` with `audit: [NS1, NS2]`.

## Verification

```bash
pnpm run docs:check
# 0 error(s), 0 warning(s)
GENOA_MODE=development GENOA_CONFIG="$PWD/packages/core/genoa.config/test.ts" pnpm --filter @genoacms/core exec svelte-kit sync
GENOA_MODE=development GENOA_CONFIG="$PWD/packages/core/genoa.config/test.ts" pnpm --filter @genoacms/core exec svelte-check --tsconfig ./tsconfig.json
# 0 errors
pnpm --filter @genoacms/core exec eslint <modified-files>
# 0 errors, 0 warnings
pnpm --filter @genoacms/core run test:unit
# all pass (only the 2 known NF28 expected failures in layout.test.ts)
node scripts/test-level.mjs e2e
# all pass (when e2e credentials/environment are available)
```

A falsification audit of `PUB-7`, `PGE-6`, `PGE-10`, and `PGE-13` (WORKFLOW §6.3), by an agent that
did not write the code, recorded as a Verification entry and named in `audit`. Until it finds
nothing open, this RFC is `auditing`, and its findings are fixed by amending it (WORKFLOW §8.2).

## Critique

**Pros**
- Collapses opening a page from 3 blocking storage waves (with composable headers read twice and
  used headers read a third time) to 2 non-blocking waves (`entry` → used headers) with composable
  components streamed in parallel through the same per-request header reader, and removes
  `history`/`future` bloat from SSR HTML.
- Cuts round-trip waves on `/components/editor/[componentId]` (2 waves / 5 GETs → 1 wave / 3 GETs),
  `/components/registrar/[componentId]` (2 → 1), `/configuration/iam` (3 → 1),
  `/configuration/keys` (2 → 1), cold grant resolution (3 → 2), `createPageEntry` (2 → 1),
  `addChildNode` (3 → 2), `pageEntryToReadableTree` (2 → 1), and `setUserPreviewURL` (eliminates
  all $K$ header GETs).
- Sharing one per-request `readHeader` gives each request a consistent snapshot of every component
  header across deserialization, `componentSchemas`, and the picker, and across edit + build in
  `updateAndGenerateTree`.
- Preserves `TIR-3`, every storage format, conditional write (`HIS-2`), error precedence, and
  multi-container concurrency invariant.

**Cons & trade-offs**
- **Speculative parallel reads on failure paths:** Every parallel wave reads its dependent objects
  before knowing whether the primary check fails (e.g., registrar reads depth and pointer on 404;
  page layout reads the entry when `components:read` is absent so `ACT-4` records both denials;
  resolution reads and may create `agents.json` when `users.json` is then rejected). Those wasted
  reads happen only on error/denial paths in exchange for saving full round trips on every valid
  request.
- **PGE-6 skips header validation:** `changePreviewURL` writes back stored nodes untouched and
  succeeds even on a page entry NF9 has broken (a deleted component header). Opening that page
  still answers 404, so only direct POSTs, agent tools, or concurrent deletions reach this case.
- **Streamed slot picker states:** Opening the slot picker before `composableComponents` settles
  briefly shows `Loading components...`, and a failed read now explicitly reports
  `Could not load components: <message>` rather than masking the error as empty.
- **Consistent edit-then-build snapshot:** Because `updateAndGenerateTree` reuses `saved.readHeader`,
  a component header modified by another container during the millisecond between `editUserNode`
  and `generateUserReadablePageTree` is not re-read in that same request.

**Blindspots & missed edge cases**
- **History stripping is an implementation optimization, not a `PGE-13` guarantee:** `[pageName]/+layout.server.ts`
  strips `history` and `future` from the browser payload (keeping `canUndo`/`canRedo`), and unit
  tests verify it, while `PGE-13` constrains only the read counts and non-blocking render so a
  future client-side history UI or sidecar RFC does not conflict with `PGE-13`.
- **`openUserComponentSource` 403-before-404 ordering (`CMP-11` vs `SRC-2`):** Checking
  `components:read` and `components:code` synchronously before reading storage makes a principal
  holding `components:read` without `components:code` receive 403 instead of 404 for a missing or
  prebuilt component, aligning with `CMP-11` ("The permission is checked before the stored kind is
  read"; confirmed by author).
- **`invalidate(pageEditorData)` after edits:** Every `addChildNode` or page reload re-runs
  `[pageName]/+layout.server.ts`, which re-streams all $M$ composable catalog headers. That is
  unchanged from today, but once the duplicate parent-layout load and blocking waves are removed,
  it becomes the dominant remaining cost of interactive page editing (future catalog caching or
  sidecar work remains out of scope).
- **Principal with `pages:read` but not `components:read` on `[pageName]`:** Because `readPromise`
  is awaited before rethrowing the `components:read` denial so `ACT-4` records both denials, a
  principal who holds `pages:read` (so the read succeeds) without `components:read` waits for the
  entry and its $K$ header reads before receiving 403.
- **E2E coverage of streaming error state (`PUB-7`):** Loading and error rendering are verified in
  `ComposableComponentsState.browser.test.ts` (Vitest browser unit test), while forcing a stream
  rejection in Playwright `e2e` against a live bucket is impractical without fault injection (so
  `PUB-7` marks `e2e` coverage of those states as wanted). Note also that when a SvelteKit streamed
  promise rejects in production, the browser receives the sanitized message from `handleError`
  rather than the raw server error, so `<message>` may be generic.
