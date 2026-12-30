---
type: background
---

# Component catalog: background

Why [`catalog.md`](catalog.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**One catalog holds both kinds, and the kind decides what is stored (CATALOG-2, CATALOG-6).** Every
component has a header in one directory. A dynamic one also has a source definition. Creating,
deleting and publishing read the stored kind and never one the caller supplies.
*Why:* a component's description is the same thing for both kinds, and a composition composes from both.
Dispatching on a kind the request names would let a client delete a dynamic component through the
header path and leave its source and signed publications behind.
*Cost:* every write reads the stored header first.

### D-2

**An attribute is a meta-schema, and an unset constraint is an absent key (CATALOG-3).** An
attribute carries a JSON Schema of its value and nothing beside it. An unset constraint is omitted,
never `null`, `undefined` or empty.
*Why:* headers are signed over their RFC 8785 canonical form, where `{"minimum":null}` and `{}`
are different bytes. Two producers spelling "unset" two ways would sign one component two ways.
*Cost:* every producer has to omit, and a two-way binding in the editor cannot express omission.

### D-3

**Permissions follow the intent of an operation, and are instance-scoped (CATALOG-11, COMPOSITION-10).**
Components: `read` sees the catalog, `register` creates and deletes, `modify` changes a description,
`code` reaches source. Compositions: `read`, `content_edit`, `structure_edit`, `publish`, `delete`. No
operation takes a resource.
*Why:* describing a component and writing executable code are different trust levels, and so are
changing a value on a composition and changing its shape. Storage offers one upsert, so the intent has to
be named by the operation.
*Cost:* a grant cannot be limited to one component or one composition. The content/structure line is
drawn by what an edit changes: a value is content, a slot is structure.

### D-12

**A component pinned by a published composition cannot be deleted (CATALOG-9, CATALOG-10).** Deletion
lists the compositions whose published tree pins the component and refuses while there is any.
*Why:* a deleted component's publications are removed with it, so a published composition pinning it
would fail to render. A warning would need a surface to show it on, and the bulk selection has
none. A tree that cannot be read or does not verify is not served, so a component it pins holds up
no working composition: it is shown in the confirmation but does not refuse, or one corrupt tree would
block every deletion.
*Cost:* only published trees are consulted, not composition entries (F-9). Every deletion reads every
published tree.

### D-16

**`richText` is removed rather than implemented (CATALOG-3, TREE-3).**
*Why:* F-10. `markdown` already covers formatted text end to end (editor, preview, sanitized HTML build), while `richText` had no composition editor control and always built `''`.
*Cost:* any pre-existing component header or composition entry carrying a `richText` attribute becomes invalid under CATALOG-4 and must migrate to `markdown`.

### D-18

**Deletion checks current draft compositions and internal composition links, not only published trees (CATALOG-9, CATALOG-10, COMPOSITION-8).** Deleting a component is refused while any published tree OR current draft composition entry (`entry.contents.nodes`, excluding `history`/`future`) references it; deleting a composition is refused while any other draft composition entry outside the current deletion batch holds an internal link to it. Unreadable draft entries are reported under `unreadable` without blocking deletion (matching `D-12`'s rule for unreadable published trees).
*Why:* F-9. Deleting a component referenced only by a draft made that draft unopenable, and deleting a linked composition broke every linking composition's next build; scanning uncapped `history`/`future` would make components permanently undeletable, and excluding batch siblings lets mutually-linking compositions be deleted together.
*Cost:* deleting a component or composition scans raw composition entries in `.genoacms/compositions/entries/` before removing anything; undoing a composition back to an earlier step that used a deleted component is not prevented by delete-time checks, and published trees or header `link` defaults are not scanned for composition links.

### D-22

**A document reference names its collection, and carries no default (CATALOG-13).** A value is a list of `{ collection, id }`. The accepted collections constrain
`collection` with `enum`; absent, any collection of the catalog is accepted.
*Why:* a value whose form depends on the constraint would change form whenever the constraint
changes. `enum` is how JSON Schema already says it, so a reader of the published schema needs no
rule of ours. A default would place references on every new node without anyone who can read the
collection having picked them (COMPOSITION-14), and the registrar would need a picker of its own.
*Cost:* every reference repeats its collection's name. An author picks the documents on every node.

### D-29

**Prop names are checked on save and publish for both kinds, never by header validity (CATALOG-15, PUBLICATION-4).** Existing headers carry UUIDs in `attribute.name` and stay readable under CATALOG-4 and CATALOG-7. A newly added attribute of either kind starts with an empty `name` that may be saved as a draft; non-empty prop names must qualify on save, and every attribute must have a qualifying prop name before publishing.
*Why:* refusing legacy headers under CATALOG-4 would make existing components vanish from the catalog instead of letting authors name their props and republish. Applying the same prop-name rules to dynamic components documents each parameter and lets a later RFC switch them to named props without migrating data. Allowing an empty prop name on save lets authors configure attributes before publishing without losing drafts.
*Cost:* an author can save a draft with an empty prop name and hit the refusal at publish time; saving an untouched legacy component of either kind requires fixing its UUID prop names first.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | **`components:modify` can create a component.** Updating a header (CATALOG-8) does not check that the component exists: a header with a new `uid` is stored as a new component, without `components:register`, and of either kind, so a `dynamic` one without a source definition (CODE-2 then fails on it). | fixed, RFC-0039 |
| F-2 | **A header update can change the stored kind.** CATALOG-8 stores the submitted `type`, so a prebuilt component becomes dynamic without a definition, or a dynamic one prebuilt while its definition stays in the bucket; undo replays such a step too. D-1 says the kind is fixed at creation. | fixed, RFC-0039 |
| F-3 | *History.* **A header is not checked for consistency (CATALOG-4).** Nothing requires an attribute's key to equal its `uid`, `attributeOrder` to list exactly the keys of `attributes`, or its entries to be distinct. The published order is what a consumer calls the component's parameters by (PUBLICATION-4). | fixed, RFC-0059 (`dcf00bcd`) |
| F-9 | *History.* **Deleting a component breaks the drafts that use it, and deleting a page breaks the pages that link to it.** CATALOG-9 consults only published trees. A page entry with a node of a deleted component can no longer be opened (`No page named "<name>"`, COMPOSITION-3), edited or built (only `changePreviewURL` still succeeds on it via direct POST, agent tool or concurrent deletion, COMPOSITION-6). A page linking to a deleted page fails to build (TREE-3). | fixed, RFC-0059 (`dcf00bcd`) |
| F-11 | **Concurrent saves overwrite each other.** Every save of a header, a body or a page reads, changes and writes without a precondition, so of two editors saving the same object the later wins silently and the earlier's step is lost from the history. | fixed, RFC-0039 |
| F-12 | *History.* **A failed read is read as absence.** Reading a header (CATALOG-7) or a pointer (PUBLICATION-5) treats any storage failure as a missing object, so an outage makes a component look absent or unpublished; opening a page (COMPOSITION-3) answers any failure as 404. | fixed, RFC-0056 (`08a98222`) |
| F-15 | *History.* **A deletion of a prebuilt component that does not exist says it is dynamic (CATALOG-9).** The refusal is `components/not-prebuilt: <uid> is a dynamic component. …` for a reference that names nothing. | fixed, RFC-0056 (`08a98222`) |
| F-18 | *History.* **Deleting through the registrar reads the component before the permission is checked (CATALOG-11).** The kind decides which service deletes, so the header is read for a principal who may then be refused. | fixed, RFC-0059 (`dcf00bcd`) |
| F-19 | **A published tree that cannot be read counts as no tree (CATALOG-10).** A tree file that is not JSON, or whose read fails for any reason other than absence, was left out of the unreadable pages, so the deletion dialog did not show it. | fixed |
| F-25 | *History.* **A slot's `minItems` is declared but never enforced (CATALOG-3).** CATALOG-3 lets a `components` attribute carry `minItems`, and the registrar offers it, but no page edit and no build checks it. Adding or moving a child checks only `items.enum` and `maxItems` (AGENT.TOOL-10, AGENT.TOOL-12), a node is created with its slots empty, and a slot edit (COMPOSITION-4) or removing a node (AGENT.TOOL-13) may leave a slot with fewer children than its minimum. Building the page (TREE-1) does not check it either, so a page is published with a slot below the minimum its component's author declared. No statement says the minimum is enforced, so none is contradicted. Found 2026-11-20 by reading `page/edits.ts`, where `acceptanceRefusal` compares only `maxItems` and `removeNode` checks no count. | fixed, RFC-0059 (`dcf00bcd`) |
| F-28 | *History.* **A `link` or `storageResource` attribute cannot be given a default (CATALOG-3).** CATALOG-3 lets either carry `default`, a list in the value form of a page, but the meta-schema types each `default` item with the meta-schema of the item schema (`linkMetaSchema`, `storageResourceMetaSchema`), so a list of links or of `{ bucket, name }` objects is refused, and only a list of schemas passes. The two expected failures of `layout.test.ts` reproduce it. Found 2026-11-26 when CI's results check refused those two tests for citing no finding. | fixed, RFC-0059 (`dcf00bcd`) |
| F-38 | *History.* **Somebody who may register components and upload files can delete the security data of the CMS.** The identifier of a component goes into storage paths as it comes, through a path library. They upload a component header outside `.genoacms/` whose `uid` is `../../security`, and delete the component `../../../<its place>`. Core then deletes the folder `.genoacms/security/`, with roles, users, agents and sessions. An agent can do the same with `delete_component`. Reading and changing go through the same paths. Shown 2026-12-23 against memory storage. | fixed, RFC-0084 (`eb50a142`) |
