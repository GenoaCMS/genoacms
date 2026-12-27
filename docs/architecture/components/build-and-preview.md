---
type: architecture
title: Building and previewing a page
codes: [TREE, PREVIEW]
verified: 0402b88f
---

# Building and previewing a page

## Overview

Building a page signs a **tree** that pins, for every node, the publication of its component current at that
moment. The preview shows the page in the consuming site while it is edited, without storing anything.

```mermaid
flowchart LR
  entry[Page entry] --> build[Build, TREE-1]
  build -->|signed, pins publications, TREE-2| tree[(published tree)]
  build -->|digest of what was built, PREVIEW-5| record[(build record)]
  build -->|page.built, TREE-6| webhooks[Webhooks]
  copy[Working copy, in the browser] -->|signed drafts under a grant, PREVIEW-3| site
  tree --> site[Consuming site, with the SDK]
  click entry "compositions.md"
  click copy "compositions.md"
  click webhooks "../webhooks.md"
  click site "../sdk.md"
```

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-26 | **An older page tree verifies once it is put back (TREE-1).** Building writes the tree to `.genoacms/pages/readables/<name>`, replacing the tree there, and the tree carries no sequence number, time or other mark of which build it came from. Whoever can write the bucket can put back an earlier tree, and it verifies for as long as the key that signed it is not revoked; the publications it pins are still in the bucket, because a publication is never deleted while its component exists (CATALOG-9). The SDK refuses a registry below the highest sequence it has seen, but has nothing to compare a tree with, so it renders the earlier page with the earlier revisions. Only revoking the key refuses the tree, and that refuses everything else the key signed. No statement says an older tree is refused, so none is contradicted. Found 2026-11-20 by reading TREE-1 against `pageTree` in `packages/sdk/src/verify/client.ts`. | open |

## Specification

### Published page tree

#### COMPONENTS.TREE-1 · Building a page

Building validates every node's `components` slots against their header's `minItems` first: if any
slot holds fewer children than `minItems`, building fails with `pages/slot-under-minimum: <node uid>:
<slot uid> needs at least <minItems> items` and writes nothing. Otherwise building turns the stored
entry into a tree (TREE-2) from its root node, signs it as an envelope of the type
`genoacms.pageTree.v1` with the current subordinate key, as COLLECTIONS.CATALOG-7 describes the envelope, and writes
it to `.genoacms/pages/readables/<name>`, replacing any tree there. The tree records neither who
built it nor when. Before writing the tree, building removes the page's build
record, and after it writes the record anew (PREVIEW-5). Reading a tree back verifies it; one that does not verify fails with an error
whose message starts with `pages/tree-unverifiable:`, and an absent one is none.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/page/tree/index.test.ts`, `packages/core/src/lib/script/components/page/tree/io.server.test.ts`, `packages/core/src/lib/script/mcp/tools/pages.test.ts`, `packages/core/e2e/pages.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`
- Level: unit, e2e

#### COMPONENTS.TREE-2 · A node of the tree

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

#### COMPONENTS.TREE-3 · Values in the tree

| Attribute type | Value in the tree |
| :-- | :-- |
| `boolean`, `number`, `string`, `text` | the value as stored |
| `markdown` | the HTML of `marked`, sanitized by DOMPurify, without `style` and `form` elements. What a `form` holds stays, and what a `style` holds goes |
| `link` | one URL per link, in order: an external link's `url`, or `''`; an internal link's target page entry's `previewURL`, or `''` without a `pageName` |
| `storageResource` | one URL per object, in order: its public URL from the storage adapter, or `''` when that fails |
| `documentReference` | the references as stored, in order — TREE-5 (Document references in the tree) |
| `components` | the nodes of the slot, in order (TREE-2) |

A signed draft (PREVIEW-3) holds the same value of a `markdown` attribute as the built tree. A published page keeps what it has
until it is built again.

An internal link to a page with no entry fails the build.

- Test: `packages/core/src/lib/script/markdown.test.ts`, `packages/core/src/lib/script/components/page/preview/clientDraft.browser.test.ts`, `packages/core/src/lib/components/MarkdownViewer.browser.test.ts`, `packages/core/src/lib/script/components/layout.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/lib/script/components/page/tree/index.test.ts`
- Level: unit

#### COMPONENTS.TREE-5 · Document references in the tree

A value of a `documentReference` attribute is in the tree as stored: `Array<{ collection: string,
id: string }>`, in order. Building reads no referenced document and does not check that one
exists. A consumer reads the references as [`sdk.md`](../sdk.md) SDK.READ-3 says.

- Test: `packages/core/src/lib/script/components/page/tree/index.test.ts`, `packages/core/src/lib/script/components/page/tree/dependents.server.test.ts`, `packages/core/e2e/pages.test.ts`
- Level: unit, e2e

#### COMPONENTS.TREE-6 · Building tells the page's webhooks

After building writes the tree (TREE-1), it delivers a `page.built` event of that tree
(`webhooks.md` WEBHOOKS.EVENT-1) to the entry's webhook URLs (COMPOSITION-18), as `webhooks.md` WEBHOOKS.DELIVERY-1 and WEBHOOKS.DELIVERY-2
describe. Building succeeds whatever the delivery's outcome, and answers `{ webhooks: { delivered,
failed } }`, the outcome of WEBHOOKS.DELIVERY-1. An entry without webhook URLs is told nothing and writes no
record, and building it answers `{ webhooks: { delivered: [], failed: [] } }`. A build that fails
sends nothing. When a URL failed, the page editor shows a warning `Built, but <failed> of <sent>
webhooks failed: <url> (<reason>), …. An administrator can resend them on /configuration/webhooks.`,
naming each URL that failed with its reason.

- Test: `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/src/routes/(admin)/components/pages/actions.test.ts`, `packages/core/src/lib/script/mcp/tools/pages.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

### Page preview

#### COMPONENTS.PREVIEW-1 · The preview grant

The browser signs drafts itself, with a key pair the server vouches for. The command
`issuePreviewGrant({ page, publicKey })` answers:

```ts
interface PreviewGrantContext {
  grant: SignedEnvelope    // genoacms.previewGrant.v1, sdk.md SDK.PREVIEW-4
  issuedAt: number
  expiresAt: number        // issuedAt + 600_000
  publications: Record<string, { type: 'prebuilt' | 'dynamic', uid?: string, publicationId?: string }>   // by component uid
  pageURLs: Record<string, string>      // page name -> its preview URL, for internal links to pages that exist
  storageURLs: Record<string, string>   // JSON.stringify([bucket, name]) -> public URL
}
```

The grant names the page and `publicKey`, and the current subordinate key signs it (`signing.md` SIGNING.REGISTRY-7). The
three records hold what the stored page names, so that a draft of it needs no further read. Three more
commands answer the same for one component, one page or one storage object that an edit has named since:
`resolvePreviewComponentPin`, `resolvePreviewLinkURL` and `resolvePreviewStorageURL`.

A page does not exist when no entry has its name, or when a node of it is of a component without a header
(COMPOSITION-3). A linked page that does not exist is left out of `pageURLs`, and one without a preview URL is in it
with `''`. When a linked page cannot be read for any other reason, such as a storage failure, no grant is
issued, and the failure propagates.

| Case | Answer |
| :-- | :-- |
| `publicKey` is not the canonical padded base64 of a 1952-byte ML-DSA-65 public key | 400 `pages/invalid-preview-key`, followed by what is wrong |
| `page`, or the page that `resolvePreviewLinkURL` is asked for, does not exist | 404 `No page named "<name>"` |
| The principal lacks `pages:read` | A permission denial (COMPOSITION-10) |

A draft is an envelope of the type `genoacms.pageDraft.v1` (`sdk.md` SDK.PREVIEW-1). Its tree is the one that building
would write for the working copy (TREE-2, TREE-3, TREE-5), and each node also carries its `nodeUid`. A slot
under its minimum is refused as TREE-1 refuses it, and so is an internal link to a page that does not exist
(TREE-3): no draft is posted, and PREVIEW-4 says why. A node of a component with no
publication has no pin, and the site refuses such a draft with `node-unpublished` (`sdk.md` SDK.RESOLVE-1).

None of these commands writes anything, records an activity or tells a webhook (TREE-6). A draft is never read
as a published tree: stored at a tree's path, reading it fails with `pages/tree-unverifiable:` (TREE-1).

- Test: `packages/core/src/lib/script/components/page/preview/grant.server.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

#### COMPONENTS.PREVIEW-2 · The preview frame

The page editor shows the consuming site beside the node editor:

| Preview URL | Shown |
| :-- | :-- |
| `''` | `No preview URL set`, and no frame |
| Not an absolute URL, of a scheme other than `http:` and `https:`, or with a user name or password | `The preview URL must be an http: or https: URL without credentials`, and no frame |
| Any other | A frame titled `Preview`, loading the preview URL |

The second row is the rule by which COMPOSITION-6 refuses to store a preview URL. A preview URL stored before
that rule held is not framed either, and nothing migrates it. The preview URL's **origin** is the
origin of that URL, as a URL parser writes it. Without a frame, the editor obtains no grant and posts
nothing. A changed preview URL is framed once the editor holds
the entry that has it.

Above the frame stands a toolbar. The frame's place is as wide as the area below the toolbar, less 16 px.

| Control | Effect |
| :-- | :-- |
| `Desktop`, `Tablet`, `Mobile` | The frame is as wide as its place, 768 px or 375 px, and centered |
| A drag handle at the frame's edge | The frame takes any width from 280 px to its place's, and the toolbar shows it |
| `Reload` | The frame loads the preview URL again, and the editor posts a draft to it, also after it had stopped (PREVIEW-3) |

- Test: `packages/core/src/lib/script/components/page/preview/origin.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

#### COMPONENTS.PREVIEW-3 · Sending drafts

While a page is open in the editor with a frame (PREVIEW-2), the editor speaks `sdk.md` SDK.PREVIEW-2's protocol
with the frame. It makes an ML-DSA-65 key pair, kept in memory only, and signs each draft with it (PREVIEW-1):

| When | The editor |
| :-- | :-- |
| It opens the page | Obtains a grant and posts a draft, also when the contents equal those built |
| The working copy changes, by typing or otherwise | Looks up what is missing (PREVIEW-1), and posts a draft 80 ms after the last change |
| `Reload` is pressed, or the preview URL changes to one of another origin | Posts a draft with the grant it holds, whose renewal goes on. After a stop, it obtains a new grant first |
| The frame sends `ready` whose `page` is the page's name | Posts the latest draft it holds, if any |
| The frame sends `ready` of another page | Nothing |
| The grant's age is a minute short of its lifetime, `expiresAt - issuedAt` | Obtains a new one for the same key, and posts a draft with it |
| The site refuses a draft with `preview-grant-expired`, under a grant less than a minute old | Stops, and PREVIEW-4 says so |
| The site refuses a draft with `preview-grant-expired`, under an older grant | Obtains a new one, unless one is on its way already, and posts a draft with it |
| Obtaining a grant fails, also when renewing one | Asks for none, until the working copy changes, `Reload` is pressed, or the preview URL changes to one of another origin |
| The frame sends `select` with the page's name and a `nodeUid` of the working copy | Shows that node (COMPOSITION-3) |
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

#### COMPONENTS.PREVIEW-4 · What the editor says about the preview

Below the frame, the editor shows at most one line about the preview:

| Case | Shown |
| :-- | :-- |
| Obtaining a grant or a lookup fails, or the working copy cannot be built, such as `pages/slot-under-minimum: …` (PREVIEW-1) | `Preview unavailable: <reason>`, the refusal's reason or the failure's message |
| The site refuses a draft with `preview-grant-expired`, under a grant less than a minute old (PREVIEW-3) | `Preview unavailable: preview-grant-expired` |
| The frame answers the `id` of the latest posted draft with `refused`, for any other reason | `Preview refused: <reason>` |
| The frame answers that `id` with `accepted` | Nothing |
| A draft is posted | Nothing, until the frame answers it |
| The frame answers an earlier `id`, or sends an answer without the `id` of a posted draft | No change |
| The frame answers after `Preview unavailable` was shown, and before the next draft is posted | No change |
| `Reload` is pressed, or the preview URL changes to one of another origin | Nothing, until a draft fails or is answered |

- Test: `packages/core/src/lib/script/components/page/preview/channel.test.ts`, `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

#### COMPONENTS.PREVIEW-5 · The build record

Every build of a page records the digest of the contents it built, at `.genoacms/pages/builds/<name>`,
as JSON:

```ts
interface PageBuildRecord {
  contentsDigest: string   // 64 lowercase hex digits
}
```

`contentsDigest` is the SHA-256 of the JCS canonical form (`signing.md` SIGNING.ENVELOPE-2) of the entry's contents
as the build read them (COMPOSITION-3), in this form, with no other member:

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
| 2. The tree is written (TREE-1) | The build fails, with no record |
| 3. The record is written | `[genoacms:pages] built <name> but did not record what it built: <message>` is logged, and the build succeeds |
| 4. The webhooks are told (TREE-6) | As TREE-6 says |

Removing an absent record succeeds. The record is not signed, and nothing but the page editor reads it, for
the member `built` of COMPOSITION-19's snapshot and the `Build` button (COMPOSITION-20). `built` is `true` when the record's
`contentsDigest` is the digest of the stored contents. It is `false` when there is no record, when the record
is not a JSON object with a `contentsDigest` of 64 lowercase hex digits, and when it cannot be read. A page
opens all the same.

- Test: `packages/core/src/lib/script/components/page/buildRecord.server.test.ts`, `packages/core/src/lib/script/components/page/pages.test.ts`, `packages/core/e2e/preview.test.ts`
- Level: unit, e2e

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-10 | A page pins a publication for every node, of either kind | TREE-2 | [why](build-and-preview.background.md#d-10) |
| D-13 | The published tree holds resolved values, so a site never asks the CMS | TREE-3 | [why](build-and-preview.background.md#d-13) |
| D-17 | A slot's `minItems` is enforced when the page is built, not while it is edited | TREE-1 | [why](build-and-preview.background.md#d-17) |
| D-23 | The tree carries references, not documents | TREE-5 | [why](build-and-preview.background.md#d-23) |
| D-32 | A record written by the build says which contents were built | PREVIEW-3, PREVIEW-5 | [why](build-and-preview.background.md#d-32) |
| D-34 | The preview channel is bound to the frame's window and to the preview URL's origin | PREVIEW-3 | [why](build-and-preview.background.md#d-34) |
| D-36 | Only the answer to the latest draft is shown | PREVIEW-4 | [why](build-and-preview.background.md#d-36) |
| D-43 | The browser signs drafts itself, under a grant of 10 minutes | PREVIEW-1, PREVIEW-3 | [why](build-and-preview.background.md#d-43) |
| D-44 | The preview always starts with a draft, so that clicking selects a node | PREVIEW-3, PREVIEW-5 | [why](build-and-preview.background.md#d-44) |
| D-45 | The frame can be resized without the site knowing | PREVIEW-2 | [why](build-and-preview.background.md#d-45) |
| D-47 | Markdown on a page keeps inline styles, and loses `style` and `form` elements | TREE-3 | [why](build-and-preview.background.md#d-47) |

## Scenarios

### COMPONENTS.J-6a · A user builds a page, and a consuming site reads it

TREE-1, TREE-2, COMPOSITION-9, PREVIEW-5.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant K as Current subordinate key
  participant S as Default bucket
  participant C as Consuming site
  U->>G: Build
  G->>S: read the entry and each component's pointer (TREE-2)
  G->>K: sign the tree, each node pinning its publication (TREE-1, TREE-2)
  G->>S: remove .genoacms/pages/builds/<name> (PREVIEW-5)
  G->>S: write .genoacms/pages/readables/<name> (TREE-1)
  G->>S: write .genoacms/pages/builds/<name>, the digest of the contents built (PREVIEW-5)
  C->>S: read the tree and the publications it pins, and verify
  Note over U,C: a newer publication leaves the built tree as it is, until the page is built again (COMPOSITION-9)
```

### COMPONENTS.J-6b · A user builds a page that lists webhook URLs, and every consuming site is told

TREE-6,
`webhooks.md` WEBHOOKS.DELIVERY-1, WEBHOOKS.DELIVERY-2, WEBHOOKS.EVENT-1.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant K as Current subordinate key
  participant S as Default bucket
  participant C as Consuming site
  U->>G: Build
  G->>S: write .genoacms/pages/readables/<name> (TREE-1)
  G->>S: write the delivery record, every URL pending (WEBHOOKS.DELIVERY-2)
  G->>S: read the security policy, then the delivery settings (WEBHOOKS.DELIVERY-1)
  G->>K: sign one page.built event: page, deliveryId, treeDigest, sentAt (WEBHOOKS.EVENT-1)
  par each valid webhook URL whose origin the policy lists (WEBHOOKS.DELIVERY-1)
    G->>C: POST the event (WEBHOOKS.EVENT-3)
    C-->>G: 2xx
  end
  G->>S: delete the delivery record (WEBHOOKS.DELIVERY-2)
  G-->>U: built, webhooks delivered (TREE-6)
```

### COMPONENTS.J-6c · A webhook fails, and the build succeeds and says so

TREE-6, `webhooks.md` WEBHOOKS.DELIVERY-1, WEBHOOKS.DELIVERY-2.

```mermaid
sequenceDiagram
  actor U as User
  participant G as Page screens
  participant S as Default bucket
  participant C as Consuming site
  U->>G: Build
  G->>S: write the tree (TREE-1), then the delivery record (WEBHOOKS.DELIVERY-2)
  loop until the attempts run out, or the next wait would reach the budget (WEBHOOKS.DELIVERY-1)
    G->>C: POST the event
    C-->>G: 503
  end
  G->>S: rewrite the record with the URL and status 503 (WEBHOOKS.DELIVERY-2)
  G-->>U: built, a warning naming the URL and its reason, and that an administrator can resend it on /configuration/webhooks (TREE-6)
```

### COMPONENTS.J-9a · A user sees the page in the consuming site while editing it

PREVIEW-1, PREVIEW-2, PREVIEW-3, PREVIEW-4,
COMPOSITION-10, `sdk.md` SDK.PREVIEW-1, SDK.PREVIEW-2, SDK.PREVIEW-3, SDK.PREVIEW-4.

```mermaid
sequenceDiagram
  actor U as User
  participant E as Page editor, in the browser
  participant K as Core
  participant C as Consuming site, in the frame
  U->>E: open the page, holding pages:read (COMPOSITION-3, COMPOSITION-10)
  E-->>U: the site, framed at its http: or https: preview URL (PREVIEW-2)
  E->>K: issuePreviewGrant: the page, and a public key just made (PREVIEW-1)
  K-->>E: the grant, for 10 minutes, and what the page names (PREVIEW-1)
  C-->>E: ready, with the page's name (SDK.PREVIEW-2)
  E->>C: the draft and the grant, to the preview URL's origin only (PREVIEW-3)
  C-->>U: the working copy, in place of the published page (SDK.PREVIEW-3)
  loop each edit, typing included
    U->>E: edit
    E->>C: a new draft, signed in the browser (PREVIEW-3)
    C-->>E: accepted (SDK.PREVIEW-3)
  end
  C-->>E: ready again, after the site reloads or shows the page again (SDK.PREVIEW-2)
  E->>C: the latest draft (PREVIEW-3)
  Note over E,K: nothing is written for a draft, and no webhook is told (PREVIEW-1)
  Note over U,E: the editor shows nothing while the site accepts (PREVIEW-4)
```

### COMPONENTS.J-9b · No draft can be built, or the site refuses one

PREVIEW-1, PREVIEW-3, PREVIEW-4, `sdk.md` SDK.PREVIEW-3.

```mermaid
sequenceDiagram
  actor U as User
  participant E as Page editor, in the browser
  participant C as Consuming site, in the frame
  U->>E: edit
  alt a slot under its minimum, or a grant or a lookup that fails (PREVIEW-1)
    E-->>U: Preview unavailable: <reason> (PREVIEW-4)
  else the site refuses the draft: a component it lacks, or a node with no publication (node-unpublished)
    E->>C: the draft and the grant (PREVIEW-3)
    C-->>E: refused, with the reason (SDK.PREVIEW-3)
    E-->>U: Preview refused: <reason> (PREVIEW-4)
  end
  Note over C: what the site shows stays (SDK.PREVIEW-3)
```

### COMPONENTS.J-9c · A preview URL that is not `http:` or `https:`, or that holds credentials, is refused, and one stored is not framed

COMPOSITION-6, PREVIEW-2, `agent-access.md` AGENT.TOOL-14. Saving one in the dialog `Edit preview URL:` shows
`pages/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`, and nothing is
written. A preview URL stored before RFC-0069 is not framed: the editor shows `The preview URL must be
an http: or https: URL without credentials` in its place, obtains no grant and posts no draft.
