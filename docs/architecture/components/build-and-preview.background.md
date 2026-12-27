---
type: background
---

# Building and previewing a composition: background

Why [`build-and-preview.md`](build-and-preview.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-10

**A composition pins a publication for every node, of either kind, and states the kind (TREE-2).**
A node carries the component's `uid`, the `publicationId` current when the composition was built, and its
`type`.
*Why:* a composition must not change because a component was edited after the composition was built. A prebuilt
component publishes its signed description, so it has a publication to pin too, and inferring the
kind from the absence of a pin would let whoever can write the bucket decide it.
*Cost:* a composition shows a component's new version only after the composition is built again.

### D-13

**The published tree holds resolved values, keyed by attribute name (TREE-3).** Markdown
becomes sanitized HTML, links and files become URLs, slots become nested nodes, at build time.
*Why:* a consumer renders without reaching back into the CMS or its storage.
*Cost:* a value that depends on another object (a linked composition's preview URL, a file's public URL)
is fixed until the composition is built again. Attribute names have to be unique in a component (CATALOG-5).

### D-17

**Slot `minItems` is enforced at composition build, not on node creation (TREE-1).** Creating a node still starts with empty slots so authors can populate and reorder drafts incrementally; `build` refuses any composition holding a node whose slot has fewer children than its header's `minItems`.
*Why:* F-25. Rejecting empty slots at creation would make inserting a parent node impossible when `minItems >= 1`; checking at build guarantees no published composition violates the component's contract.
*Cost:* an author can save a draft whose slot is under-filled and discovers the violation when building.

### D-23

**The tree carries references, not documents (TREE-5).** Building does
not read the referenced documents, nor check that they exist.
*Why:* a document is the site's own data (`collections.md`), and the site reads it where it lives,
so a changed document shows without rebuilding the composition. Building stays independent of the
databases and of the builder's collection permissions.
*Cost:* the consuming site gives the SDK a resolver for each collection its compositions reference
([`sdk.md`](../sdk.md) SDK.RESOLVE-3), and a verified tree does not prove that the documents it references
exist.

### D-32

**"Differs from its publication" compares entries, through a record the
build writes (PREVIEW-3, PREVIEW-5).** Nothing recorded which entry a build used: the tree carries no mark of
it (TREE-1), the delivery record is deleted once delivered, and `composition.build` names only the composition. So
every build records the digest of the contents it built:

```json
{ "contentsDigest": "3f0c…a91e" }
```

The draft's answer compares it with the digest of the entry's contents now. A composition never built, or
whose record is absent or unreadable, differs. The record is removed before the tree is written,
and written after it.
*Why:* the author decided that a saved change is what differs. Comparing digests reads one small
object, where comparing trees would read and verify the published tree on every draft. Removing the
record first means a build that fails halfway leaves none, which counts as differing.
*Cost:* a component published again since the last build, a changed header, or a linked composition's
changed preview URL does not count as a difference, though a build would publish it. The record is
not signed: whoever can write the bucket can make the opening draft be sent or withheld, and nothing
more. A composition built before RFC-0069 has no record, so it differs until it is built again.

### D-34

**The channel is bound to the frame's window and to the preview URL's
origin (PREVIEW-3).** The editor posts only to the frame's window, with that origin as the target, and
reads only messages from that window and origin.
*Why:* a draft is a signed document with no expiry (`sdk.md` SDK.D-14). Any other receiver could keep it,
and any other sender could answer for the site.
*Cost:* a site that redirects to another origin, `www.` included, is not previewed until the preview
URL names where it lands.

### D-36

**The editor shows only the answer to the latest draft it posted (PREVIEW-4).**
*Why:* the site refuses an earlier draft as superseded when a later one wins, which says nothing about
what it shows.
*Cost:* a refusal of an earlier draft for another reason is not shown.

### D-43

**Live preview replaces server-signed drafts with 10-minute delegated `ML-DSA-65` grants (PREVIEW-1, PREVIEW-3).** Breaking change: `savedPageDraft` is removed. On composition open, the browser generates an ephemeral `ML-DSA-65` keypair and requests a 10-minute `genoacms.previewGrant.v1` envelope (`compositions:read`) plus initial lookup maps (`publications`, `compositionURLs`, `storageURLs`); any missing pin, link URL, or storage URL introduced while editing is resolved on demand via small `compositions:read` queries and cached. Edits build `ReadableCompositionNode` locally (`marked` + browser `DOMPurify`), sign `genoacms.compositionDraft.v1`, and post `{ draft, grant }` debounced 80 ms.
*Why:* Eliminates server round trips during live editing and removes dual-clock conflicts by keeping one preview signing path; `documentReference` passes through verbatim (TREE-5), and a shorter TTL for read-only users adds no real restriction since `compositions:read` can request another grant.
*Cost:* Breaking for sites on SDK 0.3.0; any `compositions:read` user can sign local preview trees for that composition for up to 10 minutes (surviving sign-out until expiry, bounded by CMS-origin iframe check and published component pins); grant refresh is timed from local receipt to prevent clock-skew loops.

### D-44

**Live preview always posts an initial draft with `nodeUid` for bidirectional selection (PREVIEW-3, PREVIEW-5, `sdk.md` SDK.PREVIEW-5).** Even when `built` is `true`, the editor posts a locally-signed draft on composition open and on `ready` so every node carries `nodeUid` for click-to-select and highlight, while published trees never carry `nodeUid`.
*Why:* If built compositions skipped the initial draft, click-to-select would not work until the author made an edit.
*Cost:* Framing a built composition always renders the initial draft once on load.

### D-45

**Responsive viewport presets and drag resizing adjust the preview frame without altering the preview protocol (PREVIEW-2).** The editor toolbar offers Desktop (100%), Tablet (768px), and Mobile (375px) width presets, a drag handle on the preview box edge for free pixel resizing, and a frame reload control (PREVIEW-3).
*Why:* Lets authors verify responsive layouts directly beside the node editor with no SDK changes.
*Cost:* Small toolbar addition above the preview frame.

### D-31

Superseded by D-43.

**A draft is the tree building would write now, built on the server from
the stored entry (PREVIEW-1).**

```ts
{ alg: 'ML-DSA-65', keyId, signature, type: 'genoacms.compositionDraft.v1',
  payload: { draft: true, name: 'home', signedAt: 1797206400000, root } }   // root: TREE-2
```

The request names the composition and nothing else, and nothing is stored.
*Why:* the site then shows what building would publish, each node pinning its component's current
publication, so only published component code runs (U-21). Nothing a client sends is signed.
*Cost:* every save builds the tree again: the headers, the pointers, the linked entries and the
public URLs are read again, and the draft is signed.

### D-33

Superseded by D-44.

**After a save, the draft is sent even when it equals the publication
(PREVIEW-3).**
*Why:* the site keeps the draft it was given until another replaces it (`sdk.md` SDK.PREVIEW-3). Undoing back
to the published state, or building, must show that state.
*Cost:* the site resolves a draft equal to the composition it has published.

### D-47

**Markdown on a composition keeps inline styles, and loses `style` and `form` elements (TREE-3).** RFC-0091.
*Why:* F-51. Both act beyond the text they stand in: one restyles the page, the other sends what a visitor types elsewhere.
Inline styles are how authors colour a word, and taking them away would cost more than it saves.
*Cost:* an inline `position: fixed` can still cover the page. It runs no code, and it takes the permission to publish a composition.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-10 | *History.* **A `richText` attribute always publishes `''` (TREE-3).** The type is offered and stored, and its value is dropped at build. | fixed, RFC-0059 (`dcf00bcd`) |
| F-22 | *History.* **A built page is attributed to no one (TREE-1).** The tree decides which publication of each component a visitor runs and with which values, and building it requires `pages:content_edit` and `pages:publish` (COMPOSITION-10), yet the signed tree carries neither who built it nor when, and building again replaces the previous tree. A publication names its publisher (PUBLICATION-4), so the code a visitor runs is attributable, while the choice to run it on a page and the values it runs with are not, and no earlier tree remains to show what was served before. F-13 records the wider absence of an edit record. Found 2026-11-13 by reading TREE-1 against PUBLICATION-4. | fixed, RFC-0052 (`70476dcd`, auditing; stays open without a logging provider per `activity.md` ACTIVITY.U-11) |
| F-40 | *History.* **After a computer slept for longer than a grant lives, the preview stopped.** Breaks PREVIEW-3. The grant's age came from `performance.now()` alone, which may stand still during sleep. The site refused the draft as expired, and the editor took the grant for a new one. Found 2026-12-25 by S-5, in the first fix of F-50, before it was committed. | fixed by amending RFC-0072: the longer of two clocks counts |
| F-41 | *History.* **After `Reload`, the grant was not renewed again before it expired, and a stopped preview started only with the grant the site had refused.** Breaks PREVIEW-2 and PREVIEW-3. Closing the channel cleared the renewal timer, and the new channel took over the grant without setting it. Found 2026-12-25 by S-5. | fixed by amending RFC-0072 |
| F-42 | *History.* **A draft refused while a new grant was on its way stopped the preview.** Breaks PREVIEW-3. The refusal was judged by the grant being fetched, which is always new, and not by the one the draft was posted with. Found 2026-12-25 by S-5. | fixed by amending RFC-0072 |
| F-43 | *History.* **A stopped preview went on answering `ready`.** Breaks PREVIEW-3. It kept its draft, and posted it again with the grant the site had just refused. Found 2026-12-25 by S-5. | fixed by amending RFC-0072: stopping drops the draft |
| F-44 | *History.* **A draft could show a link without its URL.** Breaks PREVIEW-1. The lookups ran for the working copy as it was, and the draft was then built from the working copy as it had become, so a link typed in between was posted as `''`. Found 2026-12-25 while writing the tests of F-40 to F-43. | fixed by amending RFC-0072: a draft is built from one state |
| F-45 | *History.* **An editor opened without a preview URL did not highlight the next node shown after a URL was set.** Breaks PREVIEW-3. Found 2026-12-25 while writing the tests of F-40 to F-43. | fixed by amending RFC-0072 |
| F-46 | *History.* **A linked page that storage failed to give was previewed as an empty link.** Breaks PREVIEW-1. Every failed read of a linked page was taken for a page without a preview URL, and later for one that does not exist, so an outage was hidden. The lookup of a page that does not exist named its storage object instead of the page. Found 2026-12-25 by S-5. | fixed by amending RFC-0072: only an absent page is left out, and any other failure fails the grant |
| F-47 | *History.* **A link to a page named like a member of every object, such as `constructor`, was never looked up.** Breaks PREVIEW-1. The browser found the inherited member in `pageURLs` and took it for the URL. Found 2026-12-25 by S-5. | fixed by amending RFC-0072 |
| F-50 | *History.* **With a browser clock more than 10 minutes ahead of the server's, the editor asked for grants without end.** Breaks PREVIEW-3. It compared its own clock with `issuedAt` and `expiresAt`, so it took every new grant for an old one. Corrected before S-5. | fixed by amending RFC-0072: a grant's age is measured in the browser alone |
| F-51 | *History.* **A content editor can restyle or hide a visitor's whole page, or put a form on it that sends elsewhere.** Breaks nothing stated: TREE-3 says only that a `markdown` value is sanitized by DOMPurify. With its default settings, DOMPurify keeps `<style>` inside other content and `<form>` with any `action`, and Markdown lets both through. A dynamic component may not build a `style` for this very reason (SDK.D-18). Found 2026-12-25 by the check of the Liquid adapter's draft, and reproduced on the sanitizer alone, not on a page. | fixed, RFC-0091 (`8c07fd36`) |
