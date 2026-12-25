---
type: architecture
title: Components and pages
prefix: N
codes: [CMP, SRC, HIS, PUB, PGE, TRE, DRF]
verified: 0402b88f
---

# Components and pages

## Design

### Role

Components and pages are GenoaCMS's composed content. A **component** is a named, typed description
of the values it accepts, its **attributes**. A **prebuilt** component's code lives in the consuming
application. A **dynamic** component's code is written in the CMS, as the body of a function, and
compiled by a language adapter. A **page** is a tree of component nodes, each holding a value for
every attribute of its component. Publishing a component signs its description, and its compiled
code when it has some. Building a page signs a tree that pins, for every node, the publication of
its component current at that moment. A consumer, through `@genoacms/sdk`, verifies both and renders.

This document covers what core does with them: the catalog of component headers, the source of a
dynamic component, the editing history, publication, page entries and their editing, the
published page tree, and the preview of a saved page in a consuming site.

```
registrar ──CMP──▶ .genoacms/components/headers/<uid>.json (+ .history)
editor ────SRC──▶ .genoacms/components/dynamic/<uid>/data.json (+ history.json)
                          │ header + body ── language adapter: analyze, compile (PUB-3)
publish ───PUB──▶ .genoacms/components/public/<uid>/<publicationId>.json   signed, written once
                  .genoacms/components/publications/<uid>.json            pointer, rewritten
pages ─────PGE──▶ .genoacms/pages/entries/<name>                         draft tree, with history
build ─────TRE──▶ .genoacms/pages/readables/<name>                       signed tree, pins publications
                  .genoacms/pages/builds/<name>                          digest of the contents built (DRF-5)
preview ───DRF──▶ nothing stored: a draft of the working copy, signed in the browser, posted to the site in the editor's frame
                                         ▲
consumer (@genoacms/sdk) reads the two signed documents, verifies, renders
```

Every path is in the default bucket. Out of scope, and specified elsewhere or not yet at all: the
attribute vocabulary's types, which `@genoacms/internal/attributes` declares and this document
quotes; the language adapter contract and the static analysis ruleset (`@genoacms/internal`,
RFC-0011); the security policy that supplies the guard ceilings and the allowed origins; signing
keys, the key registry and the envelope (no document yet; [`collections.md`](collections.md) COL-7
uses the same envelope); the grant model behind the permissions named here (no document yet); the
consumer SDK's verification and rendering, and how a site receives a draft ([`sdk.md`](sdk.md) PRV); the storage browser that answers file
pickers ([`storage.md`](storage.md)).

### Use cases

```mermaid
flowchart LR
  user[User]
  site[Consuming site]
  subgraph core [GenoaCMS core]
    NJ1([Describe a component])
    NJ2([Code a dynamic component])
    NJ3([Publish a component])
    NJ4([Delete a component])
    NJ5([Compose a page])
    NJ6([Build a page])
    NJ7([Delete pages])
    NJ8([Set a page's webhooks])
    NJ9([Preview a saved page])
    NJ10([Organize a page's node tree])
  end
  user --- NJ1 & NJ2 & NJ3 & NJ4 & NJ5 & NJ6 & NJ7 & NJ8 & NJ9 & NJ10
  NJ6 --- site
  NJ9 --- site
  NJ3 --- site
  NJ5 -. includes .-> NJ3
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| NJ1 | Describe a component | User | |
| NJ2 | Code a dynamic component | User | |
| NJ3 | Publish a component | User, Consuming site | |
| NJ4 | Delete a component | User | |
| NJ5 | Compose a page | User | |
| NJ6 | Build a page | User, Consuming site | |
| NJ7 | Delete pages | User | |
| NJ8 | Set a page's webhooks | User | |
| NJ9 | Preview a saved page | User, Consuming site | |
| NJ10 | Organize a page's node tree | User | |

### Scenarios

**NJ1a. A user registers a component and gives it attributes.** CMP-6, CMP-7, CMP-3, CMP-8.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant S as Default bucket
  U->>R: createComponent name, type (CMP-6)
  R->>S: write the header, and a source definition when dynamic (CMP-1, CMP-6)
  R-->>U: Component created, uid
  U->>R: /components/registrar
  R-->>U: every valid header (CMP-7)
  U->>R: add an attribute, rename, updateComponent with version (CMP-3, CMP-8)
  R->>S: write the header if its version still matches (HIS-2)
  R-->>U: Component updated, the history depth, the new version (CMP-8)
```

**NJ1b. A user undoes and redoes a change of the header.** HIS-1, CMP-8. Undo is enabled as soon as
the save answers; undo and redo step the stored header without leaving the page, and a component
just created has nothing to step.

**NJ1c. A user limits a document reference to some collections.** CMP-14, CMP-13, CMP-8. The
attribute offers every collection of the catalog; choosing none accepts any.

**NJ1d. A user sets prop names on a component.** CMP-15, CMP-8.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant S as Default bucket
  U->>R: add attribute to a component (CMP-15)
  R-->>U: card with Label and empty Prop name (CMP-15)
  alt user enters a non-qualifying prop name and submits
    U->>R: updateComponent with invalid, reserved, or duplicate prop name (CMP-8)
    R-->>U: visible error toast, nothing written (CMP-15, CMP-8)
  else user leaves prop name empty or enters a qualifying prop name and submits
    U->>R: updateComponent with version (CMP-8)
    R->>S: write the header if its version still matches (HIS-2)
    R-->>U: Component updated, new version (CMP-8)
  end
```

**NJ2a. A user codes a dynamic component.** SRC-2, SRC-3, SRC-4, HIS-1.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant E as Code editor
  participant L as Language adapter
  participant S as Default bucket
  U->>R: the component's code link (SRC-2)
  R->>E: /components/editor/<uid>
  E->>L: emitSignature of the attributes (SRC-3)
  E-->>U: the body, the signature it is wrapped in, the history depth (SRC-2, SRC-3)
  U->>E: saveComponentRemote body, version (SRC-4)
  E->>S: write the body if its version still matches, record the step (HIS-1, HIS-2)
  E-->>U: Code saved
  U->>E: undo, then redo (HIS-1)
```

**NJ2b. A user leaves the code editor with unsaved changes.** SRC-5. A navigation within the CMS
asks first, and declining keeps the body.

**NJ2c. Two editors save the same body.** HIS-2. The save from the editor opened before the other
save fails with `conflict/modified-since: …`, and the other save is kept.

**NJ3a. A user publishes a dynamic component.** PUB-1, PUB-3, PUB-4, PUB-5, PUB-6.

```mermaid
sequenceDiagram
  actor U as User
  participant P as Publishing
  participant L as Language adapter
  participant K as Current subordinate key
  participant S as Default bucket
  U->>P: publishComponentRemote componentId, note (PUB-1)
  P->>S: read the header, the definition and the pointer (PUB-1)
  P->>P: something changed since the last publication (PUB-2)
  P->>S: read the security policy once (PUB-3)
  P->>L: analyze, then compile with the ceilings and origins (PUB-3)
  L-->>P: the code, and warnings
  P->>K: sign the publication (PUB-4)
  P->>S: write it once, at its own uid and publicationId (PUB-5)
  P->>S: write the pointer and the definition (PUB-5)
  P-->>U: Component published, publicationId, publishedAt, warnings (PUB-6)
```

**NJ3b. The language adapter refuses the body.** PUB-3, PUB-6. The first fatal diagnostic is
reported with its line, and nothing is written.

**NJ3c. A user publishes a prebuilt component.** PUB-1, PUB-4, PUB-5, PUB-6. The publication carries the
signed header and no executable, and the registrar's dialog passes the note typed into it.

**NJ3d. Publishing refuses a component with an unqualified prop name.** PUB-4, PUB-6, CMP-15.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant P as Publishing
  participant S as Default bucket
  U->>P: publishComponentRemote on a component with an empty or unqualified prop name (PUB-1)
  P->>S: read header and pointer (PUB-1)
  P->>P: check every attribute's prop name before analysis and signing (PUB-1, PUB-4, CMP-15)
  P-->>U: visible error toast naming the refusal, nothing written (PUB-4, PUB-6)
  U->>R: fill a qualifying Prop name and save (CMP-15, CMP-8)
  U->>P: publishComponentRemote again (PUB-1)
  P->>S: write signed publication and pointer (PUB-2, PUB-4, PUB-5)
  P-->>U: Component published (PUB-6)
```

**NJ4a. A user deletes a component.** CMP-9. `Yes, delete` stays disabled until the component's
name is typed in full; the header, its history, the source directory, the publications and the
pointer are removed, and the component leaves the catalog.

**NJ4b. A published page pins the component.** CMP-10, CMP-9.

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant S as Default bucket
  U->>R: Delete
  R->>S: list .genoacms/pages/readables/, read each tree verified (CMP-10)
  R-->>U: the pages pinning it, with their node counts (CMP-10)
  U->>R: Yes, delete
  R-->>U: components/in-use: <pages>, and nothing is removed (CMP-9)
```

**NJ4c. A user deletes several components at once.** CMP-9. `deleteSelected` removes each named in
the confirmation, and a confirmation that does not name everything selected is refused.

**NJ5a. A user creates a page from a published component.** PUB-7, PGE-2, PGE-3.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant S as Default bucket
  G-->>U: only components with a publication (PUB-7)
  U->>G: createPage name, componentUID (PGE-2)
  G->>S: write the entry with one root node, if none of that name (PGE-2)
  G-->>U: 307 to pages/<name>, then to its root node (PGE-3)
```

**NJ5b. A user composes the page's nodes.** PGE-5, PGE-4, PGE-6, PGE-3.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Node editor
  participant S as Default bucket
  U->>G: add a child (PGE-5), open it (PGE-3), type values, reorder a slot
  Note over G: only the working copy changes (PGE-19)
  U->>G: Save: savePage page, version, contents (PGE-4)
  G->>S: write the entry if its version still matches, record one step (HIS-2, HIS-1)
  U->>G: setPreviewURL page, version, value (PGE-6)
  G-->>U: kept across a reload (PGE-3)
```

**NJ5c. A user undoes and redoes a page.** PGE-7, HIS-1. Undo removes the node added last and redo
restores it, on the screen and in storage.

**NJ5d. A user references documents on a page.** CMP-13, PGE-16, PGE-14, PGE-15, PGE-17, TRE-5.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Node editor
  participant L as Listing as a picker
  participant D as Database
  G-->>U: a Choose button per accepted collection the user can read (PGE-16)
  U->>G: Choose from <collection>
  G->>L: open /collections/<collection>?selectionId=<id> (PGE-16)
  L->>G: selectionInit
  G-->>L: the room left, and the references of that collection (PGE-16)
  U->>L: select, Confirm selection
  L->>G: selectionDone (PGE-16)
  U->>G: Save: savePage page, version, contents (PGE-4)
  G->>G: each new reference: accepted, known, readable by the user (PGE-14)
  G->>D: read each referenced document whole (PGE-15)
  G-->>U: the references, each with its document or a warning (PGE-17)
  U->>G: Build
  Note over G: the tree carries the references, not the documents (TRE-5)
```

**NJ5e. An author edits a working page draft across nodes and saves in one round trip.** PGE-3, PGE-4, PGE-19, PGE-20.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Page editor
  participant S as Remote command
  participant B as Default bucket
  A->>E: remove a child, add a child, switch nodes, edit text (0 ms local)
  A->>E: press Ctrl+S (PGE-20)
  E->>E: show alertPending
  E->>S: savePage({ page, version, contents }) (PGE-19)
  S->>B: validate diff, permissions, and publications, write conditionally (HIS-2)
  S-->>E: { ok: true, version, page, componentSchemas, canUndo, canRedo, built } (PGE-19)
  E->>E: close alertPending, update state in place
```

**NJ6a. A user builds a page, and a consuming site reads it.** TRE-1, TRE-2, PGE-9, DRF-5.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant K as Current subordinate key
  participant S as Default bucket
  participant C as Consuming site
  U->>G: Build
  G->>S: read the entry and each component's pointer (TRE-2)
  G->>K: sign the tree, each node pinning its publication (TRE-1, TRE-2)
  G->>S: remove .genoacms/pages/builds/<name> (DRF-5)
  G->>S: write .genoacms/pages/readables/<name> (TRE-1)
  G->>S: write .genoacms/pages/builds/<name>, the digest of the contents built (DRF-5)
  C->>S: read the tree and the publications it pins, and verify
  Note over U,C: a newer publication leaves the built tree as it is, until the page is built again (PGE-9)
```

**NJ6b. A user builds a page that lists webhook URLs, and every consuming site is told.** TRE-6,
`webhooks.md` DLV-1, DLV-2, EVT-1.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant K as Current subordinate key
  participant S as Default bucket
  participant C as Consuming site
  U->>G: Build
  G->>S: write .genoacms/pages/readables/<name> (TRE-1)
  G->>S: write the delivery record, every URL pending (DLV-2)
  G->>S: read the security policy, then the delivery settings (DLV-1)
  G->>K: sign one page.built event: page, deliveryId, treeDigest, sentAt (EVT-1)
  par each valid webhook URL whose origin the policy lists (DLV-1)
    G->>C: POST the event (EVT-3)
    C-->>G: 2xx
  end
  G->>S: delete the delivery record (DLV-2)
  G-->>U: built, webhooks delivered (TRE-6)
```

**NJ6c. A webhook fails, and the build succeeds and says so.** TRE-6, `webhooks.md` DLV-1, DLV-2.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant S as Default bucket
  participant C as Consuming site
  U->>G: Build
  G->>S: write the tree (TRE-1), then the delivery record (DLV-2)
  loop until the attempts run out, or the next wait would reach the budget (DLV-1)
    G->>C: POST the event
    C-->>G: 503
  end
  G->>S: rewrite the record with the URL and status 503 (DLV-2)
  G-->>U: built, a warning naming the URL and its reason, and that an administrator can resend it on /configuration/webhooks (TRE-6)
```

**NJ7a. A user deletes pages.** PGE-8. `deleteSelected` removes each entry, then its tree.

**NJ8a. A publisher sets a page's webhook URLs.** PGE-18.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Node editor
  participant S as Default bucket
  U->>G: Webhooks, for a holder of pages:publish (PGE-18)
  G-->>U: the dialog Webhook URLs, with the page's URLs (PGE-18)
  U->>G: add a URL, remove one, Save: setWebhookURLs page, version, urls (PGE-18)
  G->>S: read the security policy: each URL's origin is in webhookOrigins (PGE-18)
  G->>S: write the entry's webhookURLs if its version still matches, recording no step (PGE-18)
  G-->>U: kept across a reload (PGE-18)
```

**NJ8b. A URL whose origin the policy does not list is refused.** PGE-18, `signing.md` POL-1. The
dialog shows `pages/webhook-origin-not-allowed: <origin>`, and nothing is written; an administrator
holding `config:security:manage` adds the origin to `Webhook origins` on `/configuration/security`
first.

**NJ9a. A user sees the page in the consuming site while editing it.** DRF-1, DRF-2, DRF-3, DRF-4,
PGE-10, `sdk.md` PRV-1, PRV-2, PRV-3, PRV-4.

```mermaid
sequenceDiagram
  actor U as User
  participant E as Page editor, in the browser
  participant K as Core
  participant C as Consuming site, in the frame
  U->>E: open the page, holding pages:read (PGE-3, PGE-10)
  E-->>U: the site, framed at its http: or https: preview URL (DRF-2)
  E->>K: issuePreviewGrant: the page, and a public key just made (DRF-1)
  K-->>E: the grant, for 10 minutes, and what the page names (DRF-1)
  C-->>E: ready, with the page's name (PRV-2)
  E->>C: the draft and the grant, to the preview URL's origin only (DRF-3)
  C-->>U: the working copy, in place of the published page (PRV-3)
  loop each edit, typing included
    U->>E: edit
    E->>C: a new draft, signed in the browser (DRF-3)
    C-->>E: accepted (PRV-3)
  end
  C-->>E: ready again, after the site reloads or shows the page again (PRV-2)
  E->>C: the latest draft (DRF-3)
  Note over E,K: nothing is written for a draft, and no webhook is told (DRF-1)
  Note over U,E: the editor shows nothing while the site accepts (DRF-4)
```

**NJ9b. No draft can be built, or the site refuses one.** DRF-1, DRF-3, DRF-4, `sdk.md` PRV-3.

```mermaid
sequenceDiagram
  actor U as User
  participant E as Page editor, in the browser
  participant C as Consuming site, in the frame
  U->>E: edit
  alt a slot under its minimum, or a grant or a lookup that fails (DRF-1)
    E-->>U: Preview unavailable: <reason> (DRF-4)
  else the site refuses the draft: a component it lacks, or a node with no publication (node-unpublished)
    E->>C: the draft and the grant (DRF-3)
    C-->>E: refused, with the reason (PRV-3)
    E-->>U: Preview refused: <reason> (DRF-4)
  end
  Note over C: what the site shows stays (PRV-3)
```

**NJ9c. A preview URL that is not `http:` or `https:`, or that holds credentials, is refused, and one stored is not framed.**
PGE-6, DRF-2, `agent-access.md` TOL-14. Saving one in the dialog `Edit preview URL:` shows
`pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`, and nothing is
written. A preview URL stored before RFC-0069 is not framed: the editor shows `The preview URL must be
an http: or https: URL without credentials` in its place, obtains no grant and posts no draft.

**NJ10a. An author duplicates and moves a node through the tree outline.** PGE-19, PGE-21, PGE-23.

```mermaid
sequenceDiagram
  actor A as Author
  participant T as Page tree outline
  participant S as Remote command
  participant B as Default bucket
  A->>T: choose Duplicate on a node, then drag it into another slot (0 ms local)
  A->>T: press Ctrl+S (PGE-20)
  T->>S: savePage({ page, version, contents }) (PGE-19, PGE-21)
  S->>B: validate full tree diff, publications, and PGE-14, write entry (HIS-2)
  S-->>T: updated page snapshot and headers (PGE-19)
```

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| NU1 | 2026-10-27: components and pages get an architecture document of their own, written from the code as it is at `8161e000`, so that agent access to them can be specified against it. | this document |
| NU2 | 2026-10-27: saving a header saves only a component that exists, and keeps its stored kind (NF1, NF2). | CMP-8 |
| NU3 | 2026-10-27: a page name is one level, checked when the page is created, and creating a page never replaces one (NF4). | PGE-2, PGE-11 |
| NU4 | 2026-10-27: a page's nodes are of stored, published components: the root when a page is created, and a child, which the slot must also accept and have room for (NF5, NF8). | PGE-2, PGE-5 |
| NU5 | 2026-10-27: editing a node takes only its values from the client, each checked against its attribute; changing a slot is a structure edit, may only reorder or remove the node's own children, and a removed child leaves the page with every node below it (NF6, NF7). | PGE-4 |
| NU6 | 2026-10-27: every save carries the version it was read at, and a save of an object changed since is refused, on the screens and through agent tools alike (NF11). | HIS-2 |
| NU7 | 2026-12-11, RFC-0056. Component headers, publication pointers and page entries treat only `ObjectNotFoundError` as absent and propagate other storage failures (NF12). Deleting a missing prebuilt component fails with `components/no-such-component` (NF15). `publishComponentRemote` throws `PermissionDeniedError` instead of returning `{ status: 'fail' }` (NF14). A component whose latest publication was signed by a revoked key counts as changed so it can be re-published without a dummy edit (NF27). | CMP-7, CMP-9, PUB-2, PUB-5, PUB-6, PGE-3 |
| NU8 | 2026-12-11, RFC-0059. `richText` is removed as an attribute type (NF10). `link` and `storageResource` `default` meta-schemas validate value items (NF28). A valid header requires `attributes[k].uid === k` and `attributeOrder` to be an exact permutation of `Object.keys(attributes)` (NF3). Slot `minItems` is enforced at page build (NF25). Deleting through the registrar checks `components:register` before reading the header (NF18). Deleting a component or page checks draft page entries and internal links in addition to published trees (NF9). Number attribute schema and page value inputs accept decimals (`step="any"`, issue #1). | ND16 to ND18; CMP-3, CMP-4, CMP-9, CMP-10, CMP-11, PGE-8, TRE-1, TRE-3 |
| NU13 | 2026-12-13, issue #45: a component attribute MAY reference documents of collections, with the attribute type `documentReference`. One array type, limited by `maxItems`, never a separate single-value type. | ND22; CMP-13 |
| NU14 | 2026-12-13: a reference always names its collection, `{ collection, id }`, whatever the attribute accepts, and its `id` is a string. The accepted collections are a JSON Schema `enum` on the reference's `collection`, not a key of GenoaCMS's own. | ND22; CMP-13 |
| NU15 | 2026-12-13: the published tree carries the references only. Resolving documents when the page is built ("prebuild") is left out until it is needed. | ND23; TRE-5 |
| NU16 | 2026-12-13: nothing stops a referenced document or collection from being deleted, or a collection from leaving the accepted ones; the node editor warns of it. A user may add a reference only into a collection they can read. | ND24; PGE-14, PGE-17 |
| NU17 | 2026-12-13: whoever opens a node sees each document it references whole, read by the server, also from a collection they cannot read; they can only remove such a reference. Accepted as a deliberate exception to the field and collection permissions of `collections.md` DOC-1 and DOC-2. | ND25; PGE-15, PGE-17 |
| NU18 | 2026-12-13, RFC-0065. A page lists webhook URLs beside its preview URL, several of them, set as the preview URL is (PGE-6: conditional on `version`, no undo step), and setting them needs `pages:publish`, the permission of the one who decides what visitors are served, not `pages:content_edit`. Agents set them with a tool of their own and the same permission. Building the page sends each URL a signed event (`webhooks.md`). Issue #31. | ND27, ND28; PGE-1, PGE-10, PGE-18, TRE-6, `agent-access.md` TOL-8, TOL-17, TOL-30 |
| NU19 | 2026-12-14: Every attribute of both component kinds has a prop name, set in the registrar and signed in the publication (`sdk.md` FU5). For prebuilt components, the site receives each value under that prop name; for dynamic components, it names the parameter while calls stay positional (SRC-3). A prop name is an ASCII letter followed by ASCII letters, digits or `_`, unique within the component, so consumers in any language can use it (`sdk.md` FD8). | ND29; CMP-2, CMP-3, CMP-5, CMP-8, CMP-15, PUB-4, `agent-access.md` TOL-2, TOL-4, TOL-6 |
| NU20 | 2026-12-14: The TypeScript adapter names a dynamic component's parameters by prop name, no longer by a name converted from `schema.title`. Existing signatures change, and no backward compatibility is kept. | ND30; SRC-3, PUB-1, PUB-4 |
| NU21 | 2026-12-14, issue #30: The page editor previews the saved, unpublished page in the consuming site framed at its preview URL. It sends one draft when it opens a page whose saved entry differs from the entry its last build used, then one per save, none while typing. The server builds the draft as building builds a tree, and signs it with the subordinate key and a time, with no preview key of its own. No draft is written to storage. Dynamic components run their published code only. Whoever may open the page may obtain its draft (`pages:read`). A preview URL is empty or an `http:` or `https:` URL without credentials: saving another is refused, and one already stored is not framed. | ND31 to ND36; DRF-1 to DRF-5, PGE-6, PGE-10, `agent-access.md` TOL-14, `sdk.md` FU9 |
| NU22 | 2026-12-15, RFC-0070: The page editor uses a unified client-side working copy of `page.contents` where adding, removing, reordering, and editing values all happen locally at 0 ms and commit atomically through typed remote commands (`savePage`, `buildPage`, `undoPage`, `redoPage`, `setPreviewURL`, `setWebhookURLs`) keeping `alertPending`. Node switching stays client-side via shallow routing without losing unsaved edits; leaving the page guards unsaved changes, shortcuts save/undo/redo, Build flags unbuilt changes, and the layout fixes NF37 (`pages` list for link pickers). | ND37, ND38, ND39; PGE-3, PGE-4, PGE-5, PGE-6, PGE-7, PGE-13, PGE-15, PGE-16, PGE-18, PGE-19, PGE-20, NF37 |
| NU23 | 2026-12-15, RFC-0071 (issues #57, #58): The page editor adds client-side moving, duplicating, and cross-page copy/pasting of node subtrees (validated on Save), insert-at-position, a tabbed searchable tree outline with breadcrumbs and automatic node summaries, and uniform leading-handle drag sorting and item removal across `components`, `documentReference`, `storageResource`, and `link` attributes while preserving picker order. | ND40, ND41, ND42; PGE-5, PGE-10, PGE-12, PGE-16, PGE-17, PGE-19, PGE-21, PGE-22, PGE-23 |
| NU24 | 2026-12-15, RFC-0072: Replaces server-signed page drafts entirely with 10-minute delegated `ML-DSA-65` preview grants (`genoacms.previewGrant.v1`, issued under `pages:read`) and browser-side live draft assembly and signing while typing (breaking change to preview). Adds capture-phase click-to-select, editor-to-preview highlight, and responsive viewport presets. | ND43, ND44, ND45; PGE-10, DRF-1, DRF-2, DRF-3, DRF-4, DRF-5, `sdk.md` FU10, `signing.md` YU9 |
| NU25 | 2026-12-25: when renewing a preview grant fails, the editor waits for the next edit or `Reload` instead of trying again by itself. Saving a page without a change still needs an edit permission. | DRF-3, PGE-10 |

**ND1. One catalog holds both kinds, and the kind decides what is stored (CMP-2, CMP-6).** Every
component has a header in one directory. A dynamic one also has a source definition. Creating,
deleting and publishing read the stored kind and never one the caller supplies.
*Why:* a component's description is the same thing for both kinds, and a page composes from both.
Dispatching on a kind the request names would let a client delete a dynamic component through the
header path and leave its source and signed publications behind.
*Cost:* every write reads the stored header first.

**ND2. An attribute is a meta-schema, and an unset constraint is an absent key (CMP-3).** An
attribute carries a JSON Schema of its value and nothing beside it. An unset constraint is omitted,
never `null`, `undefined` or empty.
*Why:* headers are signed over their RFC 8785 canonical form, where `{"minimum":null}` and `{}`
are different bytes. Two producers spelling "unset" two ways would sign one component two ways.
*Cost:* every producer has to omit, and a two-way binding in the editor cannot express omission.

**ND3. Permissions follow the intent of an operation, and are instance-scoped (CMP-11, PGE-10).**
Components: `read` sees the catalog, `register` creates and deletes, `modify` changes a description,
`code` reaches source. Pages: `read`, `content_edit`, `structure_edit`, `publish`, `delete`. No
operation takes a resource.
*Why:* describing a component and writing executable code are different trust levels, and so are
changing a value on a page and changing its shape. Storage offers one upsert, so the intent has to
be named by the operation.
*Cost:* a grant cannot be limited to one component or one page. The content/structure line is
drawn by what an edit changes: a value is content, a slot is structure.

**ND4. A description and its editing history are separate objects, and the description is written
first (CMP-1, HIS-1).** The history is a list of deep-diff steps beside the stored object.
*Why:* the description is what gets published and signed, and must not carry the author's
afternoon. With no transaction across two objects, writing the description first means a failure
loses undo depth, not correctness.
*Cost:* pages still store their history inline in the entry, so their two halves are one object.

**ND5. Each save records the step against what storage holds (HIS-1).** The previous state is read
from storage, not taken from the client.
*Why:* an undo replays the recorded step, and a client reporting its own "before" could make undo
restore a state that never existed.
*Cost:* a read before every write. A save that started from an older state than storage
holds is refused (HIS-2).

**ND6. A dynamic component has one draft and no commits (SRC-1).** `body` is rewritten on every
save; `publishedBody` is what the last publication compiled. Publishing builds from the draft.
*Why:* publication is the only act that produces anything; a second gate in front of it had no
state of its own to record. Undo covers what commits were used for.
*Cost:* there is no stored revision between publications except the undo history.

**ND7. A release is one signed document, written once (PUB-4, PUB-5).** It carries the description
and, for a dynamic component, the compiled bundles, each with its platform and guard ceilings. A
mutable pointer names the latest. Everything that can refuse runs before anything is written, and
the document is written before the pointer.
*Why:* two documents signed separately had to be checked against each other by every consumer. A
document consumers cache by path must never change under that path. A pointer to a missing document
is worse than a document nothing points to.
*Cost:* a consumer downloads bundles for platforms it cannot run. A failure between the two writes
leaves an unreferenced document behind.

**ND8. No change, no publication (PUB-2).** A publication needs the description's digest, the body,
or the signature the body is wrapped in to differ from the last publication.
*Why:* a publication is a signed, permanent artifact and a new pin for pages; one that says nothing
new is noise in the audit trail.
*Cost:* the signature is compared by the adapter's emitted text, so an adapter changing its output
makes every dynamic component publishable again.

**ND9. The language adapter assembles and compiles; core never sees assembled source (PUB-3,
SRC-3).** Core passes the body and the shape. The adapter emits the signature, analyzes, compiles
and maps diagnostics back to the body's lines. The security policy is read once per publication,
and the same ceilings and origins are analyzed, compiled in and recorded.
*Why:* the entry function's syntax and the type each attribute becomes are facts about the target
language; a second emitter in core would drift from the one that compiles.
*Cost:* only one adapter exists, so the contract has not met a second language.

**ND10. A page pins a publication for every node, of either kind, and states the kind (TRE-2).**
A node carries the component's `uid`, the `publicationId` current when the page was built, and its
`type`.
*Why:* a page must not change because a component was edited after the page was built. A prebuilt
component publishes its signed description, so it has a publication to pin too, and inferring the
kind from the absence of a pin would let whoever can write the bucket decide it.
*Cost:* a page shows a component's new version only after the page is built again.

**ND11. A page may only introduce published components (PUB-7).** The page editor offers only
components with a publication.
*Why:* a node of a component never published has no pin, and the consumer refuses to render it.
The editor is where the choice is made.
*Cost:* none beyond the check itself: the actions refuse a component without a publication (PGE-2, PGE-5).

**ND12. A component pinned by a published page cannot be deleted (CMP-9, CMP-10).** Deletion
lists the pages whose published tree pins the component and refuses while there is any.
*Why:* a deleted component's publications are removed with it, so a published page pinning it
would fail to render. A warning would need a surface to show it on, and the bulk selection has
none. A tree that cannot be read or does not verify is not served, so a component it pins holds up
no working page: it is shown in the confirmation but does not refuse, or one corrupt tree would
block every deletion.
*Cost:* only published trees are consulted, not page entries (NF9). Every deletion reads every
published tree.

**ND13. The published tree holds resolved values, keyed by attribute name (TRE-3).** Markdown
becomes sanitized HTML, links and files become URLs, slots become nested nodes, at build time.
*Why:* a consumer renders without reaching back into the CMS or its storage.
*Cost:* a value that depends on another object (a linked page's preview URL, a file's public URL)
is fixed until the page is built again. Attribute names have to be unique in a component (CMP-5).

**ND14. A screen reads each object once per request, and waits only for what it renders first (PGE-13, PUB-7, SRC-2, CMP-7).** Reads that do not depend on each other run together, and a page and its composable components share one read of each header.
*Why:* object storage is paid per round trip; opening a page read every composable header twice and each used header a third time before it could render.
*Cost:* the slot picker can open before its components arrive; a request that ends in 404 or a refusal may already have started reads it then discards.

**ND15. Changing the preview URL writes back the stored nodes untouched (PGE-6).**
*Why:* the preview URL depends on no component, and rebuilding the nodes cost one read per component used.
*Cost:* the preview URL of a page NF9 has broken can still be changed.

**ND16. `richText` is removed rather than implemented (CMP-3, TRE-3).**
*Why:* NF10. `markdown` already covers formatted text end to end (editor, preview, sanitized HTML build), while `richText` had no page editor control and always built `''`.
*Cost:* any pre-existing component header or page entry carrying a `richText` attribute becomes invalid under CMP-4 and must migrate to `markdown`.

**ND17. Slot `minItems` is enforced at page build, not on node creation (TRE-1).** Creating a node still starts with empty slots so authors can populate and reorder drafts incrementally; `build` refuses any page holding a node whose slot has fewer children than its header's `minItems`.
*Why:* NF25. Rejecting empty slots at creation would make inserting a parent node impossible when `minItems >= 1`; checking at build guarantees no published page violates the component's contract.
*Cost:* an author can save a draft whose slot is under-filled and discovers the violation when building.

**ND18. Deletion checks current draft pages and internal page links, not only published trees (CMP-9, CMP-10, PGE-8).** Deleting a component is refused while any published tree OR current draft page entry (`entry.contents.nodes`, excluding `history`/`future`) references it; deleting a page is refused while any other draft page entry outside the current deletion batch holds an internal link to it. Unreadable draft entries are reported under `unreadable` without blocking deletion (matching `ND12`'s rule for unreadable published trees).
*Why:* NF9. Deleting a component referenced only by a draft made that draft unopenable, and deleting a linked page broke every linking page's next build; scanning uncapped `history`/`future` would make components permanently undeletable, and excluding batch siblings lets mutually-linking pages be deleted together.
*Cost:* deleting a component or page scans raw page entries in `.genoacms/pages/entries/` before removing anything; undoing a page back to an earlier step that used a deleted component is not prevented by delete-time checks, and published trees or header `link` defaults are not scanned for page links.

**ND22. A document reference names its collection, and carries no default (CMP-13).** A value is a list of `{ collection, id }`. The accepted collections constrain
`collection` with `enum`; absent, any collection of the catalog is accepted.
*Why:* a value whose form depends on the constraint would change form whenever the constraint
changes. `enum` is how JSON Schema already says it, so a reader of the published schema needs no
rule of ours. A default would place references on every new node without anyone who can read the
collection having picked them (PGE-14), and the registrar would need a picker of its own.
*Cost:* every reference repeats its collection's name. An author picks the documents on every node.

**ND23. The tree carries references, not documents (TRE-5).** Building does
not read the referenced documents, nor check that they exist.
*Why:* a document is the site's own data (`collections.md`), and the site reads it where it lives,
so a changed document shows without rebuilding the page. Building stays independent of the
databases and of the builder's collection permissions.
*Cost:* the consuming site gives the SDK a resolver for each collection its pages reference
([`sdk.md`](sdk.md) RSL-3), and a verified tree does not prove that the documents it references
exist.

**ND24. Only a reference that a save adds is checked (PGE-14).** A reference
already stored is kept as it is, even when its collection is no longer accepted, no longer exists,
or the user cannot read it.
*Why:* picking is where a user exercises access to a collection. Checking stored references again
would make a node unsaveable after the accepted collections narrow, a collection is removed, or a
grant is revoked, for a user who may be changing another attribute.
*Cost:* a stored value may break the attribute's current `enum`, and the tree then carries it. The
node editor shows it (PGE-15); only removing it fixes it.

**ND25. Whoever opens a node sees the documents it references whole (PGE-15, PGE-17).** The server reads each referenced document without the user's collection permissions.
*Why:* NU17. A user editing a page has to see what it shows. Only stored references are read, so
the read reveals nothing a page does not already reference. A user who cannot read the collection
cannot add a reference into it (PGE-14), so the reference is there by someone else's choice.
*Cost:* `pages:read` reveals, field by field, every document a page references, also of a
collection the user holds no grant on, and fields DOC-2 would hide.

**ND26. The page editor picks documents through the collection listing (PGE-16).** It opens the picker of `collections.md` PCK-1 once per collection, and the picker replaces
the references into that collection.
*Why:* the listing is already the picker of reference fields (LST-5); one picker serves both.
*Cost:* references into several collections are picked one collection at a time, and the
references just picked move to the end of the value.

**ND27. Webhook URLs belong to the page, and to whoever publishes it (PGE-18, TRE-6).**
They are a member of the entry, beside `previewURL`, outside `contents` and its history, and
setting them needs `pages:publish`.
*Why:* they say who is told when the page is built, which is part of publishing it, as the preview
URL says where it is shown. Outside `contents`, undoing an edit of the page never changes who is
told.
*Cost:* a URL wanted for every page is set on each page. The entry is unsigned, so the policy's
`webhookOrigins`, checked again when anything is sent, is what limits where requests go
(`webhooks.md` WHD3).

**ND28. Only a publisher sees a page's webhook URLs (PGE-18, `agent-access.md` TOL-8).** The page
screens and `get_page` leave them out for a principal without `pages:publish`.
*Why:* the deploy hook of a hosting platform takes any request to its URL as an order to rebuild, so
such a URL is a secret, and `pages:read` is held by every editor.
*Cost:* an editor cannot see which sites a page notifies. The entry holds the URLs unhidden, so whoever can read the default bucket reads them; keeping them secret there is the operator's restriction of that bucket (`webhooks.md` WHU8).

**ND29. Prop names are checked on save and publish for both kinds, never by header validity (CMP-15, PUB-4).** Existing headers carry UUIDs in `attribute.name` and stay readable under CMP-4 and CMP-7. A newly added attribute of either kind starts with an empty `name` that may be saved as a draft; non-empty prop names must qualify on save, and every attribute must have a qualifying prop name before publishing.
*Why:* refusing legacy headers under CMP-4 would make existing components vanish from the catalog instead of letting authors name their props and republish. Applying the same prop-name rules to dynamic components documents each parameter and lets a later RFC switch them to named props without migrating data. Allowing an empty prop name on save lets authors configure attributes before publishing without losing drafts.
*Cost:* an author can save a draft with an empty prop name and hit the refusal at publish time; saving an untouched legacy component of either kind requires fixing its UUID prop names first.

**ND30. A dynamic component's parameter is its prop name, or nothing (SRC-3, PUB-1).** It supersedes the conversion of `schema.title` into an identifier, which only the adapter's source recorded. A name the adapter cannot declare is refused, never altered. Publishing checks prop names before analysis.
*Why:* a converted label changes the signature when the label changes, and differs from the name the publication signs. A suffixed name would be one the author never chose. The early check gives both kinds one refusal.
*Cost:* CMP-15 accepts words TypeScript reserves, so a dynamic component can save such a name and not publish it. A body written against converted names must be edited before it works again.

**ND31. A draft is the tree building would write now, built on the server from
the stored entry (DRF-1).**

```ts
{ alg: 'ML-DSA-65', keyId, signature, type: 'genoacms.pageDraft.v1',
  payload: { draft: true, name: 'home', signedAt: 1797206400000, root } }   // root: TRE-2
```

The request names the page and nothing else, and nothing is stored.
*Why:* the site then shows what building would publish, each node pinning its component's current
publication, so only published component code runs (NU21). Nothing a client sends is signed.
*Cost:* every save builds the tree again: the headers, the pointers, the linked entries and the
public URLs are read again, and the draft is signed.

**ND32. "Differs from its publication" compares entries, through a record the
build writes (DRF-3, DRF-5).** Nothing recorded which entry a build used: the tree carries no mark of
it (TRE-1), the delivery record is deleted once delivered, and `page.build` names only the page. So
every build records the digest of the contents it built:

```json
{ "contentsDigest": "3f0c…a91e" }
```

The draft's answer compares it with the digest of the entry's contents now. A page never built, or
whose record is absent or unreadable, differs. The record is removed before the tree is written,
and written after it.
*Why:* the author decided that a saved change is what differs. Comparing digests reads one small
object, where comparing trees would read and verify the published tree on every draft. Removing the
record first means a build that fails halfway leaves none, which counts as differing.
*Cost:* a component published again since the last build, a changed header, or a linked page's
changed preview URL does not count as a difference, though a build would publish it. The record is
not signed: whoever can write the bucket can make the opening draft be sent or withheld, and nothing
more. A page built before RFC-0069 has no record, so it differs until it is built again.

**ND33. After a save, the draft is sent even when it equals the publication
(DRF-3).**
*Why:* the site keeps the draft it was given until another replaces it (`sdk.md` PRV-3). Undoing back
to the published state, or building, must show that state.
*Cost:* the site resolves a draft equal to the page it has published.

**ND34. The channel is bound to the frame's window and to the preview URL's
origin (DRF-3).** The editor posts only to the frame's window, with that origin as the target, and
reads only messages from that window and origin.
*Why:* a draft is a signed document with no expiry (`sdk.md` FD14). Any other receiver could keep it,
and any other sender could answer for the site.
*Cost:* a site that redirects to another origin, `www.` included, is not previewed until the preview
URL names where it lands.

**ND35. A preview URL is empty or `http:` or `https:`, when it is saved and when it
is framed (PGE-6, DRF-2, `agent-access.md` TOL-14, NF36).**
*Why:* a frame's `javascript:` URL runs in the CMS's origin, and a preview URL is set by any content
editor or agent. A user name or password in it would reach public trees through internal links
(TRE-3), as PGE-18 refuses them in webhook URLs. Refusing it on save keeps it out of storage, and checking it when framing covers what
is stored already, without a migration. The channel also needs an origin.
*Cost:* a page holding another scheme shows no preview until its URL is changed. Its value still
reaches internal links in built trees (TRE-3), which only a site's own rendering guards.

**ND36. The editor shows only the answer to the latest draft it posted (DRF-4).**
*Why:* the site refuses an earlier draft as superseded when a later one wins, which says nothing about
what it shows.
*Cost:* a refusal of an earlier draft for another reason is not shown.

**ND37. Unified client-side working draft with atomic whole-page remote commands (PGE-19).** Every content and structural edit mutates a cloned in-memory working copy of `page.contents` at 0 ms latency (with a local undo/redo stack for unsaved edits). `savePage` and `buildPage` submit the whole working `contents`, diffing against storage on the server to enforce permissions and validations, and return `{ version, page, componentSchemas, canUndo, canRedo, built }` rebuilt from headers (PGE-3).
*Why:* Previously, deleting or reordering a child mutated local state while adding a child wrote directly to the server, causing remove-then-add on `maxItems` slots to fail and wiping unsaved edits. Whole-page working drafts eliminate split-brain persistence, make every edit instant, and cut saves from three round trips to one while keeping `alertPending`.
*Cost:* Server-side validation of structural edits runs on Save (guided locally by loaded schemas), and `savePage` validates a full `PageContents` diff.

**ND38. Node switching stays in client memory via shallow routing, with lazy referenced-document queries (PGE-3, PGE-15, PGE-16, PGE-19).** Clicking another node updates the URL via `goto(url, { shallow: true })` without re-running layout load or losing unsaved edits on the previous node. The layout provides `readableCollections` and `pages` (fixing NF37), and `nodeReferencedDocuments({ page, nodeUid, version })` lazily reads stored references only for nodes that hold `documentReference` attributes.
*Why:* The entire `page.contents.nodes` map is already in memory, and preserving unsaved edits across node switches lets authors edit multiple nodes before pressing Save once.
*Cost:* Changing `version` invalidates the client's referenced-document query cache; saved page state must stay in `$state.raw` so editing never mutates the baseline snapshot.

**ND39. Unsaved page edits are guarded on exit, with local-then-server undo/redo and build-state visibility (PGE-20).** Leaving the page editor while `dirty` triggers `UnsavedChangesGuard` (switching nodes within the same page never discards work). `Ctrl/Cmd+S` saves, `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` step the local undo stack first and then server history (`undoPage`/`redoPage`), and `Build` displays an unpublished-changes badge when `built` is `false`.
*Why:* Prevents lost work on navigation, gives instant undo/redo while editing, and shows at a glance when saved edits are not yet built.
*Cost:* In-flight commands suppress keyboard shortcuts so repeated `Ctrl+S` cannot fire a stale version.

**ND40. Tree operations edit the local working draft and are validated whole on Save (PGE-21).** Moving, adding at a position, removing, duplicating, and pasting subtrees all execute immediately on the client working copy using pure tree helpers shared with the server. On `savePage`, the server validates shape, node count cap (`<= 200` new nodes per save, acyclic single-parent tree), published component headers, `TOL-11` values, slot `items.enum` / `maxItems`, and `PGE-14` reference rules, requiring `pages:structure_edit` for structure changes and `pages:content_edit` for any changed or non-default attribute values.
*Why:* Keeps every tree operation instant (0 ms) and consistent with ND37 while enforcing every security boundary on the server against untrusted client payloads (NF5, NF6).
*Cost:* Introducing non-default values via duplicate or paste requires both `pages:structure_edit` and `pages:content_edit` (moving, removing, and adding empty default nodes stay `pages:structure_edit` alone).

**ND41. Ordered list editors share one sortable control with isolated zones, leading drag handles, and order-preserving pickers (PGE-16, PGE-22).** `Sortable` requires a unique drag zone `type` per list, pairs with a leading drag handle at the start of each item, and is used by `components`, `documentReference`, `storageResource`, and `link` (with stable client row IDs for links). Picker confirmation keeps existing items in place, removes deselected items, and appends newly selected items in selection order.
*Why:* All four attributes publish ordered lists, yet three lacked reordering, two lacked per-item removal, pickers destroyed interleaved multi-collection order, and untyped zones allowed cross-list drops.
*Cost:* Supersedes the "moves to the end" note in ND26.

**ND42. Nodes are distinguished by an automatic summary subtitle, not an editable custom label (PGE-23).** Slot rows and tree outline items derive a short subtitle (at most 48 characters including `…`) from the node's first non-empty `string`, then `text`/`markdown`, then `documentReference` (`collection/id`), falling back to `#<uid.slice(0,5)>`.
*Why:* Works immediately for every existing page and component with zero schema or storage changes.
*Cost:* Container nodes holding only child slots still fall back to their short UID prefix.

**ND43. Live preview replaces server-signed drafts with 10-minute delegated `ML-DSA-65` grants (DRF-1, DRF-3).** Breaking change: `savedPageDraft` is removed. On page open, the browser generates an ephemeral `ML-DSA-65` keypair and requests a 10-minute `genoacms.previewGrant.v1` envelope (`pages:read`) plus initial lookup maps (`publications`, `pageURLs`, `storageURLs`); any missing pin, link URL, or storage URL introduced while editing is resolved on demand via small `pages:read` queries and cached. Edits build `ReadablePageNode` locally (`marked` + browser `DOMPurify`), sign `genoacms.pageDraft.v1`, and post `{ draft, grant }` debounced 80 ms.
*Why:* Eliminates server round trips during live editing and removes dual-clock conflicts by keeping one preview signing path; `documentReference` passes through verbatim (TRE-5), and a shorter TTL for read-only users adds no real restriction since `pages:read` can request another grant.
*Cost:* Breaking for sites on SDK 0.3.0; any `pages:read` user can sign local preview trees for that page for up to 10 minutes (surviving sign-out until expiry, bounded by CMS-origin iframe check and published component pins); grant refresh is timed from local receipt to prevent clock-skew loops.

**ND44. Live preview always posts an initial draft with `nodeUid` for bidirectional selection (DRF-3, DRF-5, `sdk.md` PRV-5).** Even when `built` is `true`, the editor posts a locally-signed draft on page open and on `ready` so every node carries `nodeUid` for click-to-select and highlight, while published trees never carry `nodeUid`.
*Why:* If built pages skipped the initial draft, click-to-select would not work until the author made an edit.
*Cost:* Framing a built page always renders the initial draft once on load.

**ND45. Responsive viewport presets and drag resizing adjust the preview frame without altering the preview protocol (DRF-2).** The editor toolbar offers Desktop (100%), Tablet (768px), and Mobile (375px) width presets, a drag handle on the preview box edge for free pixel resizing, and a frame reload control (DRF-3).
*Why:* Lets authors verify responsive layouts directly beside the node editor with no SDK changes.
*Cost:* Small toolbar addition above the preview frame.

### Findings

Found on 2026-10-27 by reading the code at `8161e000`, and not reproduced, unless the row says
otherwise.

| # | Finding | State |
| :-- | :-- | :-- |
| NF1 | **`components:modify` can create a component.** Updating a header (CMP-8) does not check that the component exists: a header with a new `uid` is stored as a new component, without `components:register`, and of either kind, so a `dynamic` one without a source definition (SRC-2 then fails on it). | fixed, RFC-0039 |
| NF2 | **A header update can change the stored kind.** CMP-8 stores the submitted `type`, so a prebuilt component becomes dynamic without a definition, or a dynamic one prebuilt while its definition stays in the bucket; undo replays such a step too. ND1 says the kind is fixed at creation. | fixed, RFC-0039 |
| NF3 | *History.* **A header is not checked for consistency (CMP-4).** Nothing requires an attribute's key to equal its `uid`, `attributeOrder` to list exactly the keys of `attributes`, or its entries to be distinct. The published order is what a consumer calls the component's parameters by (PUB-4). | fixed, RFC-0059 (`dcf00bcd`) |
| NF4 | **A page name is not validated (PGE-2).** It is joined into a storage path, so a name containing `/` or `..` addresses another object of the default bucket: `../../components/headers/<uid>.json` writes a page entry over a component header. Creating a page with an existing name overwrites that page. | fixed, RFC-0039 |
| NF5 | **Adding a child node trusts the client's component header (PGE-5).** The child is built from the `schema` form field as submitted: its `entryReference` and attributes are the client's, not those of a stored, published component, and the slot's `items.enum` is not checked. A node that does not exist fails with a `TypeError`, answered as 500, because the failure it builds is not returned. | fixed, RFC-0039 |
| NF6 | **The update action can change a page's structure with `pages:content_edit` (PGE-4).** It replaces the node with the one the client sends, unvalidated, so the value of a `components` slot can be rewritten: children removed, reordered, or pointed at other nodes of the page. The client's `name` and `schema` fields are stored in the entry with it. | fixed, RFC-0039 |
| NF7 | **A child removed from a slot stays in the page (PGE-4).** Its node is left in `contents.nodes` with nothing referring to it. | fixed, RFC-0039 |
| NF8 | **Creating a page accepts any component (PGE-2).** The root component is the form's `componentUID`, published or not; only the editor's offer is limited (PUB-7). | fixed, RFC-0039 |
| NF9 | *History.* **Deleting a component breaks the drafts that use it, and deleting a page breaks the pages that link to it.** CMP-9 consults only published trees. A page entry with a node of a deleted component can no longer be opened (`No page named "<name>"`, PGE-3), edited or built (only `changePreviewURL` still succeeds on it via direct POST, agent tool or concurrent deletion, PGE-6). A page linking to a deleted page fails to build (TRE-3). | fixed, RFC-0059 (`dcf00bcd`) |
| NF10 | *History.* **A `richText` attribute always publishes `''` (TRE-3).** The type is offered and stored, and its value is dropped at build. | fixed, RFC-0059 (`dcf00bcd`) |
| NF11 | **Concurrent saves overwrite each other.** Every save of a header, a body or a page reads, changes and writes without a precondition, so of two editors saving the same object the later wins silently and the earlier's step is lost from the history. | fixed, RFC-0039 |
| NF12 | *History.* **A failed read is read as absence.** Reading a header (CMP-7) or a pointer (PUB-5) treats any storage failure as a missing object, so an outage makes a component look absent or unpublished; opening a page (PGE-3) answers any failure as 404. | fixed, RFC-0056 (`08a98222`) |
| NF13 | *History.* **No server-side record says who edited what.** The dashboard's activity is the browser's own list of recently opened items. Only a publication names its publisher (PUB-4); a page tree records neither who built it nor when (TRE-1). | fixed, RFC-0052 (`70476dcd`, auditing; stays open without a logging provider per `activity.md` AU11) |
| NF14 | *History.* **Publishing reports a permission denial as a failed result (PUB-6),** where the document service of [`collections.md`](collections.md) DOC-5 throws it. The form logs every failure to the console. | fixed, RFC-0056 (`08a98222`) |
| NF15 | *History.* **A deletion of a prebuilt component that does not exist says it is dynamic (CMP-9).** The refusal is `components/not-prebuilt: <uid> is a dynamic component. …` for a reference that names nothing. | fixed, RFC-0056 (`08a98222`) |
| NF16 | **A dynamic component is always created in `typescript` (SRC-1).** No operation sets or changes `language`. | open |
| NF17 | **`setStorageResourceValue` stores one object where a list belongs (PGE-6).** It sets a `storageResource` value, a list (CMP-3), to the first item of the selection, so building the page then fails on it. No screen calls the action: the file control saves through `update` (PGE-4). | fixed, RFC-0039 |
| NF18 | *History.* **Deleting through the registrar reads the component before the permission is checked (CMP-11).** The kind decides which service deletes, so the header is read for a principal who may then be refused. | fixed, RFC-0059 (`dcf00bcd`) |
| NF19 | **A published tree that cannot be read counts as no tree (CMP-10).** A tree file that is not JSON, or whose read fails for any reason other than absence, was left out of the unreadable pages, so the deletion dialog did not show it. | fixed |
| NF20 | **Since SvelteKit 3.1 (RFC-0043), the remote forms of saving a body, publishing and deleting a dynamic component fail (SRC-4, PUB-1, CMP-9).** Their inputs were plain named fields; SvelteKit 3.1 requires every field of a remote form to come from `form.fields.<name>.as(...)`, so each keystroke threw `form_field_unbound` and no submission reached the server. The Playwright suite in `packages/core/tests/`, which covered publishing, runs in no CI job, though RFC-0043 says it runs on `main`. Found 2026-11-01 in use, reproduced in Chromium. | fixed, with a regression test at level `e2e` |
| NF21 | **A save may hand back a version it did not write (HIS-2).** Saving a body or a header writes conditionally on the version the editor holds, then reads the stored version in a second call, because the storage contract's `uploadObject` returns nothing (`contracts/storage.md`). A save by someone else that lands between the two is the version the editor receives, so the editor's next save overwrites that other save without a conflict. Found 2026-11-02 while making the save's reads parallel. Fixing it needs `uploadObject` to return the version it wrote. | open |
| NF22 | *History.* **A built page is attributed to no one (TRE-1).** The tree decides which publication of each component a visitor runs and with which values, and building it requires `pages:content_edit` and `pages:publish` (PGE-10), yet the signed tree carries neither who built it nor when, and building again replaces the previous tree. A publication names its publisher (PUB-4), so the code a visitor runs is attributable, while the choice to run it on a page and the values it runs with are not, and no earlier tree remains to show what was served before. NF13 records the wider absence of an edit record. Found 2026-11-13 by reading TRE-1 against PUB-4. | fixed, RFC-0052 (`70476dcd`, auditing; stays open without a logging provider per `activity.md` AU11) |
| NF23 | **The allocation guard charges only two shapes, so a component can allocate without bound inside its ceilings (PUB-3).** The TypeScript adapter charges the length passed to `Array`, a typed array or `ArrayBuffer`, and the right side of a `+=` inside a loop. A size passed to a standard-library call is not charged: `'x'.repeat(n)` and `Array.from({ length: n })` allocate `n` with nothing spent. A string doubled by `s = s + s` in a loop is not charged either, and spends one unit of fuel per iteration, so doubling `'ab'` 40 times asks for 2^41 characters with 40 fuel spent. No statement specifies the guards, so none is contradicted; PUB-3 says only that the ceilings are compiled in. Found 2026-11-13 by running `injectGuards` on these shapes. | open |
| NF24 | **A node a dynamic component keeps reaches the page once it is placed.** The SDK's DOM facade builds a component's nodes in a document with no window, so while the component renders they lead nowhere. Placing the finished tree adopts the nodes into the page's document. A component that keeps a reference past its render, in an event listener or a callback, then reaches every element of the page through `parentElement` and restyles it, and reaches `window` through `ownerDocument.defaultView`: the route that refusing the name `document` closed, open again through a property nothing refuses. No statement specifies the facade or the placement, so none is contradicted. Found 2026-11-17 by adopting a node built in `createHTMLDocument('')` into a jsdom page and reading both properties. | open |
| NF25 | *History.* **A slot's `minItems` is declared but never enforced (CMP-3).** CMP-3 lets a `components` attribute carry `minItems`, and the registrar offers it, but no page edit and no build checks it. Adding or moving a child checks only `items.enum` and `maxItems` (TOL-10, TOL-12), a node is created with its slots empty, and a slot edit (PGE-4) or removing a node (TOL-13) may leave a slot with fewer children than its minimum. Building the page (TRE-1) does not check it either, so a page is published with a slot below the minimum its component's author declared. No statement says the minimum is enforced, so none is contradicted. Found 2026-11-20 by reading `page/edits.ts`, where `acceptanceRefusal` compares only `maxItems` and `removeNode` checks no count. | fixed, RFC-0059 (`dcf00bcd`) |
| NF26 | **An older page tree verifies once it is put back (TRE-1).** Building writes the tree to `.genoacms/pages/readables/<name>`, replacing the tree there, and the tree carries no sequence number, time or other mark of which build it came from. Whoever can write the bucket can put back an earlier tree, and it verifies for as long as the key that signed it is not revoked; the publications it pins are still in the bucket, because a publication is never deleted while its component exists (CMP-9). The SDK refuses a registry below the highest sequence it has seen, but has nothing to compare a tree with, so it renders the earlier page with the earlier revisions. Only revoking the key refuses the tree, and that refuses everything else the key signed. No statement says an older tree is refused, so none is contradicted. Found 2026-11-20 by reading TRE-1 against `pageTree` in `packages/sdk/src/verify/client.ts`. | open |
| NF27 | *History.* **A publication signed by a revoked key cannot be signed again without changing the component (PUB-2).** Revoking a key makes every publication it signed stop verifying (KEY-4), and nothing re-signs them. Publishing again is how a component gets a fresh signature, but PUB-2 refuses it while the description's digest, the body and the emitted signature equal those of the pointer, and none of them records the key. Building a page does not help either: it pins the pointer's `publicationId` (TRE-2), which is the publication that no longer verifies. So every page pinning the component stops rendering it until someone edits the component and publishes the edit. Found 2026-11-20 by reading `hasChanged` in `packages/core/src/lib/script/components/publication/index.ts` against `revokeSubordinateKey` in `signing/registry.server.ts`. | fixed, RFC-0056 (`08a98222`) |
| NF28 | *History.* **A `link` or `storageResource` attribute cannot be given a default (CMP-3).** CMP-3 lets either carry `default`, a list in the value form of a page, but the meta-schema types each `default` item with the meta-schema of the item schema (`linkMetaSchema`, `storageResourceMetaSchema`), so a list of links or of `{ bucket, name }` objects is refused, and only a list of schemas passes. The two expected failures of `layout.test.ts` reproduce it. Found 2026-11-26 when CI's results check refused those two tests for citing no finding. | fixed, RFC-0059 (`dcf00bcd`) |
| NF29 | **The slot picker and the create-page dialog could stop showing `Loading components...` and `Could not load components: <message>`, and no test would notice (PUB-7).** Only `ComposableComponentsState.svelte` was mounted on its own; nothing verified that `Components.svelte` and `CreatePage.svelte` delegate to it. Found 2026-12-10 by the falsification audit of RFC-0054 (NS1). | fixed, RFC-0054 (`e21aecff`) |
| NF30 | **A slot could offer components its `items.enum` excludes, or hide the ones it lists, and no test would notice (PUB-7).** `getPossibleSubcomponents` in `Components.svelte` was untested at every level. Found 2026-12-10 by the falsification audit of RFC-0054 (NS1). | fixed, RFC-0054 (`e21aecff`) |
| NF31 | **The page editor could swallow a failed composable-components listing into an empty list, showing `<NothingToCompose />` instead of the error, and no test would notice (PUB-7).** No test checked that a failed publications listing reaches the page as a rejected `composableComponents` promise. Found 2026-12-10 by the falsification audit of RFC-0054 (NS1). | fixed, RFC-0054 (`e21aecff`) |
| NF32 | **`/components/pages` could record a `components:read` denial asynchronously after answering, and the PGE-10 test would not notice (PGE-10).** The test inspected activity records immediately after `load` resolved, missing an unawaited fire-and-forget denial. Found 2026-12-10 by the falsification audit of RFC-0054 (NS1). | fixed, RFC-0054 (`e21aecff`) |
| NF33 | **A slot with `items.enum: []` could accept no component, or match `items.enum` by name prefix, and no test would notice (PUB-7, CMP-3).** The NF30 browser test checked absent `enum`, `['Hero', 'Card']`, and `['Unknown']`, omitting `[]` and prefix-sharing names. Found 2026-12-10 by the falsification re-audit of RFC-0054 (NS2). | fixed, RFC-0054 (`e0258434`) |
| NF34 | **A `components:read` denial recorded after a short delay on `/components/pages` could pass the PGE-10 test when run alone (PGE-10).** A single `setTimeout(0)` flush missed a 10 ms delayed denial when `permissions.test.ts` ran with `-t`. Found 2026-12-10 by the falsification re-audit of RFC-0054 (NS2). | fixed, RFC-0054 (`e0258434`) |
| NF35 | **A node whose stored document reference value is damaged cannot show its referenced documents.** Breaks PGE-15. Reading took every stored value for a list of references: `null` rejected with a `TypeError`, and a string read a collection named `undefined`. Saving already counts such a value as empty (PGE-14). Found 2026-12-14 by NS4. | fixed by amending RFC-0064: PGE-15 says a damaged value references nothing |
| NF36 | **A content editor can run script in the CMS as anyone who opens the page.** Breaks nothing stated: no statement says what the page editor frames. The editor frames the stored `previewURL` as given, and `changePreviewURL` (PGE-6) and `set_preview_url` (`agent-access.md` TOL-14) store any string. A `javascript:` URL then runs in the CMS's origin, with the session of whoever opens the page. Found 2026-12-14 by reading the editor's layout while drafting RFC-0069; not reproduced in a browser. | fixed, RFC-0069 (`2587e32c`): PGE-6 and `agent-access.md` TOL-14 refuse to store, and DRF-2 refuses to frame, any URL but `http:` and `https:` |
| NF37 | **The internal link picker in the page editor is empty (PGE-12).** `Links.svelte` passes `page.data.pages` to `Link.svelte`, but `[pageName]/+layout.server.ts` does not return `pages` (only `/components/pages/+page.server.ts` does). Found 2026-12-15 during adversarial review of RFC-0070. | fixed (`52b315c8`) |
| NF38 | *History.* **Somebody who may register components and upload files can delete the security data of the CMS.** The identifier of a component goes into storage paths as it comes, through a path library. They upload a component header outside `.genoacms/` whose `uid` is `../../security`, and delete the component `../../../<its place>`. Core then deletes the folder `.genoacms/security/`, with roles, users, agents and sessions. An agent can do the same with `delete_component`. Reading and changing go through the same paths. Shown 2026-12-23 against memory storage. | fixed, RFC-0084 (`eb50a142`) |
| NF39 | *History.* **The path of a published page tree goes through a path library.** Breaks PGE-11. A name with `..` would address another object. Nothing reaches it today, because a page's entry is read or deleted first, and its path is built as given. Found 2026-12-23. | fixed, RFC-0084 (`eb50a142`) |
| NF40 | *History.* **After a computer slept for longer than a grant lives, the preview stopped.** Breaks DRF-3. The grant's age came from `performance.now()` alone, which may stand still during sleep. The site refused the draft as expired, and the editor took the grant for a new one. Found 2026-12-25 by NS5, in the first fix of NF50, before it was committed. | fixed by amending RFC-0072: the longer of two clocks counts |
| NF41 | *History.* **After `Reload`, the grant was not renewed again before it expired, and a stopped preview started only with the grant the site had refused.** Breaks DRF-2 and DRF-3. Closing the channel cleared the renewal timer, and the new channel took over the grant without setting it. Found 2026-12-25 by NS5. | fixed by amending RFC-0072 |
| NF42 | *History.* **A draft refused while a new grant was on its way stopped the preview.** Breaks DRF-3. The refusal was judged by the grant being fetched, which is always new, and not by the one the draft was posted with. Found 2026-12-25 by NS5. | fixed by amending RFC-0072 |
| NF43 | *History.* **A stopped preview went on answering `ready`.** Breaks DRF-3. It kept its draft, and posted it again with the grant the site had just refused. Found 2026-12-25 by NS5. | fixed by amending RFC-0072: stopping drops the draft |
| NF44 | *History.* **A draft could show a link without its URL.** Breaks DRF-1. The lookups ran for the working copy as it was, and the draft was then built from the working copy as it had become, so a link typed in between was posted as `''`. Found 2026-12-25 while writing the tests of NF40 to NF43. | fixed by amending RFC-0072: a draft is built from one state |
| NF45 | *History.* **An editor opened without a preview URL did not highlight the next node shown after a URL was set.** Breaks DRF-3. Found 2026-12-25 while writing the tests of NF40 to NF43. | fixed by amending RFC-0072 |
| NF46 | *History.* **A linked page that storage failed to give was previewed as an empty link.** Breaks DRF-1. Every failed read of a linked page was taken for a page without a preview URL, and later for one that does not exist, so an outage was hidden. The lookup of a page that does not exist named its storage object instead of the page. Found 2026-12-25 by NS5. | fixed by amending RFC-0072: only an absent page is left out, and any other failure fails the grant |
| NF47 | *History.* **A link to a page named like a member of every object, such as `constructor`, was never looked up.** Breaks DRF-1. The browser found the inherited member in `pageURLs` and took it for the URL. Found 2026-12-25 by NS5. | fixed by amending RFC-0072 |
| NF48 | *History.* **A document picked and not yet saved showed `Loading <collection>/<id>…` for good, once another node had been shown and then this one again.** Breaks PGE-17. The editor looked for it among the documents of the stored node only. Found 2026-12-25 by NS5. | fixed by amending RFC-0064 |
| NF49 | *History.* **A command of the dialogs `Edit preview URL:` and `Webhook URLs` that threw showed no reason.** Breaks PGE-19. Found 2026-12-25 by NS5. | fixed by amending RFC-0070 |
| NF50 | *History.* **With a browser clock more than 10 minutes ahead of the server's, the editor asked for grants without end.** Breaks DRF-3. It compared its own clock with `issuedAt` and `expiresAt`, so it took every new grant for an old one. Corrected before NS5. | fixed by amending RFC-0072: a grant's age is measured in the browser alone |

### History

*History.* Until the component rework of August and September 2026, a component's attributes were
derived from its source by the language adapter and rematched by name on every publication, a
release was two signed documents (a header and an executable), page nodes embedded a dynamic
component's source, and prebuilt nodes were recognised by having no pin. The code's doc comments
record each step; this document starts from the state at `8161e000`.

### Verification

Every statement names the tests that carry its ID. The statements about the screens are also
verified at `e2e` (RFC-0045). HIS-2, the changed statements of RFC-0039, and SRC-5 and CMP-9 as
RFC-0045 changed them are not yet audited for falsification.

- **`unit`, in Node.** Permissions (CMP-11, PGE-10) are tested on the `*User*` services with
  storage stubbed. The history (HIS-1) on the generic operations and on the header, body and page
  entry. Publication (PUB-1 to PUB-5, PUB-7) on `publishComponent` with storage and the key stubbed,
  the real TypeScript adapter, and real ML-DSA-65 signatures. Deletion's dependants (CMP-10) on
  `listPagesPinning` with stored trees.
- **`unit`, in Chromium** (vitest browser). The link editor (PGE-12), mounted on its own.
- **`e2e`** serves core built with `genoa.config/e2e.ts` against an instance of the run's own in
  the test bucket, and drives the screens in Chromium as an administrator.
  `packages/core/e2e/components.test.ts` covers the catalog, the registrar, the code editor,
  publication and deletion: the remote forms of saving a body, publishing and deleting (NF20), and,
  since RFC-0045, the flows of the old Playwright suite. `packages/core/e2e/pages.test.ts` covers
  page creation, composition, editing, building, revision pinning and deletion (RFC-0045).
- **Demo content**, outside every level: `pnpm --filter @genoacms/core run demo` publishes the
  pages the consumer demos render, through the screens as an author would, so the SDK verifies
  documents the CMS signed, not ones a script wrote. `demo:clean` removes pages before components,
  since a component a published page pins cannot be deleted (CMP-10).
- *History.* Until RFC-0045 the screens were driven by a Playwright suite,
  `packages/core/tests/components.spec.ts`, `pages.spec.ts`, `pageComposition.spec.ts` and
  `revisionPinning.spec.ts`. It needed the development credentials, ran in no CI job and was no
  level of `docs/README.md` (`build.md` PF32), so it gated nothing: NF20 shipped past it.

Not covered by any test: the storage layout as a whole (CMP-1) and value resolution in the built tree
(TRE-3).

**NS1.** 2026-12-10, falsification audit of PUB-7, PGE-6, PGE-10 and PGE-13 as RFC-0054 changed them
(`035607d6`), and of the error orders and permission checks that commit rewrote (PGE-2, PGE-5,
TRE-1, TRE-2, CMP-7, SRC-2, CMP-11, `authorization.md` TIR-3, ADM-1, ENF-3, `signing.md` KEY-2), by
an agent that wrote none of the code, with 63 mutations of the page, component, authorization and
signing routes, services and Svelte components, run against the 15 unit files that carry those IDs
and the browser test of `ComposableComponentsState.svelte`, and each survivor against the whole
node suite. 49 fail a test; three change nothing observable (settling the history depth on the
registrar and in the editor, whose reads absorb every failure, and starting the composable listing
after the entry, which no statement orders). Counterexamples: NF29 to NF32, `authorization.md`
ZF18. It also found PUB-7's `<message>` undefined against `handleError`, and CMP-11, ENF-3, TIR-3,
ADM-1 and KEY-2 not naming the new unit tests RFC-0054 added for them.

**NS2.** 2026-12-10, falsification re-audit of PUB-7, PGE-10 and PGE-13 and `authorization.md`
TIR-3 as the amendment of RFC-0054 tested them (`e21aecff`), by an agent that wrote none of the
code, with 32 mutations of `Components.svelte`, `CreatePage.svelte`,
`ComposableComponentsState.svelte`, the page list and editor loads, the composable listing and
`resolution.server.ts`. They were run against the three browser tests of the page screens,
`pages.test.ts`, `permissions.test.ts` and `signedManifests.test.ts`, and each survivor against the
whole unit suite. All 11 mutations that survived NS1 now fail a test, and NF29 to NF31 and ZF18
hold for the cases they named. Of 21 new mutations, 13 fail a test; one changes nothing observable
(a closed dialog mounted without its button); three contradict no statement (empty catalog text on
either screen, hiding a single composable component in `CreatePage`, and swallowing an
`agents.json` outage into `[]` when `roles.json` and `users.json` verify). Counterexamples: NF33,
NF34, `authorization.md` ZF19. It also found TIR-3, ADM-1 and KEY-2 still not naming the tests that
carry their IDs.

**NS3.** 2026-12-12, falsification audit of CMP-3, CMP-4, CMP-7, CMP-9 to CMP-11, PUB-2, PUB-5,
PUB-6, PGE-3, PGE-8, TRE-1, and TRE-3 as RFC-0056 and RFC-0059 changed them (`5aff13e1`), by an
agent that wrote none of the code (part of the 97-mutation RFC-0056/0057 and 59-mutation
RFC-0058/0059 passes). Found one draft-reader defect in `dependents.server.ts`: `readDraftNodes`
threw `TypeError` instead of treating a draft with a `null`/non-object node or attribute entry as
unreadable (`CMP-10`, `PGE-8`). Fixed in `8f3747a9` and closed the surviving test gaps
(`dependents.server.test.ts`, `catalog.test.ts`, `tree/index.test.ts`, `publication/io.server.test.ts`,
`pages/actions.test.ts`).

**NS4.** 2026-12-14, falsification audit of every statement RFC-0064 adds or changes here, at
`8c10c2f4`, by an agent that wrote none of the code, with throwaway unit tests. Counterexample:
NF35. NJ1c and NJ5d are tested only at `e2e`, and were not audited for scenarios.

**NS5.** 2026-12-25, falsification audit of the first corrections of DRF-1, DRF-3, DRF-4, PGE-4, PGE-17
and PGE-19, not yet committed, on top of `815b2995`. Claude Opus wrote the corrections. Gemini Neon, a
model of another family that had written none of them, attacked them. Counterexamples: NF40 to NF43 and
NF46 to NF49, each reproduced by a failing test before it was fixed. NF44 and NF45 were found while those
tests were written. Claude Opus then made 35 mutations of the corrected code, and a test failed for each.
The statements as amended after this audit have not been audited again.

## Specification

### Storage

#### CMP-1 · What is stored, and where

Every object is in the default bucket. *Flatted* is the serialization of the `flatted` package;
*JSON* is plain JSON.

| Object | Path | Form | Written |
| :-- | :-- | :-- | :-- |
| component header (CMP-2) | `.genoacms/components/headers/<uid>.json` | JSON | on create, save, undo, redo |
| header history (HIS-1) | `.genoacms/components/headers/<uid>.history` | Flatted | after a save that changed it, undo, redo |
| source definition (SRC-1) | `.genoacms/components/dynamic/<uid>/data.json` | Flatted | on create, save, undo, redo, publish |
| source history (HIS-1) | `.genoacms/components/dynamic/<uid>/history.json` | Flatted | after a save, undo, redo |
| publication (PUB-4) | `.genoacms/components/public/<uid>/<publicationId>.json` | JSON, signed | once |
| publication pointer (PUB-5) | `.genoacms/components/publications/<uid>.json` | Flatted | on every publication |
| page entry (PGE-1) | `.genoacms/pages/entries/<name>` | Flatted | on every page edit |
| published page tree (TRE-1) | `.genoacms/pages/readables/<name>` | JSON, signed | on every build |
| build record (DRF-5) | `.genoacms/pages/builds/<name>` | JSON | removed, then written, on every build |

A file in `headers/` whose name ends in `.history` is not a component. The catalog's references are
the other file names, without `.json`.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/io.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

### Catalog

#### CMP-2 · A component header

```ts
type ComponentType = 'prebuilt' | 'dynamic'

interface ComponentHeader {
  uid: string                                 // a random UUID, given at creation
  type: ComponentType
  name: string                                // a label; not unique, not an identifier
  attributes: Record<string, Attribute>       // keyed by the attribute's uid (CMP-3)
  attributeOrder: string[]                    // attribute uids, in display order (and parameter order for dynamic components)
}
```

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/component/attributeInits.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

#### CMP-3 · Attributes

An attribute is `{ uid, name, type, schema }`, where `schema` is a meta-schema of its value, of the
`Attribute` union of `@genoacms/internal/attributes`. Its label in the page editor and its key in
the published page tree (TRE-2) is `schema.title`. `name` is the prop name for every attribute
(CMP-15): for a prebuilt component it is the key under which the consuming site receives its value,
and for a dynamic component it names the parameter (SRC-3). `uid` keeps its role as identity.

| `type` | `schema.type` | Value on a page (PGE-1) | Constraints a schema MAY carry |
| :-- | :-- | :-- | :-- |
| `boolean` | `boolean` | `boolean` | `default` |
| `number` | `number` | `number` | `minimum`, `maximum`, `multipleOf` (`> 0`), `decimalPlaces`, `default` |
| `string`, `text`, `markdown` | `string` | `string` | `minLength`, `maxLength`, `pattern`, `format`, `default` |
| `link` | `array` of link objects | `Array<{ isExternal: true, url } \| { isExternal: false, pageName }>` | `minItems`, `maxItems`, `default` (array of link values) |
| `storageResource` | `array` of `{ bucket, name }` | `Array<{ bucket, name }>` | `minItems`, `maxItems`, `default` (array of `{ bucket, name }` values) |
| `documentReference` | `array` of `{ collection, id }` — CMP-13 (Document reference attributes) | `Array<{ collection, id }>` | `items.properties.collection.enum` (accepted collection names; absent accepts any, never empty), `minItems`, `maxItems` |
| `components` | `array` of `{ type: 'string', enum? }` | `Array<node uid>`, a slot | `items.enum` (accepted component names; absent or empty accepts any), `minItems`, `maxItems`, `default` |

Every schema has `title`, `description` and `required`. An unset constraint is an absent key: never
`null`, `undefined`, `''` or `[]`. Number attribute schema inputs (`default`, `minimum`, `maximum`,
`multipleOf`) and page value inputs when `multipleOf` is unset accept decimals (`step="any"`), and
`minimum`/`maximum` of `0` are preserved.

- Test: `packages/core/src/lib/script/components/componentHeader/component/attributeInits.test.ts`, `packages/core/src/lib/script/components/componentHeader/component/constraints.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/Number.browser.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Components.browser.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### CMP-4 · A valid header

A stored header is valid when it matches CMP-2 with no other top-level field, every attribute
matches the meta-schema of its `type` with no field the meta-schema does not declare, every
`[key, attribute]` in `attributes` satisfies `attribute.uid === key`, and `attributeOrder` lists
every key of `attributes` exactly once with no duplicates or unknown uids. A stored header that is
not valid reads as absent.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/component/attributeInits.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

#### CMP-5 · Attribute names

Before anything is read or written, saving a header (CMP-8) refuses one where two attributes share
a `schema.title`, compared trimmed and case-sensitive, with an error whose message starts
with `components/duplicate-attribute-name:` and quotes each shared name (an empty one as
`an empty name`). It refuses one with an attribute whose trimmed `schema.title` is `passthrough`,
with an error whose message starts with `components/reserved-attribute-name:`. Before anything is
read or written, saving a header of either kind also enforces CMP-15 (Prop names) on every non-empty
`attribute.name`.

- Test: `packages/core/src/lib/script/components/componentHeader/component/attributeNames.test.ts`, `packages/core/src/lib/script/components/componentHeader/editing.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

#### CMP-6 · Registering a component

The remote command `createComponent({ name, type })` validates its argument: `name` a non-empty
string, `type` `prebuilt` or `dynamic`, nothing else. It creates a header with a new random UUID,
the given name and type, no attributes and an empty `attributeOrder`. A dynamic component also gets
a source definition (SRC-1). It answers:

| Case | Result |
| :-- | :-- |
| an invalid argument | `{ status: 'fail', text: 'Invalid data' }` |
| created | `{ status: 'success', text: 'Component created', uid }` |
| a permission denial | thrown |

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### CMP-7 · Reading the catalog

`/components/registrar` lists every valid header, of both kinds. `/components/registrar/<uid>` shows
one, with its history depth (HIS-1) and the time of its last publication, and answers 404
`No such component` for a reference with no valid header (`ObjectNotFoundError`, invalid JSON, or
JSON failing CMP-4). Any other storage failure reading a header propagates.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/io.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### CMP-8 · Saving a header

The remote command `updateComponent({ header, version })` validates the header against CMP-4 and
applies CMP-5 (including CMP-15 on every non-empty `attribute.name`). A header whose `uid` names no
stored component is refused with `components/no-such-component: <uid> does not exist.` The header is
stored with the stored `type`, whatever `type` it carries, conditionally on `version` (HIS-2), and
the step is recorded (HIS-1).

| Case | Answer |
| :-- | :-- |
| Valid save | `{ status: 'success', text: 'Component updated', historyLength, futureLength, version }` |
| Invalid argument or CMP-4 failure | `{ status: 'fail', text: 'Invalid data' }` |
| CMP-5, CMP-15, unknown component, or HIS-2 conflict | `{ status: 'fail', text }` with the error's message |
| Any other failure | Thrown |

The form actions `undo` and `redo` of `/components/registrar/<uid>` take the form field `version`
and step its history (HIS-1, HIS-2).

- Test: `packages/core/src/lib/script/components/componentHeader/user.server.test.ts`, `packages/core/src/lib/script/components/componentHeader/editing.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### CMP-9 · Deleting a component

Deleting reads the stored header. A dynamic component loses its header, its header history, its
source directory `.genoacms/components/dynamic/<uid>/`, its publications directory and its pointer.
A prebuilt one loses its header, its header history, its publications directory and its pointer; a
reference with no stored header is refused with `components/no-such-component: <uid> does not exist.`,
and a reference whose stored header is dynamic is refused with an error whose message starts with
`components/not-prebuilt:`. Before anything is removed, deletion is refused while any published page
tree or current draft page entry references the component's `uid` (CMP-10), with an error whose
message starts with `components/in-use:` and names the pages. Removing an object that is already
absent is not a failure.

| Surface | Input | Refusal | Success |
| :-- | :-- | :-- | :-- |
| form action `delete` of `/components/registrar/<uid>` | the route | `components/in-use` as 409 `{ reason }`; permission denial as 403; others thrown | 307 to `.` |
| form actions `deleteSelected` of `/components/registrar` and `/components/editor` | `ids`, `names`: JSON arrays of strings; `confirmation`: the names joined by `, ` | 400 `{ reason }`: `selection/malformed`, `selection/empty`, `selection/mismatched`, `selection/not-confirmed`; 403 on denial; a failure at the n-th as 409 `{ reason: 'selection/partial: removed <n> of <total>; <message>' }` | `{ success: true }` |
| remote form `deleteComponentRemote({ uid, name })` (dynamic only) | `name` must equal the component's | `{ status: 'fail', text: 'Confirmation phase "<name>" doesn\'t match "<actual>"' }`, or the in-use message | `{ status: 'success', text: 'Component deleted' }` |

Comparing confirmations ignores spaces around the commas. The editor's `deleteSelected` refuses a
prebuilt component as SRC-2 does. The registrar's `Delete component` dialog asks `To confirm
deletion, type "<name>":`, and its `Yes, delete <name>` stays disabled until the text typed equals
the component's name.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/io.server.test.ts`, `packages/core/src/lib/script/components/componentHeader/user.server.test.ts`, `packages/core/src/lib/script/components/page/tree/dependents.server.test.ts`, `packages/core/src/lib/script/components/registration.server.test.ts`, `packages/core/e2e/components.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### CMP-10 · The pages that pin a component

The pages depending on a component are those whose published tree (`.genoacms/pages/readables/`,
read verified) or current draft page entry (`.genoacms/pages/entries/`, read raw, inspecting
`entry.contents.nodes` and ignoring `history`/`future`) has a node whose component `uid` matches.
Each is reported with its node count (deduplicated per page name using the larger of the published
and draft node counts). A tree or draft entry that cannot be read or verified is reported as
unreadable and does not refuse a deletion (ND12, ND18). The remote query `pagesPinningComponent(uid)`
answers `{ status: 'success', pages: [{ name, nodes }], unreadable }`, or `{ status: 'fail', text,
pages: [], unreadable: [] }`.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/page/tree/dependents.server.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### CMP-11 · Component permissions

Each operation requires, before anything is read or written:

| Operation | Permission |
| :-- | :-- |
| listing the catalog or the dynamic components, reading a header or its history depth, a publication's status, the composable components | `components:read` |
| registering (CMP-6), deleting (CMP-9), listing the pages that pin a component (CMP-10) | `components:register` |
| saving a header, stepping its history | `components:modify` |
| reading a source definition, its signature preview or its history depth, saving a body, stepping its history | `components:code` |
| publishing (PUB-1) | `components:modify`, and `components:code` when the stored kind is `dynamic` |

No permission implies another. Every operation checks its permission before reading any header or
storage object (except `components:code` on publishing, which is checked after `components:modify`
and reading the stored kind).

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/componentHeader/user.server.test.ts`, `packages/core/src/lib/script/components/editor/user.server.test.ts`, `packages/core/src/lib/script/components/permissions.test.ts`, `packages/core/src/lib/script/components/publication/user.server.test.ts`, `packages/core/src/lib/script/components/registration.server.test.ts`
- Level: unit

#### CMP-16 · A component identifier is one name

A component or publication identifier counts only when it consists of ASCII letters, digits, `-` and `_`,
whether it comes in a request, from an agent or from a stored object. The identifiers core makes are such
(CMP-2, PUB-4).

Any other names something that does not exist. Each operation answers as it does for one, and core reads,
writes and deletes no object for it.

- Test: `packages/core/src/lib/script/components/identifiers.server.test.ts`
- Level: unit

#### CMP-13 · Document reference attributes

An attribute of the type `documentReference` references documents of collections. Its schema is:

```ts
interface DocumentReferenceMetaSchema {
  type: 'array'
  title: string
  description: string
  required: boolean
  items: {
    type: 'object'
    properties: {
      collection: { type: 'string', minLength: 1, enum?: string[] }   // the accepted collections
      id: { type: 'string', minLength: 1 }
    }
    required: ['collection', 'id']
    additionalProperties: false
  }
  uniqueItems: true
  minItems?: number
  maxItems?: number
}
```

Its value on a page (PGE-1) is `Array<{ collection: string, id: string }>`: a document `id` of the
collection named `collection`, as the database stores it, in the order the user picked them.
`enum`, when present, lists one or more collection names, each once; absent, every collection
accepts. The schema carries no `default`, and a header whose `documentReference` attribute carries
a member the interface does not declare is not valid (CMP-4).

- Test: `packages/core/src/lib/script/components/componentHeader/component/attributeInits.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`
- Level: unit

#### CMP-14 · Choosing the accepted collections

On `/components/registrar/<uid>`, a `documentReference` attribute offers the names of every
collection of the catalog (`collections.md` COL-1), whatever the user's grants, under `Accepted
collections`. Choosing none leaves `enum` absent, and the attribute shows `Any collection`.
Choosing any sets `enum` to the chosen names, in the catalog's order. A name in the stored `enum`
that the catalog no longer has is shown as `<name> (no longer exists)` and stays until it is
unchosen. `minItems` and `maxItems` are edited as for `storageResource`.

- Test: `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/DocumentReference.browser.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### CMP-15 · Prop names

Every attribute of both component kinds carries its prop name in `attribute.name`, including slots
(`components` attributes). `children` is not reserved, and a component MAY have several slots. A
prop name **qualifies** when all three hold:

- it matches `^[A-Za-z][A-Za-z0-9_]*$` (an ASCII letter followed by ASCII letters, digits, or `_`);
- it is unique within the component (case-sensitive);
- it is not one of the 11 reserved names: `key`, `ref`, `is`, `passthrough`, `constructor`,
  `hasOwnProperty`, `isPrototypeOf`, `propertyIsEnumerable`, `toLocaleString`, `toString`,
  `valueOf` (the legacy `Object.prototype` names starting with `__` are already excluded by the
  leading ASCII letter rule).

A stored header whose prop names do not qualify stays valid under CMP-4 and readable under CMP-7.
On `/components/registrar/<uid>` for both component kinds, each attribute shows a `Label:` input
bound to `schema.title` and a `Prop name:` input bound to `attribute.name`. Adding a new attribute
to any component initializes `name` to `''`.

Saving a header of either kind (CMP-8) allows empty `name` (`''`) so drafts can be saved before
publishing. For every non-empty `attribute.name`, checked in `attributeOrder`, saving refuses
before anything is read or written on the first violation, and the registrar shows the error text:

| Case | Condition | Error message |
| :-- | :-- | :-- |
| Invalid syntax | Non-empty `name` fails `^[A-Za-z][A-Za-z0-9_]*$` | `components/invalid-prop-name: "<name>" is not a valid prop name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.` |
| Reserved name | `name` is in the 11 reserved names | `components/reserved-prop-name: "<name>" is a reserved prop name. Choose another prop name.` |
| Duplicate name | Two attributes carry the same non-empty `name` | `components/duplicate-prop-name: "<name>" is used by more than one attribute. Each attribute must have a unique prop name.` |

- Test: `packages/internal/src/components/attributes.test.js`, `packages/core/src/lib/script/components/componentHeader/component/attributeNames.test.ts`, `packages/core/src/lib/script/components/componentHeader/editing.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/src/routes/(admin)/components/registrar/[componentId]/Editor/Attribute.browser.test.ts`, `packages/core/src/lib/script/components/publication/payload.test.ts`, `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`, `packages/language-adapter-ts/src/emit.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

### Source

#### SRC-1 · A source definition

```ts
interface ComponentDefinition {
  uid: string                 // the header's uid
  language: string            // selects the language adapter configured for it
  body: string                // the draft: the entry function's body, as the author wrote it
  publishedBody: string       // the body the last publication compiled; '' before the first
  publishedSignature: string  // the signature it was compiled around; '' before the first
}
```

A dynamic component is created with `language: 'typescript'` and every other field empty. A stored
definition that does not match fails the read with `Invalid component definition: <uid>`.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`
- Level: unit

#### SRC-2 · Opening a component's source

`/components/editor/<uid>` shows the body, the signature preview (SRC-3) and the history depth. A
reference with no header answers 404 `components/no-such-component: <uid> does not exist.`; a
prebuilt component answers 404 `components/no-such-component: <uid> is a prebuilt component. …`.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/editor/io.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### SRC-3 · The signature preview

The preview is the language adapter's `emitSignature` of the header's `attributes` and
`attributeOrder`: the declaration a body is wrapped in, as text, and the diagnostics that stop the
shape being emitted. It is returned, not raised, when it has diagnostics.

The `typescript` adapter declares one parameter per attribute, in `attributeOrder`, before the
reserved arguments (`sdk.md` RND-2). A parameter's name is the attribute's prop name,
`attribute.name`, unchanged (CMP-15). Neither `schema.title` nor `uid` names a parameter.

An attribute whose prop name cannot name a parameter gets none, and one `fatal` diagnostic. Its
`type` is `language-rule`, and the first matching row decides it:

| Prop name | `rule` | `message` |
| :-- | :-- | :-- |
| empty | `unnameable-attribute` | `One attribute has no prop name yet. Set one in the registrar, and it becomes a parameter.` |
| of invalid syntax (CMP-15) | `unnameable-attribute` | `The prop name "<name>" cannot be a parameter name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.` |
| reserved by CMP-15, or `bridge` or `dom` | `reserved-parameter-name` | `The prop name "<name>" is reserved and cannot name a parameter. Choose another prop name.` |
| a reserved word of TypeScript | `reserved-parameter-name` | `The prop name "<name>" is a reserved word in TypeScript and cannot name a parameter. Choose another prop name.` |
| taken by an earlier parameter | `colliding-attribute-names` | `More than one attribute has the prop name "<name>". Each attribute must have a unique prop name.` |

The reserved words of TypeScript are these:

```text
arguments await break case catch class const continue debugger default delete do else enum
eval export extends false finally for function if implements import in instanceof interface
let new null package private protected public return static super switch this throw true try
typeof var void while with yield
```

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/language-adapter-ts/src/emit.test.ts`, `packages/language-adapter-ts/src/sast/rules/declaredBounds.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### SRC-4 · Saving a body

The remote form `saveComponentRemote({ uid, body, version })` validates `uid` as a UUID, `body` and
`version` as strings, writes the body into the definition conditionally on `version` (HIS-2) and
records the step (HIS-1). It answers `{ status: 'success', text: 'Code saved', historyLength,
futureLength, version }`, or `{ status: 'fail', text }` with `Invalid data` or any error's message.
Saving does not touch `publishedBody` or `publishedSignature`. The form actions `undo` and `redo` of
`/components/editor/<uid>` take the form field `version` and step its history.

- Test: `packages/core/src/lib/script/components/catalog.test.ts`, `packages/core/src/lib/script/components/editor/editing.server.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### SRC-5 · Leaving with unsaved changes

While the body in the editor differs from the body last loaded or saved, navigating within the CMS
asks `You have unsaved changes. Leave this page and discard them?` and, when declined, stays on the
page with the body unchanged, and leaving the page (closing, reloading, an external link) triggers
the browser's `beforeunload` prompt. The guard is the one EDT-3 describes (`collections.md` OD10).

- Test: `packages/core/e2e/components.test.ts`
- Level: e2e

### History

#### HIS-1 · Undo and redo

A history is `{ history: Step[], future: Step[] }`, where a step is the list of `deep-diff`
differences between two states. Saving computes the step from the state storage held before to the
state saved; when there is a difference it is appended to `history` and `future` is emptied, and
otherwise the history is unchanged. The first save of a header records nothing. Undo reverts the
last step of `history` on the stored state and moves it to the end of `future`; redo applies the
last step of `future` and moves it back. Undo with an empty `history` and redo with an empty
`future` change nothing. For a header and a body they then write nothing; a page entry is written
anyway (PGE-7). The state is written before its history. An absent history is empty, and one whose
`history` or `future` is not an array is replaced by an empty one, with a console warning.

- Test: `packages/core/src/lib/script/components/componentHeader/editing.server.test.ts`, `packages/core/src/lib/script/components/componentHeader/io.server.test.ts`, `packages/core/src/lib/script/components/editor/editing.server.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/src/lib/script/components/page/entry/history.test.ts`, `packages/core/src/lib/script/undoRedo/index.test.ts`, `packages/core/e2e/components.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### HIS-2 · Saves are conditional

Every read of a header, a source definition or a page entry for editing returns its storage
version (`contracts/storage.md` STOR-6), and every save of it, undo and redo included, writes on
condition that the object still has that version. An undo or redo with nothing to step writes
nothing, but still compares the version, after a read. When the version does not match, nothing is
written, no step is recorded, and the save fails with an error whose message is
`conflict/modified-since: <object> has changed since version <version>; read it again.`, where
`<object>` is `component <uid>`, `component source <uid>` or `page <name>`. An object read without a
version cannot be saved: the save fails with an error whose message starts with
`storage/unversioned:`. A successful save returns the new version.

| Surface | Carries the version | On a conflict |
| :-- | :-- | :-- |
| `updateComponent` (CMP-8), `saveComponentRemote` (SRC-4) | an argument `version`; the result carries the new one | `{ status: 'fail', text }` with the message; the screen shows `Changed elsewhere. Reload to see the latest version.` |
| the page commands `savePage`, `buildPage`, `undoPage`, `redoPage`, `setPreviewURL` and `setWebhookURLs` (PGE-4, PGE-6, PGE-7, PGE-18) | the member `version`; the answer carries the new one | `{ ok: false, status: 409, reason }` with the message; the screen shows the same text |
| the undo and redo actions of the registrar and the editor | the form field `version` | 409 `{ reason }` with the message |

- Test: `packages/core/src/lib/script/components/conflict.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

### Publication

#### PUB-1 · Publishing

The remote form `publishComponentRemote({ componentId, note })`, where `componentId` is a UUID and
`note` a string, publishes in this order, and writes nothing before the last step:

```pseudo
check permissions (CMP-11)
read the header            — none: components/no-such-component: <uid> does not exist.
read the definition (dynamic) and the pointer
apply PUB-2
refuse an unqualified prop name (PUB-4)
publicationId = random UUID; publishedAt = now (ms since epoch)
dynamic: read the security policy once; analyze (PUB-3); compile (PUB-3); emit the signature
sign the publication (PUB-4) with the current subordinate key
write the publication once, then the pointer and, for a dynamic component, the definition (PUB-5)
```

The publisher is the principal's subject, never a value of the request.

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/src/lib/script/components/publication/user.server.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### PUB-2 · No change, no publication

A component may be published when it has no pointer, or when the pointer's `headerDigest` differs
from the description's digest, or when the publication envelope named by the pointer is absent,
unparseable, or signed by a key that no longer resolves in the key manifest (`signing.md` VFY-1),
or, for a dynamic component, when `body` differs from `publishedBody`, or the emitted signature's
text differs from `publishedSignature`. Otherwise publishing is refused with `Nothing has changed
since the last publication: neither the component's description nor, where it has one, its code.`
The description's digest is the lowercase hex of SHA-256 over the RFC 8785 form of `{ type, name,
attributes, attributeOrder }`.

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/payload.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`
- Level: unit

#### PUB-3 · Analysis and compilation

The language adapter of the definition's `language` analyzes `{ body, shape, fetchOrigins }` and
compiles `{ body, shape, platform, ceilings, fetchOrigins }`, where `shape` is the header's
`attributes` and `attributeOrder`, `platform` the first the adapter declares, and `ceilings` and
`fetchOrigins` come from the one reading of the security policy. The first `fatal` diagnostic of
either refuses the publication with its message, followed by ` (line <l>)` or
` (line <l>, column <c>)` when it has them. An adapter with no platform refuses with
`The adapter for '<language>' declares no platform to compile for`; a compilation with no code and
no fatal diagnostic with `The adapter for '<language>' returned no code and gave no reason`. The
analysis's warnings are returned to the publisher (PUB-6).

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/language-adapter-ts/src/sast/rules/declaredBounds.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### PUB-4 · The publication

A publication is a signed envelope of the type `genoacms.componentPublication.v1`, signed by the
current subordinate key, as COL-7 describes the envelope:

```ts
interface ComponentPublication {
  uid: string
  publicationId: string
  publisherId: string          // AuthContext.subject of the publisher
  publishedAt: number          // ms since epoch
  note: string                 // may be empty
  type: 'prebuilt' | 'dynamic'
  name: string
  attributes: Record<string, Attribute>
  attributeOrder: string[]
  executables?: Array<{        // absent, never empty, for a prebuilt component
    platform: string
    executableCode: string     // the compiled bundle
    compiledAt: number
    ceilings: { maxFuel: number, maxDepth: number, maxAllocation: number }
  }>
}
```

Building it refuses, before signing, when any of these holds:

| Case | Outcome |
| :-- | :-- |
| Blank `uid`, `publicationId`, `publisherId`, `name`, or `platform` | Refused |
| Timestamp that is not a finite number | Refused |
| Prebuilt component with `executables`, or dynamic component with none | Refused |
| Empty `executableCode`, non-positive/non-integer ceilings, or duplicate platform | Refused |
| Attribute with a `schema.title` whose `name` is empty (`''`) | Refused with `components/missing-prop-name: attribute "<title>" (<uid>) has no prop name. Set a prop name on every attribute before publishing.` |
| Attribute whose `name` is empty and `schema.title` empty or absent | Refused with `components/missing-prop-name: attribute <uid> has no prop name. Set a prop name on every attribute before publishing.` |
| Attribute whose `name` is invalid, reserved, or duplicated (CMP-15) | Refused with the exact CMP-15 message (`components/invalid-prop-name:`, `components/reserved-prop-name:`, or `components/duplicate-prop-name:`) |

Prop names of both component kinds are checked in `attributeOrder` in the order missing, invalid
syntax, reserved, duplicate. Each attribute is checked for all four before the next, and the first violation is reported. Publishing checks them before PUB-3's analysis, so both kinds are refused with these messages (PUB-1). A dynamic component's publication has one executable.

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/payload.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`, `packages/core/e2e/components.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PUB-5 · Writing a publication

The publication is written at the path its own `uid` and `publicationId` name, only if no object is
there; one that is fails with an error whose message starts with `components/publication-exists:`.
Then, in either order, the pointer is written, and for a dynamic component the definition with
`publishedBody` set to the body that was compiled and `publishedSignature` to the signature it was
compiled around:

```ts
interface PublishedComponent {   // the pointer
  uid: string
  publicationId: string          // the latest publication
  publisherId: string
  publishedAt: number
  note: string
  headerDigest: string           // PUB-2
}
```

A pointer read failing with `ObjectNotFoundError` is no pointer; any other storage failure
propagates. A stored pointer that is not valid flatted or does not match fails the read with
`Invalid publication record for component <uid>`.

- Test: `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/e2e/components.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PUB-6 · What publishing answers

`publishComponentRemote` answers `{ status: 'success', text: 'Component published', publicationId,
publishedAt, warnings }`, where each warning is `{ rule, message, line? }`. It answers
`{ status: 'fail', text: 'Invalid data' }` for an invalid argument, throws `PermissionDeniedError`
when denied (matching `collections.md` DOC-5 and CMP-6), and answers `{ status: 'fail', text }` with
the error's message for every other refusal.

- Test: `packages/core/src/lib/script/components/publication/publishing.test.ts`, `packages/core/src/lib/script/components/publication/index.test.ts`, `packages/core/e2e/components.test.ts`
- Level: unit, e2e

#### PUB-7 · Composable components

The components a page may be composed from are the valid headers whose component has a pointer, in
the catalog's order, of either kind. The page screens offer only these, filtered for a slot by its
`items.enum` when that is a non-empty list. The page editor renders without waiting for the
composable components. Until they arrive, the slot picker shows `Loading components...`; when they
cannot be read, it shows `Could not load components: <message>`, where `<message>` is the error
message that reaches the browser (`Internal Error` in production through `handleError`).

- Test: `packages/core/src/lib/script/components/publication/composition.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/routes/(admin)/components/pages/ComposableComponentsState.browser.test.ts`, `packages/core/src/routes/(admin)/components/pages/CreatePage.browser.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Components.browser.test.ts`, `packages/core/e2e/pages.test.ts` (unverified: e2e fault injection for the loading and failure states)
- Level: unit, e2e

### Pages

#### PGE-1 · A page entry

```ts
interface PageEntry {
  name: string
  previewURL: string                       // where the consuming site shows the page; '' at first
  webhookURLs?: string[]                   // PGE-18; absent is none
  contents: {
    nodes: Record<string, ComponentNode>   // keyed by node uid
    rootNodeUid: string
  }
  history: Step[]                          // HIS-1, over contents
  future: Step[]
  lastModified: string                     // ISO 8601, set on every write
}

interface ComponentNode {
  uid: string                              // a random UUID
  entryReference: string                   // the component's uid
  name?: string                            // MAY be stored; replaced on read (PGE-3)
  data: Record<string, {                   // keyed by attribute uid
    uid: string
    name: string                           // the attribute's schema.title
    type: AttributeType
    schema?: object                        // MAY be stored; replaced on read
    value: AttributeValue                  // CMP-3
  }>
}
```

A slot's value lists node uids of the same page.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`
- Level: unit

#### PGE-2 · Creating a page

The form action `createPage` of `/components/pages` reads `name` and `componentUID`; when either is
missing it fails with 400 `{ reason: 'no-page-name' }`. A name PGE-11 refuses fails with 400
`{ reason: 'pages/invalid-name' }`; a name taken, with 409 `{ reason: 'pages/exists' }`; a
component with no valid header or no publication, with 400
`{ reason: 'pages/unpublished-component' }`. Otherwise it creates an entry named `name`, with an
empty preview URL and one root node of the component, written only if no entry of that name exists,
and answers 307 to `pages/<name>`. A new node has a value for every attribute of the component's
stored header: the schema's `default` when it is truthy, otherwise `false`, `0`, `''`, or `[]` for
`link`, `storageResource`, `documentReference` and `components`.

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-3 · Opening a page

`/components/pages` lists the entry names. `/components/pages/<name>` redirects 307 to
`<name>/<rootNodeUid>`, and a node uid the page lacks redirects to the root node. Reading an entry
rebuilds each node from its component's current header: `name` becomes the header's name; the data
holds one value per attribute the header has, keeping the stored value when the node has one and a
new value (PGE-2) otherwise, with the attribute's current name and schema; values of attributes the
header no longer has are dropped. An entry whose read fails with `ObjectNotFoundError`, or one with
a node whose component has no header (`NoSuchComponentError`), answers 404 `No page named "<name>"`.
A permission denial propagates (GRT-5), and any other storage failure propagates as a server error.

Once the page is open, going to another node of it changes the address without opening the page again,
and keeps unsaved edits. A node uid the working copy (PGE-19) lacks shows the root node.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-4 · Editing a node

The remote commands `savePage` and `buildPage` take `{ page, version, contents }`, where `contents` is the
whole working copy (PGE-19). Without `version` or `contents`, they answer
`{ ok: false, status: 400, reason: 'no-diff' }`. `buildPage` requires `pages:content_edit` and
`pages:publish` before anything else.

The page's entry is read, and a `version` that is no longer current is refused first (HIS-2). The shape of
`contents` is checked next, before any header is read. Contents that break one of
these rules are refused with `pages/invalid-contents: <what is wrong>`:

- it is one tree from the stored `rootNodeUid`: every node is in it, and none twice;
- it adds at most 200 nodes;
- each node's `uid` is its key, and the `uid` of an added node is a UUID;
- the `entryReference` of an added node is a component identifier (CMP-16) of at most 128 characters;
- a stored node keeps its `entryReference`.

Of a node, only its `uid`, `entryReference` and the `value` of each attribute are read. The rest comes from
the component's current header (PGE-3). What differs from the stored entry is then checked:

| Difference | Rule | Refusal |
| :-- | :-- | :-- |
| a value of a non-slot attribute, or one of an added node that is not its default | TOL-11 (setting values), and PGE-14 (saving document references) for a `documentReference` | `pages/invalid-value: <attribute uid>: <what does not match>` |
| an added node | its component is stored and published | `pages/unpublished-component: <component uid>` |
| a slot that gained a child | its `items.enum` accepts every child | `pages/not-accepted: <component name>` |
| a slot that gained a child | it holds at most `maxItems` | `pages/slot-full: <attribute uid>` |

A value of an added node that equals its default is not checked, so an unfinished node can be saved. A slot
that gained no child is not checked either, so a header narrowed since does not stop other edits. A node
taken out of a slot leaves the page with every node below it. What each change requires is PGE-10's.

A refusal is answered as `{ ok: false, status, reason }`, with nothing written: 404 when the page does not
exist, 409 for a conflict, and 400 otherwise. A permission denial is answered with HTTP 403.

On success, one step is recorded (HIS-1), the entry is written conditionally on `version` (HIS-2), and the
answer is PGE-19's snapshot of the saved page. `buildPage` then builds the page (TRE-1) and adds
`webhooks`, the outcome of TRE-6. When the entry is written and building fails, it answers
`{ ok: false, status: 400, reason, saved }`, with `saved` the snapshot of the saved page.

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-5 · Adding a child node

Adding a child puts a node of the chosen component into a slot of the working copy (PGE-19). The node takes
its `name` and each attribute's `schema` from the component's header, and holds the default value of each
attribute (PGE-2). TOL-10's refusals of a slot apply, and are shown.

The node is inserted at a 0-based `position`, limited to the slot's length, or at the end without one. A
node offers `Add child`, `Add above` and `Add below` (PGE-23). Removing a child also removes every node
below it. Both are stored by the next save (PGE-4).

- Test: `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-6 · The preview URL and files

The remote command `setPreviewURL` takes `{ page, version, value }` and writes `value` as the entry's
`previewURL` conditionally on `version`, without recording a step. Without them, it answers
`{ ok: false, status: 400, reason: 'no-diff' }`. It changes only `previewURL`: the nodes are written back as
stored, and it succeeds on an entry with a node whose component has no header. It answers
`{ ok: true, version, previewURL }`, and the editor keeps its unsaved edits.

A `value` is accepted when it is `''`, meaning no preview. It is also accepted when a URL parser reads
it as an absolute `http:` or `https:` URL with no user name or password. Any other is refused with status 400
and the reason `pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`,
before the entry is read, and nothing is written. The dialog `Edit preview URL:` shows the reason. A
preview URL stored already is not checked again: other actions write it back as stored, and DRF-2
decides whether it is framed.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/pages.test.ts`, `packages/core/src/lib/script/components/page/preview/origin.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

#### PGE-7 · Undoing and redoing a page

The remote commands `undoPage` and `redoPage` take `{ page, version }`, step the entry's history (HIS-1) over
`contents`, and write the entry conditionally on `version` (HIS-2), also when there was nothing to step.
Without `version`, they answer `{ ok: false, status: 400, reason: 'no-version' }`. On success they answer
PGE-19's snapshot, its nodes rebuilt from the current headers (PGE-3). PGE-20 says when the editor steps its
own unsaved edits instead.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-8 · Deleting pages

Before deleting a page entry, deletion scans `.genoacms/pages/entries/` (current `entry.contents.nodes`,
skipping unreadable entries) and is refused with `pages/in-use: linked by <pages>` while any other
page entry outside the current deletion batch contains an internal link (`isExternal: false`,
`pageName === <name>`) pointing to it. A page linking to itself does not block its own deletion.
Deleting a page removes its entry, and then its published tree. A failure to remove the entry
propagates. A failure to remove the tree is logged as a warning
`[genoacms:pages] deleted the entry for <name> but not its readable tree: <message>. …`, and the
deletion succeeds. It then removes the page's build record (DRF-5). A failure to
remove it is logged as a warning
`[genoacms:pages] deleted <name> but not its build record: <message>`, and the deletion succeeds. The form action `deleteSelected` of `/components/pages` deletes by name, passing
the whole selected batch as the sibling set, with the input, refusals and answers of CMP-9's
`deleteSelected`.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/mcp/tools/pages.test.ts`, `packages/core/e2e/pages.test.ts`, `packages/core/src/lib/script/components/page/tree/dependents.server.test.ts`
- Level: unit, e2e

#### PGE-9 · Pages and the components they use

A page is not changed when a component it uses changes: reading it applies PGE-3, and building it
applies TRE-2. Nothing records on a component which pages use it, except their published trees.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-10 · Page permissions

Each operation requires its permission before writing:

| Operation | Permission |
| :-- | :-- |
| listing pages, reading an entry | `pages:read` |
| creating a page, PGE-2 (creating a page) | `pages:structure_edit` |
| saving added, moved, reordered or removed nodes, PGE-4 (editing a node) and PGE-21 (moving, duplicating and pasting) | `pages:structure_edit` |
| saving a changed value, or an added node with a value that is not its default, PGE-4 (editing a node) | `pages:content_edit`, besides `pages:structure_edit` for the added node |
| saving contents that change nothing, PGE-4 (editing a node) | `pages:content_edit` or `pages:structure_edit` |
| changing the preview URL, PGE-6 (preview URL) | `pages:content_edit` |
| undo and redo, PGE-7 (undo and redo) | `pages:content_edit` and `pages:structure_edit` |
| building, TRE-1 (building a page), and telling its webhooks, TRE-6 (building tells webhooks) | `pages:content_edit` and `pages:publish` |
| setting the webhook URLs, PGE-18 (a page's webhook URLs) | `pages:publish` |
| saving a new document reference, also on an added, duplicated or pasted node, PGE-14 (saving document references) | `db:collection:read` on that collection, besides the edit's own |
| reading the documents a node references, PGE-15 (reading referenced documents) | `pages:read` alone |
| obtaining a preview grant, and looking up what a draft names, DRF-1 (the preview grant) | `pages:read` alone |
| deleting, PGE-8 (deleting a page) | `pages:delete` |

Every action on an existing page reads its entry first, and so also requires `pages:read`. Opening `/components/pages/<name>` also requires `components:read`, PUB-7 (composable components). Opening `/components/pages` requires `pages:read` alone. Without `components:read`, it records no denial, ACT-4 (denials), and offers no component to create a page from.

- Test: `packages/core/evidence/permissionMatrix.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/page/user.server.test.ts`, `packages/core/src/lib/script/components/permissions.test.ts`, `packages/core/src/lib/script/activity/denials.server.test.ts`, `packages/core/src/routes/(admin)/components/pages/CreatePage.browser.test.ts`, `packages/core/src/lib/script/components/page/preview/grant.server.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts`
- Level: unit

#### PGE-11 · Page names

A page name has 1 to 200 characters, none of them `/`, `\` or a control character (U+0000 to
U+001F, U+007F), and is neither `.` nor `..`. It is appended to `.genoacms/pages/entries/`,
`.genoacms/pages/readables/` and `.genoacms/pages/builds/` as given, never through a path library. Creating a page with any other
name fails with 400 `{ reason: 'pages/invalid-name' }`, and with a name an entry already has, with
409 `{ reason: 'pages/exists' }`; nothing is written. A page is created only if no entry of its name
exists (`ifAbsent`).

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/src/lib/script/components/page/buildRecord.server.test.ts`
- Level: unit

#### PGE-12 · Editing a link

In the node editor, each link of a `link` attribute switches between a page of the CMS and an
external URL. Its value holds the member of the kind selected and no other: `{ isExternal: false,
pageName }` with the page chosen, or `{ isExternal: true, url }` with the URL typed, each `''` until
one is given. The other kind's member is kept while the editor is open, so switching back restores
it. Choosing a page, typing a URL and switching the kind each change the attribute's value. The links of an
attribute can be reordered by a drag handle, and each has a button to remove it (PGE-22).

- Test: `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Link.browser.test.ts`
- Level: unit

#### PGE-13 · Opening a page reads each object once

Opening `/components/pages/<name>` reads the entry once and each component header at most once, the
composable components (PUB-7) included, and answers without waiting for the composable components. The
answer is PGE-19's snapshot, and beside it:

- `readableCollections`: the collections the user can pick documents from (PGE-16);
- `pages`: the names of all entries, for the internal links of PGE-12.

Nothing the user does in the editor afterwards opens the page again or lists the composable components again.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`
- Level: unit

#### PGE-14 · Saving document references

A value of a `documentReference` attribute, saved by PGE-4 or `agent-access.md` TOL-11, is checked
only when it differs from the stored value of that attribute on that node; an unchanged value is
kept as stored (ND24). Its **new** references are those whose `collection` and `id` together the
stored value does not hold. A changed value is checked in this order, and the first failure fails
the save, with nothing written:

| Check | Refusal |
| :-- | :-- |
| it matches CMP-13 without `enum`, `minItems` and `maxItems`: an array of `{ collection, id }`, each a non-empty string with no other member, no reference twice | `pages/invalid-value: <attribute uid>: <what does not match>` |
| when it holds fewer references than the stored value, it holds at least `minItems`; when it holds more, at most `maxItems` | `pages/invalid-value: <attribute uid>: <what does not match>` |
| `enum`, when present, holds the collection of each new reference | `pages/invalid-value: <attribute uid>: <collection> is not accepted` |
| the user holds `db:collection:read` on the collection of each new reference | a permission denial |
| the collection of each new reference resolves (`collections.md` COL-2) | `pages/invalid-value: <attribute uid>: no collection <collection>` for `collection/not-found`; any other failure propagates |

Every reference on a node that a save adds is new, also when the node was duplicated or pasted (PGE-21).
Whether a document of that `id` exists is not checked. PGE-4 says how a refusal is answered.

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/lib/script/components/page/references.server.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/mcp/tools/pages.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-15 · Reading the referenced documents

When the editor shows a node that has `documentReference` attributes, it asks for the documents that the
node's stored values reference, with the remote query `nodeReferencedDocuments({ page, nodeUid, version })`.
The server reads them from the stored entry, and nothing else the request holds decides what is read. It
needs `pages:read` alone, and does not apply the field restrictions of `collections.md` DOC-2 (ND25). A page
or a node that does not exist is answered with 404.

Opening a page therefore reads what PGE-13 says and no more. Each read answers the document, its absence,
the collection's absence (`collection/not-found`, COL-2), or the failure's message. A stored value that
is not an array references nothing, and neither does an entry of one that is not an object whose
`collection` and `id` are strings.

- Test: `packages/core/src/lib/script/components/page/references.server.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`
- Level: unit

#### PGE-16 · Picking documents

The node editor shows, for a `documentReference` attribute, a button `Choose from <collection>` for
each accepted collection (`enum`, or the whole catalog when absent) of the catalog on which the
user holds `db:collection:read`, in the catalog's order. It hides a collection's button when
`maxItems` is set and the references into the other collections number at least `maxItems`. Each button
opens the picker of `collections.md` PCK-1 at `/collections/<collection>?selectionId=<id>`, with an
`<id>` of its own, and answers PCK-2's `selectionInit` with:

- `maxItems`: the attribute's `maxItems` less the number of references into other collections,
  or `0` (no limit) when it has none;
- the current value: the `id` of each reference into `<collection>`, in order.

A non-empty `selectionDone` keeps the references into other collections, and those into `<collection>` still
selected, in their places. It removes those into `<collection>` no longer selected, and adds
`{ collection: <collection>, id }` at the end for each `id` newly selected, in the order selected. An empty
one changes nothing.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-17 · The referenced documents in the node editor

The node editor shows each reference of a `documentReference` attribute with its collection, its
`id` in a monospace font, and a remove button named `Remove <collection>/<id>`. Below them it shows
`Loading <collection>/<id>…` until its document is read, and then the document: each field it holds, in
the collection's field order (`collections.md` COL-4), a field it lacks left out, each labelled with its name and shown as a cell of
the listing shows it (LST-8). A stored reference shows the document PGE-15 read. A reference not yet
saved, whether picked or on a node added since, shows the document read as the user, through the document
service (DOC-1, DOC-2). The references can be reordered by a drag handle (PGE-22). A link named `Open <id>`, opening the document's page in a new tab, shows only to a user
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

#### PGE-18 · A page's webhook URLs

A page entry MAY hold `webhookURLs`, a list of strings; an entry without it has none. The remote command
`setWebhookURLs` takes `{ page, version, urls }`. Each refusal answers `{ ok: false, status: 400, reason }`:
`no-diff` without `version` or `urls`, and `pages/invalid-webhook-urls` when `urls` is not an array of
strings. The list holds at
most 16 URLs, no two the same; each has at most 2048 characters, parses as an absolute URL whose
scheme is `https:` or `http:` and which has no user name or password, and has an origin listed in
the `webhookOrigins` of the governing security policy (`signing.md` POL-1). The first rule a list
breaks, in that order, is the reason: `pages/too-many-webhook-urls: at most
16`, `pages/duplicate-webhook-url: <url>`, `pages/invalid-webhook-url: <url>` or
`pages/webhook-origin-not-allowed: <origin>`. While the policy is damaged (POL-3), the reason is
`security-policy/damaged: <reason>`. Otherwise it writes `urls` as the entry's
`webhookURLs`, conditionally on `version` (HIS-2), without recording a step and changing nothing
else, as PGE-6 does, and answers `{ ok: true, version, webhookURLs }`. The editor keeps its unsaved edits. An
empty list removes every URL.

The page screens give a page's webhook URLs only to a principal holding `pages:publish`. To that
principal alone, the node editor's top panel offers `Webhooks`, which opens the dialog `Webhook
URLs`: the URLs, each with `Remove`, an input to add one, and `Save`, which calls
`setWebhookURLs` and shows `Webhook URLs saved` or the reason.

- Test: `packages/core/src/lib/script/components/page/webhookURLs.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/page/user.server.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### PGE-19 · Page editor remote commands and unified working draft

All content and structural edits inside `/components/pages/<name>` (attribute values, adding,
removing, and reordering children) mutate an in-memory working copy of `page.contents` at 0 ms
latency, backed by a local undo/redo stack for unsaved edits. Persistence runs through typed
SvelteKit remote `command` endpoints (`savePage`, `buildPage`, `setPreviewURL`, `setWebhookURLs`,
`undoPage`, `redoPage`) while displaying `alertPending`: PGE-4 (editing a node), PGE-6 (preview URL), PGE-7
(undo and redo) and PGE-18 (webhook URLs).

`savePage` and `buildPage` submit `{ page, version, contents }`, diff against the stored entry on
the server, validate all changed or added nodes, slots, publications, and PGE-14 references, enforce
`pages:content_edit` and `pages:structure_edit` according to what changed, record one step (HIS-1),
and write conditionally on `version` (HIS-2). Every successful mutation rebuilds nodes from headers
(PGE-3) and returns `{ version, page, componentSchemas, canUndo, canRedo, built, webhooks? }` in one
round trip without invalidating `composableComponents`. When `buildPage` writes the entry and then
fails building, it still returns `saved` so the client advances `version` cleanly.

A command that throws, for a permission denial or a lost connection for example, shows an error toast
with the failure. The working copy and its undo steps stay as they are.

The local undo stack keeps the last 50 steps. Changes of the value of one attribute of one node are one
step when each is made less than 1000 ms after the one before, with no other edit, undo or redo between.

Navigating between nodes of the same page uses shallow routing (`goto(url, { shallow: true })`)
without re-running layout load or discarding unsaved edits. Referenced documents (PGE-15) are loaded
lazily via `nodeReferencedDocuments({ page, nodeUid, version })` only for nodes holding
`documentReference` attributes.

- Test: `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/editorCommands.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/editorState.browser.test.ts`, `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-20 · Unsaved changes guard, keyboard shortcuts, and build status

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
| Build button | `built` is `false` (DRF-5) | Shows unpublished-changes indicator (`data-unpublished="true"`) |

- Test: `packages/core/src/routes/(admin)/components/pages/[pageName]/shortcuts.browser.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### PGE-21 · Moving, duplicating, and pasting nodes

Moving, adding at a position, removing, duplicating, and pasting subtrees execute immediately on the
client working copy (PGE-19) using shared pure tree operations, pushing onto the local undo stack,
and persist atomically on `savePage`:

| Operation | Behavior and server validation on `savePage` |
| :-- | :-- |
| Move node | Detaches `node` and inserts into `parent`/`slot` at 0-based `position` (index after detach); refuses root moves, cycles, unaccepted components, and full slots |
| Duplicate node | Deep-clones `node` and its subtree with fresh UUIDs into `parent`/`slot` (default: right after `node`); checks slot acceptance, published components, and PGE-14 |
| Paste subtree | Validates a `{ version: 1, rootUid, nodes }` snapshot (connected, acyclic, `<= 200` nodes, published components, TOL-11, PGE-14, slot rules), remaps UUIDs, and inserts at `position` |
| Remove node | Removes `node` and its descendant subtree from working `contents`; refuses removing root |

On `savePage`, adding default-valued nodes, moving, reordering, or removing requires
`pages:structure_edit`; any changed value or new node carrying non-default values also requires
`pages:content_edit`, plus `db:collection:read` for every `documentReference` on new nodes (PGE-14).

- Test: `packages/core/src/lib/script/components/page/edits.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/page.remote.test.ts`
- Level: unit, e2e

#### PGE-22 · Ordered list editing parity

Every ordered list attribute in the node editor (`components`, `documentReference`, `storageResource`,
`link`) uses `Sortable` with a unique drag zone `type` per list (preventing cross-list drops) and a
leading drag handle placed at the start of each item.

Every item of `components`, `documentReference`, `storageResource`, and `link` offers a per-item
remove button. In `storageResource`, opening the storage picker uses an explicit button rather than
wrapping the item list in a link. Confirming a picker in `documentReference` (PGE-16) or
`storageResource` keeps still-selected items in their existing positions, removes deselected items,
and appends newly selected items in selection order.

- Test: `packages/core/src/lib/script/components/page/listOrder.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/DocumentReference.browser.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/StorageResource.browser.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Links.browser.test.ts`
- Level: unit

#### PGE-23 · Page tree outline, breadcrumbs, and node summaries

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

### Published page tree

#### TRE-1 · Building a page

Building validates every node's `components` slots against their header's `minItems` first: if any
slot holds fewer children than `minItems`, building fails with `pages/slot-under-minimum: <node uid>:
<slot uid> needs at least <minItems> items` and writes nothing. Otherwise building turns the stored
entry into a tree (TRE-2) from its root node, signs it as an envelope of the type
`genoacms.pageTree.v1` with the current subordinate key, as COL-7 describes the envelope, and writes
it to `.genoacms/pages/readables/<name>`, replacing any tree there. The tree records neither who
built it nor when. Before writing the tree, building removes the page's build
record, and after it writes the record anew (DRF-5). Reading a tree back verifies it; one that does not verify fails with an error
whose message starts with `pages/tree-unverifiable:`, and an absent one is none.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/page/tree/index.test.ts`, `packages/core/src/lib/script/components/page/tree/io.server.test.ts`, `packages/core/src/lib/script/mcp/tools/pages.test.ts`, `packages/core/e2e/pages.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`
- Level: unit, e2e

#### TRE-2 · A node of the tree

```ts
interface ReadablePageNode {
  component: string                         // the component's name
  type: 'prebuilt' | 'dynamic'
  uid?: string                              // present exactly when publicationId is
  publicationId?: string                    // the pointer's publication when the page was built
  data: Record<string, ReadableAttributeValue>   // keyed by attribute name
}

type ReadableAttributeValue =
  boolean | number | string | string[] | ReadablePageNode[] | Array<{ collection: string, id: string }>
```

A node of a component with a pointer carries its `uid` and the pointer's `publicationId`, read when
the page is built. A node of a component never published carries neither.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/page/tree/index.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### TRE-3 · Values in the tree

| Attribute type | Value in the tree |
| :-- | :-- |
| `boolean`, `number`, `string`, `text` | the value as stored |
| `markdown` | the HTML of `marked`, sanitized by DOMPurify |
| `link` | one URL per link, in order: an external link's `url`, or `''`; an internal link's target page entry's `previewURL`, or `''` without a `pageName` |
| `storageResource` | one URL per object, in order: its public URL from the storage adapter, or `''` when that fails |
| `documentReference` | the references as stored, in order — TRE-5 (Document references in the tree) |
| `components` | the nodes of the slot, in order (TRE-2) |

An internal link to a page with no entry fails the build.

- Test: `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/page/tree/index.test.ts`
- Level: unit

#### TRE-5 · Document references in the tree

A value of a `documentReference` attribute is in the tree as stored: `Array<{ collection: string,
id: string }>`, in order. Building reads no referenced document and does not check that one
exists. A consumer reads the references as [`sdk.md`](sdk.md) TRD-3 says.

- Test: `packages/core/src/lib/script/components/page/tree/index.test.ts`, `packages/core/src/lib/script/components/page/tree/dependents.server.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### TRE-6 · Building tells the page's webhooks

After building writes the tree (TRE-1), it delivers a `page.built` event of that tree
(`webhooks.md` EVT-1) to the entry's webhook URLs (PGE-18), as `webhooks.md` DLV-1 and DLV-2
describe. Building succeeds whatever the delivery's outcome, and answers `{ webhooks: { delivered,
failed } }`, the outcome of DLV-1. An entry without webhook URLs is told nothing and writes no
record, and building it answers `{ webhooks: { delivered: [], failed: [] } }`. A build that fails
sends nothing. When a URL failed, the page editor shows a warning `Built, but <failed> of <sent>
webhooks failed: <url> (<reason>), …. An administrator can resend them on /configuration/webhooks.`,
naming each URL that failed with its reason.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/src/lib/script/mcp/tools/pages.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

### Page preview

#### DRF-1 · The preview grant

The browser signs drafts itself, with a key pair the server vouches for. The command
`issuePreviewGrant({ page, publicKey })` answers:

```ts
interface PreviewGrantContext {
  grant: SignedEnvelope    // genoacms.previewGrant.v1, sdk.md PRV-4
  issuedAt: number
  expiresAt: number        // issuedAt + 600_000
  publications: Record<string, { type: 'prebuilt' | 'dynamic', uid?: string, publicationId?: string }>   // by component uid
  pageURLs: Record<string, string>      // page name -> its preview URL, for internal links to pages that exist
  storageURLs: Record<string, string>   // JSON.stringify([bucket, name]) -> public URL
}
```

The grant names the page and `publicKey`, and the current subordinate key signs it (`signing.md` REG-7). The
three records hold what the stored page names, so that a draft of it needs no further read. Three more
commands answer the same for one component, one page or one storage object that an edit has named since:
`resolvePreviewComponentPin`, `resolvePreviewLinkURL` and `resolvePreviewStorageURL`.

A page does not exist when no entry has its name, or when a node of it is of a component without a header
(PGE-3). A linked page that does not exist is left out of `pageURLs`, and one without a preview URL is in it
with `''`. When a linked page cannot be read for any other reason, such as a storage failure, no grant is
issued, and the failure propagates.

| Case | Answer |
| :-- | :-- |
| `publicKey` is not the canonical padded base64 of a 1952-byte ML-DSA-65 public key | 400 `pages/invalid-preview-key`, followed by what is wrong |
| `page`, or the page that `resolvePreviewLinkURL` is asked for, does not exist | 404 `No page named "<name>"` |
| The principal lacks `pages:read` | A permission denial (PGE-10) |

A draft is an envelope of the type `genoacms.pageDraft.v1` (`sdk.md` PRV-1). Its tree is the one that building
would write for the working copy (TRE-2, TRE-3, TRE-5), and each node also carries its `nodeUid`. A slot
under its minimum is refused as TRE-1 refuses it, and so is an internal link to a page that does not exist
(TRE-3): no draft is posted, and DRF-4 says why. A node of a component with no
publication has no pin, and the site refuses such a draft with `node-unpublished` (`sdk.md` RSL-1).

None of these commands writes anything, records an activity or tells a webhook (TRE-6). A draft is never read
as a published tree: stored at a tree's path, reading it fails with `pages/tree-unverifiable:` (TRE-1).

- Test: `packages/core/src/lib/script/components/page/preview/grant.server.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

#### DRF-2 · The preview frame

The page editor shows the consuming site beside the node editor:

| Preview URL | Shown |
| :-- | :-- |
| `''` | `No preview URL set`, and no frame |
| Not an absolute URL, of a scheme other than `http:` and `https:`, or with a user name or password | `The preview URL must be an http: or https: URL without credentials`, and no frame |
| Any other | A frame titled `Preview`, loading the preview URL |

The second row is the rule by which PGE-6 refuses to store a preview URL. A preview URL stored before
that rule held is not framed either, and nothing migrates it. The preview URL's **origin** is the
origin of that URL, as a URL parser writes it. Without a frame, the editor obtains no grant and posts
nothing. A changed preview URL is framed once the editor holds
the entry that has it.

Above the frame stands a toolbar. The frame's place is as wide as the area below the toolbar, less 16 px.

| Control | Effect |
| :-- | :-- |
| `Desktop`, `Tablet`, `Mobile` | The frame is as wide as its place, 768 px or 375 px, and centered |
| A drag handle at the frame's edge | The frame takes any width from 280 px to its place's, and the toolbar shows it |
| `Reload` | The frame loads the preview URL again, and the editor posts a draft to it, also after it had stopped (DRF-3) |

- Test: `packages/core/src/lib/script/components/page/preview/origin.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

#### DRF-3 · Sending drafts

While a page is open in the editor with a frame (DRF-2), the editor speaks `sdk.md` PRV-2's protocol
with the frame. It makes an ML-DSA-65 key pair, kept in memory only, and signs each draft with it (DRF-1):

| When | The editor |
| :-- | :-- |
| It opens the page | Obtains a grant and posts a draft, also when the contents equal those built |
| The working copy changes, by typing or otherwise | Looks up what is missing (DRF-1), and posts a draft 80 ms after the last change |
| `Reload` is pressed, or the preview URL changes to one of another origin | Posts a draft with the grant it holds, whose renewal goes on. After a stop, it obtains a new grant first |
| The frame sends `ready` whose `page` is the page's name | Posts the latest draft it holds, if any |
| The frame sends `ready` of another page | Nothing |
| The grant's age is a minute short of its lifetime, `expiresAt - issuedAt` | Obtains a new one for the same key, and posts a draft with it |
| The site refuses a draft with `preview-grant-expired`, under a grant less than a minute old | Stops, and DRF-4 says so |
| The site refuses a draft with `preview-grant-expired`, under an older grant | Obtains a new one, unless one is on its way already, and posts a draft with it |
| Obtaining a grant fails, also when renewing one | Asks for none, until the working copy changes, `Reload` is pressed, or the preview URL changes to one of another origin |
| The frame sends `select` with the page's name and a `nodeUid` of the working copy | Shows that node (PGE-3) |
| Another node is shown, or the site accepts a draft | Posts `highlight` with the shown node's uid |

A grant's age is the time since the browser received it, by the browser's monotonic clock or by its wall
clock, whichever says longer. The first may stand still while the computer sleeps, and the second may be set
back. Neither is ever compared with `issuedAt` or `expiresAt`, which the server's clock sets. A refusal is
judged by the grant the refused draft was posted with, also when a newer one is on its way.

A stopped editor drops the draft it holds. It answers no `ready`, posts nothing when the working copy
changes, and asks for no grant, until `Reload` or a preview URL of another origin starts it again. A closed
editor asks for no grant either.

Each draft shows the working copy as it was at one moment. An edit made while the lookups of a draft run is
in the next draft, never in part in this one. Each draft's `signedAt` is later than that of the draft before
it. When a newer draft is asked for before an older one is ready, the older one is dropped, and so is its
failure.

A posted draft is `{ protocol: 'genoacms.preview.v1', kind: 'draft', id, draft, grant }`, with `draft` and
`grant` the envelopes and `id` a new random UUID for each post. The editor posts only to the frame's window,
with the preview URL's origin as the target origin. It reads a message only when it comes from the frame's
window, its origin equals the preview URL's origin, and its `protocol` is `genoacms.preview.v1`. It
ignores every other message.

- Test: `packages/core/src/lib/script/components/page/preview/channel.test.ts`, `packages/core/src/lib/script/components/page/preview/clientDraft.browser.test.ts`, `packages/core/src/lib/script/components/page/buildRecord.server.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

#### DRF-4 · What the editor says about the preview

Below the frame, the editor shows at most one line about the preview:

| Case | Shown |
| :-- | :-- |
| Obtaining a grant or a lookup fails, or the working copy cannot be built, such as `pages/slot-under-minimum: …` (DRF-1) | `Preview unavailable: <reason>`, the refusal's reason or the failure's message |
| The site refuses a draft with `preview-grant-expired`, under a grant less than a minute old (DRF-3) | `Preview unavailable: preview-grant-expired` |
| The frame answers the `id` of the latest posted draft with `refused`, for any other reason | `Preview refused: <reason>` |
| The frame answers that `id` with `accepted` | Nothing |
| A draft is posted | Nothing, until the frame answers it |
| The frame answers an earlier `id`, or sends an answer without the `id` of a posted draft | No change |
| The frame answers after `Preview unavailable` was shown, and before the next draft is posted | No change |
| `Reload` is pressed, or the preview URL changes to one of another origin | Nothing, until a draft fails or is answered |

- Test: `packages/core/src/lib/script/components/page/preview/channel.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

#### DRF-5 · The build record

Every build of a page records the digest of the contents it built, at `.genoacms/pages/builds/<name>`,
as JSON:

```ts
interface PageBuildRecord {
  contentsDigest: string   // 64 lowercase hex digits
}
```

`contentsDigest` is the SHA-256 of the JCS canonical form (`signing.md` ENV-2) of the entry's contents
as the build read them (PGE-3), in this form, with no other member:

```ts
{
  rootNodeUid: string,
  nodes: Record<string, {                  // keyed by node uid
    uid: string,
    entryReference: string,
    data: Record<string, { uid: string, name: string, type: AttributeType, value: AttributeValue }>
  }>
}
```

| Step of a build | Outcome when it fails |
| :-- | :-- |
| 1. The record is removed, before the tree is written | The build fails, and writes nothing |
| 2. The tree is written (TRE-1) | The build fails, with no record |
| 3. The record is written | `[genoacms:pages] built <name> but did not record what it built: <message>` is logged, and the build succeeds |
| 4. The webhooks are told (TRE-6) | As TRE-6 says |

Removing an absent record succeeds. The record is not signed, and nothing but the page editor reads it, for
the member `built` of PGE-19's snapshot and the `Build` button (PGE-20). `built` is `true` when the record's
`contentsDigest` is the digest of the stored contents. It is `false` when there is no record, when the record
is not a JSON object with a `contentsDigest` of 64 lowercase hex digits, and when it cannot be read. A page
opens all the same.

- Test: `packages/core/src/lib/script/components/page/buildRecord.server.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e
