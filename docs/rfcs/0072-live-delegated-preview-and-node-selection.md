---
type: rfc
number: 72
title: Live delegated preview and interactive node selection
status: auditing
commits: [2f8b37a6, 52b315c8, 49a3a8b9, 1bf468cb, 7611f15f, 0402b88f]
audit: []
depends: [68, 69, 70, 71]
architecture: [architecture/signing.md, architecture/sdk.md, architecture/components/README.md]
changes: [SIGNING.ENVELOPE-1 editorial, SDK.INIT-1 compatible, SDK.READ-2 compatible, SDK.RESOLVE-1 compatible, SDK.RENDER-1 compatible, SDK.FRAMEWORK-1 compatible, SDK.FRAMEWORK-2 compatible, SDK.PREVIEW-1 breaking, SDK.PREVIEW-2 breaking, SDK.PREVIEW-3 breaking, SDK.PREVIEW-4 added, SDK.PREVIEW-5 added, COMPONENTS.COMPOSITION-10 compatible, COMPONENTS.COMPOSITION-19 compatible, COMPONENTS.PREVIEW-1 breaking, COMPONENTS.PREVIEW-2 compatible, COMPONENTS.PREVIEW-3 breaking, COMPONENTS.PREVIEW-4 compatible, COMPONENTS.PREVIEW-5 compatible]
commit-subject: "feat(sdk,svelte,react,vue,core,docs): live delegated preview signing and click-to-select nodes (RFC-0072)"
---

# RFC-0072: Live delegated preview and interactive node selection

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

The page editor now previews unsaved edits live while typing with zero server round trips.
Server-signed page drafts are replaced entirely by 10-minute delegated `ML-DSA-65` preview grants
(`genoacms.previewGrant.v1`). Authors can click any rendered component in the preview frame to
select it in the editor, see the active node highlighted, and switch Desktop, Tablet, and Mobile
viewport presets with zero production DOM overhead.

Implements `signing.md` SIGNING.U-9 (delegated preview grants), `sdk.md` SDK.U-10 (delegated preview
verification and interactive selection), and `components/` COMPONENTS.U-24 (browser-side live preview and
responsive viewports), with SIGNING.D-16, SDK.D-25, SDK.D-26, SDK.D-27, SDK.D-28, COMPONENTS.D-43, COMPONENTS.D-44, and COMPONENTS.D-45.

Amended after the audit COMPONENTS.S-5. It now fixes the findings about a grant's lifetime: COMPONENTS.F-40 (sleeping
computer), COMPONENTS.F-41 (`Reload`), COMPONENTS.F-42 (refusal while renewing), COMPONENTS.F-43 (stopped preview), and COMPONENTS.F-50 (clock
ahead). It also fixes those about a draft's lookups and highlight: COMPONENTS.F-44 (link without its URL), COMPONENTS.F-45
(highlight), COMPONENTS.F-46 (storage failure), and COMPONENTS.F-47 (page named like an object member).

```ts
// Preview channel protocol (genoacms.preview.v1, breaking: `grant` is required on `draft`)
// editor -> site (live while typing, signed by browser's ephemeral ML-DSA-65 key)
{ protocol: 'genoacms.preview.v1', kind: 'draft', id, draft, grant }
// site -> editor (capture-phase click on a rendered component in preview)
{ protocol: 'genoacms.preview.v1', kind: 'select', page: 'home', nodeUid: 'a1b2c3…' }
// editor -> site (active node changes in editor or tree)
{ protocol: 'genoacms.preview.v1', kind: 'highlight', page: 'home', nodeUid: 'a1b2c3…' }
```

## Specification

This RFC adds SDK.PREVIEW-4 (delegated preview grant) and SDK.PREVIEW-5 (interactive node selection and highlight)
to `sdk.md`, plus scenario SDK.J-2c (and updates `components/` COMPONENTS.J-9a and COMPONENTS.J-9b when implemented). It
amends SIGNING.ENVELOPE-1 (the envelope) in `signing.md`. In `sdk.md`, it amends SDK.INIT-1 (hoisting), SDK.READ-2
(reading a page tree), SDK.RESOLVE-1 (resolving a page), SDK.RENDER-1 (rendering a page), SDK.FRAMEWORK-1 (framework
registration), and SDK.FRAMEWORK-2 (`<GenoaPage>` and `<Children>`). It also amends SDK.PREVIEW-1 (a signed page
draft), SDK.PREVIEW-2 (the preview channel), and SDK.PREVIEW-3 (showing a draft). In `components/`, it amends
COMPONENTS.COMPOSITION-10 (page permissions), COMPONENTS.COMPOSITION-19 (working draft), COMPONENTS.PREVIEW-1 (preview grant), COMPONENTS.PREVIEW-2 (preview frame),
COMPONENTS.PREVIEW-3 (sending drafts), COMPONENTS.PREVIEW-4 (preview status), and COMPONENTS.PREVIEW-5 (build record).

### Amended statements

#### SIGNING.ENVELOPE-1 · The envelope (`signing.md`)

Editorial: lists `genoacms.previewGrant.v1` among the document type examples signed by a
subordinate `ML-DSA-65` key (`signing.md` SIGNING.REGISTRY-7). No algorithm or envelope rule changes.

#### SDK.INIT-1 · Hoisting the SDK (`sdk.md`)

Adds `selectNode: (page: string, nodeUid: string) => void` to `Genoa` (SDK.PREVIEW-5, interactive node
selection). Calling it posts a `select` message when a preview channel is open and is a no-op
otherwise.

#### SDK.READ-2 · Reading a page tree (`sdk.md`)

`ReadablePageNode` gains an optional `nodeUid?: string` member. In the ordered refusal table, right
after `node-half-pinned`, `readNode` checks `nodeUid` in this order:

| Rule | Reason |
| :-- | :-- |
| A node of a published tree (`readPageTree` / `genoacms.pageTree.v1`) has no `nodeUid` | `node-uid-unexpected` |
| `nodeUid`, which only a draft holds, is absent or a non-empty string | `node-uid-invalid` |

#### SDK.RESOLVE-1 · Resolving a page (`sdk.md`)

`ResolvedNodeBase` gains an optional `nodeUid?: string` copied verbatim from
`ReadablePageNode.nodeUid` when present, and omitted when absent.

#### SDK.RENDER-1 · Rendering a page (`sdk.md`)

When a resolved node carries `nodeUid` and its rendered result is a DOM `Element`, `genoa.render`
sets `data-genoa-node="<nodeUid>"` directly on that element without adding any wrapper `<div>`.
When `nodeUid` is absent, no attribute is added.

#### SDK.FRAMEWORK-1 · Registering a framework's components (`sdk.md`)

Adds context helpers exported from each framework package (`useGenoaNode` and `useGenoaNodeUid`) as
specified in SDK.PREVIEW-5 (interactive node selection and highlight).

#### SDK.FRAMEWORK-2 · `<GenoaPage>` and `<Children>` (`sdk.md`)

Adds one row to the rendering outcomes table:

| Case | Outcome |
| :-- | :-- |
| A resolved node carries `nodeUid` (preview drafts only) | Framework `Node` provides `nodeUid` in node context with zero wrapper `<div>` elements; `useGenoaNode` stamps `data-genoa-node` directly on the chosen element, and `DynamicNode` sets it on its host element |

#### SDK.PREVIEW-1 · A signed page draft (`sdk.md`)

Breaking: replaces server-signed draft verification with delegated verification through SDK.PREVIEW-4
(delegated preview grant). `root` is the working page tree assembled by the editor (carrying
`nodeUid` on each node), and a draft's validity is bounded by its accompanying grant's `expiresAt`
(superseding SDK.U-9 and SDK.D-14's "no expiry" rule).

`verifier.pageDraft(candidate: unknown, grant: unknown, now?: number): Promise<Verdict<PageDraft>>`
requires `grant` and refuses drafts without a valid grant.

#### SDK.PREVIEW-2 · The preview channel (`sdk.md`)

Breaking: extends `PreviewMessage` within `genoacms.preview.v1` so `draft` carries `grant`:

```ts
type PreviewMessage =
  // editor -> site
  | { protocol: 'genoacms.preview.v1', kind: 'draft', id: string, draft: unknown, grant: unknown }
  | { protocol: 'genoacms.preview.v1', kind: 'highlight', page: string, nodeUid: string | null }
  // site -> editor
  | { protocol: 'genoacms.preview.v1', kind: 'ready', page: string }
  | { protocol: 'genoacms.preview.v1', kind: 'accepted', id: string }
  | { protocol: 'genoacms.preview.v1', kind: 'refused', id: string, reason: string }
  | { protocol: 'genoacms.preview.v1', kind: 'select', page: string, nodeUid: string }
```

A `highlight` message from the parent window with matching `origin` is handled by SDK.PREVIEW-5
(interactive node selection and highlight).

#### SDK.PREVIEW-3 · Showing a draft (`sdk.md`)

Breaking: passes `message.grant` into `verifier.pageDraft(message.draft, message.grant)`. A refusal
from SDK.PREVIEW-4 (delegated preview grant) returns `refused` with that reason and leaves the shown page
unchanged.

To keep live typing free of publication and document reads (beyond SDK.READ-4's 60,000 ms manifest
refresh), `Verifier` caches immutable verified publications in memory (invalidating if the manifest
revokes a publication's signing key). The open preview channel also caches successful document
reads by `(collection, id)` until the channel closes, never caching failed reads. After each
accepted draft renders, SDK.PREVIEW-5's observers recompute any active selection overlay.

#### COMPONENTS.COMPOSITION-10 · Page permissions (`components/`)

Replaces `obtaining a draft of the saved page` with:

| Operation | Permission |
| :-- | :-- |
| issuing a delegated preview grant and lookup context, COMPONENTS.PREVIEW-1 | `pages:read` alone |
| resolving preview URLs for newly picked internal links or storage resources, COMPONENTS.PREVIEW-1 | `pages:read` alone |

#### COMPONENTS.COMPOSITION-19 · Page editor remote commands and unified working draft (`components/`)

As it stands, with `workingContents` feeding live browser-side preview assembly (COMPONENTS.PREVIEW-3) directly so
saving no longer triggers any server preview draft request.

#### COMPONENTS.PREVIEW-1 · A draft of the saved page (`components/`)

Breaking: replaces server-signed `savedPageDraft` with delegated preview grant issuance:

```ts
interface PreviewGrantContext {
  grant: SignedEnvelope          // genoacms.previewGrant.v1, 10-minute lifetime
  issuedAt: number
  expiresAt: number
  publications: Record<string, { type: 'prebuilt' | 'dynamic', uid?: string, publicationId?: string }>
  pageURLs: Record<string, string>      // pageName -> previewURL for internal links, without pages that do not exist
  storageURLs: Record<string, string>   // JSON.stringify([bucket, name]) -> publicURL
}
```

Issuing a grant validates `pages:read`, verifies `page` names an openable entry, and verifies
`publicKey` is canonical padded base64 of a 1952-byte `ML-DSA-65` public key; invalid keys fail
with 400 `pages/invalid-preview-key`. The server derives `keyId` (`signing.md` SIGNING.ENVELOPE-4), sets
`expiresAt = issuedAt + 600_000`, signs `genoacms.previewGrant.v1` with the current subordinate key
(`signing.md` SIGNING.REGISTRY-7), writes nothing to storage, records no activity, and returns
`PreviewGrantContext`.

Three read-only lookup queries (`resolvePreviewComponentPin`, `resolvePreviewLinkURL`, and
`resolvePreviewStorageURL`, all `pages:read`) resolve missing pins, links, or storage URLs before
building a draft. This covers added, pasted, and redone nodes. `documentReference` values pass through
verbatim (COMPONENTS.TREE-5).

A page does not exist when no entry has its name, or when a node of it is of a component without a
header (COMPONENTS.COMPOSITION-3).

| Case | Outcome |
| :-- | :-- |
| A linked page of the stored page does not exist | The grant is issued, and `pageURLs` lacks the page |
| A linked page has no preview URL | `pageURLs` holds it with `''` |
| A linked page cannot be read for another reason, such as a storage failure | No grant is issued, and the failure propagates |
| `page`, or the page `resolvePreviewLinkURL` is asked for, does not exist | 404 `No page named "<name>"` |

The editor looks up a stored link to a page that does not exist, because `pageURLs` lacks it. The
lookup fails, and the editor says why (COMPONENTS.PREVIEW-4).

#### COMPONENTS.PREVIEW-2 · The preview frame (`components/`)

Adds a compact toolbar above the preview iframe when framed. The frame's place is as wide as the area
below the toolbar, less 16 px.

| Control | Behavior |
| :-- | :-- |
| Viewport preset (`Desktop`, `Tablet`, `Mobile`) | Sets preview container width to `100%` (default), `768px`, or `375px` centered |
| Preview resize handle | Drags preview container edge freely in pixels, from `280px` to the width of the frame's place, showing current width in the toolbar |
| Reload preview | Reloads the iframe at `previewURL` and posts a draft to it, also after the preview had stopped (COMPONENTS.PREVIEW-3) |

#### COMPONENTS.PREVIEW-3 · Sending drafts (`components/`)

Breaking: replaces server-signed draft sending with live browser-signed drafting whenever a framed
`previewURL` is set:

| When | The editor |
| :-- | :-- |
| Page opens with a framed `previewURL` | Generates an ephemeral `ML-DSA-65` keypair in memory, calls `issuePreviewGrant`, and posts an initial locally-signed draft (even when `built` is `true`, so click-to-select works immediately) |
| `workingContents` changes (typing or tree edit) | Resolves missing lookup keys, rebuilds `ReadablePageNode` locally with `nodeUid`, checks `minItems`, signs, and posts `{ draft, grant }` `80 ms` after the last change |
| Frame sends `ready` for the current page | Posts the latest draft it holds, if any. It signs nothing anew |
| `Reload` is pressed, or `previewURL` changes to another origin | Posts a draft with the grant it holds, whose renewal goes on. After a stop, it requests a fresh grant first |
| The grant's age reaches `expiresAt - issuedAt - 60_000` | Requests a fresh grant for the ephemeral public key, and posts a draft with it |
| SDK refuses with `preview-grant-expired` a draft under a grant less than `60_000` ms old (clock skew) | Stops, and shows COMPONENTS.PREVIEW-4 status instead of looping |
| SDK refuses with `preview-grant-expired` a draft under an older grant | Requests a fresh grant, unless one is on its way already, and posts a draft with it |
| `issuePreviewGrant` fails, also when renewing | Shows COMPONENTS.PREVIEW-4 status, and asks for no grant until `workingContents` changes, `Reload` is pressed, or `previewURL` changes to another origin |
| Frame sends `select` for the current page | Checks `Object.hasOwn(workingContents.nodes, message.nodeUid)` and switches active node via shallow routing (COMPONENTS.COMPOSITION-19) |
| Active node changes in editor or tree, or the site accepts a draft | Posts `{ protocol: 'genoacms.preview.v1', kind: 'highlight', page, nodeUid }` to the frame |

A grant's age is the time since the browser received it, by the browser's monotonic clock or by its
wall clock, whichever says longer. The first may stand still while the computer sleeps, and the second
may be set back. Neither is ever compared with `issuedAt` or `expiresAt`, which the server's clock sets.
A refusal is judged by the grant the refused draft was posted with, also when a newer one is on its way.

A stopped editor drops the draft it holds. It answers no `ready`, posts nothing when the working copy
changes, and asks for no grant, until `Reload` or a preview URL of another origin starts it again. A
closed editor asks for no grant either.

Each draft shows the working copy as it was at one moment. An edit made while the lookups of a draft
run is in the next draft, never in part in this one.

If local tree assembly finds a slot below `minItems` (COMPONENTS.TREE-1) or an internal link to a missing page,
the editor reports `Preview unavailable: <reason>` (COMPONENTS.PREVIEW-4) and posts no broken draft.

#### COMPONENTS.PREVIEW-4 · What the editor says about the preview (`components/`)

Adds these rows to the status table:

| Case | Shown |
| :-- | :-- |
| Issuing or refreshing a grant fails, local tree validation fails (such as `pages/slot-under-minimum`), or clock skew causes `preview-grant-expired` on a fresh grant | `Preview unavailable: <reason>` |
| `Reload` is pressed, or `previewURL` changes to another origin | Nothing, until a draft fails or is answered |

#### COMPONENTS.PREVIEW-5 · The build record (`components/`)

As it stands, with this update: `built` is used by the Build button's unpublished-changes badge
(COMPONENTS.COMPOSITION-20); live preview always posts an initial draft regardless of `built` so `nodeUid` selection
works on built pages (COMPONENTS.PREVIEW-3).

### New statements

#### SDK.PREVIEW-4 · Delegated preview grant (`sdk.md`)

A preview grant is a signed envelope (`signing.md` SIGNING.ENVELOPE-1) of the type `genoacms.previewGrant.v1`,
signed by a subordinate key (`signing.md` SIGNING.REGISTRY-7). Its payload has exactly these six members:

```ts
interface PreviewGrant {
  page: string       // non-empty page name the grant is scoped to
  alg: 'ML-DSA-65'   // algorithm of the delegated ephemeral key
  keyId: string      // 16-char lowercase hex SHA-256 prefix of publicKey (signing.md SIGNING.ENVELOPE-4)
  publicKey: string  // canonical padded base64 of the raw 1952-byte ML-DSA-65 public key
  issuedAt: number   // non-negative safe integer, ms since Unix epoch
  expiresAt: number  // safe integer > issuedAt, at most issuedAt + 900_000
}
```

`verifier.previewGrant(candidate: unknown, now?: number): Promise<Verdict<VerifiedPreviewGrant>>`,
exported from `@genoacms/sdk/verify`, verifies the envelope (`signing.md` SIGNING.VERIFY-1, SIGNING.ENVELOPE-5, SIGNING.ENVELOPE-6) and
refuses with the first matching rule (`now` defaults to `Date.now()`). Base64 decoding checks
re-encoding equality so non-canonical trailing bits are refused.

| Case | Reason |
| :-- | :-- |
| The payload is not an object with those exact six members | `preview-grant-malformed: payload` |
| `page` is not a non-empty string | `preview-grant-malformed: page` |
| `alg` is not `'ML-DSA-65'` | `preview-grant-malformed: alg` |
| `publicKey` is not canonical padded base64 of 1952 bytes | `preview-grant-malformed: publicKey` |
| `keyId` does not equal the 16-char lowercase hex SHA-256 prefix of `publicKey` | `preview-grant-malformed: keyId` |
| `issuedAt` or `expiresAt` is not a non-negative safe integer, or `expiresAt <= issuedAt` | `preview-grant-malformed: lifetime` |
| `expiresAt - issuedAt > 900_000` | `preview-grant-ttl-exceeded` |
| `now >= expiresAt` | `preview-grant-expired` |

Verified grants are cached in memory keyed by the SHA-256 hex digest of the full grant envelope
(signature included), bounded to 32 entries (oldest evicted first). Before reusing a cached entry,
the verifier checks `now < cached.expiresAt` and verifies `cached.issuerKeyId` against the manifest
(respecting SDK.READ-4's 60,000 ms refresh and revocations).

`verifier.pageDraft(candidate, grant, now?)` verifies `grant` first, then verifies `candidate` as
`genoacms.pageDraft.v1` against `{ alg: grant.alg, publicKey }`, requiring
`candidate.keyId === grant.keyId` (`preview-grant-key-mismatch`), and refuses
`draft.name !== grant.page` with `preview-grant-wrong-page: '<name>'`.

#### SDK.PREVIEW-5 · Interactive node selection and highlight (`sdk.md`)

Published trees omit `nodeUid`, so production renders zero preview attributes. In preview drafts,
framework packages provide the active node's `nodeUid` in context with zero wrapper `<div>`
elements and zero extra component props:

```svelte
<!-- @genoacms/svelte -->
<script>
  import { useGenoaNode } from '@genoacms/svelte'
  const editable = useGenoaNode()
</script>
<section use:editable>...</section>
```

```tsx
// @genoacms/react
const attrs = useGenoaNode()
return <section {...attrs}>...</section>
```

```vue
<!-- @genoacms/vue -->
<script setup>
  const attrs = useGenoaNode()
</script>
<template><section v-bind="attrs">...</section></template>
```

Each package also exports `useGenoaNodeUid()` so non-HTML renderers (such as Threlte, React Three
Fiber, or TresJS) can read `nodeUid` and call `genoa.selectNode(page, nodeUid)` on 3D object clicks
without any HTML DOM element. Dynamic nodes stamp `data-genoa-node` directly on their host element.

While `genoa.preview({ origin })` (SDK.PREVIEW-2) is open, the channel attaches a capture-phase `click`
listener, `pointermove`, `scroll`/`resize` listeners, and a `MutationObserver` plus
`ResizeObserver`, maintaining two non-interactive `position: fixed` overlays (hover and selection).
Measuring a `[data-genoa-node]` element uses `getBoundingClientRect()`, descending through any
`display: contents` host (such as a dynamic node) with a `Range` fallback if empty.

| Event | Outcome |
| :-- | :-- |
| Pointer moves over an element inside `[data-genoa-node]` | Hover overlay frames the matched element's bounding rect |
| Capture-phase click inside `[data-genoa-node]` on a page with a shown draft | Calls `preventDefault()` and `stopPropagation()`, and posts `{ protocol: 'genoacms.preview.v1', kind: 'select', page, nodeUid }` to the parent |
| Component calls `genoa.selectNode(page, nodeUid)` while channel is open | Posts `{ protocol: 'genoacms.preview.v1', kind: 'select', page, nodeUid }` to the parent |
| Parent posts `highlight` for a shown page with `nodeUid` | Stores `nodeUid`, frames `[data-genoa-node="<nodeUid>"]` in the selection overlay, and scrolls it into view |
| Parent posts `highlight` for an unshown page, `nodeUid: null`, or unknown `nodeUid` | Clears selection overlay (unshown page ignored without error) |
| DOM mutates after an async/framework render, or layout resizes/scrolls | `MutationObserver`/`ResizeObserver` and scroll/resize listeners recompute the stored selection overlay |
| The preview channel closes | Disconnects observers and removes all listeners and both overlay elements |

### Scenario

**SDK.J-2c. Live delegated preview and click-to-select.** SDK.PREVIEW-1, SDK.PREVIEW-2, SDK.PREVIEW-3, SDK.PREVIEW-4, SDK.PREVIEW-5, COMPONENTS.PREVIEW-1,
COMPONENTS.PREVIEW-3.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Page editor (browser)
  participant C as CMS server
  participant S as SDK in preview frame
  A->>E: open page editor
  E->>E: generate ephemeral ML-DSA-65 keypair
  E->>C: issuePreviewGrant({ page, publicKey }) (COMPONENTS.PREVIEW-1)
  C-->>E: { grant (10m), publications, pageURLs, storageURLs }
  E->>S: postMessage({ kind: 'draft', id, draft, grant }) (SDK.PREVIEW-2, COMPONENTS.PREVIEW-3)
  S->>S: verify grant (cached) and draft signature, cache publications/docs (SDK.PREVIEW-4)
  S-->>A: render live draft, data-genoa-node set on the components' own elements (SDK.PREVIEW-5)
  A->>E: type in attribute (80 ms debounce)
  E->>S: postMessage({ kind: 'draft', id, draft, grant }) (0 network reads)
  A->>S: click Hero component in preview (capture phase)
  S->>E: postMessage({ kind: 'select', page, nodeUid }) (SDK.PREVIEW-5)
  E->>S: postMessage({ kind: 'highlight', page, nodeUid }) (SDK.PREVIEW-5)
```

## Non-goals

- Backward compatibility with SDK 0.3.0 server-signed drafts (explicit breaking release).
- Streaming tree diffs or patches over `postMessage`.
- Browser-side compilation of unpublished dynamic component source code.
- Inline `contenteditable` text editing inside the preview iframe.
- Adding `nodeUid` to published page trees (`genoacms.pageTree.v1`).

## Critique

**Pros**
- Live typing updates the preview with zero server round trips and zero publication or document refetches (beyond SDK.READ-4's 60 s manifest refresh) once cached.
- Single delegated preview verification path eliminates dual-clock ordering conflicts and removes server-side draft signing entirely.
- Stays 100% post-quantum (`ML-DSA-65`) using `@noble/post-quantum`, already present in both core and `@genoacms/sdk`, with zero secrets in consuming sites and zero production DOM overhead.
- Context-based element binding (`useGenoaNode` / `useGenoaNodeUid` + `genoa.selectNode`) emits zero wrapper `<div>` elements, staying completely safe in Three.js (Threlte, R3F, TresJS), `<svg>`, `<table>`, and strict CSS combinators.

**Cons & trade-offs**
- Breaking change for consuming sites on SDK 0.3.0: they must upgrade `@genoacms/sdk` and framework packages alongside core.
- Issuing a 10-minute grant under `pages:read` lets a read-only user sign local preview trees for that page for up to 10 minutes (surviving sign-out until expiry). Giving readers a shorter TTL was declined because `pages:read` can immediately request another grant.
- Browser-side tree assembly mirrors `COMPONENTS.TREE-3`, so future attribute types must be added to both server and browser builders.

**Blindspots & missed edge cases**
- If a client's system clock is more than 10 minutes ahead of the CMS server, `now >= expiresAt` refuses the grant. Timing refresh from receipt and halting refresh when a fresh grant returns `preview-grant-expired` prevents an infinite loop.
- When the computer's clock is set forward past a grant's end while the editor is open, the site refuses the grant and the editor renews it once. The site refuses the new one too, and the preview stops and says why.
- A renewal that fails, such as right after a computer wakes without a network, shows `Preview unavailable`. Nothing asks again until the next edit, `Reload` or change of origin.
- If a component is republished in another tab while the editor is open, `publications` keeps the pin current at grant issuance until the next 9-minute refresh or Reload click.
- Reusing a cached grant MUST check `now < cached.expiresAt` and manifest revocation of `cached.issuerKeyId` (respecting `SDK.READ-4` 60 s refresh). Keying on the full envelope SHA-256 digest (signature included) prevents unverified grants from colliding.
- `fromBase64` in the SDK must verify canonical re-encoding equality (`btoa` round trip) so non-canonical trailing bits cannot pass `SDK.PREVIEW-4`.
- All drafts, grants, and working trees passed to `postMessage` MUST be plain non-proxied objects (`$state.raw` or snapshot clones) because Svelte 5 `$state` proxies throw `DataCloneError`.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Core signing & grant issuance

- Add `'genoacms.previewGrant.v1'` to `DOCUMENT_TYPES` in `packages/core/src/lib/script/signing/envelope.ts`.
- Remove `packages/core/src/lib/script/components/page/draft.server.ts` and `draft.server.test.ts`; remove `signUserPageDraft` from `user.server.ts` and `permissionMatrix.ts`.
- Create `packages/core/src/lib/script/components/page/preview/grant.server.ts`:

```ts
const PREVIEW_GRANT_DOCUMENT: DocumentType = 'genoacms.previewGrant.v1'
const PREVIEW_GRANT_TTL_MS = 10 * 60_000

async function signPreviewGrant (
  page: PageEntry,
  publicKeyBase64: string,
  readHeader?: ComponentHeaderReader,
  now?: () => number
): Promise<PreviewGrantContext>
```

- Update `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.ts`: replace `savedPageDraft` with `issuePreviewGrant`, `resolvePreviewComponentPin`, `resolvePreviewLinkURL`, and `resolvePreviewStorageURL`.
- `PreviewFrame.svelte` stamps each grant on receipt with `{ running: performance.now(), wall: Date.now() }`. `ageOf(grant)` is the larger of the two times elapsed since, and both renewal and freshness use it.
- `PreviewFrame.svelte` keeps the grant of the last posted draft in `postedGrant`, and judges a refusal by it. `startAgain` runs for each new channel: it drops the grant after a stop, and otherwise sets its renewal timer again.
- `draftFor` takes `workingContents` and the headers once, before its lookups, and builds the draft from them.
- `EditorChannel` gains `halted(reason: string): void`, which drops the held draft and reports `unavailable`.
- Create `packages/core/src/lib/script/components/page/absentPage.ts` with `isAbsentPage(cause)` and `ofExistingPage(name, read)`, which throws `pages/no-such-page` for an absent page.
- `signPreviewGrant` leaves a linked page out of `pageURLs` only when `isAbsentPage` says so, and rethrows every other failure.
- `clientDraft.ts` reads `publications`, `pageURLs` and `storageURLs` through `Object.hasOwn`.
- Register `issueUserPreviewGrant`, `resolveUserPreviewComponentPin`, `resolveUserPreviewLinkURL`, and `resolveUserPreviewStorageURL` in `packages/core/evidence/permissionMatrix.ts` and `permissionMatrix.test.ts`.

### Browser-side live tree builder & ephemeral ML-DSA-65 signer

Create `packages/core/src/lib/script/components/page/preview/clientDraft.ts`:

```ts
interface EphemeralPreviewSigner {
  readonly keyId: string
  readonly publicKeyBase64: string
  signDraft: (pageName: string, root: ReadablePageNode, signedAt?: number) => SignedEnvelope
}

function createEphemeralPreviewSigner (): EphemeralPreviewSigner
async function buildClientReadableTree (
  contents: PageContents,
  headers: ReadonlyMap<string, ComponentHeader>,
  context: Pick<PreviewGrantContext, 'publications' | 'pageURLs' | 'storageURLs'>
): Promise<ReadablePageNode>
```

`storageURLs` keys use `JSON.stringify([bucket, name])`. `signDraft` hashes RFC 8785 JCS bytes via `canonicalize` + `@noble/hashes/sha2.js` (`sha256`) and signs with `ml_dsa65.sign`.

### SDK verification, publication/document caching, and inspector

- In `packages/sdk/src/verify/envelope.ts`: enforce canonical base64 round-trip equality in `fromBase64`.
- Create `packages/sdk/src/verify/previewGrant.ts` with `PREVIEW_GRANT_DOCUMENT`, `MAX_PREVIEW_GRANT_TTL_MS = 900_000`, `readPreviewGrant`.
- In `packages/sdk/src/verify/pageTree.ts`: accept optional non-empty string `nodeUid` in `readNode(candidate, { allowNodeUid })`, returning `node-uid-invalid` for non-empty violations and `node-uid-unexpected` when `allowNodeUid` is `false` (`readPageTree`).
- In `packages/sdk/src/verify/client.ts`:
  - Add `previewGrant(candidate, now?)` with 32-entry FIFO cache keyed by SHA-256 hex digest of full envelope (`digest({ alg, keyId, type, payload, signature })`) and manifest revocation check via `#manifest.listing(cached.issuerKeyId)`.
  - Update `pageDraft(candidate, grant, now?)` to require `grant`.
  - Add bounded verified-publication cache inside `Verifier` (keyed by `${uid}/${publicationId}`, checking issuer key revocation via `#manifest.listing(issuerKeyId)` before returning).
- Create `packages/sdk/src/preview/inspect.ts`:
  - `collectLayoutBoxes(wrapper: Element): Element[]` recursively descends through elements whose `getComputedStyle(el).display === 'contents'`.
  - `unionRect(wrapper: Element): DOMRect | undefined` computes the union rect of `collectLayoutBoxes(wrapper)`, falling back to `document.createRange().selectNodeContents(wrapper)` when empty.
  - Maintains two `position: fixed; pointer-events: none; z-index: 2147483647` overlay divs (hover + selection), capture-phase `click`, `pointermove`, `scroll` (capture), `resize`, `MutationObserver` (childList + subtree), and `ResizeObserver` (on observed layout boxes, debounced via `requestAnimationFrame`).
- In `packages/sdk/src/preview/channel.ts`, `accept.ts`, `board.ts`, `hoist.ts`: pass `grant`, cache resolved documents per open channel session, wire `Inspector`, handle `highlight` and emit `select`.
- In `packages/svelte/src/context.ts`, `Node.svelte`, `DynamicNode.svelte`, `index.ts`: provide reactive `() => node.nodeUid` getter in node context; export `useGenoaNode()` (reads context during component init and returns a Svelte action setting/removing `data-genoa-node` via `$effect`) and `useGenoaNodeUid()`. `DynamicNode.svelte` sets `data-genoa-node={node.nodeUid}` on its host element when present.
- In `packages/react/src/context.ts`, `Node.tsx`, `DynamicNode.tsx`, `index.ts`: provide `node.nodeUid` in React context; export `useGenoaNode()` (returns `{ 'data-genoa-node': uid }` or `{}`) and `useGenoaNodeUid()`. `DynamicNode.tsx` sets `data-genoa-node={node.nodeUid}` on its host element when present.
- In `packages/vue/src/context.ts`, `Node.ts`, `DynamicNode.ts`, `index.ts`: provide computed `node.nodeUid` via Vue `provide`; export `useGenoaNode()` (returns `ComputedRef<Record<string, string>>`) and `useGenoaNodeUid()`. `DynamicNode.ts` sets `data-genoa-node` on its host element when present.
- In `packages/sdk/src/execute/render.ts`: when `node.nodeUid !== undefined` and the rendered result is a DOM `Element`, call `element.setAttribute('data-genoa-node', node.nodeUid)`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/signing/envelope.ts` | Register `'genoacms.previewGrant.v1'` in `DOCUMENT_TYPES`. |
| `packages/core/src/lib/script/components/page/draft.server.ts` | Delete (replaced by `preview/grant.server.ts`). |
| `packages/core/src/lib/script/components/page/draft.server.test.ts` | Delete (replaced by `preview/grant.server.test.ts`). |
| `packages/core/src/lib/script/components/page/preview/grant.server.ts` | New `signPreviewGrant` issuing 10-minute `genoacms.previewGrant.v1` + lookup context. |
| `packages/core/src/lib/script/components/page/absentPage.ts` | **Audit amendment.** New `isAbsentPage` and `ofExistingPage`, shared by the grant and the link lookup (COMPONENTS.F-46). |
| `packages/core/src/lib/script/components/page/preview/clientDraft.ts` | New browser `createEphemeralPreviewSigner` (`ML-DSA-65`) and `buildClientReadableTree` with `nodeUid`. |
| `packages/core/src/lib/script/components/page/preview/channel.ts` | Require `grant` on `draft`, add `onselect` handler, `highlight(nodeUid)` sender, and `halted(reason)` (COMPONENTS.F-43). |
| `packages/core/src/lib/script/components/page/user.server.ts` | Replace `signUserPageDraft` with `issueUserPreviewGrant`, `resolveUserPreviewComponentPin`, `resolveUserPreviewLinkURL`, `resolveUserPreviewStorageURL`. |
| `packages/core/evidence/permissionMatrix.ts` | Replace `signUserPageDraft` with the four new preview service exports. |
| `packages/core/evidence/permissionMatrix.test.ts` | Update permission matrix expectations for preview services. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.svelte` | Wire `PreviewFrame` to live `workingContents`, `select` shallow navigation, and `highlight` updates. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.ts` | Replace `savedPageDraft` with `issuePreviewGrant`, `resolvePreviewComponentPin`, `resolvePreviewLinkURL`, `resolvePreviewStorageURL`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/editorState.svelte.ts` | Expose non-proxied `workingContents` and `componentSchemas` for live preview assembly. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.svelte` | Acquire/refresh 10m grant by its age on two clocks, post debounced live drafts, handle `select`/`highlight`, add Desktop/Tablet/Mobile presets, free-resize drag handle, and Reload. |
| `packages/sdk/src/verify/envelope.ts` | Enforce canonical base64 re-encoding check in `fromBase64`. |
| `packages/sdk/src/verify/previewGrant.ts` | New `PREVIEW_GRANT_DOCUMENT` and `readPreviewGrant`. |
| `packages/sdk/src/verify/pageTree.ts` | Support optional `nodeUid` in `readNode`; refuse `nodeUid` on `readPageTree` (`node-uid-unexpected`). |
| `packages/sdk/src/verify/pageDraft.ts` | Allow `nodeUid` via `readNode(payload.root, { allowNodeUid: true })`. |
| `packages/sdk/src/verify/client.ts` | Add `previewGrant`, require `grant` in `pageDraft`, add envelope-digest grant cache and verified-publication cache. |
| `packages/sdk/src/verify/index.ts` | Export `PREVIEW_GRANT_DOCUMENT`, `PreviewGrant`, `VerifiedPreviewGrant`. |
| `packages/sdk/src/execute/resolve.ts` | Propagate optional `nodeUid` onto `ResolvedNodeBase`. |
| `packages/sdk/src/execute/render.ts` | Set `data-genoa-node` directly on rendered `Element` when `node.nodeUid` is present (no wrapper `<div>`). |
| `packages/sdk/src/preview/inspect.ts` | New capture-phase click/hover selector, `getBoundingClientRect` + `display: contents` fallback measurement, and dual overlays. |
| `packages/sdk/src/preview/accept.ts` | Require `grant` and cache resolved documents for the channel session. |
| `packages/sdk/src/preview/board.ts` | Notify channel/inspector after showing a draft so selection overlays recompute. |
| `packages/sdk/src/preview/channel.ts` | Update `PreviewMessage` (`grant` required, add `select`/`highlight`), expose `select(page, nodeUid)`, wire `attachPreviewInspector`. |
| `packages/sdk/src/hoist.ts` | Add `selectNode(page, nodeUid)` on `Genoa`, wire preview channel document cache and inspector lifecycle. |
| `packages/svelte/src/context.ts` | Add node-UID context provider, `useGenoaNode` action hook, and `useGenoaNodeUid`. |
| `packages/svelte/src/Node.svelte` | Provide reactive `() => node.nodeUid` in node context (zero wrapper `<div>`). |
| `packages/svelte/src/DynamicNode.svelte` | Set `data-genoa-node={node.nodeUid}` on host element when present. |
| `packages/svelte/src/index.ts` | Export `useGenoaNode` and `useGenoaNodeUid`. |
| `packages/react/src/context.ts` | Add `NodeUidContext`, `useGenoaNode`, and `useGenoaNodeUid`. |
| `packages/react/src/Node.tsx` | Wrap child in `NodeUidContext.Provider` with `value={node.nodeUid}` (zero wrapper `<div>`). |
| `packages/react/src/DynamicNode.tsx` | Set `data-genoa-node={node.nodeUid}` on host element when present. |
| `packages/react/src/index.ts` | Export `useGenoaNode` and `useGenoaNodeUid`. |
| `packages/vue/src/context.ts` | Add node-UID injection key, `useGenoaNode`, and `useGenoaNodeUid`. |
| `packages/vue/src/Node.ts` | Provide reactive `nodeUid` via `provide` (zero wrapper `<div>`). |
| `packages/vue/src/DynamicNode.ts` | Set `data-genoa-node` on host element when present. |
| `packages/vue/src/index.ts` | Export `useGenoaNode` and `useGenoaNodeUid`. |
| `packages/svelte/package.json` | Bump `@genoacms/sdk` peer dependency range to the breaking SDK release. |
| `packages/react/package.json` | Bump `@genoacms/sdk` peer dependency range to the breaking SDK release. |
| `packages/vue/package.json` | Bump `@genoacms/sdk` peer dependency range to the breaking SDK release. |
| `packages/sdk/README.md` | Document delegated preview grant contract, `useGenoaNode`, and `genoa.selectNode`. |
| `packages/sdk/WRAPPERS.md` | Document node-UID context binding for custom framework renderers. |
| `packages/docs/src/routes/guide/consumer/+page.md` | Update consumer preview guide for breaking SDK preview release and `useGenoaNode`. |
| `packages/sdk/src/verify/previewGrant.test.ts` | Unit tests for `SDK.PREVIEW-4` grant validation, canonical base64, envelope-digest cache, revocation, and delegated `pageDraft`. |
| `packages/sdk/src/verify/pageTree.test.ts` | Unit tests for `nodeUid` (`SDK.READ-2`, `node-uid-invalid`, `node-uid-unexpected`). |
| `packages/sdk/src/verify/pageDraft.test.ts` | Update existing draft tests for required `grant` and `nodeUid`. |
| `packages/sdk/src/execute/resolve.test.ts` | Verify `nodeUid` propagation (`SDK.RESOLVE-1`). |
| `packages/sdk/src/execute/render.test.ts` | Verify `data-genoa-node` stamped directly on rendered `Element` only when `nodeUid` is present (`SDK.RENDER-1`). |
| `packages/sdk/src/preview/channel.test.ts` | Unit tests for delegated drafts, publication/doc caching (0 reads on 2nd draft), capture-phase `select`, `genoa.selectNode`, `highlight`, and cleanup (`SDK.PREVIEW-2`, `SDK.PREVIEW-3`, `SDK.PREVIEW-5`). |
| `packages/svelte/src/page.test.ts` | Verify `useGenoaNode` action and `useGenoaNodeUid` emit zero wrapper `<div>`s and set `data-genoa-node` only in preview (`SDK.FRAMEWORK-1`, `SDK.FRAMEWORK-2`, `SDK.PREVIEW-5`). |
| `packages/react/src/page.test.tsx` | Verify `useGenoaNode` and `useGenoaNodeUid` emit zero wrapper `<div>`s and set `data-genoa-node` only in preview (`SDK.FRAMEWORK-1`, `SDK.FRAMEWORK-2`, `SDK.PREVIEW-5`). |
| `packages/vue/src/page.test.ts` | Verify `useGenoaNode` and `useGenoaNodeUid` emit zero wrapper `<div>`s and set `data-genoa-node` only in preview (`SDK.FRAMEWORK-1`, `SDK.FRAMEWORK-2`, `SDK.PREVIEW-5`). |
| `packages/core/src/lib/script/components/page/preview/grant.server.test.ts` | Unit tests for `signPreviewGrant` (`COMPONENTS.PREVIEW-1`, `COMPONENTS.COMPOSITION-10`). |
| `packages/core/src/lib/script/components/page/preview/clientDraft.browser.test.ts` | Browser tests (real DOMPurify) for ephemeral `ML-DSA-65` signing interop with SDK `verifier.pageDraft` and `buildClientReadableTree` (`COMPONENTS.PREVIEW-3`). |
| `packages/core/src/lib/script/components/page/preview/channel.test.ts` | Unit tests for `grant`, `select` (`Object.hasOwn`), and `highlight` (`COMPONENTS.PREVIEW-3`, `COMPONENTS.PREVIEW-4`). |
| `packages/core/src/lib/script/components/page/user.server.test.ts` | Update tests replacing `signUserPageDraft` with `issueUserPreviewGrant` and lookup helpers. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.test.ts` | Update tests for `issuePreviewGrant`, `resolvePreviewLinkURL`, and `resolvePreviewStorageURL`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts` | Browser tests for debounced live typing, local-receipt refresh, clock-skew stop, viewport presets, Reload, and `select`/`highlight`. |
| `packages/core/e2e/previewSite.ts` | Extend preview test fixture to record `grant`, handle `highlight`, and emit `select` clicks. |
| `packages/core/e2e/preview.test.ts` | Update E2E tests for `SDK.J-2c`: live typing preview without save, click-to-select, highlight, and viewport presets. |
| `.changeset/live-delegated-preview.md` | Changeset for `@genoacms/sdk`, `@genoacms/svelte`, `@genoacms/react`, `@genoacms/vue`, and `@genoacms/core` breaking preview update. |

## Tests

### `packages/sdk/src/verify/previewGrant.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PREVIEW-4, SIGNING.ENVELOPE-1: verifier.previewGrant validates ML-DSA-65 grant, canonical base64, keyId, and 900s TTL ceiling` | Valid grant plus mutations for payload shape, `page`, `alg`, non-canonical base64, wrong length, `keyId`, `lifetime`, and `>900_000 ms` TTL | `verifier.previewGrant` runs on each | Valid grant passes; each mutation returns its exact `SDK.PREVIEW-4` reason |
| `SDK.PREVIEW-4, SDK.PREVIEW-1: verifier.pageDraft requires grant and refuses expired, wrong-page, or mismatched-key drafts` | Valid grant for `home` and drafts for `home`, `about`, another key, expired `now`, and missing grant | `verifier.pageDraft(draft, grant, now)` | Accepts valid `home` draft; refuses missing/expired/wrong-page/mismatched-key drafts |
| `SDK.PREVIEW-4: grant cache keys on full envelope digest and invalidates when issuer key is revoked` | Verified cached grant, tampered-signature copy with same `keyId`, and refreshed manifest revoking issuer | `verifier.pageDraft` runs for tampered grant and after revocation | Tampered grant fails signature check; revoked issuer fails with `key-unresolvable` |

### `packages/sdk/src/verify/pageTree.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.READ-2: readPageTree refuses nodeUid while draft readNode accepts non-empty nodeUid` | Nodes with absent `nodeUid`, `'n-1'`, `''`, and `123` | `readPageTree` and `readNode(..., { allowNodeUid: true })` run | `readPageTree` refuses `'n-1'` with `node-uid-unexpected`; draft `readNode` accepts `'n-1'` and refuses `''`/`123` with `node-uid-invalid` |

### `packages/sdk/src/preview/channel.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PREVIEW-2, SDK.PREVIEW-3, SDK.PREVIEW-4: second live draft makes zero storage or document resolver reads` | An open channel with spy `Source` and document resolver | Parent posts two delegated drafts with different headings | Second draft renders and answers `accepted` with 0 additional publication or document reads |
| `SDK.PREVIEW-5: capture-phase click posts select before component handler` | An open channel with a `<button>` inside `[data-genoa-node="hero-1"]` | User clicks the `<button>` | Component click handler does not fire and parent receives `{ kind: 'select', page, nodeUid: 'hero-1' }` |
| `SDK.PREVIEW-5: highlight descends through nested display:contents boxes, survives draft remount, and cleans up on close` | Wrapper containing nested `display: contents` child with mocked non-zero `getBoundingClientRect` | Parent posts `highlight`, posts a second draft, then closes channel | Selection overlay frames inner child rect after both drafts and disappears on close |

### `packages/svelte/src/page.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.PREVIEW-5: Svelte useGenoaNode action sets data-genoa-node only in preview with zero wrapper divs` | Published and draft prebuilt nodes using `use:editable` | `<GenoaPage>` renders each | Published render has zero `data-genoa-node` attributes; draft render stamps `data-genoa-node` directly on the element with no extra wrapper |

### `packages/react/src/page.test.tsx` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.PREVIEW-5: React useGenoaNode sets data-genoa-node only in preview with zero wrapper divs` | Published and draft prebuilt nodes spreading `useGenoaNode()` | `<GenoaPage>` renders each | Published render has zero `data-genoa-node` attributes; draft render stamps `data-genoa-node` directly on the element with no extra wrapper |

### `packages/vue/src/page.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.PREVIEW-5: Vue useGenoaNode sets data-genoa-node only in preview with zero wrapper divs` | Published and draft prebuilt nodes binding `useGenoaNode()` | `<GenoaPage>` renders each | Published render has zero `data-genoa-node` attributes; draft render stamps `data-genoa-node` directly on the element with no extra wrapper |

### `packages/core/src/lib/script/components/page/preview/grant.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: signPreviewGrant signs 10m grant with lookup maps and rejects bad keys or missing pages` | A page with published component, internal link, and storage file | `signPreviewGrant` runs with valid 1952-byte key vs bad base64; `issueUserPreviewGrant` runs without `pages:read` | Returns 10m grant plus `publications`, `pageURLs`, `storageURLs` (JSON pair keys); rejects bad key with `pages/invalid-preview-key` and missing permission with denial |
| `COMPONENTS.PREVIEW-1: a linked page that does not exist is left out of the lookups` | A page linking to `about` and to `ghost`, which has no entry | `signPreviewGrant` runs | `pageURLs` holds `about` alone |
| `COMPONENTS.PREVIEW-1: a linked page without a preview URL is in the lookups, with an empty one` | A page linking to `plain`, whose `previewURL` is `''` | `issueUserPreviewGrant` runs | `pageURLs` is `{ plain: '' }` |
| `COMPONENTS.PREVIEW-1: a linked page that cannot be read fails the grant` | A page linking to `about`, whose entry storage refuses to give | `issueUserPreviewGrant` runs | Rejects with the storage failure |
| `COMPONENTS.PREVIEW-1: a key in another spelling of the same bytes is refused` | A valid key with a line break, a leading space, no padding, or in the URL alphabet | `issueUserPreviewGrant` runs with each | Each rejects with `pages/invalid-preview-key` |

### `packages/core/src/lib/script/components/page/preview/channel.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a halted channel says why and answers no ready` | An open channel holding a posted draft | `halted('preview-grant-expired')`, then the frame sends `ready` | Status is `unavailable` with that reason, and nothing is posted |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-1: looking up a page that does not exist answers 404 and names it` | No entry named `ghost` | `resolvePreviewLinkURL('ghost')`, and `issuePreviewGrant` for `ghost` | Each rejects with status 404 and `No page named "ghost"` |

### `packages/core/src/lib/script/components/page/preview/clientDraft.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-3, SDK.PREVIEW-4: browser ephemeral ML-DSA-65 signer produces drafts verified by SDK Verifier` | A server-signed `PreviewGrant` for an ephemeral key | `buildClientReadableTree` + `signer.signDraft` then SDK `verifier.pageDraft(draft, grant)` | SDK accepts draft, preserves `nodeUid`, sanitizes markdown, and passes `documentReference` verbatim |
| `COMPONENTS.PREVIEW-1: a page or component named like an object member is looked up, not taken from the record` | A node of a component `constructor`, linking to a page `constructor`, neither in the lookups | `unresolvedReferences` and `buildClientReadableTree` run | Both names are unresolved, and the link's URL is `''` |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3: live typing posts debounced draft, presets resize, and select switches node` | Mounted `PreviewFrame` with active grant | Working text changes, Mobile preset clicked, and frame posts `select` | Debounced draft posts without server call, width sets `375px`, and node switches |
| `COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: clock-skew expiry on fresh grant halts refresh loop` | Mounted `PreviewFrame` after fresh grant issue | Frame answers `refused` with `preview-grant-expired` | Shows `Preview unavailable: preview-grant-expired` and makes no further `issuePreviewGrant` calls |
| `COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a browser clock ahead of the server does not loop over fresh grants` | Browser clock 11 minutes ahead of the grant's `issuedAt` | Frame answers every draft `refused` with `preview-grant-expired` | Shows `Preview unavailable: preview-grant-expired` after one `issuePreviewGrant` call |
| `COMPONENTS.PREVIEW-3: a grant is refreshed by the time since it was received` | Browser clock an hour ahead of the grant's `issuedAt` | 539 s pass, then 2 s more | One `issuePreviewGrant` call after 539 s, two after 541 s |
| `COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a stored link to a page that does not exist reports Preview unavailable` | A link to `ghost`, absent from `pageURLs`, whose lookup fails | The working copy gets the link | Shows `Preview unavailable:` with the lookup's message and posts no draft |
| `COMPONENTS.PREVIEW-3: a grant that ran out while the computer slept is renewed` | A posted draft, then 11 minutes on the wall clock alone | The site refuses it with `preview-grant-expired` | A draft is posted with a second grant, and nothing says `Preview unavailable` |
| `COMPONENTS.PREVIEW-3: an old grant is renewed also when the wall clock was set back` | A posted draft, then 11 minutes on the monotonic clock, the wall clock an hour back | The site refuses it with `preview-grant-expired` | A draft is posted with a second grant |
| `COMPONENTS.PREVIEW-3: a grant is renewed a minute before its own end, and a draft posted with the new one` | A grant that lives 300 s | 239 s pass, then 2 s more | One grant after 239 s. After 241 s a second one, and a draft posted with it |
| `COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: after a renewal that failed, no grant is asked for until Reload` | A grant that lives 600 s, whose renewal fails with `storage is down` | 1200 s pass, then `Reload` is pressed | `Preview unavailable: storage is down` and no third request, then a third request, a draft and nothing shown |
| `COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3: a reloaded frame keeps the grant, and its renewal` | An open preview | `Reload` is pressed, the frame sends `ready`, then 540 s pass | `ready` is answered under the first grant. A second grant follows, and a draft posted with it |
| `COMPONENTS.PREVIEW-3: a draft refused while a new grant is on its way does not stop the preview` | A grant 541 s old, whose renewal is not answered yet | The site refuses the last draft as expired, then the new grant arrives | No third grant is asked for, a draft is posted under the second, and nothing says `Preview unavailable` |
| `COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a stopped preview posts nothing more, until Reload starts it with a new grant` | A preview stopped by a refusal of a new grant | The frame sends `ready` and the text changes, then `Reload` is pressed | Nothing is posted or asked before `Reload`. After it, a draft is posted under a second grant |
| `COMPONENTS.PREVIEW-3: an editor closed while its grant is on the way asks for no other` | A grant not answered yet | The editor closes, then the grant arrives | No timer is left |
| `COMPONENTS.PREVIEW-3: a change is posted 80 ms after the last one` | An open preview | Text changes twice, 79 ms apart | Nothing is posted for 79 ms after the second change, and one draft with the second text at 80 ms |
| `COMPONENTS.PREVIEW-3: each draft is signed later than the one before it, also when the clock stands still` | A wall clock that stands still | Two changes are posted | The second `signedAt` is larger |
| `COMPONENTS.PREVIEW-3: an older draft that becomes ready or fails after a newer one is dropped` | Three edits, each waiting for a link lookup | The last lookup answers first, then the first answers and the second fails | Only the last draft is posted, and no failure is shown |
| `COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-3: a link typed while an older draft waits is never posted without its URL` | A draft waiting for the lookup of `slow` | A link to `ghost` is typed, then `slow` answers | `Preview unavailable` names `ghost`, and no posted draft holds an empty link |
| `COMPONENTS.PREVIEW-3: an editor opened without a preview URL highlights the shown node once it has one` | An editor opened with `previewURL: ''` | The URL is set, then another node is shown | `highlight` is posted with that node |
| `COMPONENTS.PREVIEW-2: the edge can be dragged to 16 px less than the area below the toolbar, and no further` | An area 600 px wide, and the `Mobile` preset | The handle is dragged 4500 px to the right | The frame is 584 px wide |

### `packages/core/e2e/preview.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.J-2c, COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3, SDK.PREVIEW-5: live typing updates preview before save, click selects node, presets resize` | Framed preview fixture | Author types without clicking Save, clicks component in preview, switches to Tablet preset | Preview receives live delegated draft with `grant`, click switches active node, and frame resizes to `768px` |

## Steps

1. Baseline: record current test counts across `@genoacms/sdk`, `@genoacms/svelte`, `@genoacms/react`, `@genoacms/vue`, and `@genoacms/core`.
2. Tests: write the unit, browser, and e2e tests above from Specification as expected failures and commit before the code.
3. Implementation: register `genoacms.previewGrant.v1` in core, implement SDK `SDK.PREVIEW-4`, `SDK.PREVIEW-5`, publication/document caching, and framework wrappers, then replace core `draft.server.ts` with `grant.server.ts`, `clientDraft.ts`, live `PreviewFrame`, and docs updates; remove expected-failure markers without altering assertions.
4. Run Verification, update `docs/architecture/signing.md`, `docs/architecture/sdk.md`, and `docs/architecture/components/` to current (removing `State: new (RFC-0072)`), and set `status: auditing` with `commits`.
5. Audit: run a falsification audit on every added/changed statement and scenario `SDK.J-2c`; fix any findings by amending this RFC, then set `status: implemented` with `audit`.

## Verification

```bash
pnpm --filter @genoacms/sdk --filter @genoacms/svelte --filter @genoacms/react --filter @genoacms/vue run build
# expected: 0 errors

pnpm --filter @genoacms/sdk --filter @genoacms/svelte --filter @genoacms/react --filter @genoacms/vue run test
# expected: all tests pass

pnpm --filter @genoacms/core run test:unit
# expected: all unit and browser tests pass

pnpm --filter @genoacms/core run check
# expected: 0 errors, 0 warnings

pnpm --filter @genoacms/core run lint
# expected: 0 errors

GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/preview.test.ts
# expected: all e2e tests pass

pnpm run docs:check
# expected: 0 error(s)
```

Run a falsification audit on each statement added or changed, and a scenario audit on `SDK.J-2c`
(WORKFLOW §6.3), by an agent that did not write the code. Record the audit as a Verification entry
and name it in `audit`. Until the audit finds nothing open, this RFC stays `auditing` and its
findings are fixed by amending it (WORKFLOW §8.2).
