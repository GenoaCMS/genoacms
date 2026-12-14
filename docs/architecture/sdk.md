---
type: architecture
title: Consumer SDK
prefix: F
codes: [INI, TRD, PBL, RSL, RND, FWK]
verified: 0bf6d1d4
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
  end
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
  click verify "signing.md"
```

The package has two halves. `@genoacms/sdk/verify` fetches and verifies, assumes no browser, and is
what another platform's SDK mirrors. The package root adds hoisting, resolution and rendering, which
need an ES module host and a DOM. The framework packages build on the root's renderer contract. This
document covers what the SDK does with a page tree and the publications it pins, and what those
packages do. Out of scope, and specified elsewhere: resolving keys, the key manifest and the
consumer's mark ([`signing.md`](signing.md) VFY); the envelope ([`signing.md`](signing.md) ENV); what
core writes into a tree and a publication ([`components.md`](components.md) TRE, PUB).

### Use cases

```mermaid
flowchart LR
  site[Consuming site]
  subgraph sdk [SDK]
    FJ1([Render a page])
  end
  site --- FJ1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| FJ1 | Render a page | Consuming site | |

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

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| FU1 | 2026-12-13: the SDK gets an architecture document of its own, written from the code at `dfc17c18`. Its statements stay `unverified` until the tests carry their IDs. | this document |
| FU2 | 2026-12-13, issue #45: the site resolves the documents a page references through callbacks it gives the SDK when it initializes it, one per collection, called with the document's `id`. The SDK resolves them all at once. | FD4, FD5; INI-1, RSL-3 |
| FU3 | 2026-12-13: the SDK gets an initialization phase, `hoistGenoa`: the site tells it once how to read storage and the database, and it reads and verifies the key manifest then; everything else is done on demand. It comes now as a thin layer over the existing entry points, carrying only what document references need. A later refactor moves the rest onto it: the prebuilt `components` and the other render options, the demos and their wrappers, and the manifest refresh of FF1; it then deprecates and removes `Verifier`, `resolvePage` and `renderPage` as entry points. | FD6; INI-1 |
| FU4 | 2026-12-14: **New** (RFC-0067). `hoistGenoa` is the one place a site configures the SDK: storage, the document resolvers, the prebuilt components, and the grants given to components written in the CMS (`fetch`, `passthrough`, `document`), set once for every page. The site reads a page with `genoa.page(name)`, which reads, verifies and resolves it into one result with one refusal shape, and renders it through `genoa.render` or a framework package. | FU3, FD7, FF1; INI-1, TRD-2, RSL-1, RSL-3, RND-1, RND-2 |
| FU5 | 2026-12-14: **New** (RFC-0066). a prebuilt component receives its values as named props. Every attribute of both component kinds carries a prop name, chosen in the registrar and signed in its publication, and the SDK passes each prebuilt value under that name. Reordering attributes in the CMS no longer changes what a component receives. A prebuilt publication signed before prop names existed is refused until it is published again. | `components.md` NU19; FD8; PBL-2, RSL-1, RSL-2, RND-1 |
| FU6 | 2026-12-14: **New** (RFC-0067). framework integrations are packages of their own (`@genoacms/svelte`, `@genoacms/react`, `@genoacms/vue`), built on a public renderer contract of the SDK that anyone can implement for another framework. The SDK holds no framework code. They replace the wrappers the demos copy. | FD1, FD9, FU4 |
| FU7 | 2026-12-14: **New** (no RFC yet). a hoisted SDK can open, on request, a channel through which it accepts a page's runtime artifacts while the page is shown, and renders them in place of the current page. It is the receiving side of the page preview (issue #30): signed drafts the page editor posts to the site. The format of a signed draft is defined with this channel, and core sends it under issue #30. | FU4, FD10 |
| FU8 | 2026-12-14: **New** (RFC-0067). `Verifier` stays in `@genoacms/sdk/verify` for sites and webhook receivers that verify without rendering. Only `resolvePage` and `renderPage` leave the package root. A page `genoa.page` answers is plain data, so a server can read it and a browser can render it. A server's hoist then needs no components, and the hoist that renders registers them. `passthrough` may also be given to a single render. An attribute's `name` is its prop name; its `uid` keeps its own role. The publication format stays as it is: the change is breaking, and a publication whose names do not qualify is refused. | FU3, FU4, FU5; FD1, FD7, FD8, FD9 |

**FD1. Verifying and rendering are separate halves (TRD-1).** `@genoacms/sdk/verify` holds
everything that fetches and verifies; the root adds resolution and rendering.
*Why:* verifying is portable and rendering is not: a `web-esmodule` bundle needs an ES module host,
and rendering needs a DOM. A consumer that only wants a verdict ships no executor.
*Cost:* two entry points to keep apart.

**FD2. A fault in the documents fails the page; a fault in a component's code is contained (RSL-1,
RND-1).** A publication that is absent, does not verify, is not the one pinned, or lacks a value
refuses the whole page. A component that throws, trips a guard or returns no node is left out, and
its parent renders without it.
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

**FD7. **New** (RFC-0067). A site configures the SDK once, and reads a page in one call (FU4).** Today a site hoists the
SDK, reads and checks a tree, then passes its prebuilt components and grants at every render:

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

It then configures everything in one place, and a page is one result:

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

**FD8. **New** (RFC-0066). Values arrive by prop name, not by position (FU5).** A prebuilt component no longer receives
its values in attribute order:

```ts
// today: the site repeats the attribute order, and a reorder in the CMS swaps the props silently
provideBindings({ Hero: { component: Hero, props: ['title', 'image'] } })
// then: the publication signs each attribute's prop name, and the SDK passes { title, image }
components: svelte({ Hero })
```

The prop name is the attribute's `name`, which an attribute today fills with its `uid`; the `uid`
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

**FD9. **New** (RFC-0067). A framework integration is a package of its own, on a public renderer contract (FU6).** The
Svelte demo copies four files (`context.ts`, `GenoaComponent.svelte`, `GenoaChildren.svelte`,
`DomSubtree.svelte`) into every site, and the React and Vue demos one wrapper each. They become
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

**FD11. **New** (RFC-0067). A page names its slots (RSL-1).** Each resolved node lists which of its values
hold child nodes. Until now `isChildren` told a slot from a list of documents by the identity of the
array, which a page sent from a server to a browser loses.
*Why:* a page is plain data (FU8), so what a value is must travel with it, as data.
*Cost:* `isChildren` is gone, and a consumer that walks a page reads `slots`.

**FD12. **New** (RFC-0067). Nothing is granted that the site did not write (INI-2).** A dynamic component has
no network unless the hoist grants `fetch`. Before, it got the environment's `fetch` by default.
*Why:* the grants are one visible place, and code the site has never read should reach only what that
place names.
*Cost:* breaking: a site whose components load data must add `fetch: true`.

**FD10. **New** (no RFC yet). A page shown can be replaced by a signed draft, on request (FU7).** A site opts in, and the
SDK then accepts drafts the page editor posts to the window, verifies them and renders them in place:

```ts
genoa.preview({ origin: 'https://cms.example.com' })   // only drafts of the page shown, only signed
```

A draft is refused by the ordinary page path, and a published page by the preview path.
*Why:* an editor sees a saved, unpublished page in the real site (issue #30).
*Cost:* the draft format is a contract shared with core, and a site that never opts in pays nothing.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| FF1 | **A long-lived verifier refuses everything signed after a key rotation, and keeps trusting a key revoked since.** Breaks nothing stated for the SDK; core's verifier re-reads the manifest (`signing.md` VFY-1). A `Verifier` keeps the first manifest that verifies for its whole life, and refuses an unknown `keyId` from it without reading again, so a server-side site refuses every tree a rotated-in key signed until it restarts. Found 2026-12-13 by reading `registry()` in `packages/sdk/src/verify/client.ts`. | open, issue #48; fix **New** (RFC-0067, TRD-4) |
| FF2 | **The test of FJ1b still passes when `hoistGenoa` answers before it verifies the key manifest.** Breaks nothing observable today, since the first page read verifies it. The test of INI-1 that would fail did not carry FJ1b. Found 2026-12-14 by FS1. | fixed by amending RFC-0064: that test of INI-1 carries FJ1b |
| FF3 | **The test of FJ1b still passes when documents are fetched only after the publications.** Its tree holds one reference and its storage answers at once, so the order of the fetches cannot be seen. The test of RSL-3 that gates the publications did not carry FJ1b. Found 2026-12-14 by FS1. | fixed by amending RFC-0064: that test of RSL-3 carries FJ1b |
| FF4 | **A framework wrapper of the demos cannot show a prebuilt component placed under a dynamic one.** The subtree is left out. Breaks nothing stated, since the wrappers have no document. Cause: each wrapper renders a dynamic subtree with `renderResolved` and passes it no components. Found 2026-12-14 by reading the demos while drafting RFC-0067. | open; to be removed by the renderer contract of RFC-0067 |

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
}

interface ReadingGenoa extends Genoa {
  verifier: Verifier
  page: (name: string) => Promise<Page>                                    // RSL-4
}
```

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Reading hoist | `rootPublicKey` and `storage` are given | A `Verifier` of them reads and verifies the key manifest before the hoist answers |
| Rendering hoist | Neither is given | Nothing is read, and the answer has no `page` and no `verifier` |
| Half configured | Only one of the two is given | Rejects with `TypeError: rootPublicKey and storage are given together or not at all` |
| Manifest unreadable | Reading it throws (TRD-1) | Rejects with that error, `UnreachableError('registry-absent')` when there is none |
| Manifest refused | It does not verify (`signing.md` VFY-2, VFY-3) | Rejects with an `Error` whose message is the refusal's reason |

- Test: none yet
- Level: unit
- State: new (RFC-0067)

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
| `document` | absent or a `Document` | Nodes built for that document, or for the environment's when absent (RND-2) |

`passthrough` MAY also be given to one `render` or `view` call. It is shallow-merged over the hoisted
object for that call: the call's keys win, and every other hoisted key stays. The hoisted object is
not changed. No other grant differs between calls.

- Test: none yet
- Level: unit
- State: new (RFC-0067)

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

- Test: none yet
- Level: unit
- State: new (RFC-0067)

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
| `data` is an object | `node-missing-data` |
| every value of `data` is a boolean, a number, a string, an array of strings, an array of references — TRD-3 (References in a tree) — or an array of nodes | `node-attribute-not-a-value (at '<name>')`, or a child's reason followed by ` (at '<name>')` |

An empty array reads as an array of strings.

- Test: `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/pageTree.test.ts`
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
(`signing.md` VFY-1), it reads and verifies the manifest again as these rows say. The numbers are
those of core's verifier.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Fresh copy | Accepted less than 60,000 ms ago and lists the `keyId` | Used, with no read |
| Old copy | Accepted 60,000 ms ago or more | Read again before the key is resolved |
| Unknown `keyId` | Not listed, and not recorded absent | Read again once, no sooner than 5,000 ms after the last read |
| Still unknown | A read begun after the lookup does not list it | Refused with `key-unresolvable: …`, and recorded absent for 60,000 ms |
| Recorded absent | Asked again within 60,000 ms | Refused with no read |
| Listed as revoked | The kept copy says so | Refused with no read |
| Read fails | Reading throws | The verification throws, the old copy is not used, and the next one reads again |
| Read refused | The manifest read does not verify, or is older (`signing.md` VFY-2) | The verification is refused with that reason |

Verifications that need a read at the same time share one. At most 1,024 ids are recorded absent,
the oldest dropped first.

- Test: none yet
- Level: unit
- State: new (RFC-0067)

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

- Test: none yet
- Level: unit
- State: new (RFC-0066)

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

- Test: none yet
- Level: unit
- State: new (RFC-0067)

#### RSL-2 · The prebuilt components a page needs

`componentsUsed(root)` lists the publication names of a resolved tree, each once, in the order first
met. It descends into the values that each node's `slots` lists, and into no other value.
`missingComponents(root, supplied)` lists those of prebuilt nodes that `supplied` lacks. Whether a
value is a slot is told by `slots` alone, never by what the value holds.

- Test: none yet
- Level: unit
- State: new (RFC-0067)

#### RSL-3 · Resolving documents

A page resolves with the `documents` given to `hoistGenoa` (INI-1), keyed by collection name, `{}`
when absent. A tree may hold a reference (TRD-3) into a collection that `documents` has no function for. Such
a tree is refused before any publication is requested or any resolver called. The reason is
`document-resolver-missing: '<collection>', …`, each such collection once, in depth-first page
order. Every reference the tree holds is then resolved at once, with the publications (RSL-1), each
`collection` and `id` once, by calling that collection's resolver with the `id`. A resolver
answering `undefined` leaves the reference out. A resolver that rejects fails the page as RSL-4
says. Refusals and failures surface in depth-first page order, as in RSL-1.

A reference value becomes, in a node's `values`, the documents its resolvers answered, in the order
of the references, and `slots` never lists it. Every node referencing one document is given the same
object, as `passthrough` is (INI-2). A value the tree stores empty is an empty array, whatever its
attribute's type, and reaches the component as one. A document is what its resolver answered, so a
page crosses a process boundary only as well as its documents do.

- Test: none yet
- Level: unit
- State: new (RFC-0067)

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

These are the only failures answered as `unreachable`. A `Source` or a resolver signals an outage by
throwing an `UnreachableError`, which the package root exports. Any other error, such as a
`TypeError` thrown by the site's resolver, makes `genoa.page` reject with that same error. `name` is
the name asked for, in a failed page too.

- Test: none yet
- Level: unit
- State: new (RFC-0067)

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

A node whose component throws (`component-threw: <error>`), trips a guard
(`guard-exhausted: <guard> (limit <limit>)`) or returns no DOM node
(`component-returned-not-a-node: …`) is left out, with nothing in its place. When it is the root, the
page fails with that reason. `onfailure` is called for every node fault, and `failures` holds those
met before the promise resolved.

`renderResolved(root, options)` renders a resolved node outside a hoist. Its options are
`components` (a record), `passthrough`, `document`, `fetch` (a function, no network when absent) and
`loader`. The package root exports no function that reads or resolves and renders in one call.

- Test: none yet
- Level: unit
- State: new (RFC-0067)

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

- Test: none yet
- Level: unit
- State: new (RFC-0067)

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

Under `genoa.render`, each prebuilt node becomes a `div` styled `display: contents`, made in the host
document. `mount` receives it with the node, whose slots the SDK leaves to the renderer. A `mount`
that throws leaves the node out (`component-threw: <error>`). A fault the renderer meets later
reaches `view.report`, and so `onfailure`. Without a host document a prebuilt node fails with
`no-document: …`.

`view.render(node)` renders a subtree the same way, so prebuilt and dynamic components nest in each
other to any depth. `unmount` of an accepted render calls every `Unmount` its mounts returned, once.

- Test: none yet
- Level: unit
- State: new (RFC-0067)

### Framework packages

#### FWK-1 · Registering a framework's components

| Package | Components are registered with | The hoist is provided with |
| :-- | :-- | :-- |
| `@genoacms/svelte` | `svelte(components)` | `provideGenoa(genoa)` during component initialization |
| `@genoacms/react` | `react(components)` | `<GenoaProvider genoa={genoa}>` |
| `@genoacms/vue` | `vue(components)` | `provideGenoa(genoa)` in `setup` |

Each factory takes the framework's components by publication name and returns a renderer (RND-3).
Its `mount` renders the component into the host with the node's `values` as its props, so that
`<Children>` works inside it, and its `Unmount` removes it. An error the framework reports while
rendering it reaches `view.report` as `component-threw: <error>`. Each package declares the SDK and
its framework as peer dependencies. The Svelte package is for Svelte 5, with runes and snippets.

- Test: none yet
- Level: unit
- State: new (RFC-0067)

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
| Another `page` is passed | The new page replaces the old |

A dynamic component's nodes are placed, never turned into markup. A prebuilt component's own error
inside the framework tree is handled as the framework handles any other.

| Used outside its provider | Fails with |
| :-- | :-- |
| `<GenoaPage>` outside a provided hoist | `genoa-not-provided: GenoaPage is outside a provided hoist` |
| `<Children>` outside a `<GenoaPage>` or a mounted component | `genoa-not-provided: Children is outside a GenoaPage or a mounted component` |

- Test: none yet
- Level: unit
- State: new (RFC-0067)
