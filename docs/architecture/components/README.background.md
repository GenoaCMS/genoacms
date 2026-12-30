---
type: background
---

# Components and compositions: background

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-10-27: components and pages get an architecture document of their own, written from the code as it is at `8161e000`, so that agent access to them can be specified against it. | this document |
| U-2 | 2026-10-27: saving a header saves only a component that exists, and keeps its stored kind (F-1, F-2). | CATALOG-8 |
| U-3 | 2026-10-27: a page name is one level, checked when the page is created, and creating a page never replaces one (F-4). | COMPOSITION-2, COMPOSITION-11 |
| U-4 | 2026-10-27: a page's nodes are of stored, published components: the root when a page is created, and a child, which the slot must also accept and have room for (F-5, F-8). | COMPOSITION-2, COMPOSITION-5 |
| U-5 | 2026-10-27: editing a node takes only its values from the client, each checked against its attribute; changing a slot is a structure edit, may only reorder or remove the node's own children, and a removed child leaves the page with every node below it (F-6, F-7). | COMPOSITION-4 |
| U-6 | 2026-10-27: every save carries the version it was read at, and a save of an object changed since is refused, on the screens and through agent tools alike (F-11). | HISTORY-2 |
| U-7 | 2026-12-11, RFC-0056. Component headers, publication pointers and page entries treat only `ObjectNotFoundError` as absent and propagate other storage failures (F-12). Deleting a missing prebuilt component fails with `components/no-such-component` (F-15). `publishComponentRemote` throws `PermissionDeniedError` instead of returning `{ status: 'fail' }` (F-14). A component whose latest publication was signed by a revoked key counts as changed so it can be re-published without a dummy edit (F-27). | CATALOG-7, CATALOG-9, PUBLICATION-2, PUBLICATION-5, PUBLICATION-6, COMPOSITION-3 |
| U-8 | 2026-12-11, RFC-0059. `richText` is removed as an attribute type (F-10). `link` and `storageResource` `default` meta-schemas validate value items (F-28). A valid header requires `attributes[k].uid === k` and `attributeOrder` to be an exact permutation of `Object.keys(attributes)` (F-3). Slot `minItems` is enforced at page build (F-25). Deleting through the registrar checks `components:register` before reading the header (F-18). Deleting a component or page checks draft page entries and internal links in addition to published trees (F-9). Number attribute schema and page value inputs accept decimals (`step="any"`, issue #1). | D-16 to D-18; CATALOG-3, CATALOG-4, CATALOG-9, CATALOG-10, CATALOG-11, COMPOSITION-8, TREE-1, TREE-3 |
| U-13 | 2026-12-13, issue #45: a component attribute MAY reference documents of collections, with the attribute type `documentReference`. One array type, limited by `maxItems`, never a separate single-value type. | D-22; CATALOG-13 |
| U-14 | 2026-12-13: a reference always names its collection, `{ collection, id }`, whatever the attribute accepts, and its `id` is a string. The accepted collections are a JSON Schema `enum` on the reference's `collection`, not a key of GenoaCMS's own. | D-22; CATALOG-13 |
| U-15 | 2026-12-13: the published tree carries the references only. Resolving documents when the page is built ("prebuild") is left out until it is needed. | D-23; TREE-5 |
| U-16 | 2026-12-13: nothing stops a referenced document or collection from being deleted, or a collection from leaving the accepted ones; the node editor warns of it. A user may add a reference only into a collection they can read. | D-24; COMPOSITION-14, COMPOSITION-17 |
| U-17 | 2026-12-13: whoever opens a node sees each document it references whole, read by the server, also from a collection they cannot read; they can only remove such a reference. Accepted as a deliberate exception to the field and collection permissions of `collections.md` COLLECTIONS.DOCUMENT-1 and COLLECTIONS.DOCUMENT-2. | D-25; COMPOSITION-15, COMPOSITION-17 |
| U-18 | 2026-12-13, RFC-0065. A page lists webhook URLs beside its preview URL, several of them, set as the preview URL is (COMPOSITION-6: conditional on `version`, no undo step), and setting them needs `pages:publish`, the permission of the one who decides what visitors are served, not `pages:content_edit`. Agents set them with a tool of their own and the same permission. Building the page sends each URL a signed event (`webhooks.md`). Issue #31. | D-27, D-28; COMPOSITION-1, COMPOSITION-10, COMPOSITION-18, TREE-6, `agent-access.md` AGENT.TOOL-8, AGENT.TOOL-17, AGENT.TOOL-30 |
| U-19 | 2026-12-14: Every attribute of both component kinds has a prop name, set in the registrar and signed in the publication (`sdk.md` SDK.U-5). For prebuilt components, the site receives each value under that prop name; for dynamic components, it names the parameter while calls stay positional (CODE-3). A prop name is an ASCII letter followed by ASCII letters, digits or `_`, unique within the component, so consumers in any language can use it (`sdk.md` SDK.D-8). | D-29; CATALOG-2, CATALOG-3, CATALOG-5, CATALOG-8, CATALOG-15, PUBLICATION-4, `agent-access.md` AGENT.TOOL-2, AGENT.TOOL-4, AGENT.TOOL-6 |
| U-20 | 2026-12-14: The TypeScript adapter names a dynamic component's parameters by prop name, no longer by a name converted from `schema.title`. Existing signatures change, and no backward compatibility is kept. | D-30; CODE-3, PUBLICATION-1, PUBLICATION-4 |
| U-21 | 2026-12-14, issue #30: The page editor previews the saved, unpublished page in the consuming site framed at its preview URL. It sends one draft when it opens a page whose saved entry differs from the entry its last build used, then one per save, none while typing. The server builds the draft as building builds a tree, and signs it with the subordinate key and a time, with no preview key of its own. No draft is written to storage. Dynamic components run their published code only. Whoever may open the page may obtain its draft (`pages:read`). A preview URL is empty or an `http:` or `https:` URL without credentials: saving another is refused, and one already stored is not framed. | D-31 to D-36; PREVIEW-1 to PREVIEW-5, COMPOSITION-6, COMPOSITION-10, `agent-access.md` AGENT.TOOL-14, `sdk.md` SDK.U-9 |
| U-22 | 2026-12-15, RFC-0070: The page editor uses a unified client-side working copy of `page.contents` where adding, removing, reordering, and editing values all happen locally at 0 ms and commit atomically through typed remote commands (`savePage`, `buildPage`, `undoPage`, `redoPage`, `setPreviewURL`, `setWebhookURLs`) keeping `alertPending`. Node switching stays client-side via shallow routing without losing unsaved edits; leaving the page guards unsaved changes, shortcuts save/undo/redo, Build flags unbuilt changes, and the layout fixes F-37 (`pages` list for link pickers). | D-37, D-38, D-39; COMPOSITION-3, COMPOSITION-4, COMPOSITION-5, COMPOSITION-6, COMPOSITION-7, COMPOSITION-13, COMPOSITION-15, COMPOSITION-16, COMPOSITION-18, COMPOSITION-19, COMPOSITION-20, F-37 |
| U-23 | 2026-12-15, RFC-0071 (issues #57, #58): The page editor adds client-side moving, duplicating, and cross-page copy/pasting of node subtrees (validated on Save), insert-at-position, a tabbed searchable tree outline with breadcrumbs and automatic node summaries, and uniform leading-handle drag sorting and item removal across `components`, `documentReference`, `storageResource`, and `link` attributes while preserving picker order. | D-40, D-41, D-42; COMPOSITION-5, COMPOSITION-10, COMPOSITION-12, COMPOSITION-16, COMPOSITION-17, COMPOSITION-19, COMPOSITION-21, COMPOSITION-22, COMPOSITION-23 |
| U-24 | 2026-12-15, RFC-0072: Replaces server-signed page drafts entirely with 10-minute delegated `ML-DSA-65` preview grants (`genoacms.previewGrant.v1`, issued under `pages:read`) and browser-side live draft assembly and signing while typing (breaking change to preview). Adds capture-phase click-to-select, editor-to-preview highlight, and responsive viewport presets. | D-43, D-44, D-45; COMPOSITION-10, PREVIEW-1, PREVIEW-2, PREVIEW-3, PREVIEW-4, PREVIEW-5, `sdk.md` SDK.U-10, `signing.md` SIGNING.U-9 |
| U-25 | 2026-12-25: when renewing a preview grant fails, the editor waits for the next edit or `Reload` instead of trying again by itself. Saving a page without a change still needs an edit permission. | PREVIEW-3, COMPOSITION-10 |
| U-26 | 2026-12-01: one instance may hold components in several languages. A component's language is chosen when it is created and never changes. | D-46; CODE-6 |
| U-27 | 2026-12-25: markdown on a page loses `style` and `form` elements, and keeps inline styles. | D-47; TREE-3 |
| U-28 | 2026-12-27, issue #70: pages are called compositions everywhere, in the SDK and its components too (`<GenoaComposition>`). No name of before is kept, and nothing stored is migrated. | D-48; COMPOSITION-1 to COMPOSITION-23, TREE-1 to TREE-6, PREVIEW-1 to PREVIEW-5 |
| U-29 | 2026-12-27, issue #70: a component can have several targets, which can be changed at any time. Each target has a body of its own, and the attributes are shared. | D-49; CODE-7, PUBLICATION-8 |
| U-30 | 2026-12-27, issue #70: compositions may mix targets. A component for the web can hold one for `wasm`, and never the other way round. The rule is general, and names no platform. | D-50; COMPOSITION-25, TREE-7 |
| U-31 | 2026-12-27: prebuilt components are allowed below `wasm` too, because refusing them would limit programs in C severely. They are not marked with platforms for now. | D-51; COMPOSITION-25 |
| U-32 | 2026-12-27: the code of a dynamic component stored before targets existed is read as its first target. Anything else about it may break. | D-49; CODE-8, COMPOSITION-25 |

## Closed findings

Found on 2026-10-27 by reading the code at `8161e000`, and not reproduced, unless the row says
otherwise.

## Verification

Every statement names the tests that carry its ID. The statements about the screens are also
verified at `e2e` (RFC-0045). HISTORY-2, the changed statements of RFC-0039, and CODE-5 and CATALOG-9 as
RFC-0045 changed them are not yet audited for falsification.

- **`unit`, in Node.** Permissions (CATALOG-11, COMPOSITION-10) are tested on the `*User*` services with
  storage stubbed. The history (HISTORY-1) on the generic operations and on the header, body and page
  entry. Publication (PUBLICATION-1 to PUBLICATION-5, PUBLICATION-7) on `publishComponent` with storage and the key stubbed,
  the real TypeScript adapter, and real ML-DSA-65 signatures. Deletion's dependants (CATALOG-10) on
  `listPagesPinning` with stored trees.
- **`unit`, in Chromium** (vitest browser). The link editor (COMPOSITION-12), mounted on its own.
- **`e2e`** serves core built with `genoa.config/e2e.ts` against an instance of the run's own in
  the test bucket, and drives the screens in Chromium as an administrator.
  `packages/core/e2e/components.test.ts` covers the catalog, the registrar, the code editor,
  publication and deletion: the remote forms of saving a body, publishing and deleting (F-20), and,
  since RFC-0045, the flows of the old Playwright suite. `packages/core/e2e/pages.test.ts` covers
  page creation, composition, editing, building, revision pinning and deletion (RFC-0045).
- **Demo content**, outside every level: `pnpm --filter @genoacms/core run demo` publishes the
  pages the consumer demos render, through the screens as an author would, so the SDK verifies
  documents the CMS signed, not ones a script wrote. `demo:clean` removes pages before components,
  since a component a published page pins cannot be deleted (CATALOG-10).
- *History.* Until RFC-0045 the screens were driven by a Playwright suite,
  `packages/core/tests/components.spec.ts`, `pages.spec.ts`, `pageComposition.spec.ts` and
  `revisionPinning.spec.ts`. It needed the development credentials, ran in no CI job and was no
  level of `docs/README.md` (`build.md` BUILD.F-32), so it gated nothing: F-20 shipped past it.

Not covered by any test: the storage layout as a whole (CATALOG-1) and value resolution in the built tree
(TREE-3).

**S-1.** 2026-12-10, falsification audit of PUBLICATION-7, COMPOSITION-6, COMPOSITION-10 and COMPOSITION-13 as RFC-0054 changed them
(`035607d6`), and of the error orders and permission checks that commit rewrote (COMPOSITION-2, COMPOSITION-5,
TREE-1, TREE-2, CATALOG-7, CODE-2, CATALOG-11, `authorization.md` ACCESS.DECLARATION-3, ACCESS.CHANGE-1, ACCESS.CHECK-3, `signing.md` SIGNING.SCREEN-2), by
an agent that wrote none of the code, with 63 mutations of the page, component, authorization and
signing routes, services and Svelte components, run against the 15 unit files that carry those IDs
and the browser test of `ComposableComponentsState.svelte`, and each survivor against the whole
node suite. 49 fail a test; three change nothing observable (settling the history depth on the
registrar and in the editor, whose reads absorb every failure, and starting the composable listing
after the entry, which no statement orders). Counterexamples: F-29 to F-32, `authorization.md`
ACCESS.F-18. It also found PUBLICATION-7's `<message>` undefined against `handleError`, and CATALOG-11, ACCESS.CHECK-3, ACCESS.DECLARATION-3,
ACCESS.CHANGE-1 and SIGNING.SCREEN-2 not naming the new unit tests RFC-0054 added for them.

**S-2.** 2026-12-10, falsification re-audit of PUBLICATION-7, COMPOSITION-10 and COMPOSITION-13 and `authorization.md`
ACCESS.DECLARATION-3 as the amendment of RFC-0054 tested them (`e21aecff`), by an agent that wrote none of the
code, with 32 mutations of `Components.svelte`, `CreatePage.svelte`,
`ComposableComponentsState.svelte`, the page list and editor loads, the composable listing and
`resolution.server.ts`. They were run against the three browser tests of the page screens,
`pages.test.ts`, `permissions.test.ts` and `signedManifests.test.ts`, and each survivor against the
whole unit suite. All 11 mutations that survived S-1 now fail a test, and F-29 to F-31 and ACCESS.F-18
hold for the cases they named. Of 21 new mutations, 13 fail a test; one changes nothing observable
(a closed dialog mounted without its button); three contradict no statement (empty catalog text on
either screen, hiding a single composable component in `CreatePage`, and swallowing an
`agents.json` outage into `[]` when `roles.json` and `users.json` verify). Counterexamples: F-33,
F-34, `authorization.md` ACCESS.F-19. It also found ACCESS.DECLARATION-3, ACCESS.CHANGE-1 and SIGNING.SCREEN-2 still not naming the tests that
carry their IDs.

**S-3.** 2026-12-12, falsification audit of CATALOG-3, CATALOG-4, CATALOG-7, CATALOG-9 to CATALOG-11, PUBLICATION-2, PUBLICATION-5,
PUBLICATION-6, COMPOSITION-3, COMPOSITION-8, TREE-1, and TREE-3 as RFC-0056 and RFC-0059 changed them (`5aff13e1`), by an
agent that wrote none of the code (part of the 97-mutation RFC-0056/0057 and 59-mutation
RFC-0058/0059 passes). Found one draft-reader defect in `dependents.server.ts`: `readDraftNodes`
threw `TypeError` instead of treating a draft with a `null`/non-object node or attribute entry as
unreadable (`CATALOG-10`, `COMPOSITION-8`). Fixed in `8f3747a9` and closed the surviving test gaps
(`dependents.server.test.ts`, `catalog.test.ts`, `tree/index.test.ts`, `publication/io.server.test.ts`,
`pages/actions.test.ts`).

**S-4.** 2026-12-14, falsification audit of every statement RFC-0064 adds or changes here, at
`8c10c2f4`, by an agent that wrote none of the code, with throwaway unit tests. Counterexample:
F-35. J-1c and J-5d are tested only at `e2e`, and were not audited for scenarios.

**S-5.** 2026-12-25, falsification audit of the first corrections of PREVIEW-1, PREVIEW-3, PREVIEW-4, COMPOSITION-4, COMPOSITION-17
and COMPOSITION-19, not yet committed, on top of `815b2995`. Claude Opus wrote the corrections. Gemini Neon, a
model of another family that had written none of them, attacked them. Counterexamples: F-40 to F-43 and
F-46 to F-49, each reproduced by a failing test before it was fixed. F-44 and F-45 were found while those
tests were written. Claude Opus then made 35 mutations of the corrected code, and a test failed for each.
The statements as amended after this audit have not been audited again.

## History

*History.* Until RFC-0095, of 2026-12-27, a composition was called a page. The decisions, findings and verifications dated
before it say `page`, and use the names of then, such as `pages:read` and `genoacms.pageTree.v1`.

*History.* Until the component rework of August and September 2026, a component's attributes were
derived from its source by the language adapter and rematched by name on every publication, a
release was two signed documents (a header and an executable), page nodes embedded a dynamic
component's source, and prebuilt nodes were recognised by having no pin. The code's doc comments
record each step; this document starts from the state at `8161e000`.
