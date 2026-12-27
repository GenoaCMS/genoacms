---
type: architecture
title: Pages and the page editor
codes: [COMPOSITION]
verified: 0402b88f
---

# Pages and the page editor

## Overview

A **page** is a tree of component nodes, each holding a value for every attribute of its component. The
editor changes a working copy in the browser, and a save stores it whole.

```mermaid
flowchart LR
  user[User] -->|edits| copy[Working copy, in the browser, COMPOSITION-19]
  copy -->|savePage, COMPOSITION-4| entry[(page entry)]
  copy -->|buildPage, COMPOSITION-4| build[Build and preview]
  catalog[Component catalog] -->|published components only, PUBLICATION-7| copy
  documents[Collections] -->|picked references, COMPOSITION-16| copy
  click build "build-and-preview.md"
  click catalog "catalog.md"
  click documents "../collections.md"
```

### Open findings

None.

## Specification

### Pages

#### COMPONENTS.COMPOSITION-1 · A page entry

```ts
interface PageEntry {
  name: string
  previewURL: string                       // where the consuming site shows the page; '' at first
  webhookURLs?: string[]                   // COMPOSITION-18; absent is none
  contents: {
    nodes: Record<string, ComponentNode>   // keyed by node uid
    rootNodeUid: string
  }
  history: Step[]                          // HISTORY-1, over contents
  future: Step[]
  lastModified: string                     // ISO 8601, set on every write
}

interface ComponentNode {
  uid: string                              // a random UUID
  entryReference: string                   // the component's uid
  name?: string                            // MAY be stored; replaced on read (COMPOSITION-3)
  data: Record<string, {                   // keyed by attribute uid
    uid: string
    name: string                           // the attribute's schema.title
    type: AttributeType
    schema?: object                        // MAY be stored; replaced on read
    value: AttributeValue                  // CATALOG-3
  }>
}
```

A slot's value lists node uids of the same page.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`
- Level: unit

#### COMPONENTS.COMPOSITION-2 · Creating a page

The form action `createPage` of `/components/pages` reads `name` and `componentUID`; when either is
missing it fails with 400 `{ reason: 'no-page-name' }`. A name COMPOSITION-11 refuses fails with 400
`{ reason: 'pages/invalid-name' }`; a name taken, with 409 `{ reason: 'pages/exists' }`; a
component with no valid header or no publication, with 400
`{ reason: 'pages/unpublished-component' }`. Otherwise it creates an entry named `name`, with an
empty preview URL and one root node of the component, written only if no entry of that name exists,
and answers 307 to `pages/<name>`. A new node has a value for every attribute of the component's
stored header: the schema's `default` when it is truthy, otherwise `false`, `0`, `''`, or `[]` for
`link`, `storageResource`, `documentReference` and `components`.

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-3 · Opening a page

`/components/pages` lists the entry names. `/components/pages/<name>` redirects 307 to
`<name>/<rootNodeUid>`, and a node uid the page lacks redirects to the root node. Reading an entry
rebuilds each node from its component's current header: `name` becomes the header's name; the data
holds one value per attribute the header has, keeping the stored value when the node has one and a
new value (COMPOSITION-2) otherwise, with the attribute's current name and schema; values of attributes the
header no longer has are dropped. An entry whose read fails with `ObjectNotFoundError`, or one with
a node whose component has no header (`NoSuchComponentError`), answers 404 `No page named "<name>"`.
A permission denial propagates (ACCESS.GRANT-5), and any other storage failure propagates as a server error.

Once the page is open, going to another node of it changes the address without opening the page again,
and keeps unsaved edits. A node uid the working copy (COMPOSITION-19) lacks shows the root node.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-4 · Editing a node

The remote commands `savePage` and `buildPage` take `{ page, version, contents }`, where `contents` is the
whole working copy (COMPOSITION-19). Without `version` or `contents`, they answer
`{ ok: false, status: 400, reason: 'no-diff' }`. `buildPage` requires `pages:content_edit` and
`pages:publish` before anything else.

The page's entry is read, and a `version` that is no longer current is refused first (HISTORY-2). The shape of
`contents` is checked next, before any header is read. Contents that break one of
these rules are refused with `pages/invalid-contents: <what is wrong>`:

- it is one tree from the stored `rootNodeUid`: every node is in it, and none twice;
- it adds at most 200 nodes;
- each node's `uid` is its key, and the `uid` of an added node is a UUID;
- the `entryReference` of an added node is a component identifier (CATALOG-16) of at most 128 characters;
- a stored node keeps its `entryReference`.

Of a node, only its `uid`, `entryReference` and the `value` of each attribute are read. The rest comes from
the component's current header (COMPOSITION-3). What differs from the stored entry is then checked:

| Difference | Rule | Refusal |
| :-- | :-- | :-- |
| a value of a non-slot attribute, or one of an added node that is not its default | AGENT.TOOL-11 (setting values), and COMPOSITION-14 (saving document references) for a `documentReference` | `pages/invalid-value: <attribute uid>: <what does not match>` |
| an added node | its component is stored and published | `pages/unpublished-component: <component uid>` |
| a slot that gained a child | its `items.enum` accepts every child | `pages/not-accepted: <component name>` |
| a slot that gained a child | it holds at most `maxItems` | `pages/slot-full: <attribute uid>` |

A value of an added node that equals its default is not checked, so an unfinished node can be saved. A slot
that gained no child is not checked either, so a header narrowed since does not stop other edits. A node
taken out of a slot leaves the page with every node below it. What each change requires is COMPOSITION-10's.

A refusal is answered as `{ ok: false, status, reason }`, with nothing written: 404 when the page does not
exist, 409 for a conflict, and 400 otherwise. A permission denial is answered with HTTP 403.

On success, one step is recorded (HISTORY-1), the entry is written conditionally on `version` (HISTORY-2), and the
answer is COMPOSITION-19's snapshot of the saved page. `buildPage` then builds the page (TREE-1) and adds
`webhooks`, the outcome of TREE-6. When the entry is written and building fails, it answers
`{ ok: false, status: 400, reason, saved }`, with `saved` the snapshot of the saved page.

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-5 · Adding a child node

Adding a child puts a node of the chosen component into a slot of the working copy (COMPOSITION-19). The node takes
its `name` and each attribute's `schema` from the component's header, and holds the default value of each
attribute (COMPOSITION-2). AGENT.TOOL-10's refusals of a slot apply, and are shown.

The node is inserted at a 0-based `position`, limited to the slot's length, or at the end without one. A
node offers `Add child`, `Add above` and `Add below` (COMPOSITION-23). Removing a child also removes every node
below it. Both are stored by the next save (COMPOSITION-4).

- Test: `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-6 · The preview URL and files

The remote command `setPreviewURL` takes `{ page, version, value }` and writes `value` as the entry's
`previewURL` conditionally on `version`, without recording a step. Without them, it answers
`{ ok: false, status: 400, reason: 'no-diff' }`. It changes only `previewURL`: the nodes are written back as
stored, and it succeeds on an entry with a node whose component has no header. It answers
`{ ok: true, version, previewURL }`, and the editor keeps its unsaved edits.

A `value` is accepted when it is `''`, meaning no preview. It is also accepted when a URL parser reads
it as an absolute `http:` or `https:` URL with no user name or password. Any other is refused with status 400
and the reason `pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`,
before the entry is read, and nothing is written. The dialog `Edit preview URL:` shows the reason. A
preview URL stored already is not checked again: other actions write it back as stored, and PREVIEW-2
decides whether it is framed.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/pages.test.ts`, `packages/core/src/lib/script/components/page/preview/origin.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-7 · Undoing and redoing a page

The remote commands `undoPage` and `redoPage` take `{ page, version }`, step the entry's history (HISTORY-1) over
`contents`, and write the entry conditionally on `version` (HISTORY-2), also when there was nothing to step.
Without `version`, they answer `{ ok: false, status: 400, reason: 'no-version' }`. On success they answer
COMPOSITION-19's snapshot, its nodes rebuilt from the current headers (COMPOSITION-3). COMPOSITION-20 says when the editor steps its
own unsaved edits instead.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-8 · Deleting pages

Before deleting a page entry, deletion scans `.genoacms/pages/entries/` (current `entry.contents.nodes`,
skipping unreadable entries) and is refused with `pages/in-use: linked by <pages>` while any other
page entry outside the current deletion batch contains an internal link (`isExternal: false`,
`pageName === <name>`) pointing to it. A page linking to itself does not block its own deletion.
Deleting a page removes its entry, and then its published tree. A failure to remove the entry
propagates. A failure to remove the tree is logged as a warning
`[genoacms:pages] deleted the entry for <name> but not its readable tree: <message>. …`, and the
deletion succeeds. It then removes the page's build record (PREVIEW-5). A failure to
remove it is logged as a warning
`[genoacms:pages] deleted <name> but not its build record: <message>`, and the deletion succeeds. The form action `deleteSelected` of `/components/pages` deletes by name, passing
the whole selected batch as the sibling set, with the input, refusals and answers of CATALOG-9's
`deleteSelected`.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/mcp/tools/pages.test.ts`, `packages/core/e2e/pages.test.ts`, `packages/core/src/lib/script/components/page/tree/dependents.server.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-9 · Pages and the components they use

A page is not changed when a component it uses changes: reading it applies COMPOSITION-3, and building it
applies TREE-2. Nothing records on a component which pages use it, except their published trees.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-10 · Page permissions

Each operation requires its permission before writing:

| Operation | Permission |
| :-- | :-- |
| listing pages, reading an entry | `pages:read` |
| creating a page, COMPOSITION-2 (creating a page) | `pages:structure_edit` |
| saving added, moved, reordered or removed nodes, COMPOSITION-4 (editing a node) and COMPOSITION-21 (moving, duplicating and pasting) | `pages:structure_edit` |
| saving a changed value, or an added node with a value that is not its default, COMPOSITION-4 (editing a node) | `pages:content_edit`, besides `pages:structure_edit` for the added node |
| saving contents that change nothing, COMPOSITION-4 (editing a node) | `pages:content_edit` or `pages:structure_edit` |
| changing the preview URL, COMPOSITION-6 (preview URL) | `pages:content_edit` |
| undo and redo, COMPOSITION-7 (undo and redo) | `pages:content_edit` and `pages:structure_edit` |
| building, TREE-1 (building a page), and telling its webhooks, TREE-6 (building tells webhooks) | `pages:content_edit` and `pages:publish` |
| setting the webhook URLs, COMPOSITION-18 (a page's webhook URLs) | `pages:publish` |
| saving a new document reference, also on an added, duplicated or pasted node, COMPOSITION-14 (saving document references) | `db:collection:read` on that collection, besides the edit's own |
| reading the documents a node references, COMPOSITION-15 (reading referenced documents) | `pages:read` alone |
| obtaining a preview grant, and looking up what a draft names, PREVIEW-1 (the preview grant) | `pages:read` alone |
| deleting, COMPOSITION-8 (deleting a page) | `pages:delete` |

Every action on an existing page reads its entry first, and so also requires `pages:read`. Opening `/components/pages/<name>` also requires `components:read`, PUBLICATION-7 (composable components). Opening `/components/pages` requires `pages:read` alone. Without `components:read`, it records no denial, ACTIVITY.RECORD-4 (denials), and offers no component to create a page from.

- Test: `packages/core/evidence/permissionMatrix.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/page/user.server.test.ts`, `packages/core/src/lib/script/components/permissions.test.ts`, `packages/core/src/lib/script/activity/denials.server.test.ts`, `packages/core/src/routes/(admin)/components/pages/CreatePage.browser.test.ts`, `packages/core/src/lib/script/components/page/preview/grant.server.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts`
- Level: unit

#### COMPONENTS.COMPOSITION-11 · Page names

A page name has 1 to 200 characters, none of them `/`, `\` or a control character (U+0000 to
U+001F, U+007F), and is neither `.` nor `..`. It is appended to `.genoacms/pages/entries/`,
`.genoacms/pages/readables/` and `.genoacms/pages/builds/` as given, never through a path library. Creating a page with any other
name fails with 400 `{ reason: 'pages/invalid-name' }`, and with a name an entry already has, with
409 `{ reason: 'pages/exists' }`; nothing is written. A page is created only if no entry of its name
exists (`ifAbsent`).

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/src/lib/script/components/page/buildRecord.server.test.ts`
- Level: unit

#### COMPONENTS.COMPOSITION-12 · Editing a link

In the node editor, each link of a `link` attribute switches between a page of the CMS and an
external URL. Its value holds the member of the kind selected and no other: `{ isExternal: false,
pageName }` with the page chosen, or `{ isExternal: true, url }` with the URL typed, each `''` until
one is given. The other kind's member is kept while the editor is open, so switching back restores
it. Choosing a page, typing a URL and switching the kind each change the attribute's value. The links of an
attribute can be reordered by a drag handle, and each has a button to remove it (COMPOSITION-22).

- Test: `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Link.browser.test.ts`
- Level: unit

#### COMPONENTS.COMPOSITION-13 · Opening a page reads each object once

Opening `/components/pages/<name>` reads the entry once and each component header at most once, the
composable components (PUBLICATION-7) included, and answers without waiting for the composable components. The
answer is COMPOSITION-19's snapshot, and beside it:

- `readableCollections`: the collections the user can pick documents from (COMPOSITION-16);
- `pages`: the names of all entries, for the internal links of COMPOSITION-12.

Nothing the user does in the editor afterwards opens the page again or lists the composable components again.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`
- Level: unit

#### COMPONENTS.COMPOSITION-14 · Saving document references

A value of a `documentReference` attribute, saved by COMPOSITION-4 or `agent-access.md` AGENT.TOOL-11, is checked
only when it differs from the stored value of that attribute on that node; an unchanged value is
kept as stored (D-24). Its **new** references are those whose `collection` and `id` together the
stored value does not hold. A changed value is checked in this order, and the first failure fails
the save, with nothing written:

| Check | Refusal |
| :-- | :-- |
| it matches CATALOG-13 without `enum`, `minItems` and `maxItems`: an array of `{ collection, id }`, each a non-empty string with no other member, no reference twice | `pages/invalid-value: <attribute uid>: <what does not match>` |
| when it holds fewer references than the stored value, it holds at least `minItems`; when it holds more, at most `maxItems` | `pages/invalid-value: <attribute uid>: <what does not match>` |
| `enum`, when present, holds the collection of each new reference | `pages/invalid-value: <attribute uid>: <collection> is not accepted` |
| the user holds `db:collection:read` on the collection of each new reference | a permission denial |
| the collection of each new reference resolves (`collections.md` COLLECTIONS.CATALOG-2) | `pages/invalid-value: <attribute uid>: no collection <collection>` for `collection/not-found`; any other failure propagates |

Every reference on a node that a save adds is new, also when the node was duplicated or pasted (COMPOSITION-21).
Whether a document of that `id` exists is not checked. COMPOSITION-4 says how a refusal is answered.

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/lib/script/components/page/references.server.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/mcp/tools/pages.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-15 · Reading the referenced documents

When the editor shows a node that has `documentReference` attributes, it asks for the documents that the
node's stored values reference, with the remote query `nodeReferencedDocuments({ page, nodeUid, version })`.
The server reads them from the stored entry, and nothing else the request holds decides what is read. It
needs `pages:read` alone, and does not apply the field restrictions of `collections.md` COLLECTIONS.DOCUMENT-2 (D-25). A page
or a node that does not exist is answered with 404.

Opening a page therefore reads what COMPOSITION-13 says and no more. Each read answers the document, its absence,
the collection's absence (`collection/not-found`, COLLECTIONS.CATALOG-2), or the failure's message. A stored value that
is not an array references nothing, and neither does an entry of one that is not an object whose
`collection` and `id` are strings.

- Test: `packages/core/src/lib/script/components/page/references.server.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`
- Level: unit

#### COMPONENTS.COMPOSITION-16 · Picking documents

The node editor shows, for a `documentReference` attribute, a button `Choose from <collection>` for
each accepted collection (`enum`, or the whole catalog when absent) of the catalog on which the
user holds `db:collection:read`, in the catalog's order. It hides a collection's button when
`maxItems` is set and the references into the other collections number at least `maxItems`. Each button
opens the picker of `collections.md` COLLECTIONS.PICKER-1 at `/collections/<collection>?selectionId=<id>`, with an
`<id>` of its own, and answers COLLECTIONS.PICKER-2's `selectionInit` with:

- `maxItems`: the attribute's `maxItems` less the number of references into other collections,
  or `0` (no limit) when it has none;
- the current value: the `id` of each reference into `<collection>`, in order.

A non-empty `selectionDone` keeps the references into other collections, and those into `<collection>` still
selected, in their places. It removes those into `<collection>` no longer selected, and adds
`{ collection: <collection>, id }` at the end for each `id` newly selected, in the order selected. An empty
one changes nothing.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-17 · The referenced documents in the node editor

The node editor shows each reference of a `documentReference` attribute with its collection, its
`id` in a monospace font, and a remove button named `Remove <collection>/<id>`. Below them it shows
`Loading <collection>/<id>…` until its document is read, and then the document: each field it holds, in
the collection's field order (`collections.md` COLLECTIONS.CATALOG-4), a field it lacks left out, each labelled with its name and shown as a cell of
the listing shows it (COLLECTIONS.LIST-8). A stored reference shows the document COMPOSITION-15 read. A reference not yet
saved, whether picked or on a node added since, shows the document read as the user, through the document
service (COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2). The references can be reordered by a drag handle (COMPOSITION-22). A link named `Open <id>`, opening the document's page in a new tab, shows only to a user
holding `db:collection:read` on the collection.

In place of the document, a reference shows a warning:

| Case | Warning |
| :-- | :-- |
| the collection does not exist | `Collection <collection> no longer exists` |
| the collection has no document of that `id` | `Document <id> not found in <collection>` |
| the read fails otherwise | `Could not load <collection>/<id>: <message>` |

A reference into a collection that `enum`, when present, lacks also shows `<collection> is no
longer accepted by this attribute`.

- Test: `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/documents.remote.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-18 · A page's webhook URLs

A page entry MAY hold `webhookURLs`, a list of strings; an entry without it has none. The remote command
`setWebhookURLs` takes `{ page, version, urls }`. Each refusal answers `{ ok: false, status: 400, reason }`:
`no-diff` without `version` or `urls`, and `pages/invalid-webhook-urls` when `urls` is not an array of
strings. The list holds at
most 16 URLs, no two the same; each has at most 2048 characters, parses as an absolute URL whose
scheme is `https:` or `http:` and which has no user name or password, and has an origin listed in
the `webhookOrigins` of the governing security policy (`signing.md` SIGNING.POLICY-1). The first rule a list
breaks, in that order, is the reason: `pages/too-many-webhook-urls: at most
16`, `pages/duplicate-webhook-url: <url>`, `pages/invalid-webhook-url: <url>` or
`pages/webhook-origin-not-allowed: <origin>`. While the policy is damaged (SIGNING.POLICY-3), the reason is
`security-policy/damaged: <reason>`. Otherwise it writes `urls` as the entry's
`webhookURLs`, conditionally on `version` (HISTORY-2), without recording a step and changing nothing
else, as COMPOSITION-6 does, and answers `{ ok: true, version, webhookURLs }`. The editor keeps its unsaved edits. An
empty list removes every URL.

The page screens give a page's webhook URLs only to a principal holding `pages:publish`. To that
principal alone, the node editor's top panel offers `Webhooks`, which opens the dialog `Webhook
URLs`: the URLs, each with `Remove`, an input to add one, and `Save`, which calls
`setWebhookURLs` and shows `Webhook URLs saved` or the reason.

- Test: `packages/core/src/lib/script/components/page/webhookURLs.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/page/user.server.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-19 · Page editor remote commands and unified working draft

All content and structural edits inside `/components/pages/<name>` (attribute values, adding,
removing, and reordering children) mutate an in-memory working copy of `page.contents` at 0 ms
latency, backed by a local undo/redo stack for unsaved edits. Persistence runs through typed
SvelteKit remote `command` endpoints (`savePage`, `buildPage`, `setPreviewURL`, `setWebhookURLs`,
`undoPage`, `redoPage`) while displaying `alertPending`: COMPOSITION-4 (editing a node), COMPOSITION-6 (preview URL), COMPOSITION-7
(undo and redo) and COMPOSITION-18 (webhook URLs).

`savePage` and `buildPage` submit `{ page, version, contents }`, diff against the stored entry on
the server, validate all changed or added nodes, slots, publications, and COMPOSITION-14 references, enforce
`pages:content_edit` and `pages:structure_edit` according to what changed, record one step (HISTORY-1),
and write conditionally on `version` (HISTORY-2). Every successful mutation rebuilds nodes from headers
(COMPOSITION-3) and returns `{ version, page, componentSchemas, canUndo, canRedo, built, webhooks? }` in one
round trip without invalidating `composableComponents`. When `buildPage` writes the entry and then
fails building, it still returns `saved` so the client advances `version` cleanly.

A command that throws, for a permission denial or a lost connection for example, shows an error toast
with the failure. The working copy and its undo steps stay as they are.

The local undo stack keeps the last 50 steps. Changes of the value of one attribute of one node are one
step when each is made less than 1000 ms after the one before, with no other edit, undo or redo between.

Navigating between nodes of the same page uses shallow routing (`goto(url, { shallow: true })`)
without re-running layout load or discarding unsaved edits. Referenced documents (COMPOSITION-15) are loaded
lazily via `nodeReferencedDocuments({ page, nodeUid, version })` only for nodes holding
`documentReference` attributes.

- Test: `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/editorCommands.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/editorState.browser.test.ts`, `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-20 · Unsaved changes guard, keyboard shortcuts, and build status

The page editor derives `dirty` by comparing the working `contents` against the last saved snapshot
(held in `$state.raw` so editing never mutates the baseline).

| Trigger | Condition | Outcome |
| :-- | :-- | :-- |
| Leave `/components/pages/<name>` or close tab | `dirty` is `true` | `UnsavedChangesGuard` prompts before discarding unsaved edits |
| Switch to another node on the same page | Any (`dirty` true or false) | Switches immediately via shallow routing while preserving unsaved working edits |
| `Ctrl+S` or `Cmd+S` | Not busy, and user holds `pages:content_edit` or `pages:structure_edit` | Prevents browser save dialog and invokes `savePage` |
| `Ctrl+Z` or `Cmd+Z` | Not busy, focus outside text inputs; when `dirty`, `localHistory` non-empty; when clean, `canUndo` with both edit permissions | Steps `localHistory` when dirty; calls `undoPage` only when clean (never discards unsaved work) |
| `Ctrl+Shift+Z`, `Cmd+Shift+Z`, or `Ctrl+Y` | Not busy, focus outside text inputs; when `dirty`, `localFuture` non-empty; when clean, `canRedo` with both edit permissions | Steps `localFuture` when dirty; calls `redoPage` only when clean (never discards unsaved work) |
| Save button | User holds `pages:content_edit` or `pages:structure_edit` | Rendered for either edit role; shows unsaved-changes indicator (`data-dirty="true"`) when `dirty` |
| Build button | `built` is `false` (PREVIEW-5) | Shows unpublished-changes indicator (`data-unpublished="true"`) |

- Test: `packages/core/src/routes/(admin)/components/pages/[pageName]/shortcuts.browser.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-21 · Moving, duplicating, and pasting nodes

Moving, adding at a position, removing, duplicating, and pasting subtrees execute immediately on the
client working copy (COMPOSITION-19) using shared pure tree operations, pushing onto the local undo stack,
and persist atomically on `savePage`:

| Operation | Behavior and server validation on `savePage` |
| :-- | :-- |
| Move node | Detaches `node` and inserts into `parent`/`slot` at 0-based `position` (index after detach); refuses root moves, cycles, unaccepted components, and full slots |
| Duplicate node | Deep-clones `node` and its subtree with fresh UUIDs into `parent`/`slot` (default: right after `node`); checks slot acceptance, published components, and COMPOSITION-14 |
| Paste subtree | Validates a `{ version: 1, rootUid, nodes }` snapshot (connected, acyclic, `<= 200` nodes, published components, AGENT.TOOL-11, COMPOSITION-14, slot rules), remaps UUIDs, and inserts at `position` |
| Remove node | Removes `node` and its descendant subtree from working `contents`; refuses removing root |

On `savePage`, adding default-valued nodes, moving, reordering, or removing requires
`pages:structure_edit`; any changed value or new node carrying non-default values also requires
`pages:content_edit`, plus `db:collection:read` for every `documentReference` on new nodes (COMPOSITION-14).

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-22 · Ordered list editing parity

Every ordered list attribute in the node editor (`components`, `documentReference`, `storageResource`,
`link`) uses `Sortable` with a unique drag zone `type` per list (preventing cross-list drops) and a
leading drag handle placed at the start of each item.

Every item of `components`, `documentReference`, `storageResource`, and `link` offers a per-item
remove button. In `storageResource`, opening the storage picker uses an explicit button rather than
wrapping the item list in a link. Confirming a picker in `documentReference` (COMPOSITION-16) or
`storageResource` keeps still-selected items in their existing positions, removes deselected items,
and appends newly selected items in selection order.

- Test: `packages/core/src/lib/script/components/page/listOrder.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/StorageResource.browser.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Links.browser.test.ts`
- Level: unit

#### COMPONENTS.COMPOSITION-23 · Page tree outline, breadcrumbs, and node summaries

Each node shown in a slot row or in the page tree outline displays its component name beside an
automatic summary subtitle (at most 48 characters including `…`), chosen by the first matching rule:

| Priority | Source | Subtitle |
| :-- | :-- | :-- |
| 1 | First `string` attribute with a non-empty trimmed value | Its trimmed value |
| 2 | First `text` or `markdown` attribute with non-empty plain text | Its stripped single-line text |
| 3 | First `documentReference` attribute with at least one reference | `<collection>/<id>` of the first reference |
| 4 | None of the above | `#<first 5 chars of node.uid>` |

The page editor renders a resizable split between preview and editor (with the initial one-third
editor width as minimum) and Skeleton **Tabs** toggling between **Component** (breadcrumbs and
active component editor) and **Structure** (a searchable component outline driven by working
`contents.nodes`). The outline filters by component name or summary, switches to the **Component**
tab on click, supports live-validated drag-and-drop reordering and reparenting via `moveNode`, and
provides a per-component menu (**Add child**, **Add above**, **Add below**, **Duplicate**, **Copy**,
**Paste into slot**, **Delete** — with per-slot submenus when a component has multiple slots).
Slot rows in the component editor show a leading drag handle, name and summary, and **Edit**,
**Duplicate**, **Copy**, and **Delete** actions (without inline **Add above** / **Add below**).
Above the component editor, breadcrumbs show the path from the root component to the active
component for one-click navigation.

- Test: `packages/core/src/lib/script/components/page/summary.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/PageTree.browser.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/treeDrag.test.ts`
- Level: unit, e2e

#### COMPONENTS.COMPOSITION-24 · Editing a markdown attribute

`Open markdown editor` opens a dialog with the source on the left and a preview on the right, at any width. The preview is as
high as the dialog, and behaves as the table of COLLECTIONS.EDITOR-10 (`collections.md`) says. Each change of the source changes the attribute's value.

- Test: `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Markdown.browser.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-11 | A page may only introduce published components | PUBLICATION-7 | [why](compositions.background.md#d-11) |
| D-14 | A screen reads each object once, and waits only for what it renders first | COMPOSITION-13, PUBLICATION-7, CODE-2, CATALOG-7 | [why](compositions.background.md#d-14) |
| D-15 | Changing the preview URL leaves the stored nodes untouched | COMPOSITION-6 | [why](compositions.background.md#d-15) |
| D-24 | Only a reference that a save adds is checked | COMPOSITION-14 | [why](compositions.background.md#d-24) |
| D-25 | Whoever opens a node sees the documents it references whole | COMPOSITION-15, COMPOSITION-17 | [why](compositions.background.md#d-25) |
| D-26 | Documents are picked through the collection listing | COMPOSITION-16 | [why](compositions.background.md#d-26) |
| D-27 | Webhook URLs belong to the page, and to whoever publishes it | COMPOSITION-18, TREE-6 | [why](compositions.background.md#d-27) |
| D-28 | Only a publisher sees a page's webhook URLs | COMPOSITION-18 | [why](compositions.background.md#d-28) |
| D-35 | A preview URL is empty, `http:` or `https:`, both when saved and when framed | COMPOSITION-6, PREVIEW-2 | [why](compositions.background.md#d-35) |
| D-37 | Edits change a working copy in the browser, and a save stores it whole | COMPOSITION-19 | [why](compositions.background.md#d-37) |
| D-38 | Going to another node asks the server for nothing but its referenced documents | COMPOSITION-3, COMPOSITION-15, COMPOSITION-16, COMPOSITION-19 | [why](compositions.background.md#d-38) |
| D-39 | Leaving with unsaved edits asks first; undo takes unsaved steps before saved ones | COMPOSITION-20 | [why](compositions.background.md#d-39) |
| D-40 | Moving, duplicating and pasting change the working copy, and the server checks the whole on save | COMPOSITION-21 | [why](compositions.background.md#d-40) |
| D-41 | All ordered lists share one sortable control, and picking keeps their order | COMPOSITION-16, COMPOSITION-22 | [why](compositions.background.md#d-41) |
| D-42 | A node is told apart by an automatic summary, not by a label the author writes | COMPOSITION-23 | [why](compositions.background.md#d-42) |

## Scenarios

### COMPONENTS.J-5a · A user creates a page from a published component

PUBLICATION-7, COMPOSITION-2, COMPOSITION-3.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant S as Default bucket
  G-->>U: only components with a publication (PUBLICATION-7)
  U->>G: createPage name, componentUID (COMPOSITION-2)
  G->>S: write the entry with one root node, if none of that name (COMPOSITION-2)
  G-->>U: 307 to pages/<name>, then to its root node (COMPOSITION-3)
```

### COMPONENTS.J-5b · A user composes the page's nodes

COMPOSITION-5, COMPOSITION-4, COMPOSITION-6, COMPOSITION-3.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Node editor
  participant S as Default bucket
  U->>G: add a child (COMPOSITION-5), open it (COMPOSITION-3), type values, reorder a slot
  Note over G: only the working copy changes (COMPOSITION-19)
  U->>G: Save: savePage page, version, contents (COMPOSITION-4)
  G->>S: write the entry if its version still matches, record one step (HISTORY-2, HISTORY-1)
  U->>G: setPreviewURL page, version, value (COMPOSITION-6)
  G-->>U: kept across a reload (COMPOSITION-3)
```

### COMPONENTS.J-5c · A user undoes and redoes a page

COMPOSITION-7, HISTORY-1. Undo removes the node added last and redo
restores it, on the screen and in storage.

### COMPONENTS.J-5d · A user references documents on a page

CATALOG-13, COMPOSITION-16, COMPOSITION-14, COMPOSITION-15, COMPOSITION-17, TREE-5.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Node editor
  participant L as Listing as a picker
  participant D as Database
  G-->>U: a Choose button per accepted collection the user can read (COMPOSITION-16)
  U->>G: Choose from <collection>
  G->>L: open /collections/<collection>?selectionId=<id> (COMPOSITION-16)
  L->>G: selectionInit
  G-->>L: the room left, and the references of that collection (COMPOSITION-16)
  U->>L: select, Confirm selection
  L->>G: selectionDone (COMPOSITION-16)
  U->>G: Save: savePage page, version, contents (COMPOSITION-4)
  G->>G: each new reference: accepted, known, readable by the user (COMPOSITION-14)
  G->>D: read each referenced document whole (COMPOSITION-15)
  G-->>U: the references, each with its document or a warning (COMPOSITION-17)
  U->>G: Build
  Note over G: the tree carries the references, not the documents (TREE-5)
```

### COMPONENTS.J-5e · An author edits a working page draft across nodes and saves in one round trip

COMPOSITION-3, COMPOSITION-4, COMPOSITION-19, COMPOSITION-20.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Page editor
  participant S as Remote command
  participant B as Default bucket
  A->>E: remove a child, add a child, switch nodes, edit text (0 ms local)
  A->>E: press Ctrl+S (COMPOSITION-20)
  E->>E: show alertPending
  E->>S: savePage({ page, version, contents }) (COMPOSITION-19)
  S->>B: validate diff, permissions, and publications, write conditionally (HISTORY-2)
  S-->>E: { ok: true, version, page, componentSchemas, canUndo, canRedo, built } (COMPOSITION-19)
  E->>E: close alertPending, update state in place
```

### COMPONENTS.J-7a · A user deletes pages

COMPOSITION-8. `deleteSelected` removes each entry, then its tree.

### COMPONENTS.J-8a · A publisher sets a page's webhook URLs

COMPOSITION-18.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Node editor
  participant S as Default bucket
  U->>G: Webhooks, for a holder of pages:publish (COMPOSITION-18)
  G-->>U: the dialog Webhook URLs, with the page's URLs (COMPOSITION-18)
  U->>G: add a URL, remove one, Save: setWebhookURLs page, version, urls (COMPOSITION-18)
  G->>S: read the security policy: each URL's origin is in webhookOrigins (COMPOSITION-18)
  G->>S: write the entry's webhookURLs if its version still matches, recording no step (COMPOSITION-18)
  G-->>U: kept across a reload (COMPOSITION-18)
```

### COMPONENTS.J-8b · A URL whose origin the policy does not list is refused

COMPOSITION-18, `signing.md` SIGNING.POLICY-1. The
dialog shows `pages/webhook-origin-not-allowed: <origin>`, and nothing is written; an administrator
holding `config:security:manage` adds the origin to `Webhook origins` on `/configuration/security`
first.

### COMPONENTS.J-10a · An author duplicates and moves a node through the tree outline

COMPOSITION-19, COMPOSITION-21, COMPOSITION-23.

```mermaid
sequenceDiagram
  actor A as Author
  participant T as Page tree outline
  participant S as Remote command
  participant B as Default bucket
  A->>T: choose Duplicate on a node, then drag it into another slot (0 ms local)
  A->>T: press Ctrl+S (COMPOSITION-20)
  T->>S: savePage({ page, version, contents }) (COMPOSITION-19, COMPOSITION-21)
  S->>B: validate full tree diff, publications, and COMPOSITION-14, write entry (HISTORY-2)
  S-->>T: updated page snapshot and headers (COMPOSITION-19)
```
