---
type: rfc
number: 72
title: Live delegated preview and interactive node selection
status: auditing
commits: [2f8b37a6, 52b315c8, 49a3a8b9, 1bf468cb]
audit: []
depends: [68, 69, 70, 71]
architecture: [architecture/signing.md, architecture/sdk.md, architecture/components.md]
changes: [ENV-1 editorial, INI-1 compatible, TRD-2 compatible, RSL-1 compatible, RND-1 compatible, FWK-1 compatible, FWK-2 compatible, PRV-1 breaking, PRV-2 breaking, PRV-3 breaking, PRV-4 added, PRV-5 added, PGE-10 compatible, PGE-19 compatible, DRF-1 breaking, DRF-2 compatible, DRF-3 breaking, DRF-4 compatible, DRF-5 compatible]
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

Implements `signing.md` YU9 (delegated preview grants), `sdk.md` FU10 (delegated preview
verification and interactive selection), and `components.md` NU24 (browser-side live preview and
responsive viewports), with YD16, FD25, FD26, FD27, FD28, ND43, ND44, and ND45.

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

This RFC adds PRV-4 (delegated preview grant) and PRV-5 (interactive node selection and highlight)
to `sdk.md`, plus scenario FJ2c (and updates `components.md` NJ9a and NJ9b when implemented). It
amends ENV-1 (the envelope) in `signing.md`. In `sdk.md`, it amends INI-1 (hoisting), TRD-2
(reading a page tree), RSL-1 (resolving a page), RND-1 (rendering a page), FWK-1 (framework
registration), and FWK-2 (`<GenoaPage>` and `<Children>`). It also amends PRV-1 (a signed page
draft), PRV-2 (the preview channel), and PRV-3 (showing a draft). In `components.md`, it amends
PGE-10 (page permissions), PGE-19 (working draft), DRF-1 (preview grant), DRF-2 (preview frame),
DRF-3 (sending drafts), DRF-4 (preview status), and DRF-5 (build record).

### Amended statements

#### ENV-1 · The envelope (`signing.md`)

Editorial: lists `genoacms.previewGrant.v1` among the document type examples signed by a
subordinate `ML-DSA-65` key (`signing.md` REG-7). No algorithm or envelope rule changes.

#### INI-1 · Hoisting the SDK (`sdk.md`)

Adds `selectNode: (page: string, nodeUid: string) => void` to `Genoa` (PRV-5, interactive node
selection). Calling it posts a `select` message when a preview channel is open and is a no-op
otherwise.

#### TRD-2 · Reading a page tree (`sdk.md`)

`ReadablePageNode` gains an optional `nodeUid?: string` member. In the ordered refusal table, right
after `node-half-pinned`, `readNode` checks `nodeUid`:

| Rule | Reason |
| :-- | :-- |
| `nodeUid` is absent, or a non-empty string when allowed (drafts only) | `node-uid-invalid` when present and not a non-empty string |
| Published tree (`readPageTree` / `genoacms.pageTree.v1`) has `nodeUid` | `node-uid-unexpected` |

#### RSL-1 · Resolving a page (`sdk.md`)

`ResolvedNodeBase` gains an optional `nodeUid?: string` copied verbatim from
`ReadablePageNode.nodeUid` when present, and omitted when absent.

#### RND-1 · Rendering a page (`sdk.md`)

When a resolved node carries `nodeUid` and its rendered result is a DOM `Element`, `genoa.render`
sets `data-genoa-node="<nodeUid>"` directly on that element without adding any wrapper `<div>`.
When `nodeUid` is absent, no attribute is added.

#### FWK-1 · Registering a framework's components (`sdk.md`)

Adds context helpers exported from each framework package (`useGenoaNode` and `useGenoaNodeUid`) as
specified in PRV-5 (interactive node selection and highlight).

#### FWK-2 · `<GenoaPage>` and `<Children>` (`sdk.md`)

Adds one row to the rendering outcomes table:

| Case | Outcome |
| :-- | :-- |
| A resolved node carries `nodeUid` (preview drafts only) | Framework `Node` provides `nodeUid` in node context with zero wrapper `<div>` elements; `useGenoaNode` stamps `data-genoa-node` directly on the chosen element, and `DynamicNode` sets it on its host element |

#### PRV-1 · A signed page draft (`sdk.md`)

Breaking: replaces server-signed draft verification with delegated verification through PRV-4
(delegated preview grant). `root` is the working page tree assembled by the editor (carrying
`nodeUid` on each node), and a draft's validity is bounded by its accompanying grant's `expiresAt`
(superseding FU9 and FD14's "no expiry" rule).

`verifier.pageDraft(candidate: unknown, grant: unknown, now?: number): Promise<Verdict<PageDraft>>`
requires `grant` and refuses drafts without a valid grant.

#### PRV-2 · The preview channel (`sdk.md`)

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

A `highlight` message from the parent window with matching `origin` is handled by PRV-5
(interactive node selection and highlight).

#### PRV-3 · Showing a draft (`sdk.md`)

Breaking: passes `message.grant` into `verifier.pageDraft(message.draft, message.grant)`. A refusal
from PRV-4 (delegated preview grant) returns `refused` with that reason and leaves the shown page
unchanged.

To keep live typing free of publication and document reads (beyond TRD-4's 60,000 ms manifest
refresh), `Verifier` caches immutable verified publications in memory (invalidating if the manifest
revokes a publication's signing key). The open preview channel also caches successful document
reads by `(collection, id)` until the channel closes, never caching failed reads. After each
accepted draft renders, PRV-5's observers recompute any active selection overlay.

#### PGE-10 · Page permissions (`components.md`)

Replaces `obtaining a draft of the saved page` with:

| Operation | Permission |
| :-- | :-- |
| issuing a delegated preview grant and lookup context, DRF-1 | `pages:read` alone |
| resolving preview URLs for newly picked internal links or storage resources, DRF-1 | `pages:read` alone |

#### PGE-19 · Page editor remote commands and unified working draft (`components.md`)

As it stands, with `workingContents` feeding live browser-side preview assembly (DRF-3) directly so
saving no longer triggers any server preview draft request.

#### DRF-1 · A draft of the saved page (`components.md`)

Breaking: replaces server-signed `savedPageDraft` with delegated preview grant issuance:

```ts
interface PreviewGrantContext {
  grant: SignedEnvelope          // genoacms.previewGrant.v1, 10-minute lifetime
  issuedAt: number
  expiresAt: number
  publications: Record<string, { type: 'prebuilt' | 'dynamic', uid?: string, publicationId?: string }>
  pageURLs: Record<string, string>      // pageName -> previewURL for internal links
  storageURLs: Record<string, string>   // JSON.stringify([bucket, name]) -> publicURL
}
```

Issuing a grant validates `pages:read`, verifies `page` names an openable entry, and verifies
`publicKey` is canonical padded base64 of a 1952-byte `ML-DSA-65` public key; invalid keys fail
with 400 `pages/invalid-preview-key`. The server derives `keyId` (`signing.md` ENV-4), sets
`expiresAt = issuedAt + 600_000`, signs `genoacms.previewGrant.v1` with the current subordinate key
(`signing.md` REG-7), writes nothing to storage, records no activity, and returns
`PreviewGrantContext`.

Three read-only lookup queries (`resolvePreviewComponentPin`, `resolvePreviewLinkURL`, and
`resolvePreviewStorageURL`, all `pages:read`) resolve missing pins, links, or storage URLs before
building a draft. This covers added, pasted, and redone nodes. `documentReference` values pass
through verbatim (TRE-5).

#### DRF-2 · The preview frame (`components.md`)

Adds a compact toolbar above the preview iframe when framed:

| Control | Behavior |
| :-- | :-- |
| Viewport preset (`Desktop`, `Tablet`, `Mobile`) | Sets preview container width to `100%` (default), `768px`, or `375px` centered |
| Preview resize handle | Drags preview container edge freely in pixels (min `280px`), showing current width in the toolbar |
| Reload preview | Reloads the iframe at `previewURL`; on `ready`, ensures a valid grant before re-signing and posting |

#### DRF-3 · Sending drafts (`components.md`)

Breaking: replaces server-signed draft sending with live browser-signed drafting whenever a framed
`previewURL` is set:

| When | The editor |
| :-- | :-- |
| Page opens with a framed `previewURL` | Generates an ephemeral `ML-DSA-65` keypair in memory, calls `issuePreviewGrant`, and posts an initial locally-signed draft (even when `built` is `true`, so click-to-select works immediately) |
| `workingContents` changes (typing or tree edit) | Resolves missing lookup keys, rebuilds `ReadablePageNode` locally with `nodeUid`, checks `minItems`, signs, and posts `{ draft, grant }` (`80 ms` debounce on typing, immediate on tree edits) |
| Frame sends `ready` for the current page | Refreshes the grant if locally expired, re-signs the current working tree, posts `draft`, and re-posts `highlight` for the active node |
| Local receipt timer reaches `receivedAt + (expiresAt - issuedAt) - 60_000` | Silently requests a fresh grant for the ephemeral public key; if the SDK refuses a fresh grant with `preview-grant-expired` (clock skew), stops refreshing and shows DRF-4 status instead of looping |
| Frame sends `select` for the current page | Checks `Object.hasOwn(workingContents.nodes, message.nodeUid)` and switches active node via shallow routing (PGE-19) |
| Active node changes in editor or tree | Posts `{ protocol: 'genoacms.preview.v1', kind: 'highlight', page, nodeUid }` to the frame |

If local tree assembly finds a slot below `minItems` (TRE-1) or an internal link to a missing page,
the editor reports `Preview unavailable: <reason>` (DRF-4) and posts no broken draft.

#### DRF-4 · What the editor says about the preview (`components.md`)

Adds one row to the status table:

| Case | Shown |
| :-- | :-- |
| Issuing or refreshing a grant fails, local tree validation fails (such as `pages/slot-under-minimum`), or clock skew causes `preview-grant-expired` on a fresh grant | `Preview unavailable: <reason>` |

#### DRF-5 · The build record (`components.md`)

As it stands, with this update: `built` is used by the Build button's unpublished-changes badge
(PGE-20); live preview always posts an initial draft regardless of `built` so `nodeUid` selection
works on built pages (DRF-3).

### New statements

#### PRV-4 · Delegated preview grant (`sdk.md`)

A preview grant is a signed envelope (`signing.md` ENV-1) of the type `genoacms.previewGrant.v1`,
signed by a subordinate key (`signing.md` REG-7). Its payload has exactly these six members:

```ts
interface PreviewGrant {
  page: string       // non-empty page name the grant is scoped to
  alg: 'ML-DSA-65'   // algorithm of the delegated ephemeral key
  keyId: string      // 16-char lowercase hex SHA-256 prefix of publicKey (signing.md ENV-4)
  publicKey: string  // canonical padded base64 of the raw 1952-byte ML-DSA-65 public key
  issuedAt: number   // non-negative safe integer, ms since Unix epoch
  expiresAt: number  // safe integer > issuedAt, at most issuedAt + 900_000
}
```

`verifier.previewGrant(candidate: unknown, now?: number): Promise<Verdict<VerifiedPreviewGrant>>`,
exported from `@genoacms/sdk/verify`, verifies the envelope (`signing.md` VFY-1, ENV-5, ENV-6) and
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
(respecting TRD-4's 60,000 ms refresh and revocations).

`verifier.pageDraft(candidate, grant, now?)` verifies `grant` first, then verifies `candidate` as
`genoacms.pageDraft.v1` against `{ alg: grant.alg, publicKey }`, requiring
`candidate.keyId === grant.keyId` (`preview-grant-key-mismatch`), and refuses
`draft.name !== grant.page` with `preview-grant-wrong-page: '<name>'`.

#### PRV-5 · Interactive node selection and highlight (`sdk.md`)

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

While `genoa.preview({ origin })` (PRV-2) is open, the channel attaches a capture-phase `click`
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

**FJ2c. Live delegated preview and click-to-select.** PRV-1, PRV-2, PRV-3, PRV-4, PRV-5, DRF-1,
DRF-3.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Page editor (browser)
  participant C as CMS server
  participant S as SDK in preview frame
  A->>E: open page editor
  E->>E: generate ephemeral ML-DSA-65 keypair
  E->>C: issuePreviewGrant({ page, publicKey }) (DRF-1)
  C-->>E: { grant (10m), publications, pageURLs, storageURLs }
  E->>S: postMessage({ kind: 'draft', id, draft, grant }) (PRV-2, DRF-3)
  S->>S: verify grant (cached) and draft signature, cache publications/docs (PRV-4)
  S-->>A: render live draft with data-genoa-node wrappers (PRV-5)
  A->>E: type in attribute (80 ms debounce)
  E->>S: postMessage({ kind: 'draft', id, draft, grant }) (0 network reads)
  A->>S: click Hero component in preview (capture phase)
  S->>E: postMessage({ kind: 'select', page, nodeUid }) (PRV-5)
  E->>S: postMessage({ kind: 'highlight', page, nodeUid }) (PRV-5)
```

## Non-goals

- Backward compatibility with SDK 0.3.0 server-signed drafts (explicit breaking release).
- Streaming tree diffs or patches over `postMessage`.
- Browser-side compilation of unpublished dynamic component source code.
- Inline `contenteditable` text editing inside the preview iframe.
- Adding `nodeUid` to published page trees (`genoacms.pageTree.v1`).

## Critique

**Pros**
- Live typing updates the preview with zero server round trips and zero publication or document refetches (beyond TRD-4's 60 s manifest refresh) once cached.
- Single delegated preview verification path eliminates dual-clock ordering conflicts and removes server-side draft signing entirely.
- Stays 100% post-quantum (`ML-DSA-65`) using `@noble/post-quantum`, already present in both core and `@genoacms/sdk`, with zero secrets in consuming sites and zero production DOM overhead.
- Context-based element binding (`useGenoaNode` / `useGenoaNodeUid` + `genoa.selectNode`) emits zero wrapper `<div>` elements, staying completely safe in Three.js (Threlte, R3F, TresJS), `<svg>`, `<table>`, and strict CSS combinators.

**Cons & trade-offs**
- Breaking change for consuming sites on SDK 0.3.0: they must upgrade `@genoacms/sdk` and framework packages alongside core.
- Issuing a 10-minute grant under `pages:read` lets a read-only user sign local preview trees for that page for up to 10 minutes (surviving sign-out until expiry). Giving readers a shorter TTL was declined because `pages:read` can immediately request another grant.
- Browser-side tree assembly mirrors `TRE-3`, so future attribute types must be added to both server and browser builders.

**Blindspots & missed edge cases**
- If a client's system clock is more than 10 minutes ahead of the CMS server, `now >= expiresAt` refuses the grant. Timing refresh from receipt and halting refresh when a fresh grant returns `preview-grant-expired` prevents an infinite loop.
- If a component is republished in another tab while the editor is open, `publications` keeps the pin current at grant issuance until the next 9-minute refresh or Reload click.
- Reusing a cached grant MUST check `now < cached.expiresAt` and manifest revocation of `cached.issuerKeyId` (respecting `TRD-4` 60 s refresh). Keying on the full envelope SHA-256 digest (signature included) prevents unverified grants from colliding.
- `fromBase64` in the SDK must verify canonical re-encoding equality (`btoa` round trip) so non-canonical trailing bits cannot pass `PRV-4`.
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
| `packages/core/src/lib/script/components/page/preview/clientDraft.ts` | New browser `createEphemeralPreviewSigner` (`ML-DSA-65`) and `buildClientReadableTree` with `nodeUid`. |
| `packages/core/src/lib/script/components/page/preview/channel.ts` | Require `grant` on `draft`, add `onselect` handler and `highlight(nodeUid)` sender. |
| `packages/core/src/lib/script/components/page/user.server.ts` | Replace `signUserPageDraft` with `issueUserPreviewGrant`, `resolveUserPreviewComponentPin`, `resolveUserPreviewLinkURL`, `resolveUserPreviewStorageURL`. |
| `packages/core/evidence/permissionMatrix.ts` | Replace `signUserPageDraft` with the four new preview service exports. |
| `packages/core/evidence/permissionMatrix.test.ts` | Update permission matrix expectations for preview services. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/+layout.svelte` | Wire `PreviewFrame` to live `workingContents`, `select` shallow navigation, and `highlight` updates. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.ts` | Replace `savedPageDraft` with `issuePreviewGrant`, `resolvePreviewComponentPin`, `resolvePreviewLinkURL`, `resolvePreviewStorageURL`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/editorState.svelte.ts` | Expose non-proxied `workingContents` and `componentSchemas` for live preview assembly. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.svelte` | Acquire/refresh 10m grant on local receipt timer, post debounced live drafts, handle `select`/`highlight`, add Desktop/Tablet/Mobile presets, free-resize drag handle, and Reload. |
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
| `packages/sdk/src/verify/previewGrant.test.ts` | Unit tests for `PRV-4` grant validation, canonical base64, envelope-digest cache, revocation, and delegated `pageDraft`. |
| `packages/sdk/src/verify/pageTree.test.ts` | Unit tests for `nodeUid` (`TRD-2`, `node-uid-invalid`, `node-uid-unexpected`). |
| `packages/sdk/src/verify/pageDraft.test.ts` | Update existing draft tests for required `grant` and `nodeUid`. |
| `packages/sdk/src/execute/resolve.test.ts` | Verify `nodeUid` propagation (`RSL-1`). |
| `packages/sdk/src/execute/render.test.ts` | Verify `data-genoa-node` stamped directly on rendered `Element` only when `nodeUid` is present (`RND-1`). |
| `packages/sdk/src/preview/channel.test.ts` | Unit tests for delegated drafts, publication/doc caching (0 reads on 2nd draft), capture-phase `select`, `genoa.selectNode`, `highlight`, and cleanup (`PRV-2`, `PRV-3`, `PRV-5`). |
| `packages/svelte/src/page.test.ts` | Verify `useGenoaNode` action and `useGenoaNodeUid` emit zero wrapper `<div>`s and set `data-genoa-node` only in preview (`FWK-1`, `FWK-2`, `PRV-5`). |
| `packages/react/src/page.test.tsx` | Verify `useGenoaNode` and `useGenoaNodeUid` emit zero wrapper `<div>`s and set `data-genoa-node` only in preview (`FWK-1`, `FWK-2`, `PRV-5`). |
| `packages/vue/src/page.test.ts` | Verify `useGenoaNode` and `useGenoaNodeUid` emit zero wrapper `<div>`s and set `data-genoa-node` only in preview (`FWK-1`, `FWK-2`, `PRV-5`). |
| `packages/core/src/lib/script/components/page/preview/grant.server.test.ts` | Unit tests for `signPreviewGrant` (`DRF-1`, `PGE-10`). |
| `packages/core/src/lib/script/components/page/preview/clientDraft.browser.test.ts` | Browser tests (real DOMPurify) for ephemeral `ML-DSA-65` signing interop with SDK `verifier.pageDraft` and `buildClientReadableTree` (`DRF-3`). |
| `packages/core/src/lib/script/components/page/preview/channel.test.ts` | Unit tests for `grant`, `select` (`Object.hasOwn`), and `highlight` (`DRF-3`, `DRF-4`). |
| `packages/core/src/lib/script/components/page/user.server.test.ts` | Update tests replacing `signUserPageDraft` with `issueUserPreviewGrant` and lookup helpers. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/draft.remote.test.ts` | Update tests for `issuePreviewGrant`, `resolvePreviewLinkURL`, and `resolvePreviewStorageURL`. |
| `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts` | Browser tests for debounced live typing, local-receipt refresh, clock-skew stop, viewport presets, Reload, and `select`/`highlight`. |
| `packages/core/e2e/previewSite.ts` | Extend preview test fixture to record `grant`, handle `highlight`, and emit `select` clicks. |
| `packages/core/e2e/preview.test.ts` | Update E2E tests for `FJ2c`: live typing preview without save, click-to-select, highlight, and viewport presets. |
| `.changeset/live-delegated-preview.md` | Changeset for `@genoacms/sdk`, `@genoacms/svelte`, `@genoacms/react`, `@genoacms/vue`, and `@genoacms/core` breaking preview update. |

## Tests

### `packages/sdk/src/verify/previewGrant.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PRV-4, ENV-1: verifier.previewGrant validates ML-DSA-65 grant, canonical base64, keyId, and 900s TTL ceiling` | Valid grant plus mutations for payload shape, `page`, `alg`, non-canonical base64, wrong length, `keyId`, `lifetime`, and `>900_000 ms` TTL | `verifier.previewGrant` runs on each | Valid grant passes; each mutation returns its exact `PRV-4` reason |
| `PRV-4, PRV-1: verifier.pageDraft requires grant and refuses expired, wrong-page, or mismatched-key drafts` | Valid grant for `home` and drafts for `home`, `about`, another key, expired `now`, and missing grant | `verifier.pageDraft(draft, grant, now)` | Accepts valid `home` draft; refuses missing/expired/wrong-page/mismatched-key drafts |
| `PRV-4: grant cache keys on full envelope digest and invalidates when issuer key is revoked` | Verified cached grant, tampered-signature copy with same `keyId`, and refreshed manifest revoking issuer | `verifier.pageDraft` runs for tampered grant and after revocation | Tampered grant fails signature check; revoked issuer fails with `key-unresolvable` |

### `packages/sdk/src/verify/pageTree.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `TRD-2: readPageTree refuses nodeUid while draft readNode accepts non-empty nodeUid` | Nodes with absent `nodeUid`, `'n-1'`, `''`, and `123` | `readPageTree` and `readNode(..., { allowNodeUid: true })` run | `readPageTree` refuses `'n-1'` with `node-uid-unexpected`; draft `readNode` accepts `'n-1'` and refuses `''`/`123` with `node-uid-invalid` |

### `packages/sdk/src/preview/channel.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `PRV-2, PRV-3, PRV-4: second live draft makes zero storage or document resolver reads` | An open channel with spy `Source` and document resolver | Parent posts two delegated drafts with different headings | Second draft renders and answers `accepted` with 0 additional publication or document reads |
| `PRV-5: capture-phase click posts select before component handler` | An open channel with a `<button>` inside `[data-genoa-node="hero-1"]` | User clicks the `<button>` | Component click handler does not fire and parent receives `{ kind: 'select', page, nodeUid: 'hero-1' }` |
| `PRV-5: highlight descends through nested display:contents boxes, survives draft remount, and cleans up on close` | Wrapper containing nested `display: contents` child with mocked non-zero `getBoundingClientRect` | Parent posts `highlight`, posts a second draft, then closes channel | Selection overlay frames inner child rect after both drafts and disappears on close |

### `packages/svelte/src/page.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `FWK-1, FWK-2, PRV-5: Svelte useGenoaNode action sets data-genoa-node only in preview with zero wrapper divs` | Published and draft prebuilt nodes using `use:editable` | `<GenoaPage>` renders each | Published render has zero `data-genoa-node` attributes; draft render stamps `data-genoa-node` directly on the element with no extra wrapper |

### `packages/react/src/page.test.tsx` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `FWK-1, FWK-2, PRV-5: React useGenoaNode sets data-genoa-node only in preview with zero wrapper divs` | Published and draft prebuilt nodes spreading `useGenoaNode()` | `<GenoaPage>` renders each | Published render has zero `data-genoa-node` attributes; draft render stamps `data-genoa-node` directly on the element with no extra wrapper |

### `packages/vue/src/page.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `FWK-1, FWK-2, PRV-5: Vue useGenoaNode sets data-genoa-node only in preview with zero wrapper divs` | Published and draft prebuilt nodes binding `useGenoaNode()` | `<GenoaPage>` renders each | Published render has zero `data-genoa-node` attributes; draft render stamps `data-genoa-node` directly on the element with no extra wrapper |

### `packages/core/src/lib/script/components/page/preview/grant.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `DRF-1, PGE-10: signPreviewGrant signs 10m grant with lookup maps and rejects bad keys or missing pages` | A page with published component, internal link, and storage file | `signPreviewGrant` runs with valid 1952-byte key vs bad base64; `issueUserPreviewGrant` runs without `pages:read` | Returns 10m grant plus `publications`, `pageURLs`, `storageURLs` (JSON pair keys); rejects bad key with `pages/invalid-preview-key` and missing permission with denial |

### `packages/core/src/lib/script/components/page/preview/clientDraft.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `DRF-3, PRV-4: browser ephemeral ML-DSA-65 signer produces drafts verified by SDK Verifier` | A server-signed `PreviewGrant` for an ephemeral key | `buildClientReadableTree` + `signer.signDraft` then SDK `verifier.pageDraft(draft, grant)` | SDK accepts draft, preserves `nodeUid`, sanitizes markdown, and passes `documentReference` verbatim |

### `packages/core/src/routes/(admin)/components/pages/[pageName]/PreviewFrame.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `DRF-2, DRF-3: live typing posts debounced draft, presets resize, and select switches node` | Mounted `PreviewFrame` with active grant | Working text changes, Mobile preset clicked, and frame posts `select` | Debounced draft posts without server call, width sets `375px`, and node switches |
| `DRF-3, DRF-4: clock-skew expiry on fresh grant halts refresh loop` | Mounted `PreviewFrame` after fresh grant issue | Frame answers `refused` with `preview-grant-expired` | Shows `Preview unavailable: preview-grant-expired` and makes no further `issuePreviewGrant` calls |

### `packages/core/e2e/preview.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `FJ2c, DRF-2, DRF-3, PRV-5: live typing updates preview before save, click selects node, presets resize` | Framed preview fixture | Author types without clicking Save, clicks component in preview, switches to Tablet preset | Preview receives live delegated draft with `grant`, click switches active node, and frame resizes to `768px` |

## Steps

1. Baseline: record current test counts across `@genoacms/sdk`, `@genoacms/svelte`, `@genoacms/react`, `@genoacms/vue`, and `@genoacms/core`.
2. Tests: write the unit, browser, and e2e tests above from Specification as expected failures and commit before the code.
3. Implementation: register `genoacms.previewGrant.v1` in core, implement SDK `PRV-4`, `PRV-5`, publication/document caching, and framework wrappers, then replace core `draft.server.ts` with `grant.server.ts`, `clientDraft.ts`, live `PreviewFrame`, and docs updates; remove expected-failure markers without altering assertions.
4. Run Verification, update `docs/architecture/signing.md`, `docs/architecture/sdk.md`, and `docs/architecture/components.md` to current (removing `State: new (RFC-0072)`), and set `status: auditing` with `commits`.
5. Audit: run a falsification audit on every added/changed statement and scenario `FJ2c`; fix any findings by amending this RFC, then set `status: implemented` with `audit`.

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

Run a falsification audit on each statement added or changed, and a scenario audit on `FJ2c`
(WORKFLOW §6.3), by an agent that did not write the code. Record the audit as a Verification entry
and name it in `audit`. Until the audit finds nothing open, this RFC stays `auditing` and its
findings are fixed by amending it (WORKFLOW §8.2).
