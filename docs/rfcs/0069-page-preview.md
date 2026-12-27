---
type: rfc
number: 69
title: Page preview
status: auditing
commits: [7339681a, 2587e32c]
audit: []
depends: [68]
architecture: [architecture/components/README.md, architecture/agent-access.md, architecture/sdk.md]
changes: [COMPONENTS.CATALOG-1 compatible, COMPONENTS.COMPOSITION-6 breaking, COMPONENTS.COMPOSITION-8 compatible, COMPONENTS.COMPOSITION-10 compatible, COMPONENTS.COMPOSITION-11 compatible, COMPONENTS.TREE-1 compatible, AGENT.TOOL-14 breaking, COMPONENTS.PREVIEW-1 added, COMPONENTS.PREVIEW-2 added, COMPONENTS.PREVIEW-3 added, COMPONENTS.PREVIEW-4 added, COMPONENTS.PREVIEW-5 added]
commit-subject: "feat(core): page preview: signed drafts of the saved page posted to the preview frame (RFC-0069)"
---

# RFC-0069: Page preview

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

The page editor now shows the saved, unpublished page in the consuming site it frames. The server
builds the saved page as building would, signs it as a page draft with the instance's current key,
and the editor posts it to the site through the preview channel of RFC-0068. No draft is stored.
Every build now records a digest of the contents it built, so the editor knows whether the saved page
differs from its publication. A preview URL must be empty or `http:` or `https:`: saving another is
refused, and one stored already is not framed (COMPONENTS.F-36).

Implements `components/` COMPONENTS.U-21 (the preview decisions of issue #30), its sending side. RFC-0068
built the receiving side in the SDK. A site that calls `genoa.preview({ origin })` with the CMS's
origin now shows each saved state of the page as the author saves it:

```ts
// the consuming site, framed by the page editor at the page's preview URL
const genoa = await hoistGenoa({ rootPublicKey, storage, components: svelte({ Hero }) })
genoa.preview({ origin: 'https://cms.example.com' })
```

The editor and the site exchange RFC-0068's messages:

```ts
// site → editor, whenever it shows the page
{ protocol: 'genoacms.preview.v1', kind: 'ready', page: 'home' }
// editor → site: on opening when the saved entry differs from the one last built, after each save,
// and in answer to each ready
{ protocol: 'genoacms.preview.v1', kind: 'draft', id: '6f1c…', draft: { type: 'genoacms.pageDraft.v1', … } }
// site → editor
{ protocol: 'genoacms.preview.v1', kind: 'refused', id: '6f1c…', reason: 'node-unpublished: …' }
```

Saving a preview URL of another scheme, in the dialog or through the agent tool, is refused:

```text
set_preview_url({ page: 'home', version, url: 'javascript:alert(1)' })
→ isError: true, "pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials"
```

## Specification

This RFC adds the group `Page preview` to `components/`. Its statements are COMPONENTS.PREVIEW-1 (a draft of the
saved page), COMPONENTS.PREVIEW-2 (the preview frame), COMPONENTS.PREVIEW-3 (sending drafts), COMPONENTS.PREVIEW-4 (the preview's status) and
COMPONENTS.PREVIEW-5 (the build record).

It amends COMPONENTS.CATALOG-1 (what is stored), COMPONENTS.COMPOSITION-6 (the preview URL), COMPONENTS.COMPOSITION-8 (deleting pages), COMPONENTS.COMPOSITION-10 (page
permissions), COMPONENTS.COMPOSITION-11 (page names) and COMPONENTS.TREE-1 (building a page) in `components/`, and AGENT.TOOL-14 (the
preview URL tool) in `agent-access.md`. It adds use case COMPONENTS.J-9 (preview a saved page), with scenarios
COMPONENTS.J-9a (the saved page in the site), COMPONENTS.J-9b (no draft, or refused) and COMPONENTS.J-9c (a refused preview URL). It
changes scenario COMPONENTS.J-6a (building a page). It records finding COMPONENTS.F-36 (script through the preview URL),
fixed here.

It adds decision COMPONENTS.U-21 and these design decisions:

- COMPONENTS.D-31 (a draft is the tree building would write, built on the server);
- COMPONENTS.D-32 (entries are compared, through a record the build writes);
- COMPONENTS.D-33 (a draft after every save, also when equal);
- COMPONENTS.D-34 (bound to the frame's window and the preview URL's origin);
- COMPONENTS.D-35 (a preview URL is empty, `http:` or `https:`, on saving and on framing);
- COMPONENTS.D-36 (only the answer to the latest draft is shown).

In `sdk.md`, only the Role's pointer to the sending side changes, from issue #30 to
`components/` COMPONENTS.PREVIEW. No statement of `sdk.md` changes.

### Amended statements

#### COMPONENTS.CATALOG-1 · What is stored, and where (`components/`)

One row is added to the table:

| Object | Path | Form | Written |
| :-- | :-- | :-- | :-- |
| build record (COMPONENTS.PREVIEW-5) | `.genoacms/pages/builds/<name>` | JSON | removed, then written, on every build |

#### COMPONENTS.COMPOSITION-6 · The preview URL and files (`components/`)

As it stands, with this paragraph added:

A `value` is accepted when it is `''`, meaning no preview. It is also accepted when a URL parser
reads it as an absolute `http:` or `https:` URL with no user name or password. Any other fails with 400
`{ reason: 'pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials' }`,
before the entry is read, and nothing is written. The dialog `Edit preview URL:` shows the reason. A
preview URL stored already is not checked again: other actions write it back as stored, and COMPONENTS.PREVIEW-2
decides whether it is framed.

| Value | Outcome |
| :-- | :-- |
| `''` | Stored: the page has no preview |
| `https://site.example/home`, `http://localhost:5173/` | Stored as given |
| `javascript:alert(1)`, `data:text/html,x`, `ftp://site.example`, `/home`, `site.example`, `https://user:pass@site.example/` | 400, `pages/invalid-preview-url: …`, nothing written |

Breaking: a value accepted before is now refused.

#### COMPONENTS.COMPOSITION-8 · Deleting pages (`components/`)

After the sentence on the tree's removal:

It then removes the page's build record (COMPONENTS.PREVIEW-5). A failure to remove it is logged as a warning
`[genoacms:pages] deleted <name> but not its build record: <message>`, and the deletion succeeds.

#### COMPONENTS.COMPOSITION-10 · Page permissions (`components/`)

One row is added to the table:

| Operation | Permission |
| :-- | :-- |
| obtaining a draft of the saved page, COMPONENTS.PREVIEW-1 (a draft of the saved page) | `pages:read` alone |

#### COMPONENTS.COMPOSITION-11 · Page names (`components/`)

A page name is appended to `.genoacms/pages/entries/`, `.genoacms/pages/readables/` and
`.genoacms/pages/builds/` as given, never through a path library. The rest is unchanged.

#### COMPONENTS.TREE-1 · Building a page (`components/`)

As it stands, with this sentence added after the tree is written: before writing the tree, building
removes the page's build record, and after it writes the record anew (COMPONENTS.PREVIEW-5).

#### AGENT.TOOL-14 · The preview URL (`agent-access.md`)

`set_preview_url({ page, version, url })` sets the page's `previewURL` and returns `{ version }`.

It accepts the `url` that `components/` COMPONENTS.COMPOSITION-6 accepts. That is `''`, or an absolute `http:` or
`https:` URL with no user name or password. Any other is refused before the page is read, and nothing
is written. The tool answers a result with `isError: true` and the text
`pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`.

Breaking: a `url` accepted before is now refused.

### New statements

#### COMPONENTS.PREVIEW-1 · A draft of the saved page (`components/`)

Obtaining a draft of a page builds, from the page's stored entry, the tree that building would write
now (COMPONENTS.TREE-1, COMPONENTS.TREE-2, COMPONENTS.TREE-3, COMPONENTS.TREE-5), with COMPONENTS.TREE-1's refusal of a slot under its minimum. It signs the tree
with the current subordinate key (`signing.md` SIGNING.REGISTRY-7) as an envelope of the type
`genoacms.pageDraft.v1`, whose payload is `sdk.md` SDK.PREVIEW-1's:

```ts
{
  draft: true,
  name: string,       // the entry's name
  signedAt: number,   // when it was signed, ms since the Unix epoch
  root: ReadablePageNode
}
```

A request names the page, and nothing else it carries goes into the draft. A node of a component with
no publication is signed without a pin (COMPONENTS.TREE-2): the site refuses such a draft with `node-unpublished`
(`sdk.md` SDK.RESOLVE-1), and COMPONENTS.PREVIEW-4 shows it. Obtaining a draft writes no draft, no tree, no build record and
no delivery record, and tells no webhook (COMPONENTS.TREE-6). A draft is never read as a
published tree: stored at a tree's path, reading it fails with `pages/tree-unverifiable:` (COMPONENTS.TREE-1).

| Case | Outcome |
| :-- | :-- |
| No entry has the name, or a node's component has no header | Refused with `No page named "<name>"` |
| Building fails (COMPONENTS.TREE-1, COMPONENTS.TREE-3) | Refused with the failure's message, such as `pages/slot-under-minimum: …` |
| The principal lacks `pages:read` | A permission denial (COMPONENTS.COMPOSITION-10) |

#### COMPONENTS.PREVIEW-2 · The preview frame (`components/`)

The page editor shows the consuming site beside the node editor:

| Preview URL | Shown |
| :-- | :-- |
| `''` | `No preview URL set`, and no frame |
| Not an absolute URL, of a scheme other than `http:` and `https:`, or with a user name or password | `The preview URL must be an http: or https: URL without credentials`, and no frame |
| Any other | A frame titled `Preview`, loading the preview URL |

The second row is the rule by which COMPONENTS.COMPOSITION-6 refuses to store a preview URL. A preview URL stored before
that rule held is not framed either, and nothing migrates it. The preview URL's **origin** is the
origin of that URL, as a URL parser writes it. Without a frame, the editor obtains no draft and posts
nothing. A changed preview URL is framed once the editor holds
the entry that has it.

#### COMPONENTS.PREVIEW-3 · Sending drafts (`components/`)

While a page is open in the editor with a frame (COMPONENTS.PREVIEW-2), the editor speaks `sdk.md` SDK.PREVIEW-2's protocol
with the frame:

| When | The editor |
| :-- | :-- |
| It opens the page, also by navigating from another page | Obtains a draft (COMPONENTS.PREVIEW-1), holding nothing from before. It holds and posts it only when the entry's contents differ from those its last build recorded (COMPONENTS.PREVIEW-5) |
| It holds an entry of another version than before, as after any save, build, added node, undo or redo | Obtains a draft, holds it and posts it, also when the contents equal those built |
| The frame sends `ready` whose `page` is the page's name | Posts the draft it holds, when it holds one |
| The frame sends `ready` of another page | Nothing |
| The user types in the node editor | Nothing |

The contents differ when their digest (COMPONENTS.PREVIEW-5) is not the build record's `contentsDigest`. They also
differ when the page has no build record, or one that is not a JSON object holding a `contentsDigest`
of 64 lowercase hex digits. Of the drafts it obtains, the editor holds the one signed last: a draft obtained later but signed earlier is neither held nor posted.
Once a request for a draft is answered, the answer to a request made before it, a draft or a failure,
is ignored.

A posted draft is `{ protocol: 'genoacms.preview.v1', kind: 'draft', id, draft }`, with `draft` the
envelope and `id` a new random UUID for each post. The editor posts only to the frame's window, with
the preview URL's origin as the target origin. It reads a message only when it comes from the frame's
window, its origin equals the preview URL's origin, and its `protocol` is `genoacms.preview.v1`. It
ignores every other message.

#### COMPONENTS.PREVIEW-4 · What the editor says about the preview (`components/`)

Below the frame, the editor shows at most one line about the preview:

| Case | Shown |
| :-- | :-- |
| Obtaining a draft is refused (COMPONENTS.PREVIEW-1) or fails | `Preview unavailable: <reason>`, the refusal's reason or the failure's message |
| The frame answers the `id` of the latest posted draft with `refused` | `Preview refused: <reason>` |
| The frame answers that `id` with `accepted` | Nothing |
| A draft is obtained | Nothing, until the frame answers it |
| The frame answers an earlier `id`, or sends an answer without the `id` of a posted draft | No change |
| The frame answers after obtaining a draft was refused or failed, and before one is obtained | No change |
| The preview URL changes to another origin | Nothing, until a draft is refused, fails or is answered |

#### COMPONENTS.PREVIEW-5 · The build record (`components/`)

Every build of a page records the digest of the contents it built, at `.genoacms/pages/builds/<name>`,
as JSON:

```ts
interface PageBuildRecord {
  contentsDigest: string   // 64 lowercase hex digits
}
```

`contentsDigest` is the SHA-256 of the JCS canonical form (`signing.md` SIGNING.ENVELOPE-2) of the entry's contents
as the build read them (COMPONENTS.COMPOSITION-3), in this form, with no other member:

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
| 2. The tree is written (COMPONENTS.TREE-1) | The build fails, with no record |
| 3. The record is written | `[genoacms:pages] built <name> but did not record what it built: <message>` is logged, and the build succeeds |
| 4. The webhooks are told (COMPONENTS.TREE-6) | As COMPONENTS.TREE-6 says |

The record is not signed, and nothing but COMPONENTS.PREVIEW-3 reads it. Obtaining a draft reads it. An absent
record, or one COMPONENTS.PREVIEW-3 cannot use, is no record. Any other failure to read it fails obtaining the
draft (COMPONENTS.PREVIEW-1).

### Use case and scenarios

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| COMPONENTS.J-9 | Preview a saved page | User, Consuming site | |

**COMPONENTS.J-9a. A user sees the saved page in the consuming site.** COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4, COMPONENTS.PREVIEW-5,
COMPONENTS.COMPOSITION-10, `sdk.md` SDK.PREVIEW-2, SDK.PREVIEW-3.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page editor
  participant K as Current subordinate key
  participant S as Default bucket
  participant C as Consuming site, in the frame
  rect rgba(26,127,55,0.15)
  U->>G: open the page, holding pages:read (COMPONENTS.COMPOSITION-3, COMPONENTS.COMPOSITION-10)
  G-->>U: the site, framed at its http: or https: preview URL (COMPONENTS.PREVIEW-2)
  G->>S: read the entry, its headers and pointers, and its build record (COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-5)
  G->>K: sign the draft of the saved page, with the time (COMPONENTS.PREVIEW-1)
  C-->>G: ready, with the page's name (SDK.PREVIEW-2)
  opt the entry's contents differ from those its last build recorded (COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-5)
    G->>C: the draft, to the preview URL's origin only (COMPONENTS.PREVIEW-3)
    C-->>U: the saved page, in place of the published one (SDK.PREVIEW-3)
  end
  loop each save, build, added node, undo or redo
    U->>G: save
    G->>K: sign the draft of the saved page, with the time (COMPONENTS.PREVIEW-1)
    G->>C: the draft, also when the contents equal those built (COMPONENTS.PREVIEW-3)
    C-->>G: accepted (SDK.PREVIEW-3)
  end
  C-->>G: ready again, after the site reloads or shows the page again (SDK.PREVIEW-2)
  G->>C: the latest draft (COMPONENTS.PREVIEW-3)
  Note over G,S: nothing is written for a draft, and no webhook is told (COMPONENTS.PREVIEW-1)
  Note over U,G: typing sends nothing, the editor shows nothing while the site accepts (COMPONENTS.PREVIEW-4)
  end
```

**COMPONENTS.J-9b. No draft can be built, or the site refuses one.** COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-4, `sdk.md` SDK.PREVIEW-3.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page editor
  participant C as Consuming site, in the frame
  rect rgba(26,127,55,0.15)
  U->>G: save
  alt a slot under its minimum, or another failure of building (COMPONENTS.PREVIEW-1)
    G-->>U: Preview unavailable: <reason> (COMPONENTS.PREVIEW-4)
  else the site refuses the draft: a component it lacks, or a node with no publication (node-unpublished)
    G->>C: the draft (COMPONENTS.PREVIEW-3)
    C-->>G: refused, with the reason (SDK.PREVIEW-3)
    G-->>U: Preview refused: <reason> (COMPONENTS.PREVIEW-4)
  end
  Note over C: what the site shows stays (SDK.PREVIEW-3)
  end
```

**COMPONENTS.J-9c. A preview URL that is not `http:` or `https:`, or that holds credentials, is refused, and one stored is not framed.**
COMPONENTS.COMPOSITION-6, COMPONENTS.PREVIEW-2, `agent-access.md` AGENT.TOOL-14. Saving one in the dialog `Edit preview URL:` shows
`pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`, and nothing is
written. A preview URL stored before RFC-0069 is not framed: the editor shows `The preview URL must be
an http: or https: URL without credentials` in its place, and obtains and posts no draft.

Scenario COMPONENTS.J-6a gains the build record:

**COMPONENTS.J-6a. A user builds a page, and a consuming site reads it.** COMPONENTS.TREE-1, COMPONENTS.TREE-2, COMPONENTS.COMPOSITION-9, COMPONENTS.PREVIEW-5.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant K as Current subordinate key
  participant S as Default bucket
  participant C as Consuming site
  U->>G: Build
  G->>S: read the entry and each component's pointer (COMPONENTS.TREE-2)
  G->>K: sign the tree, each node pinning its publication (COMPONENTS.TREE-1, COMPONENTS.TREE-2)
  rect rgba(26,127,55,0.15)
  G->>S: remove .genoacms/pages/builds/<name> (COMPONENTS.PREVIEW-5)
  end
  G->>S: write .genoacms/pages/readables/<name> (COMPONENTS.TREE-1)
  rect rgba(26,127,55,0.15)
  G->>S: write .genoacms/pages/builds/<name>, the digest of the contents built (COMPONENTS.PREVIEW-5)
  end
  C->>S: read the tree and the publications it pins, and verify
  Note over U,C: a newer publication leaves the built tree as it is, until the page is built again (COMPONENTS.COMPOSITION-9)
```

### Target diagrams

The use cases of `components/` gain COMPONENTS.J-9:

```mermaid
flowchart LR
  user[User]
  site[Consuming site]
  subgraph core [GenoaCMS core]
    COMPONENTS.J-5([Compose a page])
    COMPONENTS.J-6([Build a page])
    COMPONENTS.J-9([Preview a saved page])
  end
  user --- COMPONENTS.J-5 & COMPONENTS.J-6 & COMPONENTS.J-9
  COMPONENTS.J-6 --- site
  COMPONENTS.J-9 --- site
  classDef new stroke:#1a7f37,stroke-width:3px
  class COMPONENTS.J-9 new
```

The system diagram of the documentation index gains an edge from components and pages to the
consuming site:

```mermaid
flowchart LR
  components[Components and pages]
  webhooks[Page webhooks]
  site[Consuming site]
  sdk[SDK]
  components -->|on build| webhooks
  webhooks -->|signed page events| site
  components -->|signed drafts, in the editor's frame| site
  site --> sdk
  sdk -->|signed trees and publications| components
  linkStyle 2 stroke:#1a7f37,stroke-width:3px
```


## Non-goals

- Any change to the SDK or the framework packages, or to the draft format and the messages of
  `sdk.md` SDK.PREVIEW-1 and SDK.PREVIEW-2.
- Drafts while typing, and any debouncing.
- A preview key of its own, or any expiry of a draft.
- Running unpublished component code.
- Migrating preview URLs stored with another scheme. They stay stored, and are not framed.
- Checking the preview URLs that internal links copy into built trees (COMPONENTS.TREE-3).
- Signing the build record, or writing it for pages built before this RFC.
- Counting a component published again, or a changed header, as a difference of the page.
- Previewing a page in a site that does not run the SDK.
- Showing the site's frame to agents, or any agent tool for drafts.
- Following a site that redirects to another origin.
- Telling the author that the site never said `ready`.

## Critique

**Pros**
- No new key, secret or service: the key that signs page trees signs drafts, and no draft is stored.
- The site shows exactly what building would publish, pins included, so the preview cannot run code
  that a build would not.
- The request carries only the page's name, so no client can get its own content signed.
- Bound to one window and one origin, a draft never reaches a page the frame navigated to.
- The opening comparison reads one small object, not the published tree.
- It closes COMPONENTS.F-36, a stored script injection through the preview URL, both in storage and on screen.

**Cons & trade-offs**
- **Entries, not trees.** A component published again since the last build, a changed header, or a
  linked page's changed preview URL does not count as a difference. Opening then sends no draft,
  though a build would change what the site shows.
- Pages built before this RFC have no build record, so each sends a draft on opening until it is
  built again.
- Every save builds the tree a second time and signs it. Opening the editor builds and signs once
  even when nothing differs.
- Every build writes and removes one more object, and deleting a page removes one more.
- **Signing on read.** Any holder of `pages:read` obtains drafts signed by the instance key. A draft
  shows only saved content, and only in a frame of the CMS's origin, but it can be kept and shown
  again later (`sdk.md` SDK.D-14).
- **Breaking:** a preview URL of another scheme, accepted before, is refused by the dialog and by
  `set_preview_url`. One stored already shows no frame until it is changed.
- A refusal of an earlier draft for a reason other than being superseded is not shown.

**Blindspots & missed edge cases**
- **Unsigned record:** whoever can write the bucket can make the opening draft be sent or withheld.
  Nothing else reads the record.
- **No ready:** a site that never calls `genoa.preview`, or that forbids framing by the CMS's origin,
  shows its published page, and the editor says nothing.
- **Redirects:** a preview URL that redirects to another origin, `www.` included, drops every message.
- **Concurrent editors:** a save by another editor is previewed only after this editor loads its
  entry.
- **Concurrent builds:** two builds of one page at once can leave the record of one beside the tree
  of the other. The opening comparison is then wrong until the next build.
- **Server clocks:** two server instances whose clocks disagree can sign a later save earlier. The
  editor then keeps the earlier draft, and the site refuses the later one as superseded.
- **Unpinned nodes:** a pointer whose read fails builds a node with no pin (COMPONENTS.TREE-2). The draft is
  signed, and the site refuses it with `node-unpublished`, which the status line shows.
- **Linked previews:** an internal link's value is the target's preview URL, so a stored URL of
  another scheme still reaches built trees and drafts.
- **Stored credentials:** a preview URL holding a user name or password, stored before this RFC, is
  no longer framed. Internal links copied it into public trees already built, where it stays until
  each linking page is built again after the URL is changed.
- **Heavy pages:** a page whose build is slow delays each draft by that time.
- **Frame window identity:** the unit tests stub windows. Only the e2e run checks the real
  `contentWindow` and origins, and it frames a fixture site, not the SDK.
- **Key rotation:** obtaining a draft can rotate an expired key (SIGNING.REGISTRY-7), a write that opening a page
  never made before.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

RFC-0068 is implemented: `@genoacms/sdk/verify` exports `readPageDraft` and `PageDraft`. Read at
`b3a41327`:

- `pageEntryToReadableTree(page, readHeader)` builds a tree and writes nothing.
- `generateReadablePageTree` in `page/page.server.ts` writes the tree, then calls `tellPageBuilt`.
  Nothing records which entry was built: the tree is the root node only, the delivery record is
  deleted once delivered, and the `page.build` activity entry is `{ page }`.
- `deletePageEntry` removes the entry, then the tree, logging a failure of the second.
- `setUserPreviewURL` stores any string, and the MCP tool `set_preview_url` calls it.
- The layout of the page editor frames `data.page.previewURL` when it is not empty, unchecked (COMPONENTS.F-36).
- Every save invalidates `pageEditorData`, so the layout's `data.version` changes after it.
- Deleting a missing object fails with `ObjectNotFoundError` on every adapter (`contracts/storage.md`
  CONTRACT.STORAGE-16).

### Preview URLs (COMPONENTS.COMPOSITION-6, AGENT.TOOL-14, COMPONENTS.PREVIEW-2)

New `packages/core/src/lib/script/components/page/preview/origin.ts`, usable on both sides:

```ts
const INVALID_PREVIEW_URL = 'pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials'
const previewOrigin = (previewURL: string): string | undefined   // origin of an http: or https: URL
const isAcceptedPreviewURL = (value: string): boolean             // '' or previewOrigin(value) !== undefined
```

`previewOrigin` uses `URL.parse(previewURL)`, and answers its `origin` when `protocol` is `http:` or
`https:` and `hasNoCredentials` of `page/webhookURLs.ts` (COMPONENTS.COMPOSITION-18) holds. Export it from there, and do
not copy it.

`setUserPreviewURL` in `page/user.server.ts`, after its permission checks and before
`readStoredPageEntry`:

```ts
if (!isAcceptedPreviewURL(url)) throw new PageEditError('pages/invalid-preview-url', INVALID_PREVIEW_URL)
```

The form action answers it as 400 through `answerFor`. The MCP protocol answers a `PageEditError` as
a refusal with its message. `UpdatePreviewURL.svelte` shows `reason` with `toastError` when the
failure carries one, and `Edit failed` otherwise. The conflict text stays as it is.

### The build record (COMPONENTS.PREVIEW-5)

New `packages/core/src/lib/script/components/page/buildRecord.server.ts`:

```ts
const pageBuildsPath = join('.genoacms', 'pages', 'builds/')
const pageBuildRecordPath = (name: string): string => `${pageBuildsPath}${name}`   // COMPONENTS.COMPOSITION-11: appended as given
interface PageBuildRecord { contentsDigest: string }
const contentsDigest = (contents: PageContents<boolean>): string
const removeBuildRecord = async (name: string): Promise<void>
const writeBuildRecord = async (name: string, contents: PageContents<boolean>): Promise<void>
const readBuildRecord = async (name: string): Promise<PageBuildRecord | null>
```

- `pageBuildRecordPath` follows `entryPathOf` of `page/page.server.ts`: the name is never passed to
  `join`.
- `contentsDigest`: `bytesToHex(digest(form))`, with `digest` of `signing/canonical.ts` and `form`
  built field by field as COMPONENTS.PREVIEW-5 gives it, never by spreading a node.
- `removeBuildRecord`: resolves when `isNotFound`, as a page never built has no record. Other errors
  propagate.
- `readBuildRecord`: `null` when `isNotFound`, when the object is not JSON, or when it lacks a
  `contentsDigest` matching `/^[0-9a-f]{64}$/`. Other errors propagate.
- `generateReadablePageTree`: `removeBuildRecord`, `uploadReadablePageTree`, then `writeBuildRecord`
  inside a `try` whose `catch` logs the COMPONENTS.PREVIEW-5 warning with `console.warn`. Then `tellPageBuilt`.
- `deletePageEntry`: after the tree's removal, `removeBuildRecord` in a `try` logging the COMPONENTS.COMPOSITION-8
  warning.

### Signing a draft (COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-3)

`packages/core/src/lib/script/signing/envelope.ts`: add `'genoacms.pageDraft.v1'` to
`DOCUMENT_TYPES`.

New `packages/core/src/lib/script/components/page/draft.server.ts`:

```ts
const PAGE_DRAFT_DOCUMENT: DocumentType = 'genoacms.pageDraft.v1'

interface PageDraftPayload { draft: true, name: string, signedAt: number, root: ReadablePageNode }
type SignedPageDraft = Omit<SignedEnvelope, 'payload'> & { payload: PageDraftPayload }

interface SavedPageDraft {
  envelope: SignedPageDraft
  signedAt: number
  built: boolean            // COMPONENTS.PREVIEW-3: the contents equal those the build record names
}

const signPageDraft = async (page: PageEntry, readHeader?: ComponentHeaderReader, now: () => number = Date.now): Promise<SavedPageDraft>
```

- `pageEntryToReadableTree` and `readBuildRecord` run together. `built` is
  `record?.contentsDigest === contentsDigest(page.contents)`.
- `signedAt` is `now()`, taken just before `sign(PAGE_DRAFT_DOCUMENT, payload, await getCurrentSigningKey())`.

`packages/core/src/lib/script/components/page/user.server.ts`:

```ts
const signUserPageDraft = async (ctx: AuthContext, name: string): Promise<SavedPageDraft>
```

It calls `requirePermission(ctx, 'pages:read')`, then `openPageEntry(name)`, then `signPageDraft`. It
records no activity. An `isNotFound` error or a `NoSuchComponentError` from `openPageEntry` alone is
thrown again as the page tools of the MCP endpoint do:

```ts
throw new PageEditError('pages/no-such-page', `No page named "${name}"`)
```

An error from `signPageDraft`, a link's `isNotFound` included, propagates unchanged.

### The remote function (COMPONENTS.PREVIEW-1)

New `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.ts`:

```ts
type DraftAnswer = { ok: true, draft: SavedPageDraft } | { ok: false, reason: string }
export const savedPageDraft = command('unchecked', async (page: string): Promise<DraftAnswer> => …)
```

- A `command`, not a `query`: each call must sign afresh, and a query's cache would answer an older
  draft.
- `page` not a non-empty string: `error(400, 'pages/invalid-page')`.
- A `PageEditError`, `pages/no-such-page` included, or an `isNotFound` error: `{ ok: false, reason: error.message }`.
  Only building can throw the second, so its message is the storage's, never `No page named`.
- A `PermissionDeniedError` and every other error propagate: `handleError` answers a denial with 403
  and records it (ACTIVITY.RECORD-4).

### The channel (COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4)

New `packages/core/src/lib/script/components/page/preview/channel.ts`, framework-free:

```ts
type PreviewStatus =
  | { kind: 'quiet' }
  | { kind: 'unavailable', reason: string }
  | { kind: 'refused', reason: string }

interface EditorChannelOptions {
  page: string
  origin: string                                   // previewOrigin of the preview URL
  host: Pick<Window, 'addEventListener' | 'removeEventListener'>
  frame: () => Pick<Window, 'postMessage'> | null  // the frame's contentWindow, read on each use
  newId?: () => string                             // crypto.randomUUID by default
  onstatus: (status: PreviewStatus) => void
}

interface EditorChannel {
  opened: (draft: SavedPageDraft) => void   // held and posted only when !draft.built
  saved: (draft: SavedPageDraft) => void    // held and posted
  unavailable: (reason: string) => void
  close: () => void
}

const heldAfter = (held: SavedPageDraft | undefined, draft: SavedPageDraft, obtained: 'opened' | 'saved'): SavedPageDraft | undefined
const openEditorChannel = (options: EditorChannelOptions, held?: SavedPageDraft): EditorChannel
```

- A draft whose `signedAt` is below the held one's is dropped by `opened` and `saved`.
- `opened` and `saved` set the status to `quiet` before posting.
- Posting: `frame()?.postMessage({ protocol, kind: 'draft', id, draft: envelope }, origin)`. The
  latest posted `id` is kept.
- A `message` is read when `event.source === frame()`, `event.origin === origin`, and `data` is an
  object with `protocol: 'genoacms.preview.v1'`.
- `ready` with `page === options.page` posts the held draft with a new `id`.
- A `null` frame matches no source, so no message is read while there is none.
- `refused` and `accepted` change the status only when a draft was posted, `id` is the latest posted,
  and no `unavailable` came since a draft was last obtained.
- `close` removes the listener, and later calls do nothing.
- `held` carries the held draft into a channel opened for a new origin.

### The frame (COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4)

New `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.svelte`, Svelte 5
runes only:

```ts
interface Props { page: string, previewURL: string, version: string }
```

- `const origin = $derived(previewOrigin(previewURL))`.
- `''` shows `No preview URL set`. `origin === undefined` shows `The preview URL must be an http: or https: URL without credentials`.
- Otherwise an `<iframe src={previewURL} title="Preview">`, bound with `bind:this`.
- One `$effect` opens the channel for `origin` and the frame, with `window` as `host`, and closes it in
  its cleanup. This is DOM synchronization, which the codebase allows `$effect` for.
- One `$effect` reads `version`. Its first run calls `savedPageDraft(page)` and `opened`, and each
  later run with another `version` calls it and `saved`.
- A `{ ok: false }` answer, or a rejection, calls `unavailable` with the reason or the error's
  message (`body.message` of a SvelteKit `HttpError`).
- Each call of `savedPageDraft` is numbered. An answer or a rejection whose number is below that of
  one already answered is dropped, and changes neither the held draft nor the status.
- Opening a channel for an origin sets the status to `quiet`.
- The status line shows `Preview unavailable: <reason>` or `Preview refused: <reason>`, and nothing
  when `quiet`.
- The held draft lives in the component, so a new origin's channel starts with it. The component
  holds by `heldAfter`, the rule the channel holds by.

`packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.svelte`: replace the
`{#if data.page.previewURL}` block with
`<PreviewFrame page={data.page.name} previewURL={data.page.previewURL} version={data.version} />`,
inside `{#key data.page.name}`. SvelteKit keeps the layout across a navigation to another page, so
the key is what makes that navigation an opening, with nothing held.

### The e2e preview site

New `packages/core/e2e/previewSite.ts`:

```ts
interface PreviewSite { origin: string, url: (page: string, refuse?: string) => string, close: () => Promise<void> }
const startPreviewSite = async (): Promise<PreviewSite>
```

A `node:http` server on `127.0.0.1`, a port of its own, serving one page. Its script:

1. Reads `page` and `refuse` from its query.
2. Sets `window.received = []` and posts `ready` for `page` to `parent`, target `'*'`.
3. On each `message` from `parent` with the protocol and `kind: 'draft'`, pushes
   `{ origin, data }` to `received`.
4. Answers with `refused` and `refuse` when given, or `accepted`, to `event.origin`.

It does not run the SDK. The test verifies each received envelope itself.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/signing/envelope.ts` | Add `genoacms.pageDraft.v1` to `DOCUMENT_TYPES`. |
| `packages/core/src/lib/script/components/page/preview/origin.ts` | New: `previewOrigin`, `isAcceptedPreviewURL`, `INVALID_PREVIEW_URL` (COMPONENTS.COMPOSITION-6, COMPONENTS.PREVIEW-2). |
| `packages/core/src/lib/script/components/page/buildRecord.server.ts` | New: the build record (COMPONENTS.PREVIEW-5). |
| `packages/core/src/lib/script/components/page/page.server.ts` | Build and deletion handle the record (COMPONENTS.TREE-1, COMPONENTS.COMPOSITION-8, COMPONENTS.PREVIEW-5). |
| `packages/core/src/lib/script/components/page/draft.server.ts` | New: `signPageDraft` (COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-3). |
| `packages/core/src/lib/script/components/page/webhookURLs.ts` | Export `hasNoCredentials`, for `previewOrigin` (COMPONENTS.COMPOSITION-6, COMPONENTS.PREVIEW-2). |
| `packages/core/src/lib/script/components/page/user.server.ts` | `signUserPageDraft` (COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10), and the preview URL check (COMPONENTS.COMPOSITION-6, AGENT.TOOL-14). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.ts` | New: the `savedPageDraft` command (COMPONENTS.PREVIEW-1). |
| `packages/core/src/lib/script/components/page/preview/channel.ts` | New: `openEditorChannel` (COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.svelte` | New: the frame and the status line (COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-4). |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.svelte` | Use `PreviewFrame`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/UpdatePreviewURL.svelte` | Show the refusal's reason (COMPONENTS.COMPOSITION-6). |
| `packages/core/evidence/permissionMatrix.test.ts`, `packages/core/evidence/permissionMatrix.ts` | `signUserPageDraft`: allowed exactly to roles holding `pages:read`. |
| `packages/core/package.json` | devDependency `@genoacms/sdk: workspace:*`, for the tests reading drafts as the SDK does. |
| `packages/core/e2e/previewSite.ts` | New: the fixture site. |
| Tests | The test files under `## Tests`. |
| `packages/docs/src/routes/guide/consumer/+page.md` | The editor now sends drafts. A page's preview URL must be an `http:` or `https:` URL of a page that calls `genoa.preview`. |
| `packages/docs/src/routes/reference/mcp/+page.md` | `set_preview_url` refuses other schemes, with the message. |
| `.changeset/page-preview.md` | `@genoacms/core`, minor: the preview, and the breaking refusal of other preview URL schemes. |
| `docs/architecture/components/`, `docs/architecture/agent-access.md`, `docs/README.md`, `docs/MAP.md`, `docs/rfcs/README.md` | Updated to current after the code (Steps 5). |

## Tests

No assertion of an existing test changes, except in `evidence/permissionMatrix.test.ts`: its default-deny and declared-administrator loops skip `signUserPageDraft` while its two own rows are expected failures, and the implementer removes that filter with the markers. Signing is real everywhere, with the key stood in as
`tree/io.server.test.ts` does. Storage is `#lib/script/testing/memoryStorage.js`.

### `packages/core/src/lib/script/components/page/preview/origin.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-2: an http or https URL has an origin` | `https://site.example/a?b#c`, `http://localhost:5173`, `HTTPS://Site.Example:443/` | `previewOrigin` | `https://site.example`, `http://localhost:5173`, `https://site.example` |
| `COMPONENTS.PREVIEW-2, COMPONENTS.F-36: any other URL has none` | `''`, `javascript:alert(1)`, ` javascript:alert(1)`, `data:text/html,x`, `ftp://x`, `/relative`, `not a url` | `previewOrigin` | `undefined` for each |
| `COMPONENTS.PREVIEW-2: a URL with credentials has no origin` | `https://user:pass@site.example/`, `https://user@site.example/`, `https://:pass@site.example/` | `previewOrigin` | `undefined` for each |
| `COMPONENTS.COMPOSITION-6: an empty or a web URL is accepted, nothing else` | The values of the rows above | `isAcceptedPreviewURL` | `true` for `''` and the web URLs, `false` for the rest |

### `packages/core/src/lib/script/components/page/pages.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-6, COMPONENTS.F-36: a preview URL of another scheme is refused, and nothing is written` | A stored page, its version | `setUserPreviewURL` with `javascript:alert(1)`, `data:text/html,x`, `/home` and `https://user:pass@site.example/` | Each throws `pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`, and the entry's version is unchanged |
| `COMPONENTS.COMPOSITION-6: an empty or a web preview URL is stored` | A stored page | `setUserPreviewURL` with `''`, then `https://site.example/home` | Each is the stored `previewURL` |
| `COMPONENTS.COMPOSITION-6: a stored preview URL of another scheme is written back by other edits` | An entry stored with `previewURL: 'javascript:x'` | `setUserValues` on a node | The entry still holds `javascript:x` |
| `COMPONENTS.TREE-1, COMPONENTS.PREVIEW-5: a build writes the digest of the contents it built` | A stored page | Built | `.genoacms/pages/builds/<name>` holds `{ contentsDigest }`, `contentsDigest` of the built contents |
| `COMPONENTS.TREE-1, COMPONENTS.PREVIEW-5: the record is removed before the tree is written` | A page built once, then changed, and a tree write that fails | Built again | The build fails, and no build record exists |
| `COMPONENTS.PREVIEW-5: a failure to write the record is logged, and the build succeeds` | A record write that fails | Built | The build answers, the tree is written, and `console.warn` got `[genoacms:pages] built <name> but did not record what it built: …` |
| `COMPONENTS.PREVIEW-5: the record is written before the webhooks are told` | A page listing a webhook URL, `fetch` gated | Built | The record exists when the first request is made |
| `COMPONENTS.COMPOSITION-8, COMPONENTS.PREVIEW-5: deleting a page removes its build record` | A built page | Deleted | No object at its build record's path |
| `COMPONENTS.COMPOSITION-8: a failure to remove the build record is logged, and deletion succeeds` | A record removal that fails | Deleted | The entry is gone, and `console.warn` got `[genoacms:pages] deleted <name> but not its build record: …` |

### `packages/core/src/routes/(admin)/components/pages/actions.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-6: changePreviewURL refuses a URL with credentials with 400` | A stored page | `changePreviewURL` with `value=https://user:pass@site.example/` and its version | `fail(400)` with the same reason |
| `COMPONENTS.COMPOSITION-6, COMPONENTS.F-36: changePreviewURL refuses another scheme with 400` | A stored page | `changePreviewURL` with `value=javascript:alert(1)` and its version | `fail(400, { reason: 'pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials' })` |

### `packages/core/src/lib/script/mcp/tools/pages.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-14, COMPONENTS.F-36: set_preview_url refuses another scheme` | A stored page | `set_preview_url` with `url: 'javascript:alert(1)'` | `isError: true`, the text `pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`, and the page unchanged |
| `AGENT.TOOL-14: set_preview_url refuses a URL with credentials` | A stored page | `set_preview_url` with `url: 'https://user:pass@site.example/'` | `isError: true` with the same text, and the page unchanged |
| `AGENT.TOOL-14: set_preview_url stores an empty or a web URL` | A stored page | `set_preview_url` with `''`, then `https://site.example/` | Each answers `{ version }`, and `get_page` shows it |

### `packages/core/src/lib/script/components/page/buildRecord.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-5: the digest is of the contents in their stored form` | Contents whose nodes carry `name` and attribute `schema` | `contentsDigest` | Equals the hex SHA-256 of the JCS form of COMPONENTS.PREVIEW-5, without `name` and `schema` |
| `COMPONENTS.PREVIEW-5: a change of any value changes the digest` | Two contents differing in one value, one slot order, or the root | `contentsDigest` of each | The digests differ |
| `COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-5: a record that cannot be used is no record` | Objects holding `not json`, `{}`, `{ "contentsDigest": "ABC" }` | `readBuildRecord` | `null` for each |
| `COMPONENTS.COMPOSITION-11, COMPONENTS.PREVIEW-5: a page name is appended to the path as given` | The names `..home`, `home.` and `a b` | `pageBuildRecordPath` | `.genoacms/pages/builds/..home`, `.genoacms/pages/builds/home.` and `.genoacms/pages/builds/a b` |
| `COMPONENTS.PREVIEW-5: a failure to read the record propagates` | A storage read that fails with another error | `readBuildRecord` | Rejects with it |

### `packages/core/src/lib/script/components/page/draft.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-1: a draft is the tree building would write, signed as a page draft` | A stored page with a string, a Markdown value, a link and a slot | `signUserPageDraft` | The envelope verifies as `genoacms.pageDraft.v1` under the current key, and its `root` deep-equals `pageEntryToReadableTree` of the entry |
| `COMPONENTS.PREVIEW-1: the SDK reads the payload as a page draft` | That draft | `readPageDraft` of `@genoacms/sdk/verify` on its payload | `ok`, with `draft: true`, the page's `name` and the `root` |
| `COMPONENTS.PREVIEW-1: signedAt is the time of signing` | A clock fixed at `1797206400000` | `signPageDraft` | `payload.signedAt` and `signedAt` are `1797206400000` |
| `COMPONENTS.PREVIEW-1: each node pins its component's current publication` | A component published again after the page was built | `signUserPageDraft` | The node's `publicationId` is the pointer's current one |
| `COMPONENTS.PREVIEW-1: a node of a component never published is signed without a pin` | A node whose component's pointer is absent | `signUserPageDraft` | Signed, and the node has neither `uid` nor `publicationId` |
| `COMPONENTS.PREVIEW-1: obtaining a draft writes nothing and tells no webhook` | A built page listing a webhook URL, the bucket's objects listed, `fetch` spied | `signUserPageDraft` twice | The same objects with the same versions, and `fetch` not called |
| `COMPONENTS.PREVIEW-1: a draft is never read as a published tree` | A draft stored at the page's tree path | `getReadablePageTree` | Throws a message starting `pages/tree-unverifiable:` |
| `COMPONENTS.PREVIEW-1: a slot under its minimum is refused` | A slot whose header has `minItems: 1`, holding none | `signUserPageDraft` | Throws `pages/slot-under-minimum: <node uid>: <slot uid> needs at least 1 items`, and nothing is signed |
| `COMPONENTS.PREVIEW-1: an absent page is no such page, a missing link target is not` | No entry `ghost`, and a page `home` linking to a page with no entry | `signUserPageDraft` of each | `ghost`: `PageEditError` `pages/no-such-page`, `No page named "ghost"`. `home`: the storage's not-found error, not a `PageEditError` |
| `COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: a principal without pages:read is denied` | A principal holding `pages:content_edit` only | `signUserPageDraft` | `PermissionDeniedError`, and no object is read |
| `COMPONENTS.PREVIEW-3: a page never built differs` | No build record | `signUserPageDraft` | `built: false` |
| `COMPONENTS.PREVIEW-3: a page built since its last save does not differ` | A page built and not changed since | `signUserPageDraft` | `built: true` |
| `COMPONENTS.PREVIEW-3: a saved change makes the page differ` | A built page whose value is then changed | `signUserPageDraft` | `built: false` |
| `COMPONENTS.PREVIEW-3: a component published again does not make the page differ` | A built page whose component is then published again | `signUserPageDraft` | `built: true`, and the draft pins the new publication |
| `COMPONENTS.PREVIEW-3: an unusable record makes the page differ` | A built page whose record is replaced by `{}` | `signUserPageDraft` | `built: false`, and the draft is signed |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.test.ts` (unit)

`$app/server` is mocked as `documents.remote.test.ts` does, with `command` in place of `query`.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-1: a draft of a stored page is answered` | A stored page `home`, a principal with `pages:read` | `savedPageDraft('home')` | `{ ok: true }`, with the envelope and `built` |
| `COMPONENTS.PREVIEW-1: an absent page is refused by name` | No entry `ghost` | `savedPageDraft('ghost')` | `{ ok: false, reason: 'No page named "ghost"' }` |
| `COMPONENTS.PREVIEW-1: a failure of building is answered with its message` | A slot under its minimum | `savedPageDraft` | `{ ok: false }` with the reason `pages/slot-under-minimum: …` |
| `COMPONENTS.PREVIEW-1: a link to a page without an entry is answered with its message` | An internal link to a page with no entry | `savedPageDraft` | `{ ok: false }`, the reason the storage's not-found message |
| `COMPONENTS.PREVIEW-1: only a page name is accepted` | — | `savedPageDraft` with `''`, `42` and `{ page: 'home' }` | Each throws a 400 `pages/invalid-page` |
| `COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: a denial propagates` | A principal without `pages:read` | `savedPageDraft('home')` | Rejects with `PermissionDeniedError` |

### `packages/core/evidence/permissionMatrix.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.CHECK-1, ACCESS.CHECK-3: $roleName signUserPageDraft → allowed=$expected`, a new row of the existing table | Every role under test | `signUserPageDraft(ctx, 'home')` | Allowed exactly for the roles holding `pages:read` |

### `packages/core/src/lib/script/components/page/preview/channel.test.ts` (unit)

`host` is an `EventTarget`. `frame` answers an object whose `postMessage` is a spy. Messages are
`Object.assign(new Event('message'), { data, origin, source })`. Every assertion on a post also
checks that its target origin is the channel's `origin`.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-3, COMPONENTS.J-9a: an opening draft that differs is posted to the frame's origin` | An open channel | `opened` with `built: false` | One post of `kind: 'draft'`, the envelope and a UUID `id`, to the frame with `origin` as target |
| `COMPONENTS.PREVIEW-3: an opening draft of the built contents is neither posted nor held` | An open channel | `opened` with `built: true`, then a `ready` of the page | Nothing posted |
| `COMPONENTS.PREVIEW-3, COMPONENTS.J-9a: a saved draft is posted even when its contents were built` | An open channel | `saved` with `built: true` | One post of that envelope |
| `COMPONENTS.PREVIEW-3, COMPONENTS.J-9a: every ready of the page is answered with the held draft` | A held draft | Four `ready` messages of the page | Four posts of that envelope, each with a new `id` |
| `COMPONENTS.PREVIEW-3: a ready of another page is not answered` | A held draft | A `ready` of `about` | Nothing posted |
| `COMPONENTS.PREVIEW-3: a ready before any draft is not answered` | An open channel | A `ready` of the page | Nothing posted |
| `COMPONENTS.PREVIEW-3: a draft signed earlier never replaces the held one` | A held draft signed at 2 | `saved` with one signed at 1, then a `ready` | No post for the older one, and the `ready` posts the one signed at 2 |
| `COMPONENTS.PREVIEW-3: messages from elsewhere are ignored` | A held draft | A `ready` from another source, from another origin, from `origin` with a trailing slash, with another protocol, with data that is no object | Nothing posted, and the status unchanged |
| `COMPONENTS.PREVIEW-3: a closed channel ignores messages and posts nothing` | A closed channel | A `ready`, then `saved` | Nothing posted |
| `COMPONENTS.PREVIEW-3: a channel for a new origin starts with the held draft` | A channel closed after a draft was held | A channel opened for another origin with it, then a `ready` | The held draft is posted to the new origin |
| `COMPONENTS.PREVIEW-4, COMPONENTS.J-9b: a refusal of the latest draft is shown` | A posted draft | `refused` with its `id` and `node-unpublished: Hero` | Status `{ kind: 'refused', reason: 'node-unpublished: Hero' }` |
| `COMPONENTS.PREVIEW-4: an acceptance of the latest draft shows nothing` | A refusal shown, then the held draft posted again for a `ready`, with a new `id` | `accepted` with the new `id` | Status `quiet` |
| `COMPONENTS.PREVIEW-4: an answer to an earlier draft changes nothing` | Drafts posted with ids A then B | `refused` with A | Status stays `quiet` |
| `COMPONENTS.PREVIEW-4, COMPONENTS.J-9b: an unavailable draft is shown` | An open channel | `unavailable('pages/slot-under-minimum: n: s needs at least 1 items')` | Status `unavailable` with that reason |
| `COMPONENTS.PREVIEW-4: obtaining a draft clears what was shown` | A refusal shown | `saved` with a new draft | Status `quiet` |
| `COMPONENTS.PREVIEW-4: an answer before any draft was posted changes nothing` | An open channel that posted nothing | `refused` without an `id` | `onstatus` is not called |
| `COMPONENTS.PREVIEW-3: without a frame no message is read` | A channel whose `frame()` is `null`, opened with a held draft | A `ready`, then `refused` with the new `id`, both with `source` `null` and the origin | `onstatus` is not called |
| `COMPONENTS.PREVIEW-4: an answer to a draft posted before an unavailable one changes nothing` | A posted draft, then `unavailable('slot')` | `accepted`, then `refused`, with its `id`; then a `ready`, and `accepted` with the new `id` | Status stays `unavailable` with `slot` after each |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts` (unit)

In Chromium. `./draft.remote` is mocked with a `savedPageDraft` spy.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-2: an empty preview URL shows no frame` | Preview URL `''` | Mounted | `No preview URL set`, no `iframe`, and `savedPageDraft` not called |
| `COMPONENTS.PREVIEW-2, COMPONENTS.F-36: a javascript: preview URL is never framed` | Preview URL `javascript:parent.ran=1` | Mounted, then 100 ms | `The preview URL must be an http: or https: URL without credentials`, no `iframe`, `window.ran` undefined, `savedPageDraft` not called |
| `COMPONENTS.PREVIEW-2: an http URL is framed` | Preview URL `http://localhost:1/home` | Mounted | An `iframe` titled `Preview` whose `src` is that URL |
| `COMPONENTS.PREVIEW-3: opening obtains one draft, and only a new version another` | Version `v1` | Mounted, given `v1` again, then `v2` | `savedPageDraft` called twice, each with the page's name |
| `COMPONENTS.PREVIEW-4: a refused draft is shown as unavailable` | `savedPageDraft` answers `{ ok: false, reason: 'No page named "home"' }` | Mounted | `Preview unavailable: No page named "home"` |
| `COMPONENTS.PREVIEW-4: a failed request shows its message` | `savedPageDraft` rejects with an `Error('Internal Error')` | Mounted | `Preview unavailable: Internal Error` |
| `COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a failure answered after a later request is ignored` | The first request pending, the second, for `v2`, answered with a draft | The first rejects | No `Preview unavailable` text |
| `COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a draft answered after a later request failed is ignored` | The first request pending, the second, for `v2`, refused with `slot` | The first answers a draft | `Preview unavailable: slot` stays |
| `COMPONENTS.PREVIEW-4: a new origin starts with nothing shown` | `Preview refused: superseded` shown | The preview URL changes to another origin | No `Preview refused` text |

### `packages/core/e2e/preview.test.ts` (e2e)

Core built with `genoa.config/e2e.ts` against the run's bucket, as `pages.test.ts` runs, and the
fixture site of `previewSite.ts` on another origin. Each page's preview URL is set through
`Edit preview URL:`. Received drafts are read from the frame with `frame.evaluate`.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.J-9a, COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3: a page never built is previewed when it opens` | A page never built, framed at the site | The editor opens | The frame got one draft from the CMS's origin, verifying as `genoacms.pageDraft.v1` under the instance's current key, `name` the page's |
| `COMPONENTS.J-9a, COMPONENTS.PREVIEW-1: obtaining a draft writes no tree and no build record` | That page | After the draft is received | No object at the page's tree path or build record path |
| `COMPONENTS.J-6a, COMPONENTS.PREVIEW-5: building records the digest of the contents built` | A page | Built through `Build` | Its build record holds a 64-digit `contentsDigest` |
| `COMPONENTS.J-9a, COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-5: a page built since its last save is not sent on opening` | That built page | The editor opens again, the site sends `ready`, then 2 s pass | The frame got no draft |
| `COMPONENTS.J-9a, COMPONENTS.PREVIEW-3: each save sends a draft holding the saved value` | An open page | A string value is changed and saved | A draft arrives whose `root` holds the new value, signed after the previous |
| `COMPONENTS.J-9a, COMPONENTS.PREVIEW-3: a ready is answered with the latest draft` | A page saved twice | The site sends `ready` again | The frame gets a draft with the second save's `signedAt` |
| `COMPONENTS.J-9a, COMPONENTS.PREVIEW-3: typing sends nothing` | An open page | A value is typed and not saved, then 2 s pass | No new draft |
| `COMPONENTS.J-9a, COMPONENTS.PREVIEW-4: an accepted draft shows nothing` | An open page | A save | No `Preview unavailable` and no `Preview refused` text |
| `COMPONENTS.J-9b, COMPONENTS.PREVIEW-4: a refused draft is shown` | The site answering `refused` with `node-unpublished: Hero` | A save | `Preview refused: node-unpublished: Hero` |
| `COMPONENTS.J-9b, COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-4: a slot under its minimum is shown as unavailable` | A component whose slot needs one item, a page of it with none | The editor opens | `Preview unavailable: pages/slot-under-minimum: …`, and the frame got no draft |
| `COMPONENTS.J-9c, COMPONENTS.COMPOSITION-6: a javascript: preview URL is refused in the dialog` | An open page | `javascript:parent.ran=1` saved in `Edit preview URL:` | The reason `pages/invalid-preview-url: …` is shown, and a reload shows the previous preview URL |
| `COMPONENTS.J-9a, COMPONENTS.PREVIEW-3: navigating to another page opens it afresh` | Page `a` saved after its build, page `b` built and unchanged, both framed at the site | `a` is opened, then the editor navigates to `b` by a link, and the site sends `ready` for `a` and for `b` | Neither `ready` gets a draft after the navigation, and no draft named `a` arrives |
| `COMPONENTS.J-9c, COMPONENTS.PREVIEW-2: a stored preview URL with credentials is not framed` | A page whose entry is written with `previewURL: 'https://user:pass@127.0.0.1:1/'` | The editor opens | `The preview URL must be an http: or https: URL without credentials`, no frame |
| `COMPONENTS.J-9c, COMPONENTS.PREVIEW-2: a stored javascript: preview URL is not framed` | A page whose entry is written to the bucket with `previewURL: 'javascript:parent.ran=1'` | The editor opens | `The preview URL must be an http: or https: URL without credentials`, no frame, `window.ran` undefined |

## Steps

1. **Baseline:** run the Verification commands and record the counts.
2. **Tests first:** an agent that has not seen the implementation writes the tests of `## Tests` with
   `it.fails`, adds the fixture site and the devDependency, and commits them on their own.
3. **Code:** the document type, `origin.ts` and the preview URL check with the dialog, the build
   record with build and deletion, `draft.server.ts`, `signUserPageDraft` and the matrix row, the
   remote command, the channel, `PreviewFrame` and the layout. Then the site guides and the changeset.
4. Remove every `it.fails` without changing an assertion, and commit with `commit-subject`.
5. **Documents to current:** remove the RFC-0069 markers of `components/` and `agent-access.md`.
   Fill the `- Test:` lines of COMPONENTS.PREVIEW-1 to COMPONENTS.PREVIEW-5, and add the new test files to those of COMPONENTS.CATALOG-1, COMPONENTS.COMPOSITION-6,
   COMPONENTS.COMPOSITION-8, COMPONENTS.COMPOSITION-10, COMPONENTS.TREE-1 and AGENT.TOOL-14. Update `verified` and `docs/README.md`, regenerate `docs/MAP.md`,
   and set `status: auditing` with `commits`.
6. **Audit:** as below.

**Stop point:** do not change `packages/sdk`, the framework packages or any `packages/demo-*`.

## Verification

```bash
node docs/tools/check-docs.mjs docs
# 0 error(s)
pnpm --filter @genoacms/core run check
# 0 errors
pnpm --filter @genoacms/core test:unit
# all pass, no it.fails left for RFC-0069
pnpm -r build
# 0 errors
node scripts/test-level.mjs unit
# all pass
node scripts/test-level.mjs e2e
# all pass, preview.test.ts included
```

An agent that wrote none of the code runs a falsification audit of COMPONENTS.PREVIEW-1 to COMPONENTS.PREVIEW-5. It also audits
the changed COMPONENTS.CATALOG-1, COMPONENTS.COMPOSITION-6, COMPONENTS.COMPOSITION-8, COMPONENTS.COMPOSITION-10, COMPONENTS.COMPOSITION-11, COMPONENTS.TREE-1 and AGENT.TOOL-14, and the scenarios COMPONENTS.J-9a to COMPONENTS.J-9c and
COMPONENTS.J-6a. Record them as Verification entries of `components/` and name them in `audit`. Findings are
fixed by amending this RFC.
