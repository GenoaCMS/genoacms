---
type: background
---

# Consumer SDK: background

Why [`sdk.md`](sdk.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**Verifying and rendering are separate halves (READ-1).** `@genoacms/sdk/verify` holds
everything that fetches and verifies; the root adds resolution and rendering.
*Why:* verifying is portable and rendering is not: a `web-esmodule` bundle needs an ES module host,
and rendering needs a DOM. A consumer that only wants a verdict ships no executor.
*Cost:* two entry points to keep apart.

### D-2

**A fault in the documents fails the composition; a fault in a component's code is contained (RESOLVE-1, RENDER-1).** A publication that is absent, does not verify, is not the one pinned, or lacks a value
refuses the whole composition. A component that throws, trips a guard or returns no node is left out, and
its parent renders without it. A component inside a framework's own tree is the framework's (D-16).
*Why:* a fault in a signed document is tampering or two signed documents disagreeing, and a composition
that degrades around it would look ordinary. A fault in code that verified is the author's bug in
one node.
*Cost:* one bad publication anywhere hides the whole composition.

### D-3

**Each publication is fetched and verified once, and all at once (RESOLVE-1).** Every pin of a
tree is requested before any node is resolved, and nodes of one publication share it.
*Why:* a composition is one wave of fetches, not one per node or per depth.
*Cost:* a composition that fails early may already have requested publications it then discards.

### D-4

**The site resolves documents, one resolver per collection (RESOLVE-3).**
The SDK holds no database access; the site gives `documents`, a callback per collection name, when it
hoists the SDK (INIT-1).
*Why:* a document is the site's own data, read where it lives (`components/` COMPONENTS.D-23), and each
collection may live in another database.
*Cost:* a site registers a resolver for every collection its compositions reference.

### D-5

**A missing resolver refuses the composition; a missing document is left out (RESOLVE-3).**
*Why:* a missing resolver is a site not given what the composition is built from, as a missing prebuilt
component is (RESOLVE-2), and is refused for the same reason. A missing document is a deletion the CMS
allows (`components/` COMPONENTS.U-16), so a composition has to survive it.
*Cost:* a component may receive fewer documents than its attribute's `minItems`.

### D-6

**Initialization fails when the key manifest cannot be trusted (INIT-1).** `hoistGenoa` reads and verifies the manifest before it answers, and rejects when it cannot.
*Why:* the CMS and its bucket are not trusted, and every document is verified against the manifest:
a site that cannot verify the manifest can verify nothing, and should learn it when it starts, not
once per composition.
*Cost:* a site whose bucket is unreachable while it starts fails to start, and retrying is the
site's to do.

### D-7

**A site configures the SDK once, and reads a composition in one call (U-4).** Before RFC-0067, a site hoisted the
SDK, read and checked a tree, then passed its prebuilt components and grants at every render:

```ts
const genoa = await hoistGenoa({ rootPublicKey, storage, documents })
const tree = await genoa.pageTree('home')              // undefined when no page is published
if (tree === undefined || !tree.valid) return refuse(tree)
const rendered = await genoa.render(tree.value, {
  components: { Hero: (title, image) => hero(title, image) },   // positional values
  passthrough
})
if (rendered.ok) main.append(rendered.value)          // rendered.failures: contained component faults
```

A site now configures everything in one place, and a composition is one result:

```ts
const genoa = await hoistGenoa({
  rootPublicKey, storage,
  documents: { authors: id => db.authors.get(id) },
  components: svelte({ Hero, Gallery }),
  grants: { fetch: true, passthrough: { locale } }
})
const composition = await genoa.composition('home')     // read, verify, resolve
if (!composition.ok) return refuse(composition)        // composition.kind: 'absent' | 'refused' | 'unreachable'
const rendered = await genoa.render(composition)   // or <GenoaComposition {composition} /> in a framework package
if (rendered.ok) main.append(rendered.value)
```

*Why:* every site wrote the same steps and handled four failure shapes, and the components and grants
never change between compositions.
A composition is plain data (U-8): a server can read it and send it to a browser that renders it. A hoist
that only reads compositions takes no `components`, and one that only renders takes no `storage`. A refusal says which kind it is, so a site can answer
404 for `absent`, and 503 for `unreachable`. Only failures the SDK recognises are answered that way
(RESOLVE-4). Any other error rejects, so a bug in the site's code is not reported as an outage.

```ts
await genoa.render(composition, { passthrough: { locale: request.locale } })   // optional, merged over the hoisted one
```

*Cost:* `resolvePage` and `renderPage` stop being entry points, while `Verifier` stays in
`@genoacms/sdk/verify` (U-8). Grants other than `passthrough` cannot differ per render. A `Source` or
a resolver that throws its own errors makes the read reject until it throws `UnreachableError`.

### D-8

**Values arrive by prop name, not by position (U-5).** A prebuilt component no longer receives
its values in attribute order:

```ts
// before: the site repeated the attribute order, and a reorder in the CMS swapped the props silently
provideBindings({ Hero: { component: Hero, props: ['title', 'image'] } })
// now: the publication signs each attribute's prop name, and the SDK passes { title, image }
components: svelte({ Hero })
```

The prop name is the attribute's `name`, which an attribute filled with its `uid` before RFC-0066; the `uid`
keeps its role. A name is an ASCII letter followed by ASCII letters, digits or `_`, unique within
the component, and not one a framework or JavaScript claims (`key`, `ref`, `is`, `passthrough`,
`constructor` and the other `Object.prototype` names). A consumer in any language can use it as an
identifier or a map key. A slot is a named prop like any other: `children` is not reserved, and a
component may have several (`start`, `end`). Components written in the CMS carry prop names under
the same rules, while keeping positional parameters at render time.
*Why:* the order of attributes is the CMS's to change, and the site should not depend on it.
*Cost:* the publication format does not change, so this is breaking: every prebuilt publication must
be published again, and a publication whose names do not qualify is refused. A publication an agent
made, whose names are its titles, may qualify by chance. The registrar asks for one more name.

### D-9

**A framework integration is a package of its own, on a public renderer contract (U-6).** The
Svelte demo copied four files (`context.ts`, `GenoaComponent.svelte`, `GenoaChildren.svelte`,
`DomSubtree.svelte`) into every site, and the React and Vue demos one wrapper each. They became
`@genoacms/svelte`, `@genoacms/react` and `@genoacms/vue`:

```svelte
<GenoaComposition composition={data.composition} />
<!-- inside Gallery.svelte, which receives { images, children } -->
<Children nodes={children} />
```

*Why:* the official packages and a third party's adapter for another framework then rest on the same
contract, so the pattern stays visible. The contract is one function, `mount` (RENDER-3), which puts a
framework component into a DOM element. `<GenoaComposition>` renders in the framework's own tree where it
can, while `genoa.render` and a component under a dynamic one go through `mount`.
*Cost:* three packages to version and release beside the SDK.

### D-16

**A component's error in a framework's own tree is the framework's (FRAMEWORK-1, FRAMEWORK-2).** Owner decision, 2026-12-14. RENDER-1 leaves out, or fails the composition for, only the components the
SDK itself calls. A framework package reports what its framework tells it about a mounted component,
and contains nothing in the tree of `<GenoaComposition>`.
*Why:* a framework has its own error boundaries and handlers, which the application already uses.
*Cost:* the same broken component fails a composition without a framework, and not one shown by a package.

### D-11

**A composition names its slots (RESOLVE-1).** Each resolved node lists which of its values
hold child nodes. Until RFC-0067 `isChildren` told a slot from a list of documents by the identity of the
array, which a composition sent from a server to a browser loses.
*Why:* a composition is plain data (U-8), so what a value is must travel with it, as data.
*Cost:* `isChildren` is gone, and a consumer that walks a composition reads `slots`.

### D-12

**Nothing is granted that the site did not write (INIT-2).** A dynamic component has
no network unless the hoist grants `fetch`. Before, it got the environment's `fetch` by default.
*Why:* the grants are one visible place, and code the site has never read should reach only what that
place names.
*Cost:* breaking: a site whose components load data must add `fetch: true`.

### D-10

**A composition shown can be replaced by a signed draft, on request (U-7).** A
site opts in on a hoist that reads, and the SDK then accepts the drafts the composition editor posts to the
window:

```ts
const genoa = await hoistGenoa({ rootPublicKey, storage, components: svelte({ Hero }) })
genoa.preview({ origin: 'https://cms.example.com' })   // <GenoaComposition> now shows drafts of its composition
```

A draft is refused by the ordinary composition path, and a published composition by the preview path.
*Why:* an editor sees a saved, unpublished composition in the real site (issue #30).
*Cost:* the draft format is a contract shared with core. A browser that renders its server's compositions
needs a hoist that reads before it can preview.

### D-13

**A draft is a signed document type of its own, with the flag inside (PREVIEW-1).**

```ts
{ alg: 'ML-DSA-65', keyId, signature, type: 'genoacms.compositionDraft.v1',
  payload: { draft: true, name: 'home', signedAt: 1797206400000, root } }
```

*Why:* the type is under the signature (`signing.md` SIGNING.ENVELOPE-2), so a draft written where a published composition
is read is refused by every SDK, those without a preview too. The subordinate key signs both, so no
new key exists (U-9).
*Cost:* core's signer and every SDK learn one more type, and the flag repeats what the type says.

### D-14

**A draft has no expiry, and lives only in memory (PREVIEW-1, PREVIEW-3).** The
SDK writes it to no storage and no cache, and no load path answers it. Closing the channel or the
preview discards it. `signedAt` only orders drafts: an older one never replaces a newer one.
*Why:* a draft is used only while an editor has the preview open (U-9). What stops it being misused is
the origin check, the draft flag, the composition's name and that nothing keeps it.
*Cost:* a signed draft someone kept can be shown again, at any later time, by a window of the CMS's
origin that frames the site. Revoking its key is the only way to end it.

### D-15

**The site says which composition it shows, and a draft arrives as a composition (PREVIEW-2, PREVIEW-3).** The framework packages say it themselves. A site without one writes the swap:

```ts
genoa.ondraft('home', async draft => {            // undefined: the draft is discarded
  const next = await genoa.render(draft ?? composition)
  if (next.ok) main.replaceChildren(next.value)
  else if (!draft) main.replaceChildren()       // nothing is published to go back to
})
```

A listener added while a draft is held gets it at once, and the editor answers each `ready` with its
latest draft (PREVIEW-2). So a composition shown again gets its draft back.
*Why:* the SDK cannot tell which of the compositions it read is on screen. A draft is the plain data
`genoa.composition` answers, so it renders as a published composition does. A composition never published can be
previewed, since a failed composition carries its name too (RESOLVE-4).
*Cost:* a site that answers 404 without showing the composition cannot preview a composition never published.

### D-17

**The DOM facade mediates creation only (RENDER-2).** It refuses tags when a component builds an
element, and does not restrict what the component then does with it. **A component can set an inline
event-handler attribute, and this stays open by decision**: the handler is compiled against the page's
window when the event fires. Sanitizing the returned tree was considered and declined.

```ts
const button = dom.element('button')       // checked here (RENDER-2)
button.setAttribute('onclick', 'alert(1)') // not checked
```

*Why:* what is mediated is creating an element, because a `script` built and inserted into the page
runs.
*Cost:* a dynamic component can run code with the page's window. A kept node reaching the page is
another route to it ([`components/`](components/README.md) COMPONENTS.F-24).

### D-18

**The facade refuses `style` (RENDER-2).** The other refused tags execute or fetch something by
being inserted.
*Why:* a stylesheet can fetch a URL with `@import`, and its rules apply to the whole page, not to
the nodes the component built. The scoped CSS that would have made styling safe was withdrawn.
*Cost:* a dynamic component cannot ship a stylesheet.

### D-19

**The facade is always passed, and takes any text value (RENDER-2).** Without a host document
only *using* it fails, and `text` converts what it is given.

```ts
text: value => inert.createTextNode(String(value))   // with a document
text: () => { throw new NoDocumentError() }          // without one
```

*Why:* a consumer may have no DOM at all, and a component that only arranges its children or returns
something built from `passthrough` needs none. A component may also pass anything as text.
*Cost:* a mistake shows late: a missing document only on the first call, and an object on the composition as
`[object Object]` rather than as an error.

### D-20

**The default loader picks the URL by the host (RENDER-2).**

```ts
typeof globalThis.window !== 'undefined' && typeof URL.createObjectURL === 'function'
  ? fromBlobURL   // revoked after the import, whether or not the module evaluated
  : fromDataURL
```

*Why:* a blob URL survives a Content Security Policy that forbids inline script, when `script-src`
permits `blob:`, while browsers largely refuse `data:` there. Node cannot import a `blob:` URL, yet
has `createObjectURL`, so the host is told by its `window`. An unrevoked URL keeps the source in
memory as long as the document.
*Cost:* a site with a stricter policy, a worker or a sandboxed frame passes its own `loader`.

### D-21

**What a component returns or throws is recognized by shape, not by `instanceof` (RENDER-1).** A
node is a value with a numeric `nodeType` and a string `nodeName`, and a guard trip is read from the
error's members.
*Why:* a consumer may run components in another realm, such as a worker or a sandboxed frame, where
`Node` and `Error` are other constructors and `instanceof` answers `false`.
*Cost:* a value that only looks like a node passes the check.

### D-22

**The SDK's verification shares only the signature library with core (D-1).** Its canonical form
and digest are written from RFC 8785, with no line of core's.
*Why:* the conformance corpus is generated by the signer, and a verifier built on the signer's code
would agree with it whatever either did. Both call one library for the signature itself, so their
agreement attests to the framing, not to the scheme.
*Cost:* two implementations of the canonical form to keep in step.

### D-23

**The React package unmounts a root in a later microtask (FRAMEWORK-1).**

```ts
return () => { queueMicrotask(() => { root.unmount() }) }
```

*Why:* React refuses to unmount a root while it renders, which is when a composition removes a mounted one.
*Cost:* the component stays mounted for a moment after its `Unmount` returns.

### D-24

**A publication's description is signed with its code (PUBLICATION-1, PUBLICATION-2).**
*Why:* a signed bundle says what a component does, not what it accepts. The parameter order comes
from the description, so an unsigned one could be rewritten: the bundle would still verify, and be
called with the right values in the wrong parameters. For a prebuilt component the description is
all that the CMS publishes.
*Cost:* changing a description alone takes a new publication.

### D-25

**A delegated preview grant scopes an ephemeral keypair to one composition and a short lifetime (PREVIEW-4).** A `genoacms.previewGrant.v1` envelope signed by a subordinate key binds one `ML-DSA-65` public key to a single `composition` and an `expiresAt` at most 900,000 ms after `issuedAt`.
*Why:* Signing each live edit on the server adds a network round trip per keystroke, while a symmetric token would require sharing a secret with the consuming site. A short-lived delegated public key keeps the SDK's public-key trust model intact and limits exposure to one composition and one short window.
*Cost:* The SDK checks the grant's expiry against the client clock, caches verified grants until expiry, and refuses drafts whose composition name does not match the grant.

### D-26

**Preview drafts verify through one delegated path, replacing server-signed drafts (PREVIEW-1, PREVIEW-3, PREVIEW-4).** Breaking change: every `genoacms.compositionDraft.v1` envelope must be accompanied by a valid `genoacms.previewGrant.v1` envelope; direct subordinate-key draft verification is removed.
*Why:* Matches `signing.md` SIGNING.D-7 (one format, no dual path): removing the legacy path eliminates dual-clock ordering conflicts and keeps verification simple.
*Cost:* Sites on SDK 0.3.0 must upgrade to preview compositions from core after RFC-0072.

### D-27

**Preview node binding uses framework context actions/hooks with zero wrapper `<div>` elements (INIT-1, READ-2, RESOLVE-1, RENDER-1, FRAMEWORK-1, FRAMEWORK-2, PREVIEW-5).** Published trees refuse `nodeUid` (`node-uid-unexpected`). For preview drafts, framework packages provide `nodeUid` in node context and export `useGenoaNode()` (Svelte `use:` action, React props spread, Vue `v-bind` ref) and `useGenoaNodeUid()` (plus `genoa.selectNode(composition, nodeUid)`), stamping `data-genoa-node` directly onto opted-in elements with zero wrapper DOM nodes.
*Why:* Inserting automatic `<div style="display: contents">` wrappers breaks Three.js scene graphs (Threlte, React Three Fiber, TresJS), `<svg>`, `<table>`, and CSS direct-child combinators (`> *`, `:nth-child`). Context hooks keep named component props pure, emit zero extra DOM, and let 3D/custom components call `genoa.selectNode` directly.
*Cost:* Prebuilt components opt into click-to-select with one line (`use:editable` / `{...useGenoaNode()}` / `v-bind="useGenoaNode()"`).

### D-28

**Click-to-select, two overlays, and publication caching live inside the preview session (PREVIEW-2, PREVIEW-3, PREVIEW-5).** Opening `genoa.preview({ origin })` attaches a capture-phase click listener, `pointermove`, `MutationObserver`, `ResizeObserver`, scroll/resize listeners, and two non-interactive overlays (hover and selection); closing removes all of them. `Verifier` caches immutable verified publications and the preview session caches successful document reads (never caching failures) so live typing makes zero publication or document reads beyond READ-4's 60 s manifest refresh.
*Why:* Authoring interactions stay inert outside preview, capture-phase interception fires before component handlers, overlays survive draft remounts, and live typing stays fast.
*Cost:* Clicking a marked node during preview selects it in the editor instead of activating underlying links or buttons.

### D-29

**Editor selection state lives on the hoisted SDK beside the draft board (U-11, INIT-1, PREVIEW-6).** (RFC-0075.) `Genoa` exposes `selectedNode(composition)` and `onselection(composition, listener)`, fed by the existing `highlight` message:

```ts
const focus = (nodeUid?: string) => { const mesh = artworks.get(nodeUid ?? ''); if (mesh) moveCameraTo(mesh.position) }
genoa.ondraft('sala-3d', draft => { rebuildScene(draft ?? published); focus(genoa.selectedNode('sala-3d')) })
genoa.onselection('sala-3d', focus)
```

*Why:* "selection" is symmetric with `selectNode` and `ondraft`, while "highlight" stays the wire message and DOM overlay. Holding the single `{ composition, nodeUid }` beside the draft board lets sites subscribe before `preview` and keep listeners across a reopened channel. Exposing `selectedNode` alongside `onselection` handles the editor sending `highlight` before the debounced draft arrives. Alternatives rejected: an `onhighlight` callback alone (forces every site to store the value to survive late drafts), a subscription on `CompositionView` (recreated per draft), and framework helpers (unnecessary).
*Cost:* Adding two required members to `Genoa` is breaking for consumers who implement the interface by hand. The SDK does not verify that `nodeUid` exists in the composition tree.

### D-30

**A site says how another runtime becomes a DOM node (RENDER-4, RENDER-5, RESOLVE-5).**

```ts
components: svelte({ Hero }, { runtimes: { wasm: PixelCanvas } })
```

*Why:* U-12. The bytes of a component can be pixels, a sound or a text, and only the site knows. One function for each platform keeps the SDK free of
knowledge about any of them. `runWasm` is a help, not a part of the contract: a site can run the module in its own way.
*Cost:* a composition with a `wasm` component shows nothing on a site that registers no runtime, and says why. A site whose Content Security
Policy limits scripts, with `script-src` or `default-src`, has to allow `'wasm-unsafe-eval'`. Two sites can show the same bytes differently.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-12-13: the SDK gets an architecture document of its own, written from the code at `dfc17c18`. Its statements stay `unverified` until the tests carry their IDs. | this document |
| U-2 | 2026-12-13, issue #45: the site resolves the documents a page references through callbacks it gives the SDK when it initializes it, one per collection, called with the document's `id`. The SDK resolves them all at once. | D-4, D-5; INIT-1, RESOLVE-3 |
| U-3 | 2026-12-13: the SDK gets an initialization phase, `hoistGenoa`: the site tells it once how to read storage and the database, and it reads and verifies the key manifest then; everything else is done on demand. It comes now as a thin layer over the existing entry points, carrying only what document references need. A later refactor moves the rest onto it: the prebuilt `components` and the other render options, the demos and their wrappers, and the manifest refresh of F-1; it then deprecates and removes `Verifier`, `resolvePage` and `renderPage` as entry points. | D-6; INIT-1 |
| U-4 | 2026-12-14: `hoistGenoa` is the one place a site configures the SDK: storage, the document resolvers, the prebuilt components, and the grants given to components written in the CMS (`fetch`, `passthrough`, `document`), set once for every page. The site reads a page with `genoa.page(name)`, which reads, verifies and resolves it into one result with one refusal shape, and renders it through `genoa.render` or a framework package. | U-3, D-7, F-1; INIT-1, READ-2, RESOLVE-1, RESOLVE-3, RENDER-1, RENDER-2 |
| U-5 | 2026-12-14: a prebuilt component receives its values as named props. Every attribute of both component kinds carries a prop name, chosen in the registrar and signed in its publication, and the SDK passes each prebuilt value under that name. Reordering attributes in the CMS no longer changes what a component receives. A prebuilt publication signed before prop names existed is refused until it is published again. | `components/` COMPONENTS.U-19; D-8; PUBLICATION-2, RESOLVE-1, RESOLVE-2, RENDER-1 |
| U-6 | 2026-12-14: framework integrations are packages of their own (`@genoacms/svelte`, `@genoacms/react`, `@genoacms/vue`), built on a public renderer contract of the SDK that anyone can implement for another framework. The SDK holds no framework code. They replace the wrappers the demos copy. | D-1, D-9, U-4 |
| U-7 | 2026-12-14: a hoisted SDK can open, on request, a channel through which it accepts a page's runtime artifacts while the page is shown, and renders them in place of the current page. It is the receiving side of the page preview (issue #30): signed drafts the page editor posts to the site. The format of a signed draft is defined with this channel, and core sends it under issue #30. | U-4, D-10; PREVIEW-1 to PREVIEW-3 |
| U-8 | 2026-12-14: `Verifier` stays in `@genoacms/sdk/verify` for sites and webhook receivers that verify without rendering. Only `resolvePage` and `renderPage` leave the package root. A page `genoa.page` answers is plain data, so a server can read it and a browser can render it. A server's hoist then needs no components, and the hoist that renders registers them. `passthrough` may also be given to a single render. An attribute's `name` is its prop name; its `uid` keeps its own role. The publication format stays as it is: the change is breaking, and a publication whose names do not qualify is refused. | U-3, U-4, U-5; D-1, D-7, D-8, D-9 |
| U-9 | 2026-12-14, issue #30: The preview shows a saved, unpublished page in the real site, one draft when the editor opens a page whose saved state differs from its publication, then one per save, and none while typing. The server builds the draft as publishing builds a tree, and signs it with the subordinate key and a time, with no preview key of its own. The draft flag is inside the signed payload, and the draft names its page. A draft has no expiry: the site holds it in memory only, while the preview is open. Dynamic components run their published code only. Sites without the SDK are not supported. | U-7; D-10, D-13, D-14, D-15; PREVIEW-1 to PREVIEW-3 |
| U-10 | 2026-12-15, RFC-0072: Replaces server-signed drafts with browser-signed drafts backed by a 10-minute `genoacms.previewGrant.v1` envelope signed by a subordinate key (breaking change to preview). Preview drafts carry `nodeUid` on each node, exposed through framework context hooks (`useGenoaNode` / `useGenoaNodeUid`) and `genoa.selectNode` with zero wrapper DOM elements, while verified publications are cached in memory. | D-25, D-26, D-27, D-28; INIT-1, READ-2, RESOLVE-1, RENDER-1, FRAMEWORK-1, FRAMEWORK-2, PREVIEW-1, PREVIEW-2, PREVIEW-3, PREVIEW-4, PREVIEW-5 |
| U-11 | 2026-12-21, issue #61: RFC-0075. The hoisted SDK exposes `genoa.selectedNode(page)` and `genoa.onselection(page, listener)` fed by the existing `highlight` message, so non-DOM renderers can react to editor selection with no protocol change and no framework helpers. | D-29; INIT-1, PREVIEW-6 |
| U-12 | 2026-12-27, issue #70: how a component of another runtime is shown on a website is the website's to define, with a function or a component of its framework. | D-30; RENDER-4, RENDER-5 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | **A long-lived verifier refuses everything signed after a key rotation, and keeps trusting a key revoked since.** Breaks nothing stated for the SDK; core's verifier re-reads the manifest (`signing.md` SIGNING.VERIFY-1). A `Verifier` keeps the first manifest that verifies for its whole life, and refuses an unknown `keyId` from it without reading again, so a server-side site refuses every tree a rotated-in key signed until it restarts. Found 2026-12-13 by reading `registry()` in `packages/sdk/src/verify/client.ts`. | *History.* Fixed by RFC-0067 (issue #48): READ-4. |
| F-2 | **The test of J-1b still passes when `hoistGenoa` answers before it verifies the key manifest.** Breaks nothing observable today, since the first page read verifies it. The test of INIT-1 that would fail did not carry J-1b. Found 2026-12-14 by S-1. | fixed by amending RFC-0064: that test of INIT-1 carries J-1b |
| F-3 | **The test of J-1b still passes when documents are fetched only after the publications.** Its tree holds one reference and its storage answers at once, so the order of the fetches cannot be seen. The test of RESOLVE-3 that gates the publications did not carry J-1b. Found 2026-12-14 by S-1. | fixed by amending RFC-0064: that test of RESOLVE-3 carries J-1b |
| F-4 | **A framework wrapper of the demos cannot show a prebuilt component placed under a dynamic one.** The subtree is left out. Breaks nothing stated, since the wrappers have no document. Cause: each wrapper renders a dynamic subtree with `renderResolved` and passes it no components. Found 2026-12-14 by reading the demos while drafting RFC-0067. | *History.* Fixed by RFC-0067: the renderer contract (RENDER-3). |

## Verification

The tests are `unit`, in Node with vitest, in `packages/sdk/src/` and, for the
framework packages, in their `src/`. Rendering is tested with jsdom.
The demos render pages the CMS signed (`components/` Verification), outside every level.

**S-1.** 2026-12-14, falsification audit of every statement RFC-0064 adds or changes here, and
scenario audit of J-1b, at `8c10c2f4`, by an agent that wrote none of the code. Removing a step of
J-1b left its test passing twice: F-2, F-3.

**S-2.** 2026-12-14, the two assumptions of D-10 read in core's code while drafting RFC-0068, at
`36a37633`; no run. A page's tree is built by `pageEntryToReadableTree` without writing anything:
writing it and telling the webhooks are separate steps. Signing takes `getCurrentSigningKey`, the
key that signs page trees, and the SDK verifies any document type a subordinate key signed, so a
draft needs no new key. Building still refuses a slot under its minimum (`components/` COMPONENTS.TREE-1),
and pins nothing for a component never published.

## History

None. Until this document, the SDK's behavior was described only by its doc comments, and its
verification by `signing.md` SIGNING.VERIFY.
