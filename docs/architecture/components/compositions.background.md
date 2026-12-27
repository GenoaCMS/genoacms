---
type: background
---

# Compositions and the composition editor: background

Why [`compositions.md`](compositions.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-11

**A composition may only introduce published components (PUBLICATION-7).** The composition editor offers only
components with a publication.
*Why:* a node of a component never published has no pin, and the consumer refuses to render it.
The editor is where the choice is made.
*Cost:* none beyond the check itself: the actions refuse a component without a publication (COMPOSITION-2, COMPOSITION-5).

### D-14

**A screen reads each object once per request, and waits only for what it renders first (COMPOSITION-13, PUBLICATION-7, CODE-2, CATALOG-7).** Reads that do not depend on each other run together, and a composition and its composable components share one read of each header.
*Why:* object storage is paid per round trip; opening a composition read every composable header twice and each used header a third time before it could render.
*Cost:* the slot picker can open before its components arrive; a request that ends in 404 or a refusal may already have started reads it then discards.

### D-15

**Changing the preview URL writes back the stored nodes untouched (COMPOSITION-6).**
*Why:* the preview URL depends on no component, and rebuilding the nodes cost one read per component used.
*Cost:* the preview URL of a composition F-9 has broken can still be changed.

### D-24

**Only a reference that a save adds is checked (COMPOSITION-14).** A reference
already stored is kept as it is, even when its collection is no longer accepted, no longer exists,
or the user cannot read it.
*Why:* picking is where a user exercises access to a collection. Checking stored references again
would make a node unsaveable after the accepted collections narrow, a collection is removed, or a
grant is revoked, for a user who may be changing another attribute.
*Cost:* a stored value may break the attribute's current `enum`, and the tree then carries it. The
node editor shows it (COMPOSITION-15); only removing it fixes it.

### D-25

**Whoever opens a node sees the documents it references whole (COMPOSITION-15, COMPOSITION-17).** The server reads each referenced document without the user's collection permissions.
*Why:* U-17. A user editing a composition has to see what it shows. Only stored references are read, so
the read reveals nothing a composition does not already reference. A user who cannot read the collection
cannot add a reference into it (COMPOSITION-14), so the reference is there by someone else's choice.
*Cost:* `compositions:read` reveals, field by field, every document a composition references, also of a
collection the user holds no grant on, and fields COLLECTIONS.DOCUMENT-2 would hide.

### D-26

**The composition editor picks documents through the collection listing (COMPOSITION-16).** It opens the picker of `collections.md` COLLECTIONS.PICKER-1 once per collection, and the picker replaces
the references into that collection.
*Why:* the listing is already the picker of reference fields (COLLECTIONS.LIST-5); one picker serves both.
*Cost:* references into several collections are picked one collection at a time, and the
references just picked move to the end of the value.

### D-27

**Webhook URLs belong to the composition, and to whoever publishes it (COMPOSITION-18, TREE-6).**
They are a member of the entry, beside `previewURL`, outside `contents` and its history, and
setting them needs `compositions:publish`.
*Why:* they say who is told when the composition is built, which is part of publishing it, as the preview
URL says where it is shown. Outside `contents`, undoing an edit of the composition never changes who is
told.
*Cost:* a URL wanted for every composition is set on each composition. The entry is unsigned, so the policy's
`webhookOrigins`, checked again when anything is sent, is what limits where requests go
(`webhooks.md` WEBHOOKS.D-3).

### D-28

**Only a publisher sees a composition's webhook URLs (COMPOSITION-18, `agent-access.md` AGENT.TOOL-8).** The composition
screens and `get_composition` leave them out for a principal without `compositions:publish`.
*Why:* the deploy hook of a hosting platform takes any request to its URL as an order to rebuild, so
such a URL is a secret, and `compositions:read` is held by every editor.
*Cost:* an editor cannot see which sites a composition notifies. The entry holds the URLs unhidden, so whoever can read the default bucket reads them; keeping them secret there is the operator's restriction of that bucket (`webhooks.md` WEBHOOKS.U-8).

### D-35

**A preview URL is empty or `http:` or `https:`, when it is saved and when it
is framed (COMPOSITION-6, PREVIEW-2, `agent-access.md` AGENT.TOOL-14, F-36).**
*Why:* a frame's `javascript:` URL runs in the CMS's origin, and a preview URL is set by any content
editor or agent. A user name or password in it would reach public trees through internal links
(TREE-3), as COMPOSITION-18 refuses them in webhook URLs. Refusing it on save keeps it out of storage, and checking it when framing covers what
is stored already, without a migration. The channel also needs an origin.
*Cost:* a composition holding another scheme shows no preview until its URL is changed. Its value still
reaches internal links in built trees (TREE-3), which only a site's own rendering guards.

### D-37

**Unified client-side working draft with atomic whole-composition remote commands (COMPOSITION-19).** Every content and structural edit mutates a cloned in-memory working copy of `composition.contents` at 0 ms latency (with a local undo/redo stack for unsaved edits). `saveComposition` and `buildComposition` submit the whole working `contents`, diffing against storage on the server to enforce permissions and validations, and return `{ version, composition, componentSchemas, canUndo, canRedo, built }` rebuilt from headers (COMPOSITION-3).
*Why:* Previously, deleting or reordering a child mutated local state while adding a child wrote directly to the server, causing remove-then-add on `maxItems` slots to fail and wiping unsaved edits. Whole-composition working drafts eliminate split-brain persistence, make every edit instant, and cut saves from three round trips to one while keeping `alertPending`.
*Cost:* Server-side validation of structural edits runs on Save (guided locally by loaded schemas), and `saveComposition` validates a full `CompositionContents` diff.

### D-38

**Node switching stays in client memory via shallow routing, with lazy referenced-document queries (COMPOSITION-3, COMPOSITION-15, COMPOSITION-16, COMPOSITION-19).** Clicking another node updates the URL via `goto(url, { shallow: true })` without re-running layout load or losing unsaved edits on the previous node. The layout provides `readableCollections` and `compositions` (fixing F-37), and `nodeReferencedDocuments({ composition, nodeUid, version })` lazily reads stored references only for nodes that hold `documentReference` attributes.
*Why:* The entire `composition.contents.nodes` map is already in memory, and preserving unsaved edits across node switches lets authors edit multiple nodes before pressing Save once.
*Cost:* Changing `version` invalidates the client's referenced-document query cache; saved composition state must stay in `$state.raw` so editing never mutates the baseline snapshot.

### D-39

**Unsaved composition edits are guarded on exit, with local-then-server undo/redo and build-state visibility (COMPOSITION-20).** Leaving the composition editor while `dirty` triggers `UnsavedChangesGuard` (switching nodes within the same composition never discards work). `Ctrl/Cmd+S` saves, `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` step the local undo stack first and then server history (`undoComposition`/`redoComposition`), and `Build` displays an unpublished-changes badge when `built` is `false`.
*Why:* Prevents lost work on navigation, gives instant undo/redo while editing, and shows at a glance when saved edits are not yet built.
*Cost:* In-flight commands suppress keyboard shortcuts so repeated `Ctrl+S` cannot fire a stale version.

### D-40

**Tree operations edit the local working draft and are validated whole on Save (COMPOSITION-21).** Moving, adding at a position, removing, duplicating, and pasting subtrees all execute immediately on the client working copy using pure tree helpers shared with the server. On `saveComposition`, the server validates shape, node count cap (`<= 200` new nodes per save, acyclic single-parent tree), published component headers, `AGENT.TOOL-11` values, slot `items.enum` / `maxItems`, and `COMPOSITION-14` reference rules, requiring `compositions:structure_edit` for structure changes and `compositions:content_edit` for any changed or non-default attribute values.
*Why:* Keeps every tree operation instant (0 ms) and consistent with D-37 while enforcing every security boundary on the server against untrusted client payloads (F-5, F-6).
*Cost:* Introducing non-default values via duplicate or paste requires both `compositions:structure_edit` and `compositions:content_edit` (moving, removing, and adding empty default nodes stay `compositions:structure_edit` alone).

### D-41

**Ordered list editors share one sortable control with isolated zones, leading drag handles, and order-preserving pickers (COMPOSITION-16, COMPOSITION-22).** `Sortable` requires a unique drag zone `type` per list, pairs with a leading drag handle at the start of each item, and is used by `components`, `documentReference`, `storageResource`, and `link` (with stable client row IDs for links). Picker confirmation keeps existing items in place, removes deselected items, and appends newly selected items in selection order.
*Why:* All four attributes publish ordered lists, yet three lacked reordering, two lacked per-item removal, pickers destroyed interleaved multi-collection order, and untyped zones allowed cross-list drops.
*Cost:* Supersedes the "moves to the end" note in D-26.

### D-42

**Nodes are distinguished by an automatic summary subtitle, not an editable custom label (COMPOSITION-23).** Slot rows and tree outline items derive a short subtitle (at most 48 characters including `…`) from the node's first non-empty `string`, then `text`/`markdown`, then `documentReference` (`collection/id`), falling back to `#<uid.slice(0,5)>`.
*Why:* Works immediately for every existing composition and component with zero schema or storage changes.
*Cost:* Container nodes holding only child slots still fall back to their short UID prefix.

### D-48

**What is built from components is a composition, not a page, in every name (COMPOSITION-1, COMPOSITION-10, COMPOSITION-11, TREE-1).** The screens,
the addresses, the stored paths, the signed types, the permissions, the agent tools, the webhook event, the reasons and the SDK all
say it:

```ts
const composition = await genoa.composition('home')      // was genoa.page('home')
```

A page is still a page of a website, a screen of the CMS, or a part of a long listing. The codes of the statements
follow the name: what is `COMPOSITION-4` now had the code `PAGE` before, and `docs/former-ids.md` says so. The numbers did not change.
*Why:* U-28. A tree of components is about to hold programs that no browser runs (issue #70), and a game's content is not a
page. The name is in signed documents and in every consumer's code, so it is changed before 1.0 (issue #64) or never.
*Cost:* every name a site, an agent, a role or a webhook receiver uses changes at once, and what is stored under the old names
is no longer found. Nothing reads it, and nothing moves it (U-28). A stored role that names an old permission makes the whole roles document
invalid, so every stored role is lost (ACCESS.MANIFEST-1, ACCESS.MANIFEST-3), and a declared one that does locks everybody out (ACCESS.DECLARATION-1). Commits and changelogs keep the old IDs.

### D-50

**Whether components fit is decided for a parent and its child, not for the composition (COMPOSITION-25, TREE-7).**

```text
website (prebuilt)
└─ hero (web)
   └─ galaxy (wasm)          fits: a website can run it
      └─ chart (web)         refused: whatever runs galaxy may have no browser
```

*Why:* U-30. One target for a whole composition would forbid a website to show a `wasm` component. The flag `platformBound` comes from the
adapter (CONTRACT.D-27), so the rule names no platform.
*Cost:* a build that is not bound to its platform is taken to run anywhere. With a second such platform beside `wasm`, that has to be looked at again. A component that loses a build can break compositions that hold it. They find out when they are built, and the trees built before go on
working, because they pin a publication (D-10).

### D-51

**A prebuilt component may stand anywhere (COMPOSITION-25).** Under a component built for `wasm`, the consumer's function has to return bytes (`wasm.md` WASM.CONSUMER-1).
*Why:* U-31. The parts a native program is made of are its prebuilt components. Refusing them below `wasm` would leave such a program little to
compose. Only the consumer knows what its function returns.
*Cost:* the CMS cannot warn an editor who puts a component of the website below a `wasm` one. The preview shows it. Marking the platforms a prebuilt
component is supplied for can be added later: one without marks would fit anywhere, as now.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-4 | **A page name is not validated (COMPOSITION-2).** It is joined into a storage path, so a name containing `/` or `..` addresses another object of the default bucket: `../../components/headers/<uid>.json` writes a page entry over a component header. Creating a page with an existing name overwrites that page. | fixed, RFC-0039 |
| F-5 | **Adding a child node trusts the client's component header (COMPOSITION-5).** The child is built from the `schema` form field as submitted: its `entryReference` and attributes are the client's, not those of a stored, published component, and the slot's `items.enum` is not checked. A node that does not exist fails with a `TypeError`, answered as 500, because the failure it builds is not returned. | fixed, RFC-0039 |
| F-6 | **The update action can change a page's structure with `pages:content_edit` (COMPOSITION-4).** It replaces the node with the one the client sends, unvalidated, so the value of a `components` slot can be rewritten: children removed, reordered, or pointed at other nodes of the page. The client's `name` and `schema` fields are stored in the entry with it. | fixed, RFC-0039 |
| F-7 | **A child removed from a slot stays in the page (COMPOSITION-4).** Its node is left in `contents.nodes` with nothing referring to it. | fixed, RFC-0039 |
| F-8 | **Creating a page accepts any component (COMPOSITION-2).** The root component is the form's `componentUID`, published or not; only the editor's offer is limited (PUBLICATION-7). | fixed, RFC-0039 |
| F-17 | **`setStorageResourceValue` stores one object where a list belongs (COMPOSITION-6).** It sets a `storageResource` value, a list (CATALOG-3), to the first item of the selection, so building the page then fails on it. No screen calls the action: the file control saves through `update` (COMPOSITION-4). | fixed, RFC-0039 |
| F-32 | **`/components/pages` could record a `components:read` denial asynchronously after answering, and the COMPOSITION-10 test would not notice (COMPOSITION-10).** The test inspected activity records immediately after `load` resolved, missing an unawaited fire-and-forget denial. Found 2026-12-10 by the falsification audit of RFC-0054 (S-1). | fixed, RFC-0054 (`e21aecff`) |
| F-34 | **A `components:read` denial recorded after a short delay on `/components/pages` could pass the COMPOSITION-10 test when run alone (COMPOSITION-10).** A single `setTimeout(0)` flush missed a 10 ms delayed denial when `permissions.test.ts` ran with `-t`. Found 2026-12-10 by the falsification re-audit of RFC-0054 (S-2). | fixed, RFC-0054 (`e0258434`) |
| F-35 | **A node whose stored document reference value is damaged cannot show its referenced documents.** Breaks COMPOSITION-15. Reading took every stored value for a list of references: `null` rejected with a `TypeError`, and a string read a collection named `undefined`. Saving already counts such a value as empty (COMPOSITION-14). Found 2026-12-14 by S-4. | fixed by amending RFC-0064: COMPOSITION-15 says a damaged value references nothing |
| F-36 | **A content editor can run script in the CMS as anyone who opens the page.** Breaks nothing stated: no statement says what the page editor frames. The editor frames the stored `previewURL` as given, and `changePreviewURL` (COMPOSITION-6) and `set_preview_url` (`agent-access.md` AGENT.TOOL-14) store any string. A `javascript:` URL then runs in the CMS's origin, with the session of whoever opens the page. Found 2026-12-14 by reading the editor's layout while drafting RFC-0069; not reproduced in a browser. | fixed, RFC-0069 (`2587e32c`): COMPOSITION-6 and `agent-access.md` AGENT.TOOL-14 refuse to store, and PREVIEW-2 refuses to frame, any URL but `http:` and `https:` |
| F-37 | **The internal link picker in the page editor is empty (COMPOSITION-12).** `Links.svelte` passes `page.data.pages` to `Link.svelte`, but `[pageName]/+layout.server.ts` does not return `pages` (only `/components/pages/+page.server.ts` does). Found 2026-12-15 during adversarial review of RFC-0070. | fixed (`52b315c8`) |
| F-39 | *History.* **The path of a published page tree goes through a path library.** Breaks COMPOSITION-11. A name with `..` would address another object. Nothing reaches it today, because a page's entry is read or deleted first, and its path is built as given. Found 2026-12-23. | fixed, RFC-0084 (`eb50a142`) |
| F-48 | *History.* **A document picked and not yet saved showed `Loading <collection>/<id>…` for good, once another node had been shown and then this one again.** Breaks COMPOSITION-17. The editor looked for it among the documents of the stored node only. Found 2026-12-25 by S-5. | fixed by amending RFC-0064 |
| F-49 | *History.* **A command of the dialogs `Edit preview URL:` and `Webhook URLs` that threw showed no reason.** Breaks COMPOSITION-19. Found 2026-12-25 by S-5. | fixed by amending RFC-0070 |
