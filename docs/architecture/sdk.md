---
type: architecture
title: Consumer SDK
prefix: F
codes: [INI, TRD, PBL, RSL, RND, FWK, PRV]
verified: 40fa3c9f
---

# Consumer SDK

## Design

### Role

`@genoacms/sdk` is what a consuming site runs to show a page built in GenoaCMS. It reads the signed
page tree and the publications it pins from the bucket, verifies both, joins each node's values to
its component's parameters, and renders: a prebuilt component from the site's own code, a dynamic
one from the bundle the CMS compiled.

```mermaid
flowchart LR
  site[Consuming site]
  subgraph frameworks [Framework packages]
    svelte["@genoacms/svelte"]
    react["@genoacms/react"]
    vue["@genoacms/vue"]
  end
  subgraph sdk [SDK]
    hoist[Hoisting]
    verify[Verifier: fetch and verify]
    resolve[Resolution]
    render[Rendering and the renderer contract]
    preview[Preview channel]
  end
  editor[Page editor of the CMS]
  bucket[(Default bucket)]
  db[(The site's database)]
  site -->|hoistGenoa| hoist
  site -->|GenoaPage| frameworks
  frameworks -->|renderer contract| render
  hoist --> verify
  hoist -->|page| resolve
  hoist -->|render| render
  resolve --> verify --> bucket
  resolve -->|document resolvers| db
  site -->|genoa.preview| preview
  editor -.->|signed drafts| preview
  preview --> verify
  preview -->|draft| resolve
  click verify "signing.md"
```

The package has two halves. `@genoacms/sdk/verify` fetches and verifies, assumes no browser, and is
what another platform's SDK mirrors. The package root adds hoisting, resolution and rendering, which
need an ES module host and a DOM. The framework packages build on the root's renderer contract. This
document covers what the SDK does with a page tree and the publications it pins, and what those
packages do. Out of scope, and specified elsewhere: resolving keys, the key manifest and the
consumer's mark ([`signing.md`](signing.md) VFY); the envelope ([`signing.md`](signing.md) ENV); what
core writes into a tree and a publication ([`components.md`](components.md) TRE, PUB); and how the
page editor builds, signs and sends a draft ([`components.md`](components.md) DRF).

### Use cases

```mermaid
flowchart LR
  site[Consuming site]
  author[Author]
  subgraph sdk [SDK]
    FJ1([Render a page])
    FJ2([Preview a saved page])
  end
  site --- FJ1 & FJ2
  author --- FJ2
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| FJ1 | Render a page | Consuming site | |
| FJ2 | Preview a saved page | Author, Consuming site | |

### Scenarios

**FJ1a. A site renders a verified page.** INI-1, INI-2, RSL-4, TRD-2, PBL-1, PBL-2, RSL-1, RND-1, RND-2.

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  C->>E: hoistGenoa({ rootPublicKey, storage, components, grants }) (INI-1, INI-2)
  E->>S: read and verify the key manifest (INI-1)
  C->>E: genoa.page(name) (RSL-4)
  E->>S: read the tree, verify it, read its nodes (TRD-2)
  E->>S: every pinned publication at once, each once (RSL-1)
  E->>E: verify each against its pin, bind props or parameters (PBL-1, PBL-2, RSL-1)
  E-->>C: a plain-data page (RSL-4)
  C->>E: genoa.render(page) (RND-1)
  E->>E: render children first, then their parents (RND-1, RND-2)
  E-->>C: the rendered page, and the nodes left out (RND-1)
```

**FJ1b. A site renders a page that references documents.** INI-1, TRD-3, RSL-3, RSL-4, RND-1.

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  participant D as The site's database
  C->>E: hoistGenoa({ rootPublicKey, storage, documents }) (INI-1)
  E->>S: read and verify the key manifest, before it answers (INI-1)
  C->>E: genoa.page(name) (RSL-4)
  E->>E: read the references in the tree (TRD-3)
  par
    E->>S: the pinned publications (RSL-1)
  and
    E->>D: each referenced document once, through its collection's resolver (RSL-3)
  end
  E-->>C: the page, each node holding its documents (RSL-3, RSL-4)
  C->>E: genoa.render(page) (RND-1)
  E-->>C: the rendered page (RND-1)
```

**FJ1c. A server reads a page and a browser renders it.** INI-1, RSL-1, RSL-4, RND-1, RND-2.

```mermaid
sequenceDiagram
  participant B as Browser
  participant C as Site's server
  participant E as SDK
  participant S as Default bucket
  C->>E: hoistGenoa({ rootPublicKey, storage }) (INI-1)
  C->>E: genoa.page(name) (RSL-4)
  E->>S: the tree and its publications (RSL-1)
  E-->>C: a plain-data page (RSL-4)
  C-->>B: the page, serialized (RSL-1)
  B->>E: hoistGenoa({ components }), which reads nothing (INI-1)
  B->>E: genoa.render(page) (RND-1)
  E-->>B: the rendered page (RND-1, RND-2)
```

**FJ1d. A framework application shows a page.** FWK-1, FWK-2, RND-3.

```mermaid
sequenceDiagram
  participant A as Application
  participant F as Framework package
  participant E as SDK
  A->>F: svelte({ Hero, Gallery }) (FWK-1)
  A->>E: hoistGenoa with those components, then genoa.page(name)
  A->>F: provide the hoist, then GenoaPage with the page (FWK-1, FWK-2)
  F->>E: genoa.view(page) (RND-3)
  E-->>F: the root node and the view, or a refusal (RND-3)
  F->>F: each prebuilt node as its component, slots through Children (FWK-2)
  opt a dynamic node
    F->>E: view.render(node) (RND-3)
    E-->>F: DOM nodes, which the package places (FWK-2)
  end
```

**FJ1e. A site answers a page it cannot show.** RSL-4, TRD-1, TRD-2.

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  C->>E: genoa.page(name) (RSL-4)
  E->>S: read the tree (TRD-2)
  alt nothing is published under the name
    E-->>C: ok false, kind absent (RSL-4)
  else the tree or a publication does not verify
    E-->>C: ok false, kind refused (RSL-4)
  else storage or a resolver signals an outage (TRD-1)
    E-->>C: ok false, kind unreachable (RSL-4)
  else any other error
    E-->>C: rejects with that error (RSL-4)
  end
```

**FJ1f. A long-running site shows a page signed after a key rotation.** TRD-4, RSL-4.

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  C->>E: genoa.page(name), long after the hoist (RSL-4)
  E->>S: read the tree (TRD-2)
  opt the copy is 60,000 ms old, or does not list the tree's keyId
    E->>S: read and verify the key manifest again (TRD-4)
  end
  E->>S: the new key's file and the publications
  E-->>C: the page (RSL-4)
```

**FJ2a. A site shows the draft of a page.** INI-1, PRV-1, PRV-2, PRV-3, PRV-4, RSL-1, FWK-2.

```mermaid
sequenceDiagram
  actor A as Author
  participant P as Page editor
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  A->>P: open the page in the editor
  P->>C: load the site in a frame
  C->>E: hoistGenoa, then genoa.preview({ origin }) (INI-1, PRV-2)
  C->>E: show the page, with GenoaPage or genoa.ondraft(name) (FWK-2, PRV-2)
  E-->>P: ready, with the page's name (PRV-2)
  P->>E: the draft and its grant (PRV-1, PRV-2, PRV-4)
  loop each later edit
    A->>P: edit the page
    P->>E: the draft and its grant (PRV-1, PRV-2, PRV-4)
  end
  Note over P,E: the editor answers each ready with its latest draft (PRV-2)
  E->>S: read the signing key's file and the pinned publications (PRV-3, RSL-1)
  E-->>C: the draft as a page, held in memory only (PRV-3)
  C-->>A: the draft, in place of the published page (FWK-2)
  E-->>P: accepted (PRV-3)
```

**FJ2b. A site refuses a draft.** PRV-1, PRV-2, PRV-3, PRV-4.

```mermaid
sequenceDiagram
  participant P as Page editor
  participant E as SDK
  P->>E: a draft message (PRV-2)
  alt no valid grant of this instance, or not a draft it covers
    E-->>P: refused, with the reason (PRV-1, PRV-4)
  else another page than the one shown, or an older draft
    E-->>P: refused, preview-page-not-shown or preview-draft-superseded (PRV-3)
  else a component the site lacks, or a publication it cannot use
    E-->>P: refused, with the reason (PRV-3)
  end
  Note over E: what is shown stays (PRV-3)
```

**FJ2c. Live delegated preview and click-to-select.** PRV-1, PRV-2, PRV-3, PRV-4, PRV-5.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Page editor (browser)
  participant C as CMS server
  participant S as SDK in preview frame
  A->>E: open page editor
  E->>C: request 10-minute delegated preview grant
  C-->>E: signed genoacms.previewGrant.v1 envelope (PRV-4)
  A->>E: edit an attribute while typing
  E->>S: postMessage({ kind: 'draft', id, draft, grant }) (PRV-2)
  S->>S: verify grant and delegated draft signature (PRV-4)
  S-->>A: render live draft, data-genoa-node set on the components' own elements (PRV-5)
  A->>S: click a component in preview
  S->>E: postMessage({ kind: 'select', page, nodeUid }) (PRV-5)
  E->>S: postMessage({ kind: 'highlight', page, nodeUid }) (PRV-5)
```

**FJ2d. A non-DOM renderer follows the editor's selection.** INI-1, PRV-2, PRV-6.

```mermaid
sequenceDiagram
  actor A as Author
  participant P as Page editor
  participant C as Consuming site
  participant E as SDK
  C->>E: genoa.ondraft(page, show) and genoa.onselection(page, focus) (INI-1, PRV-6)
  C->>E: genoa.preview({ origin }) (PRV-2)
  A->>P: select a node in the editor
  P->>E: postMessage({ kind: 'highlight', page, nodeUid }) (PRV-2)
  E->>C: focus(nodeUid) (PRV-6)
  P->>E: postMessage({ kind: 'draft', id, draft, grant }) (PRV-2)
  E->>C: show(draft)
  C->>E: genoa.selectedNode(page) (PRV-6)
  E-->>C: nodeUid (PRV-6)
  C->>E: close preview channel (PRV-2)
  E->>C: focus(undefined) (PRV-6)
```

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| FU1 | 2026-12-13: the SDK gets an architecture document of its own, written from the code at `dfc17c18`. Its statements stay `unverified` until the tests carry their IDs. | this document |
| FU2 | 2026-12-13, issue #45: the site resolves the documents a page references through callbacks it gives the SDK when it initializes it, one per collection, called with the document's `id`. The SDK resolves them all at once. | FD4, FD5; INI-1, RSL-3 |
| FU3 | 2026-12-13: the SDK gets an initialization phase, `hoistGenoa`: the site tells it once how to read storage and the database, and it reads and verifies the key manifest then; everything else is done on demand. It comes now as a thin layer over the existing entry points, carrying only what document references need. A later refactor moves the rest onto it: the prebuilt `components` and the other render options, the demos and their wrappers, and the manifest refresh of FF1; it then deprecates and removes `Verifier`, `resolvePage` and `renderPage` as entry points. | FD6; INI-1 |
| FU4 | 2026-12-14: `hoistGenoa` is the one place a site configures the SDK: storage, the document resolvers, the prebuilt components, and the grants given to components written in the CMS (`fetch`, `passthrough`, `document`), set once for every page. The site reads a page with `genoa.page(name)`, which reads, verifies and resolves it into one result with one refusal shape, and renders it through `genoa.render` or a framework package. | FU3, FD7, FF1; INI-1, TRD-2, RSL-1, RSL-3, RND-1, RND-2 |
| FU5 | 2026-12-14: a prebuilt component receives its values as named props. Every attribute of both component kinds carries a prop name, chosen in the registrar and signed in its publication, and the SDK passes each prebuilt value under that name. Reordering attributes in the CMS no longer changes what a component receives. A prebuilt publication signed before prop names existed is refused until it is published again. | `components.md` NU19; FD8; PBL-2, RSL-1, RSL-2, RND-1 |
| FU6 | 2026-12-14: framework integrations are packages of their own (`@genoacms/svelte`, `@genoacms/react`, `@genoacms/vue`), built on a public renderer contract of the SDK that anyone can implement for another framework. The SDK holds no framework code. They replace the wrappers the demos copy. | FD1, FD9, FU4 |
| FU7 | 2026-12-14: a hoisted SDK can open, on request, a channel through which it accepts a page's runtime artifacts while the page is shown, and renders them in place of the current page. It is the receiving side of the page preview (issue #30): signed drafts the page editor posts to the site. The format of a signed draft is defined with this channel, and core sends it under issue #30. | FU4, FD10; PRV-1 to PRV-3 |
| FU8 | 2026-12-14: `Verifier` stays in `@genoacms/sdk/verify` for sites and webhook receivers that verify without rendering. Only `resolvePage` and `renderPage` leave the package root. A page `genoa.page` answers is plain data, so a server can read it and a browser can render it. A server's hoist then needs no components, and the hoist that renders registers them. `passthrough` may also be given to a single render. An attribute's `name` is its prop name; its `uid` keeps its own role. The publication format stays as it is: the change is breaking, and a publication whose names do not qualify is refused. | FU3, FU4, FU5; FD1, FD7, FD8, FD9 |
| FU9 | 2026-12-14, issue #30: The preview shows a saved, unpublished page in the real site, one draft when the editor opens a page whose saved state differs from its publication, then one per save, and none while typing. The server builds the draft as publishing builds a tree, and signs it with the subordinate key and a time, with no preview key of its own. The draft flag is inside the signed payload, and the draft names its page. A draft has no expiry: the site holds it in memory only, while the preview is open. Dynamic components run their published code only. Sites without the SDK are not supported. | FU7; FD10, FD13, FD14, FD15; PRV-1 to PRV-3 |
| FU10 | 2026-12-15, RFC-0072: Replaces server-signed drafts with browser-signed drafts backed by a 10-minute `genoacms.previewGrant.v1` envelope signed by a subordinate key (breaking change to preview). Preview drafts carry `nodeUid` on each node, exposed through framework context hooks (`useGenoaNode` / `useGenoaNodeUid`) and `genoa.selectNode` with zero wrapper DOM elements, while verified publications are cached in memory. | FD25, FD26, FD27, FD28; INI-1, TRD-2, RSL-1, RND-1, FWK-1, FWK-2, PRV-1, PRV-2, PRV-3, PRV-4, PRV-5 |
| FU11 | 2026-12-21, issue #61: RFC-0075. The hoisted SDK exposes `genoa.selectedNode(page)` and `genoa.onselection(page, listener)` fed by the existing `highlight` message, so non-DOM renderers can react to editor selection with no protocol change and no framework helpers. | FD29; INI-1, PRV-6 |

**FD1. Verifying and rendering are separate halves (TRD-1).** `@genoacms/sdk/verify` holds
everything that fetches and verifies; the root adds resolution and rendering.
*Why:* verifying is portable and rendering is not: a `web-esmodule` bundle needs an ES module host,
and rendering needs a DOM. A consumer that only wants a verdict ships no executor.
*Cost:* two entry points to keep apart.

**FD2. A fault in the documents fails the page; a fault in a component's code is contained (RSL-1,
RND-1).** A publication that is absent, does not verify, is not the one pinned, or lacks a value
refuses the whole page. A component that throws, trips a guard or returns no node is left out, and
its parent renders without it. A component inside a framework's own tree is the framework's (FD16).
*Why:* a fault in a signed document is tampering or two signed documents disagreeing, and a page
that degrades around it would look ordinary. A fault in code that verified is the author's bug in
one node.
*Cost:* one bad publication anywhere hides the whole page.

**FD3. Each publication is fetched and verified once, and all at once (RSL-1).** Every pin of a
tree is requested before any node is resolved, and nodes of one publication share it.
*Why:* a page is one wave of fetches, not one per node or per depth.
*Cost:* a page that fails early may already have requested publications it then discards.

**FD4. The site resolves documents, one resolver per collection (RSL-3).**
The SDK holds no database access; the site gives `documents`, a callback per collection name, when it
hoists the SDK (INI-1).
*Why:* a document is the site's own data, read where it lives (`components.md` ND23), and each
collection may live in another database.
*Cost:* a site registers a resolver for every collection its pages reference.

**FD5. A missing resolver refuses the page; a missing document is left out (RSL-3).**
*Why:* a missing resolver is a site not given what the page is built from, as a missing prebuilt
component is (RSL-2), and is refused for the same reason. A missing document is a deletion the CMS
allows (`components.md` NU16), so a page has to survive it.
*Cost:* a component may receive fewer documents than its attribute's `minItems`.

**FD6. Initialization fails when the key manifest cannot be trusted (INI-1).** `hoistGenoa` reads and verifies the manifest before it answers, and rejects when it cannot.
*Why:* the CMS and its bucket are not trusted, and every document is verified against the manifest:
a site that cannot verify the manifest can verify nothing, and should learn it when it starts, not
once per page.
*Cost:* a site whose bucket is unreachable while it starts fails to start, and retrying is the
site's to do.

**FD7. A site configures the SDK once, and reads a page in one call (FU4).** Before RFC-0067, a site hoisted the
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

A site now configures everything in one place, and a page is one result:

```ts
const genoa = await hoistGenoa({
  rootPublicKey, storage,
  documents: { authors: id => db.authors.get(id) },
  components: svelte({ Hero, Gallery }),
  grants: { fetch: true, passthrough: { locale } }
})
const page = await genoa.page('home')     // read, verify, resolve
if (!page.ok) return refuse(page)        // page.kind: 'absent' | 'refused' | 'unreachable'
const rendered = await genoa.render(page)   // or <GenoaPage {page} /> in a framework package
if (rendered.ok) main.append(rendered.value)
```

*Why:* every site wrote the same steps and handled four failure shapes, and the components and grants
never change between pages.
A page is plain data (FU8): a server can read it and send it to a browser that renders it. A hoist
that only reads pages takes no `components`, and one that only renders takes no `storage`. A refusal says which kind it is, so a site can answer
404 for `absent`, and 503 for `unreachable`. Only failures the SDK recognises are answered that way
(RSL-4). Any other error rejects, so a bug in the site's code is not reported as an outage.

```ts
await genoa.render(page, { passthrough: { locale: request.locale } })   // optional, merged over the hoisted one
```

*Cost:* `resolvePage` and `renderPage` stop being entry points, while `Verifier` stays in
`@genoacms/sdk/verify` (FU8). Grants other than `passthrough` cannot differ per render. A `Source` or
a resolver that throws its own errors makes the read reject until it throws `UnreachableError`.

**FD8. Values arrive by prop name, not by position (FU5).** A prebuilt component no longer receives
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

**FD9. A framework integration is a package of its own, on a public renderer contract (FU6).** The
Svelte demo copied four files (`context.ts`, `GenoaComponent.svelte`, `GenoaChildren.svelte`,
`DomSubtree.svelte`) into every site, and the React and Vue demos one wrapper each. They became
`@genoacms/svelte`, `@genoacms/react` and `@genoacms/vue`:

```svelte
<GenoaPage page={data.page} />
<!-- inside Gallery.svelte, which receives { images, children } -->
<Children nodes={children} />
```

*Why:* the official packages and a third party's adapter for another framework then rest on the same
contract, so the pattern stays visible. The contract is one function, `mount` (RND-3), which puts a
framework component into a DOM element. `<GenoaPage>` renders in the framework's own tree where it
can, while `genoa.render` and a component under a dynamic one go through `mount`.
*Cost:* three packages to version and release beside the SDK.

**FD16. A component's error in a framework's own tree is the framework's (FWK-1,
FWK-2).** Owner decision, 2026-12-14. RND-1 leaves out, or fails the page for, only the components the
SDK itself calls. A framework package reports what its framework tells it about a mounted component,
and contains nothing in the tree of `<GenoaPage>`.
*Why:* a framework has its own error boundaries and handlers, which the application already uses.
*Cost:* the same broken component fails a page without a framework, and not one shown by a package.

**FD11. A page names its slots (RSL-1).** Each resolved node lists which of its values
hold child nodes. Until RFC-0067 `isChildren` told a slot from a list of documents by the identity of the
array, which a page sent from a server to a browser loses.
*Why:* a page is plain data (FU8), so what a value is must travel with it, as data.
*Cost:* `isChildren` is gone, and a consumer that walks a page reads `slots`.

**FD12. Nothing is granted that the site did not write (INI-2).** A dynamic component has
no network unless the hoist grants `fetch`. Before, it got the environment's `fetch` by default.
*Why:* the grants are one visible place, and code the site has never read should reach only what that
place names.
*Cost:* breaking: a site whose components load data must add `fetch: true`.

**FD10. A page shown can be replaced by a signed draft, on request (FU7).** A
site opts in on a hoist that reads, and the SDK then accepts the drafts the page editor posts to the
window:

```ts
const genoa = await hoistGenoa({ rootPublicKey, storage, components: svelte({ Hero }) })
genoa.preview({ origin: 'https://cms.example.com' })   // <GenoaPage> now shows drafts of its page
```

A draft is refused by the ordinary page path, and a published page by the preview path.
*Why:* an editor sees a saved, unpublished page in the real site (issue #30).
*Cost:* the draft format is a contract shared with core. A browser that renders its server's pages
needs a hoist that reads before it can preview.

**FD13. A draft is a signed document type of its own, with the flag inside
(PRV-1).**

```ts
{ alg: 'ML-DSA-65', keyId, signature, type: 'genoacms.pageDraft.v1',
  payload: { draft: true, name: 'home', signedAt: 1797206400000, root } }
```

*Why:* the type is under the signature (`signing.md` ENV-2), so a draft written where a published page
is read is refused by every SDK, those without a preview too. The subordinate key signs both, so no
new key exists (FU9).
*Cost:* core's signer and every SDK learn one more type, and the flag repeats what the type says.

**FD14. A draft has no expiry, and lives only in memory (PRV-1, PRV-3).** The
SDK writes it to no storage and no cache, and no load path answers it. Closing the channel or the
preview discards it. `signedAt` only orders drafts: an older one never replaces a newer one.
*Why:* a draft is used only while an editor has the preview open (FU9). What stops it being misused is
the origin check, the draft flag, the page's name and that nothing keeps it.
*Cost:* a signed draft someone kept can be shown again, at any later time, by a window of the CMS's
origin that frames the site. Revoking its key is the only way to end it.

**FD15. The site says which page it shows, and a draft arrives as a page
(PRV-2, PRV-3).** The framework packages say it themselves. A site without one writes the swap:

```ts
genoa.ondraft('home', async draft => {            // undefined: the draft is discarded
  const next = await genoa.render(draft ?? page)
  if (next.ok) main.replaceChildren(next.value)
  else if (!draft) main.replaceChildren()       // nothing is published to go back to
})
```

A listener added while a draft is held gets it at once, and the editor answers each `ready` with its
latest draft (PRV-2). So a page shown again gets its draft back.
*Why:* the SDK cannot tell which of the pages it read is on screen. A draft is the plain data
`genoa.page` answers, so it renders as a published page does. A page never published can be
previewed, since a failed page carries its name too (RSL-4).
*Cost:* a site that answers 404 without showing the page cannot preview a page never published.

**FD17. The DOM facade mediates creation only (RND-2).** It refuses tags when a component builds an
element, and does not restrict what the component then does with it. **A component can set an inline
event-handler attribute, and this stays open by decision**: the handler is compiled against the page's
window when the event fires. Sanitizing the returned tree was considered and declined.

```ts
const button = dom.element('button')       // checked here (RND-2)
button.setAttribute('onclick', 'alert(1)') // not checked
```

*Why:* what is mediated is creating an element, because a `script` built and inserted into the page
runs.
*Cost:* a dynamic component can run code with the page's window. A kept node reaching the page is
another route to it ([`components.md`](components.md) NF24).

**FD18. The facade refuses `style` (RND-2).** The other refused tags execute or fetch something by
being inserted.
*Why:* a stylesheet can fetch a URL with `@import`, and its rules apply to the whole page, not to
the nodes the component built. The scoped CSS that would have made styling safe was withdrawn.
*Cost:* a dynamic component cannot ship a stylesheet.

**FD19. The facade is always passed, and takes any text value (RND-2).** Without a host document
only *using* it fails, and `text` converts what it is given.

```ts
text: value => inert.createTextNode(String(value))   // with a document
text: () => { throw new NoDocumentError() }          // without one
```

*Why:* a consumer may have no DOM at all, and a component that only arranges its children or returns
something built from `passthrough` needs none. A component may also pass anything as text.
*Cost:* a mistake shows late: a missing document only on the first call, and an object on the page as
`[object Object]` rather than as an error.

**FD20. The default loader picks the URL by the host (RND-2).**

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

**FD21. What a component returns or throws is recognized by shape, not by `instanceof` (RND-1).** A
node is a value with a numeric `nodeType` and a string `nodeName`, and a guard trip is read from the
error's members.
*Why:* a consumer may run components in another realm, such as a worker or a sandboxed frame, where
`Node` and `Error` are other constructors and `instanceof` answers `false`.
*Cost:* a value that only looks like a node passes the check.

**FD22. The SDK's verification shares only the signature library with core (FD1).** Its canonical form
and digest are written from RFC 8785, with no line of core's.
*Why:* the conformance corpus is generated by the signer, and a verifier built on the signer's code
would agree with it whatever either did. Both call one library for the signature itself, so their
agreement attests to the framing, not to the scheme.
*Cost:* two implementations of the canonical form to keep in step.

**FD23. The React package unmounts a root in a later microtask (FWK-1).**

```ts
return () => { queueMicrotask(() => { root.unmount() }) }
```

*Why:* React refuses to unmount a root while it renders, which is when a page removes a mounted one.
*Cost:* the component stays mounted for a moment after its `Unmount` returns.

**FD24. A publication's description is signed with its code (PBL-1, PBL-2).**
*Why:* a signed bundle says what a component does, not what it accepts. The parameter order comes
from the description, so an unsigned one could be rewritten: the bundle would still verify, and be
called with the right values in the wrong parameters. For a prebuilt component the description is
all that the CMS publishes.
*Cost:* changing a description alone takes a new publication.

**FD25. A delegated preview grant scopes an ephemeral keypair to one page and a short lifetime (PRV-4).** A `genoacms.previewGrant.v1` envelope signed by a subordinate key binds one `ML-DSA-65` public key to a single `page` and an `expiresAt` at most 900,000 ms after `issuedAt`.
*Why:* Signing each live edit on the server adds a network round trip per keystroke, while a symmetric token would require sharing a secret with the consuming site. A short-lived delegated public key keeps the SDK's public-key trust model intact and limits exposure to one page and one short window.
*Cost:* The SDK checks the grant's expiry against the client clock, caches verified grants until expiry, and refuses drafts whose page name does not match the grant.

**FD26. Preview drafts verify through one delegated path, replacing server-signed drafts (PRV-1, PRV-3, PRV-4).** Breaking change: every `genoacms.pageDraft.v1` envelope must be accompanied by a valid `genoacms.previewGrant.v1` envelope; direct subordinate-key draft verification is removed.
*Why:* Matches `signing.md` YD7 (one format, no dual path): removing the legacy path eliminates dual-clock ordering conflicts and keeps verification simple.
*Cost:* Sites on SDK 0.3.0 must upgrade to preview pages from core after RFC-0072.

**FD27. Preview node binding uses framework context actions/hooks with zero wrapper `<div>` elements (INI-1, TRD-2, RSL-1, RND-1, FWK-1, FWK-2, PRV-5).** Published trees refuse `nodeUid` (`node-uid-unexpected`). For preview drafts, framework packages provide `nodeUid` in node context and export `useGenoaNode()` (Svelte `use:` action, React props spread, Vue `v-bind` ref) and `useGenoaNodeUid()` (plus `genoa.selectNode(page, nodeUid)`), stamping `data-genoa-node` directly onto opted-in elements with zero wrapper DOM nodes.
*Why:* Inserting automatic `<div style="display: contents">` wrappers breaks Three.js scene graphs (Threlte, React Three Fiber, TresJS), `<svg>`, `<table>`, and CSS direct-child combinators (`> *`, `:nth-child`). Context hooks keep named component props pure, emit zero extra DOM, and let 3D/custom components call `genoa.selectNode` directly.
*Cost:* Prebuilt components opt into click-to-select with one line (`use:editable` / `{...useGenoaNode()}` / `v-bind="useGenoaNode()"`).

**FD28. Click-to-select, two overlays, and publication caching live inside the preview session (PRV-2, PRV-3, PRV-5).** Opening `genoa.preview({ origin })` attaches a capture-phase click listener, `pointermove`, `MutationObserver`, `ResizeObserver`, scroll/resize listeners, and two non-interactive overlays (hover and selection); closing removes all of them. `Verifier` caches immutable verified publications and the preview session caches successful document reads (never caching failures) so live typing makes zero publication or document reads beyond TRD-4's 60 s manifest refresh.
*Why:* Authoring interactions stay inert outside preview, capture-phase interception fires before component handlers, overlays survive draft remounts, and live typing stays fast.
*Cost:* Clicking a marked node during preview selects it in the editor instead of activating underlying links or buttons.

**FD29. Editor selection state lives on the hoisted SDK beside the draft board (FU11, INI-1, PRV-6).** (RFC-0075.) `Genoa` exposes `selectedNode(page)` and `onselection(page, listener)`, fed by the existing `highlight` message:

```ts
const focus = (nodeUid?: string) => { const mesh = artworks.get(nodeUid ?? ''); if (mesh) moveCameraTo(mesh.position) }
genoa.ondraft('sala-3d', draft => { rebuildScene(draft ?? published); focus(genoa.selectedNode('sala-3d')) })
genoa.onselection('sala-3d', focus)
```

*Why:* "selection" is symmetric with `selectNode` and `ondraft`, while "highlight" stays the wire message and DOM overlay. Holding the single `{ page, nodeUid }` beside the draft board lets sites subscribe before `preview` and keep listeners across a reopened channel. Exposing `selectedNode` alongside `onselection` handles the editor sending `highlight` before the debounced draft arrives. Alternatives rejected: an `onhighlight` callback alone (forces every site to store the value to survive late drafts), a subscription on `PageView` (recreated per draft), and framework helpers (unnecessary).
*Cost:* Adding two required members to `Genoa` is breaking for consumers who implement the interface by hand. The SDK does not verify that `nodeUid` exists in the page tree.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| FF1 | **A long-lived verifier refuses everything signed after a key rotation, and keeps trusting a key revoked since.** Breaks nothing stated for the SDK; core's verifier re-reads the manifest (`signing.md` VFY-1). A `Verifier` keeps the first manifest that verifies for its whole life, and refuses an unknown `keyId` from it without reading again, so a server-side site refuses every tree a rotated-in key signed until it restarts. Found 2026-12-13 by reading `registry()` in `packages/sdk/src/verify/client.ts`. | *History.* Fixed by RFC-0067 (issue #48): TRD-4. |
| FF2 | **The test of FJ1b still passes when `hoistGenoa` answers before it verifies the key manifest.** Breaks nothing observable today, since the first page read verifies it. The test of INI-1 that would fail did not carry FJ1b. Found 2026-12-14 by FS1. | fixed by amending RFC-0064: that test of INI-1 carries FJ1b |
| FF3 | **The test of FJ1b still passes when documents are fetched only after the publications.** Its tree holds one reference and its storage answers at once, so the order of the fetches cannot be seen. The test of RSL-3 that gates the publications did not carry FJ1b. Found 2026-12-14 by FS1. | fixed by amending RFC-0064: that test of RSL-3 carries FJ1b |
| FF4 | **A framework wrapper of the demos cannot show a prebuilt component placed under a dynamic one.** The subtree is left out. Breaks nothing stated, since the wrappers have no document. Cause: each wrapper renders a dynamic subtree with `renderResolved` and passes it no components. Found 2026-12-14 by reading the demos while drafting RFC-0067. | *History.* Fixed by RFC-0067: the renderer contract (RND-3). |
| FF5 | **A server that renders from a module-level hoist answers every request with an error after one storage outage at its start, until it is restarted.** Breaks nothing stated: INI-1 has the hoist reject, and FD6 leaves retrying to the site. A module that hoists with top-level `await` cannot retry: the runtime keeps its rejection and gives it to every later import, so the SvelteKit demo, rendered on the server, still answers 500 after storage is back, in its dev server, its preview and its function handler. A browser is not affected, since a reload evaluates the module again. The fix is a change of INI-1 that lets a server's hoist answer while storage is unreachable: `hoistGenoa({ rootPublicKey, storage, components, onUnreachable: 'defer' })`, after which `genoa.page` answers `unreachable` (RSL-4) until a read of the manifest succeeds (TRD-4), while a refused manifest still rejects. Found 2026-12-14 by rendering the SvelteKit demo on the server against a store that was down for its first request. | open |

### History

None. Until this document, the SDK's behavior was described only by its doc comments, and its
verification by `signing.md` VFY.

### Verification

The tests are `unit`, in Node with vitest, in `packages/sdk/src/` and, for the
framework packages, in their `src/`. Rendering is tested with jsdom.
The demos render pages the CMS signed (`components.md` Verification), outside every level.

**FS1.** 2026-12-14, falsification audit of every statement RFC-0064 adds or changes here, and
scenario audit of FJ1b, at `8c10c2f4`, by an agent that wrote none of the code. Removing a step of
FJ1b left its test passing twice: FF2, FF3.

**FS2.** 2026-12-14, the two assumptions of FD10 read in core's code while drafting RFC-0068, at
`36a37633`; no run. A page's tree is built by `pageEntryToReadableTree` without writing anything:
writing it and telling the webhooks are separate steps. Signing takes `getCurrentSigningKey`, the
key that signs page trees, and the SDK verifies any document type a subordinate key signed, so a
draft needs no new key. Building still refuses a slot under its minimum (`components.md` TRE-1),
and pins nothing for a component never published.

## Specification

### Initialization

#### INI-1 · Hoisting the SDK

`hoistGenoa` is the one place a site configures the SDK:

```ts
interface RenderingOptions {
  components?: PrebuiltComponents | ComponentRenderer   // RND-1, RND-3
  grants?: Grants                                       // INI-2
  loader?: ModuleLoader                                 // RND-2
}

interface ReadingOptions extends RenderingOptions {
  rootPublicKey: Uint8Array
  storage: Source                                       // TRD-1
  documents?: Record<string, (id: string) => Promise<unknown>>   // RSL-3
  platforms?: readonly string[]                         // PBL-1
  minimumRegistrySequence?: number                      // signing.md VFY-2
}

function hoistGenoa (options: ReadingOptions): Promise<ReadingGenoa>
function hoistGenoa (options: RenderingOptions): Promise<Genoa>

interface Genoa {
  render: (page: Page, options?: RenderCallOptions) => Promise<Rendered>   // RND-1
  view: <C>(page: Page, options?: RenderCallOptions) => Viewed<C>          // RND-3
  ondraft: (name: string, show: (draft?: DraftPage) => void) => () => void  // PRV-2
  selectNode: (page: string, nodeUid: string) => void                      // PRV-5
  /** The node of `page` selected in the page editor, or `undefined` when none is, or outside a preview. */
  selectedNode: (page: string) => string | undefined                       // PRV-6
  /** Calls `listener` when the node of `page` selected in the page editor changes, with `undefined` when none is selected any more, and at once when one already is. Answers a function that stops it. */
  onselection: (page: string, listener: (nodeUid?: string) => void) => () => void  // PRV-6
}

interface ReadingGenoa extends Genoa {
  verifier: Verifier
  page: (name: string) => Promise<Page>                                    // RSL-4
  preview: (options: PreviewOptions) => () => void                         // PRV-2
}
```

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Reading hoist | `rootPublicKey` and `storage` are given | A `Verifier` of them reads and verifies the key manifest before the hoist answers |
| Rendering hoist | Neither is given | Nothing is read, and the answer has no `page`, `verifier` or `preview` |
| Half configured | Only one of the two is given | Rejects with `TypeError: rootPublicKey and storage are given together or not at all` |
| Manifest unreadable | Reading it throws (TRD-1) | Rejects with that error, `UnreachableError('registry-absent')` when there is none |
| Manifest refused | It does not verify (`signing.md` VFY-2, VFY-3) | Rejects with an `Error` whose message is the refusal's reason |

- Test: `packages/sdk/src/hoist.test.ts`
- Level: unit

#### INI-2 · Grants to components written in the CMS

```ts
interface Grants {
  fetch?: boolean | ((url: string, init?: unknown) => Promise<unknown>)
  passthrough?: Record<string, unknown>
  document?: Document
}
```

Grants reach dynamic components only, and are set once for every page. A prebuilt component receives
none of them.

| Grant | Value | What a dynamic component gets |
| :-- | :-- | :-- |
| `fetch` | absent or `false` | No network: its data bridge's request throws |
| `fetch` | `true` | The environment's global `fetch`, behind the origins signed into its bundle |
| `fetch` | a function | That function, behind the same origins |
| `passthrough` | absent | `{}`, the same object for every component of one render |
| `passthrough` | an object | That object, by reference, when the call gives none |
| `document` | absent or a `Document` | Its nodes made for that document, or for the environment's when absent (RND-2) |

`passthrough` MAY also be given to one `render` or `view` call. It is shallow-merged over the hoisted
object for that call: the call's keys win, and every other hoisted key stays. The hoisted object is
not changed. No other grant differs between calls.

`document` is only what a dynamic component receives. It does not choose the document a mount host is
made in (RND-3).

- Test: `packages/sdk/src/hoist.test.ts`, `packages/sdk/src/execute/renderer.test.ts`
- Level: unit

### Reading the tree

#### TRD-1 · Reading documents

A `Source` is `{ read(path) }`, answering a document's text, or `undefined` when there is none.
`httpSource(baseURL, fetch?)` reads `<baseURL without trailing slashes>/<path>` with `fetch`, or the
global `fetch`: a 404 answers `undefined`, another status that is not OK throws
`UnreachableError('fetch-failed', '<path>: HTTP <status>')`. A request or a body read that rejects
throws `UnreachableError('fetch-failed', '<path>: <error>')`. A document that is not JSON throws
`UnreachableError('not-json', '<path> is not JSON')`. A `Source` of the site's own says it cannot
reach storage by throwing an `UnreachableError`. The paths are those of
[`components.md`](components.md) CMP-1: a page tree at `.genoacms/pages/readables/<name>`, a
publication at `.genoacms/components/public/<uid>/<publicationId>.json`.

- Test: `packages/sdk/src/verify/client.test.ts`
- Level: unit

#### TRD-2 · Reading a page tree

`verifier.pageTree(name)` answers `undefined` when no tree is stored, `{ valid: false, reason }` when
it does not verify as `genoacms.pageTree.v1` (`signing.md` VFY-1) or is not a tree, and
`{ valid: true, value }` otherwise. A node is a tree when, refused in this order with the reason
shown:

| Rule | Reason |
| :-- | :-- |
| it is an object | `node-not-an-object` |
| `component` is a non-empty string | `node-missing-component` |
| `type` is `prebuilt` or `dynamic` | `node-unknown-type` |
| `publicationId` and `uid` are each a string or absent | `node-publication-id-not-a-string`, `node-uid-not-a-string` |
| `uid` and `publicationId` are both present or both absent | `node-half-pinned` |
| a node of a published tree has no `nodeUid` | `node-uid-unexpected` |
| `nodeUid`, which only a draft holds (PRV-1), is absent or a non-empty string | `node-uid-invalid` |
| `data` is an object | `node-missing-data` |
| every value of `data` is a boolean, a number, a string, an array of strings, an array of references — TRD-3 (References in a tree) — or an array of nodes | `node-attribute-not-a-value (at '<name>')`, or a child's reason followed by ` (at '<name>')` |

An empty array reads as an array of strings.

- Test: `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/pageTree.test.ts`, `packages/sdk/src/page.test.ts`
- Level: unit

#### TRD-3 · References in a tree

A value of `data` MAY also be an array of references, each an object with exactly the members
`collection` and `id`, both non-empty strings ([`components.md`](components.md) TRE-5). A non-empty array is
read as strings when all its members are strings, as references when all are references, and as
nodes otherwise. Walking a tree (`walkTree`, `pinnedPublications`) visits nodes only.

- Test: `packages/sdk/src/verify/pageTree.test.ts`
- Level: unit

#### TRD-4 · A long-lived verifier re-reads the key manifest

A `Verifier` keeps the manifest it last accepted. Before it resolves a document's `keyId`
(`signing.md` VFY-1), it reads and verifies the manifest again as these rows say. It behaves as
core's resolver does, with the same numbers.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Fresh copy | Accepted less than 60,000 ms ago and lists the `keyId` | Used, with no read |
| Old copy | Accepted 60,000 ms ago or more | Read again at once, before the `keyId` is looked up |
| Unknown `keyId` | The copy does not list it, and it is not recorded absent | Looked up in a further read, begun no sooner than 5,000 ms after the last accepted one |
| Unknown after an old copy | The read of an old copy does not list it either | Looked up in a further read as above, so two reads are made, 5,000 ms apart |
| Lookups during the wait | Unknown ids arrive while such a read waits to begin | All share that one read |
| Lookups during a read | An unknown id arrives while a read is under way, which does not list it | Looked up in one more read, 5,000 ms after that one, shared by all such lookups |
| Several at once, read allowed | Ten unknown ids together, 5,000 ms or more after the last accepted read | The first begins a read at once, and the other nine share one more, 5,000 ms later |
| Still unknown | A read begun after the lookup arrived does not list it | Refused with `key-unresolvable: …`, and recorded absent for 60,000 ms |
| Recorded absent | Not listed, and asked again within 60,000 ms | Refused with no read of its own. A newer copy that lists the `keyId` overrides the record |
| Listed as revoked | The copy, read again when old, says so | Refused with no further read |
| Read fails | Reading throws | Every verification waiting on it throws, and nothing is recorded. An old copy is not used for them |
| Read refused | The manifest read does not verify, or is older (`signing.md` VFY-2) | Every verification waiting on it is refused with that reason |

After a failed or refused read, the next verification that needs a read reads again. Such a read does
not start the 5,000 ms anew. At most 1,024 ids are recorded absent, the oldest dropped first.

- Test: `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/page.test.ts`
- Level: unit

### Publications

#### PBL-1 · Reading a publication

`verifier.component({ uid, publicationId, type? })` answers `undefined` when nothing is published
there, and otherwise verifies it as `genoacms.componentPublication.v1` and refuses, with the reason
shown:

| Rule | Reason |
| :-- | :-- |
| `uid`, `publicationId`, `publisherId` and `name` are non-empty strings, `publishedAt` a number, `note` a string, `attributes` an object, `attributeOrder` an array of strings | `publication-missing-<member in kebab case>`, such as `publication-missing-publication-id` (`publication-not-an-object` for a payload that is not one) |
| `type` is `prebuilt` or `dynamic` | `publication-unknown-type` |
| a prebuilt one has no `executables` | `publication-unexpected-executables: …` |
| a dynamic one has a non-empty `executables`, each with a non-empty `platform` and `executableCode`, a number `compiledAt` and guard `ceilings`, no two of one platform | `publication-missing-executables`, `executable-…`, `publication-duplicate-platforms: …` |
| `uid`, `publicationId` and, when given, `type` equal the pin's | `publication-wrong-component: …`, `publication-wrong-publication: …`, `publication-wrong-type: …` |
| a dynamic one has a bundle for one of the verifier's `platforms` (default `['web-esmodule']`), the first in its own order | `publication-unsupported-platform: this SDK runs <platforms>, and this publication was built for <platforms>` |

A valid answer carries the publication, and the bundle selected when it is dynamic.

- Test: `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/publication.test.ts`
- Level: unit

#### PBL-2 · A publication's parameters

Every publication binds each `uid` in `attributeOrder` to its page-data key `schema.title`.
Reading a publication's parameters refuses when `attributeOrder` names an attribute `attributes`
does not describe (`publication-unknown-attribute: …`), an attribute has no `schema` object
(`publication-attribute-missing-schema: <uid>`) or no string `title`
(`publication-attribute-unnamed: …`), or two titles are equal once trimmed
(`publication-duplicate-attribute-name: …`).

For a **dynamic** publication, `attributeNames(publication)` returns those `schema.title` keys in
`attributeOrder` (positional parameters). For a **prebuilt** publication,
`attributeProps(publication)` returns `Array<{ name: string, key: string }>`, where `key` is
`schema.title` and `name` is `attribute.name`, refusing any attribute whose `name` does not qualify
(`components.md` CMP-15), checked in `attributeOrder` in this order per attribute:

| Case | Condition | Refusal |
| :-- | :-- | :-- |
| Missing prop name | `attribute.name` is not a non-empty string | `publication-attribute-missing-prop-name: <uid>` |
| Invalid prop name | `attribute.name` fails `^[A-Za-z][A-Za-z0-9_]*$` | `publication-attribute-invalid-prop-name: <uid>: "<name>"` |
| Reserved prop name | `attribute.name` is one of `key`, `ref`, `is`, `passthrough`, `constructor`, `hasOwnProperty`, `isPrototypeOf`, `propertyIsEnumerable`, `toLocaleString`, `toString`, `valueOf` | `publication-attribute-reserved-prop-name: <uid>: "<name>"` |
| Duplicate prop name | Two attributes carry the same `attribute.name` | `publication-duplicate-prop-name: "<name>"` |

- Test: `packages/sdk/src/verify/publication.test.ts`
- Level: unit

### Resolution

#### RSL-1 · Resolving a page

Reading a page (RSL-4) resolves its verified tree into plain data: each node's publication is read,
checked against its pin, and joined with the node's values.

```ts
interface ResolvedNodeBase {
  component: string                 // what the page calls it
  name: string                      // what the publication calls it
  uid: string
  publicationId: string
  nodeUid?: string                  // the tree's, only in a draft (PRV-5)
}

interface ResolvedPrebuiltNode extends ResolvedNodeBase {
  type: 'prebuilt'
  values: Record<string, ResolvedValue>   // keyed by prop name (PBL-2)
  slots: string[]                         // the keys of `values` that hold child nodes
  executable?: never
}

interface ResolvedDynamicNode extends ResolvedNodeBase {
  type: 'dynamic'
  values: ResolvedValue[]                 // in parameter order (PBL-2)
  slots: number[]                         // the indices of `values` that hold child nodes
  executable: PublishedExecutable
}

type ResolvedNode = ResolvedPrebuiltNode | ResolvedDynamicNode

type ResolvedValue =
  boolean | number | string | readonly string[] | readonly ResolvedNode[] | readonly unknown[]
```

For a prebuilt node, each attribute's value is read from `node.data` as an own property under its
`schema.title` key and stored in `values` under its prop `name` (PBL-2). For a dynamic node, each
value is read under `schema.title` and stored in `values` in `attributeOrder`. `slots` lists, in
`attributeOrder`, each value that holds one or more child nodes. A slot the tree stores empty is an
empty array that `slots` does not list. The SDK adds no class instance, function or symbol to a
resolved node, so it survives JSON whenever its documents do (RSL-3).

Every publication the tree pins is requested before any node is resolved, and each `uid` and
`publicationId` is fetched and verified once. A slot's value becomes its nodes resolved, in order.
Resolution refuses the page with the first fault in depth-first page order:

| Fault | Reason |
| :-- | :-- |
| A node was never published | `node-unpublished: …` |
| Nothing is published at a pin | `node-publication-absent: …` |
| PBL-1 or PBL-2 refuses a publication | its reason |
| The node holds no value for a parameter | `node-missing-attribute: …` |

A failure to read a document fails the whole resolution (RSL-4). The package root exports no
function that resolves a tree on its own.

- Test: `packages/sdk/src/execute/resolve.test.ts`, `packages/sdk/src/page.test.ts`
- Level: unit

#### RSL-2 · The prebuilt components a page needs

`componentsUsed(root)` lists the publication names of a resolved tree, each once, in the order first
met. It descends into the values that each node's `slots` lists, and into no other value.
`missingComponents(root, supplied)` lists those of prebuilt nodes that `supplied` lacks. Whether a
value is a slot is told by `slots` alone, never by what the value holds.

- Test: `packages/sdk/src/execute/resolve.test.ts`
- Level: unit

#### RSL-3 · Resolving documents

A page resolves with the `documents` given to `hoistGenoa` (INI-1), keyed by collection name, `{}`
when absent. A tree may hold a reference (TRD-3) into a collection that `documents` has no function for. Such
a tree is refused before any publication is requested or any resolver called. The reason is
`document-resolver-missing: '<collection>', …`, each such collection once, in depth-first page
order. Every reference the tree holds is then resolved at once, with the publications (RSL-1), each
`collection` and `id` once, by calling that collection's resolver with the `id`. A resolver
answering `undefined` leaves the reference out. A resolver that rejects fails the page as RSL-4
says. A resolver that throws instead of returning a promise is treated as one that rejects. Refusals
and failures surface in depth-first page order, as in RSL-1.

A reference value becomes, in a node's `values`, the documents its resolvers answered, in the order
of the references, and `slots` never lists it. The list `genoa.page` answers is frozen, and the
documents in it are not. Every node referencing one document is given the same
object, as `passthrough` is (INI-2). A value the tree stores empty is an empty array, whatever its
attribute's type, and reaches the component as one. A document is what its resolver answered, so a
page crosses a process boundary only as well as its documents do.

- Test: `packages/sdk/src/execute/resolve.test.ts`, `packages/sdk/src/hoist.test.ts`, `packages/sdk/src/page.test.ts`, `packages/sdk/src/preview/channel.test.ts`
- Level: unit

#### RSL-4 · Reading a page by name

`genoa.page(name)` reads the tree (TRD-2), verifies it and resolves it (RSL-1) into one result:

```ts
type PageFailureKind = 'absent' | 'refused' | 'unreachable'

type Page =
  | { ok: true, name: string, root: ResolvedNode }
  | { ok: false, name: string, kind: PageFailureKind, reason: string }
```

| Condition | `kind` | `reason` |
| :-- | :-- | :-- |
| No tree is stored | `absent` | `page-absent: nothing is published as '<name>'` |
| The tree is refused (TRD-2) | `refused` | TRD-2's |
| Resolution refuses it (RSL-1, RSL-3) | `refused` | that refusal's |
| Reading the manifest, a key file, the tree or a publication throws an `UnreachableError` (TRD-1) | `unreachable` | `<its reason>: <its message>` |
| A document resolver rejects with an `UnreachableError` | `unreachable` | `resolver-failed: <collection>/<id>: <its reason>: <its message>` |

A key file, and a manifest read again (TRD-4), are read inside `genoa.page`. An outage of either is
answered as `unreachable` with `<its reason>: <its message>`.

These are the only failures answered as `unreachable`. A `Source` or a resolver signals an outage by
throwing an `UnreachableError`, which the package root exports. Any other error, such as a
`TypeError` thrown by the site's resolver, makes `genoa.page` reject with that same error. `name` is
the name asked for, in a failed page too.

- Test: `packages/sdk/src/page.test.ts`
- Level: unit

### Rendering

#### RND-1 · Rendering a page

```ts
type ComponentFunction = (props: never) => unknown
type PrebuiltComponents = Record<string, ComponentFunction>

interface NodeFailure { component: string, reason: string }

interface RenderCallOptions {
  passthrough?: Record<string, unknown>          // INI-2
  onfailure?: (failure: NodeFailure) => void
}

type Rendered =
  | { ok: true, value: Node, failures: NodeFailure[], unmount: () => void }
  | { ok: false, reason: string }
```

`genoa.render(page, options)` renders a page into a DOM node. A page that is not `ok` answers
`{ ok: false }` with the page's `reason`. The hoisted `components` are either a record of functions
by publication name, or a renderer (RND-3).

Before anything renders, a page is refused in either of these cases:

| Case | Reason |
| :-- | :-- |
| A record supplies something other than a function | `component-not-a-function: '<name>' is <type>` |
| A prebuilt component is not supplied | `component-not-supplied: this page uses '<name>', …` |

A function of a record is called with one props object keyed by its attributes' prop names (PBL-2),
`{}` when it has none. Each prop that `slots` lists holds its children rendered first, in order, and
every other prop holds the node's value. A dynamic component is called positionally with its values
in parameter order, slots rendered the same way, followed by the reserved arguments (RND-2).

When a node carries `nodeUid` and renders to a DOM `Element`, that element gets the attribute
`data-genoa-node` with its value. Nothing is wrapped around it, and without `nodeUid` nothing is added.

The SDK itself calls a record's functions and dynamic components. Such a node is left out, with
nothing in its place, when its component:

- throws (`component-threw: <error>`)
- trips a guard (`guard-exhausted: <guard> (limit <limit>)`)
- returns no DOM node (`component-returned-not-a-node: …`)

A node whose `mount` throws is left out the same way (RND-3). When a node left out is the root, the
page fails with that reason. A framework package's `mount` does not throw a component's error, which
is the framework's to handle (FWK-1, FWK-2). `onfailure` is called for every node fault, and
`failures` holds those met before the promise resolved.

`renderResolved(root, options)` renders a resolved node outside a hoist. Its options are
`components` (a record), `passthrough`, `document`, `fetch` (a function, no network when absent) and
`loader`. The package root exports no function that reads or resolves and renders in one call.

- Test: `packages/sdk/src/execute/render.test.ts`, `packages/sdk/src/execute/renderer.test.ts`
- Level: unit

#### RND-2 · Running a dynamic component

A dynamic component's bundle is evaluated by the hoisted `loader`, by default as a module from a
blob URL, or a data URL where blob URLs cannot be imported, once per publication within a render. Its
default export is called with its values, then the granted `fetch` or `undefined` (INI-2),
`undefined`, the DOM facade and the call's `passthrough`. A bundle that does not evaluate
(`module-evaluation-failed: …`), has no default export (`executable-missing-export: …`), or exports
something other than a function (`executable-export-not-a-function: …`) fails its node as RND-1
does.

The facade builds elements, text and fragments in an inert document made from the host's, and
refuses the tags `script`, `iframe`, `object`, `embed`, `link`, `base`, `meta`, `frame`,
`frameset` and `style`, in any case (`dom-refused-tag: …`). Without a host document every call throws `no-document: …`. The
rendered page is adopted into the host document.

A resolved node carries code that rendering runs without verifying it again. A site renders only a
page its own hoist read, or one received from its own server.

- Test: `packages/sdk/src/execute/dom.test.ts`, `packages/sdk/src/execute/module.test.ts`, `packages/sdk/src/execute/render.test.ts`, `packages/sdk/src/hoist.test.ts`
- Level: unit

#### RND-3 · The renderer contract

A framework takes part by implementing one function, `mount`. `@genoacms/sdk` imports no framework,
and depends on none.

```ts
type Unmount = () => void

interface ComponentRenderer<C = unknown> {
  components: Readonly<Record<string, C>>        // by publication name
  mount: (component: C, node: ResolvedPrebuiltNode, host: Element, view: PageView<C>) => Unmount | void
}

interface PageView<C = unknown> {
  componentFor: (node: ResolvedPrebuiltNode) => C
  render: (node: ResolvedNode) => Promise<Rendered>
  report: (failure: NodeFailure) => void
}

type Viewed<C = unknown> =
  | { ok: true, root: ResolvedNode, view: PageView<C> }
  | { ok: false, reason: string }

function defineRenderer<C> (definition: ComponentRenderer<C>): ComponentRenderer<C>
```

Only an object `defineRenderer` returned is read as a renderer. Any other `components` is a record of
functions (RND-1).

`genoa.view(page, options)` answers without waiting. It refuses a page that is not `ok` with its
`reason`, and a page using an unregistered component with `component-not-supplied: …` (RND-1).

Under `genoa.render`, each prebuilt node becomes a `div` styled `display: contents`, the mount
`host`. `mount` receives it with the node, whose slots the SDK leaves to the renderer. `mount` is given
no grant (INI-2).

`host` is made in the environment's `document`, never in `grants.document`. A root `host` is answered
still in it, and a `host` under a dynamic parent moves with that parent (RND-2). When the rendered page
is placed in an element, `host` belongs to that `element.ownerDocument`, as any DOM node does. Without
an environment document a prebuilt node fails with `no-document: …`.

A `mount` that throws leaves the node out (`component-threw: <error>`). A fault given to `view.report`
reaches `onfailure`. `failures` holds it when it is reported before the render answers, during
`mount` included.

`view.render(node)` renders a subtree the same way, so prebuilt and dynamic components nest in each
other to any depth. A render owns the mounts made for it. It also owns those of every `view.render`
call made on the view its mounts were given. Its `unmount` calls each `Unmount` of all of them once,
nested ones included.

- Test: `packages/sdk/src/execute/renderer.test.ts`, `packages/sdk/src/manifest.test.ts`
- Level: unit

### Framework packages

#### FWK-1 · Registering a framework's components

| Package | Components are registered with | The hoist is provided with |
| :-- | :-- | :-- |
| `@genoacms/svelte` | `svelte(components)` | `provideGenoa(genoa)` during component initialization |
| `@genoacms/react` | `react(components)` | `<GenoaProvider genoa={genoa}>` |
| `@genoacms/vue` | `vue(components)` | `provideGenoa(genoa)` in `setup` |

Each factory takes the framework's components by publication name and returns a renderer (RND-3).
Its `mount` renders the component into the host with the node's `values` as its props, so that
`<Children>` works inside it, and its `Unmount` removes it. Each package declares the SDK and its
framework as peer dependencies. The Svelte package is for Svelte 5, with runes and snippets. Each also
exports `useGenoaNode` and `useGenoaNodeUid` (PRV-5).

A component that `mount` mounted may throw, itself or in a child it renders with `<Children>`:

- `mount` does not throw that error.
- `view.report`, and so `onfailure`, receives `{ component, reason: 'component-threw: <error>' }`.
- `component` is that of the node `mount` received.
- The node's `host` stays, holding whatever the framework left in it, and the render is `ok`, for a
  root too.
- An error of the first rendering is reported during `mount`, so `failures` holds it (RND-3).

- Test: `packages/svelte/src/page.test.ts`, `packages/react/src/page.test.tsx`, `packages/vue/src/page.test.ts`
- Level: unit

#### FWK-2 · `<GenoaPage>` and `<Children>`

Every framework package exports both, used as in this Svelte example:

```svelte
<GenoaPage page={data.page} />

<!-- inside the Gallery component, which receives { images, children } -->
<Children nodes={children} />
```

`<GenoaPage>` takes `page`, and optionally `passthrough`, `onrefused: (reason: string) => void` and
`onfailure: (failure: NodeFailure) => void`. `<Children>` takes `nodes`, a slot's value. `passthrough`
and `onfailure` are passed to `genoa.view` (RND-3), and act as on a `render` call (INI-2, RND-1).

| Case | Outcome |
| :-- | :-- |
| `genoa.view` refuses the page (RND-3) | Nothing is rendered, and `onrefused` gets the reason, or `console.error` when it is absent |
| A prebuilt node | The registered component, in the framework's own tree, with the node's `values` as props |
| A slot prop | The child nodes, which the component renders with `<Children>` |
| A dynamic node, in a browser | Rendered by `view.render`, its DOM nodes placed in an element styled `display: contents` |
| A dynamic node, rendered on a server | An empty element, filled in the browser |
| A node with a `nodeUid`, only in a draft | Its component gets it from the node's context (PRV-5), with nothing wrapped around it. A dynamic node's element gets it as `data-genoa-node` |
| Another `page` is passed, with no draft shown | The new page replaces the old |
| A draft of `page.name` is handed over (PRV-3) | It is shown in place of `page`, as another page would be |
| A `page` of the same name is passed while a draft is shown | The draft stays |
| The draft is discarded (PRV-2) | `page` is shown again |
| A `page` of another name is passed | The draft is dropped, and the new page is shown |
| A `page` of the dropped draft's name is passed later | `page` is shown, until `ondraft` hands over a draft |

A dynamic component's nodes are placed, never turned into markup. A prebuilt component's own error
inside the framework tree is handled as the framework handles any other. Neither `view.report` nor
`onfailure` receives it. Components under a dynamic node are mounted by `mount`, so FWK-1 covers
them.

| Used outside its provider | Fails with |
| :-- | :-- |
| `<GenoaPage>` outside a provided hoist | `genoa-not-provided: GenoaPage is outside a provided hoist` |
| `<Children>` outside a `<GenoaPage>` or a mounted component | `genoa-not-provided: Children is outside a GenoaPage or a mounted component` |

In a browser, a mounted `<GenoaPage>` says that `page.name` is shown, with `genoa.ondraft` (PRV-2),
whether `page` is `ok` or not. It stops saying so when it is unmounted or given another name. A
server render says nothing.

- Test: `packages/svelte/src/page.test.ts`, `packages/react/src/page.test.tsx`, `packages/vue/src/page.test.ts`
- Level: unit

### Preview

#### PRV-1 · A signed page draft

A page draft is a signed envelope (`signing.md` ENV-1) of the type `genoacms.pageDraft.v1`, signed by
the key that a preview grant delegates (PRV-4). Its payload has exactly these members:

```ts
interface PageDraft {
  draft: true
  name: string             // the page's name
  signedAt: number         // when it was signed, ms since the Unix epoch; orders drafts (PRV-3)
  root: ReadablePageNode   // TRD-2, TRD-3
}
```

`root` is the tree that building the page as it stands in the editor would write
([`components.md`](components.md) TRE-2, TRE-3, TRE-5), each node with its `nodeUid` (TRD-2). A draft is never a published page: `verifier.pageTree`, and so `genoa.page`, refuses one with
`envelope-wrong-type: expected genoacms.pageTree.v1, found genoacms.pageDraft.v1` (TRD-2).

`verifier.pageDraft(candidate: unknown, grant: unknown, now?: number): Promise<Verdict<PageDraft>>`,
exported from `@genoacms/sdk/verify`, verifies the grant and then the envelope with the grant's key (PRV-4).
It then refuses with the first of these. A draft is valid as long as its grant is.

| Case | Reason |
| :-- | :-- |
| The payload is not an object with exactly those four members | `page-draft-malformed: payload` |
| `draft` is not `true` | `page-draft-malformed: draft` |
| `name` is not a non-empty string | `page-draft-malformed: name` |
| `signedAt` is not a non-negative safe integer (`Number.isSafeInteger`) | `page-draft-malformed: signedAt` |
| `root` is not a tree (TRD-2) | `page-draft-malformed: root: <TRD-2's reason>` |

- Test: `packages/sdk/src/verify/pageDraft.test.ts`
- Level: unit (wanted e2e: core's run frames a site that does not run the SDK)

#### PRV-2 · The preview channel

```ts
interface PreviewOptions { origin: string }   // the origin of the page editor's window

type PreviewMessage =
  // the editor to the site; `draft` is the envelope of PRV-1, `grant` that of PRV-4
  | { protocol: 'genoacms.preview.v1', kind: 'draft', id: string, draft: unknown, grant: unknown }
  | { protocol: 'genoacms.preview.v1', kind: 'highlight', page: string, nodeUid: string | null }
  // the site to the editor
  | { protocol: 'genoacms.preview.v1', kind: 'ready', page: string }
  | { protocol: 'genoacms.preview.v1', kind: 'accepted', id: string }
  | { protocol: 'genoacms.preview.v1', kind: 'refused', id: string, reason: string }
  | { protocol: 'genoacms.preview.v1', kind: 'select', page: string, nodeUid: string }   // PRV-5
```

`genoa.preview({ origin })` (INI-1) opens the channel, and returns a function that closes it.
`genoa.ondraft(name, show)` says that the page `name` is shown, and returns a function that says it
no longer is. No channel is open until `preview` is called.

| Case | Outcome |
| :-- | :-- |
| `origin` does not parse, or is not an `http:` or `https:` origin as a URL parser writes it | `preview` throws `TypeError: preview origin must be an origin such as https://cms.example.com` |
| There is no window, or the window has no parent window | Nothing is listened to and nothing is sent |
| A `message` event from the parent window, its `origin` exactly equal to `origin`, holding a `draft` message with a string `id` | Handled by PRV-3 |
| The same, holding a `highlight` message with a string `page` and a `nodeUid` that is a string or `null` | Handled by PRV-5 and PRV-6 |
| Any other `message` event, whatever its `data` | Ignored, with no reply |
| `preview` is called again, with a valid `origin` | The earlier channel is closed, as in the next row, and the new one opened |
| The channel is closed | Later messages are ignored, a draft still being resolved is dropped with no reply, and each listener holding a draft is given `undefined` |

`preview` judges `origin` first, before it looks for a window or touches an open channel. So an
invalid one throws on a server too, and a call that throws leaves the open channel working. The close
function of a channel that a later `preview` replaced does nothing.

Every message the site sends goes to the parent window, with `origin` as its target origin. An open
channel sends `ready` on every `ondraft` call, also for a page shown again. On opening, it sends one
for each page name already shown.

A listener added for a name whose draft is held is given that draft during the `ondraft` call. The
sender of drafts answers each `ready` with its latest draft of that page, when it has one (issue
#30). So a page shown again, its draft forgotten (PRV-3), shows the published page until the sender
answers.

- Test: `packages/sdk/src/preview/channel.test.ts`, `packages/sdk/src/hoist.test.ts`
- Level: unit (wanted e2e: core's run frames a site that does not run the SDK)

#### PRV-3 · Showing a draft

```pseudo
draft = verifier.pageDraft(message.draft, message.grant)  // PRV-1, PRV-4
require a listener of draft.name
require draft.signedAt is not older than the one shown for draft.name
page = resolve draft.root with the hoisted documents      // RSL-1, RSL-3
require that genoa.view(page) accepts it                  // RND-3
require the listener and the order again
call every listener of draft.name with page               // kept in memory only
send accepted with the message's id
```

A listener is given a `DraftPage`, `{ ok: true, name, root }`, which is a `Page` (RSL-4), or
`undefined` when the draft is discarded (PRV-2). The SDK keeps a draft in memory only: it writes it
to no storage, web storage included, and to no cache. `genoa.page` never answers it. A failed
requirement sends `refused` with the message's `id` and this reason:

| Case | Reason |
| :-- | :-- |
| PRV-1 or PRV-4 refuses the draft or its grant | that refusal's, or the envelope's |
| No listener has the draft's name | `preview-page-not-shown: '<name>'` |
| A draft signed later is already shown for the name | `preview-draft-superseded: '<name>'` |
| Resolution refuses it (RSL-1, RSL-3) | that refusal's |
| `genoa.view` refuses it (RND-3) | `genoa.view`'s |
| Reading fails as RSL-4 answers `unreachable` | the `unreachable` reason of RSL-4 |
| Anything else is thrown | `preview-failed: <error>`, and the error goes to `console.error` |

So that typing causes no reads, a verified publication is kept in memory while the key that signed it is
trusted (TRD-4), and a document read for a draft until the channel closes. A read that failed is not kept.

A refused draft changes neither what is shown nor its time. A draft of a name with no listener is
refused before any publication it pins is read.

The order is judged again when a draft's resolution finishes. So a draft older than the one shown is
never shown, whatever order they finish in. Only a later `signedAt` supersedes. Of drafts of one page
with an equal `signedAt`, the one that finishes resolving last is shown.

The shown draft and its time are kept while the name has a listener. They are forgotten when its last
listener is gone, or the channel is closed. A listener that throws is reported to `console.error`, and
the others are still called.

- Test: `packages/sdk/src/preview/channel.test.ts`
- Level: unit (wanted e2e: core's run frames a site that does not run the SDK)

#### PRV-4 · Delegated preview grant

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
then refuses with the first matching rule (`now` defaults to `Date.now()`). Base64 decoding checks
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
(signature included), bounded to 32 entries (oldest evicted first). Before reusing a cached grant,
the verifier checks `now < cached.expiresAt` and checks `cached.issuerKeyId` against the manifest
(respecting TRD-4's 60,000 ms refresh and revocations).

`verifier.pageDraft(candidate: unknown, grant: unknown, now?: number): Promise<Verdict<PageDraft>>`
verifies `grant` first, then verifies `candidate` as `genoacms.pageDraft.v1` against
`{ alg: grant.alg, publicKey }` requiring `candidate.keyId === grant.keyId`
(`preview-grant-key-mismatch`), and refuses `draft.name !== grant.page` with
`preview-grant-wrong-page: '<name>'`.

- Test: `packages/sdk/src/verify/previewGrant.test.ts`, `packages/sdk/src/verify/pageDraft.test.ts`
- Level: unit

#### PRV-5 · Interactive node selection and highlight

Published trees omit `nodeUid`, so production renders zero preview attributes. In preview drafts,
framework packages provide the active node's `nodeUid` via context (without adding any wrapper
element or mutating component props) and export two helpers:

| Package | Element binding (`data-genoa-node` in preview; no-op in production) | Raw UID helper (for Three.js / custom click) |
| :-- | :-- | :-- |
| `@genoacms/svelte` | `const editable = useGenoaNode()` → `<el use:editable>` | `useGenoaNodeUid(): () => string \| undefined` |
| `@genoacms/react` | `<el {...useGenoaNode()}>` | `useGenoaNodeUid(): string \| undefined` |
| `@genoacms/vue` | `<el v-bind="useGenoaNode()">` | `useGenoaNodeUid(): ComputedRef<string \| undefined>` |

For dynamic nodes and vanilla `genoa.render` element results, the SDK stamps `data-genoa-node`
directly on the rendered element (or dynamic host) when `node.nodeUid` is present. `genoa.selectNode(page, nodeUid)`
posts `{ protocol: 'genoacms.preview.v1', kind: 'select', page, nodeUid }` when the preview channel
is open and is a no-op otherwise.

While `genoa.preview({ origin })` (PRV-2) is open, the channel attaches a capture-phase `click`
listener, `pointermove`/`pointerleave`, `scroll`/`resize` listeners, and a `MutationObserver` +
`ResizeObserver`, maintaining two non-interactive `position: fixed` overlays (hover and selection). Measuring an
element with `[data-genoa-node]` uses `getBoundingClientRect()`, descending through any
`display: contents` host (such as a dynamic node) with a `Range` fallback if empty.

| Event | Outcome |
| :-- | :-- |
| Pointer moves over an element inside `[data-genoa-node]` | Hover overlay frames the matched element's bounding rect and records pointer coordinates |
| Pointer leaves the document (`pointerleave`) | Clears pointer coordinates and hides the hover overlay |
| Capture-phase click inside `[data-genoa-node]` on a page with a shown draft | Calls `preventDefault()` and `stopPropagation()`, and posts `{ protocol: 'genoacms.preview.v1', kind: 'select', page, nodeUid }` to the parent |
| Component calls `genoa.selectNode(page, nodeUid)` while channel is open | Posts `{ protocol: 'genoacms.preview.v1', kind: 'select', page, nodeUid }` to the parent |
| Parent posts `highlight` for a shown page with `nodeUid` | Stores `nodeUid`, frames `[data-genoa-node="<nodeUid>"]` in the selection overlay, and scrolls it into view |
| Parent posts `highlight` for an unshown page, `nodeUid: null`, or unknown `nodeUid` | Clears selection overlay (unshown page is ignored without error) |
| DOM mutates after an async/framework render, or layout resizes/scrolls | `MutationObserver`/`ResizeObserver` and scroll/resize listeners recompute the selection overlay and re-target/re-measure the hover overlay |
| The preview channel closes | Disconnects observers and removes all listeners and both overlay elements |

The same `highlight` message also updates the selection state in PRV-6.

- Test: `packages/sdk/src/preview/channel.test.ts`, `packages/sdk/src/execute/render.test.ts`, `packages/svelte/src/page.test.ts`, `packages/react/src/page.test.tsx`, `packages/vue/src/page.test.ts`
- Level: unit

#### PRV-6 · Observing the editor's selection

`Genoa` exposes `selectedNode(page)` and `onselection(page, listener)` (INI-1), fed by the existing `highlight` message (PRV-2). The hoisted SDK holds at most one selection, `{ page, nodeUid }`, beside the draft board, so listeners may be added before `preview` and survive a reopened channel. The SDK does not check that `nodeUid` exists in any tree.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Selection set or changed | `highlight` carries a string `nodeUid` differing from the held `{ page, nodeUid }` | Held selection is replaced; listeners of a replaced other page receive `undefined`, then listeners of `page` receive `nodeUid` |
| Duplicate highlight | `highlight` repeats the currently held `page` and `nodeUid` | Ignored; no listener is called |
| Selection cleared for held page | `highlight` carries `nodeUid: null` for the held `page` | Held selection is cleared; listeners of `page` receive `undefined` |
| Clear for another page | `highlight` carries `nodeUid: null` for another page, or when none is held | Ignored; held selection and listeners are unchanged |
| Before draft or listener | `highlight` arrives with no draft shown or no listener for `page` | Held anyway so `selectedNode(page)` answers `nodeUid` when a draft or listener arrives |
| Channel closed | `preview` close function runs or channel is replaced | Held selection is cleared and listeners of the held page receive `undefined`; listeners remain registered |
| Subscribe while selected | `onselection(page, listener)` is called while `page` holds `nodeUid` | `listener(nodeUid)` runs synchronously during `onselection` |
| Subscribe while unselected | `onselection(page, listener)` is called while `page` has no selection | `listener` is not called |
| Local `selectNode` | Site calls `genoa.selectNode(page, nodeUid)` (PRV-5) | Does not change `selectedNode`; the editor's `highlight` remains the source of truth |
| Outside preview | Rendering-only hoist, production, or server | `selectedNode(page)` returns `undefined` and `onselection` never calls `listener` |

Multiple listeners for a page are independent, and each stop function is idempotent. A listener stopped during delivery is not called. A listener that throws is reported with `console.error` and the remaining listeners still run. If a newer selection replaces or clears the held one during delivery, remaining listeners are not given the stale value.

- Test: `packages/sdk/src/preview/selection.test.ts`, `packages/sdk/src/preview/channel.test.ts`, `packages/sdk/src/hoist.test.ts`
- Level: unit
