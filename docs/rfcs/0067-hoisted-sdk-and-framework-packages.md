---
type: rfc
number: 67
title: Hoisted SDK and framework packages
status: auditing
commits: [7122368e, 159834b2, 1e43fc5a]
audit: []
depends: [66]
architecture: [architecture/sdk.md, architecture/signing.md]
changes: [SDK.INIT-1 breaking, SDK.INIT-2 added, SDK.READ-1 compatible, SDK.READ-4 added, SDK.RESOLVE-1 breaking, SDK.RESOLVE-2 breaking, SDK.RESOLVE-3 breaking, SDK.RESOLVE-4 added, SDK.RENDER-1 breaking, SDK.RENDER-2 breaking, SDK.RENDER-3 added, SDK.FRAMEWORK-1 added, SDK.FRAMEWORK-2 added, SIGNING.VERIFY-1 editorial]
commit-subject: "feat(sdk,svelte,react,vue,demos,docs)!: hoisted SDK and framework packages (RFC-0067)"
---

# RFC-0067: Hoisted SDK and framework packages

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A site now configures the SDK once with `hoistGenoa`, reads a page in one call as plain data, and
renders it directly or through the new `@genoacms/svelte`, `@genoacms/react` and `@genoacms/vue`
packages. A long-running site also picks up key rotations and revocations without a restart.

Implements `sdk.md` SDK.U-4 (one configuration point), SDK.U-6 (framework packages) and SDK.U-8 (plain-data
pages), with SDK.D-7, SDK.D-9, SDK.D-11, SDK.D-12 and SDK.D-16. It fixes issue #48 (finding SDK.F-1), where a long-lived verifier
refused everything signed after a key rotation and kept trusting a revoked key. It also removes
SDK.F-4, where a framework wrapper dropped a prebuilt component placed under a dynamic one.

Before:

```ts
const genoa = await hoistGenoa({ rootPublicKey, storage, documents })
const tree = await genoa.pageTree('home')
if (tree === undefined || !tree.valid) return refuse(tree)
const rendered = await genoa.render(tree.value, { components: { Hero }, passthrough })
```

After:

```ts
const genoa = await hoistGenoa({
  rootPublicKey, storage,
  documents: { authors: id => db.authors.get(id) },
  components: svelte({ Hero, Gallery }),
  grants: { fetch: true, passthrough: { locale } }
})
const page = await genoa.page('home')     // read, verify, resolve
if (!page.ok) return refuse(page)        // page.kind: 'absent' | 'refused' | 'unreachable'; a bug rejects
const rendered = await genoa.render(page)   // or <GenoaPage {page} /> in a framework package
if (rendered.ok) main.append(rendered.value)
```

A server can read a page and a browser can render it:

```ts
// server: no components
const page = await (await hoistGenoa({ rootPublicKey, storage })).page('home')

// browser: no storage
const genoa = await hoistGenoa({ components: { Hero }, grants: { passthrough } })
const rendered = await genoa.render(page)
```

## Specification

This RFC adds SDK.INIT-2 (grants), SDK.READ-4 (manifest refresh), SDK.RESOLVE-4 (reading a page), SDK.RENDER-3 (the renderer
contract), SDK.FRAMEWORK-1 (framework registration) and SDK.FRAMEWORK-2 (framework components) to `sdk.md`. It amends
SDK.READ-1 (reading documents), SDK.INIT-1 (hoisting), SDK.RESOLVE-1 (resolving), SDK.RESOLVE-2 (components a page needs), SDK.RESOLVE-3 (documents), SDK.RENDER-1
(rendering) and SDK.RENDER-2 (dynamic components). It adds one pointer sentence to `signing.md` SIGNING.VERIFY-1.

SDK.RESOLVE-1, SDK.RESOLVE-2 and SDK.RENDER-1 also carry the named props of RFC-0066, which is implemented first.

### Removed and replaced entry points

| Before | After |
| :-- | :-- |
| `resolvePage(verifier, tree)` | `genoa.page(name)` |
| `renderPage(verifier, tree, options)` | `genoa.page(name)`, then `genoa.render(page)` |
| `genoa.pageTree(name)`, `genoa.resolve(tree)` | `genoa.page(name)`, or `genoa.verifier.pageTree(name)` for the tree alone |
| `isChildren(value)` | the node's `slots` |
| `node.publication` | `node.uid` and `node.publicationId` |
| `Verifier` from `@genoacms/sdk/verify` | unchanged |
| `renderResolved`, `componentsUsed`, `missingComponents` | kept |

### `sdk.md`

#### SDK.INIT-1 · Hoisting the SDK (`sdk.md`)

`hoistGenoa` is the one place a site configures the SDK:

```ts
interface RenderingOptions {
  components?: PrebuiltComponents | ComponentRenderer   // SDK.RENDER-1, SDK.RENDER-3
  grants?: Grants                                       // SDK.INIT-2
  loader?: ModuleLoader                                 // SDK.RENDER-2
}

interface ReadingOptions extends RenderingOptions {
  rootPublicKey: Uint8Array
  storage: Source                                       // SDK.READ-1
  documents?: Record<string, (id: string) => Promise<unknown>>   // SDK.RESOLVE-3
  platforms?: readonly string[]                         // SDK.PUBLICATION-1
  minimumRegistrySequence?: number                      // signing.md SIGNING.VERIFY-2
}

function hoistGenoa (options: ReadingOptions): Promise<ReadingGenoa>
function hoistGenoa (options: RenderingOptions): Promise<Genoa>

interface Genoa {
  render: (page: Page, options?: RenderCallOptions) => Promise<Rendered>   // SDK.RENDER-1
  view: <C>(page: Page, options?: RenderCallOptions) => Viewed<C>          // SDK.RENDER-3
}

interface ReadingGenoa extends Genoa {
  verifier: Verifier
  page: (name: string) => Promise<Page>                                    // SDK.RESOLVE-4
}
```

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Reading hoist | `rootPublicKey` and `storage` are given | A `Verifier` of them reads and verifies the key manifest before the hoist answers |
| Rendering hoist | Neither is given | Nothing is read, and the answer has no `page` and no `verifier` |
| Half configured | Only one of the two is given | Rejects with `TypeError: rootPublicKey and storage are given together or not at all` |
| Manifest unreadable | Reading it throws (SDK.READ-1) | Rejects with that error, `UnreachableError('registry-absent')` when there is none |
| Manifest refused | It does not verify (`signing.md` SIGNING.VERIFY-2, SIGNING.VERIFY-3) | Rejects with an `Error` whose message is the refusal's reason |

#### SDK.INIT-2 · Grants to components written in the CMS (`sdk.md`)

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
| `document` | absent or a `Document` | Its nodes made for that document, or for the environment's when absent (SDK.RENDER-2) |

`passthrough` MAY also be given to one `render` or `view` call. It is shallow-merged over the hoisted
object for that call: the call's keys win, and every other hoisted key stays. The hoisted object is
not changed. No other grant differs between calls.

`document` is only what a dynamic component receives. It does not choose the document a mount host is
made in (SDK.RENDER-3).

#### SDK.READ-1 · Reading documents (`sdk.md`)

Two sentences are added. A request or a body read of `httpSource` that rejects throws
`UnreachableError('fetch-failed', '<path>: <error>')`. A `Source` of the site's own says it cannot
reach storage by throwing an `UnreachableError`.

#### SDK.READ-4 · A long-lived verifier re-reads the key manifest (`sdk.md`)

A `Verifier` keeps the manifest it last accepted. Before it resolves a document's `keyId`
(`signing.md` SIGNING.VERIFY-1), it reads and verifies the manifest again as these rows say. It behaves as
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
| Read refused | The manifest read does not verify, or is older (`signing.md` SIGNING.VERIFY-2) | Every verification waiting on it is refused with that reason |

After a failed or refused read, the next verification that needs a read reads again. Such a read does
not start the 5,000 ms anew. At most 1,024 ids are recorded absent, the oldest dropped first.

#### SDK.RESOLVE-1 · Resolving a page (`sdk.md`)

Reading a page (SDK.RESOLVE-4) resolves its verified tree into plain data: each node's publication is read,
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
  values: Record<string, ResolvedValue>   // keyed by prop name (SDK.PUBLICATION-2)
  slots: string[]                         // the keys of `values` that hold child nodes
  executable?: never
}

interface ResolvedDynamicNode extends ResolvedNodeBase {
  type: 'dynamic'
  values: ResolvedValue[]                 // in parameter order (SDK.PUBLICATION-2)
  slots: number[]                         // the indices of `values` that hold child nodes
  executable: PublishedExecutable
}

type ResolvedNode = ResolvedPrebuiltNode | ResolvedDynamicNode

type ResolvedValue =
  boolean | number | string | readonly string[] | readonly ResolvedNode[] | readonly unknown[]
```

For a prebuilt node, each attribute's value is read from `node.data` as an own property under its
`schema.title` key and stored in `values` under its prop `name` (SDK.PUBLICATION-2). For a dynamic node, each
value is read under `schema.title` and stored in `values` in `attributeOrder`. `slots` lists, in
`attributeOrder`, each value that holds one or more child nodes. A slot the tree stores empty is an
empty array that `slots` does not list. The SDK adds no class instance, function or symbol to a
resolved node, so it survives JSON whenever its documents do (SDK.RESOLVE-3).

Every publication the tree pins is requested before any node is resolved, and each `uid` and
`publicationId` is fetched and verified once. A slot's value becomes its nodes resolved, in order.
Resolution refuses the page with the first fault in depth-first page order:

| Fault | Reason |
| :-- | :-- |
| A node was never published | `node-unpublished: …` |
| Nothing is published at a pin | `node-publication-absent: …` |
| SDK.PUBLICATION-1 or SDK.PUBLICATION-2 refuses a publication | its reason |
| The node holds no value for a parameter | `node-missing-attribute: …` |

A failure to read a document fails the whole resolution (SDK.RESOLVE-4). The package root exports no
function that resolves a tree on its own.

#### SDK.RESOLVE-2 · The prebuilt components a page needs (`sdk.md`)

`componentsUsed(root)` lists the publication names of a resolved tree, each once, in the order first
met. It descends into the values that each node's `slots` lists, and into no other value.
`missingComponents(root, supplied)` lists those of prebuilt nodes that `supplied` lacks. Whether a
value is a slot is told by `slots` alone, never by what the value holds.

#### SDK.RESOLVE-3 · Resolving documents (`sdk.md`)

A page resolves with the `documents` given to `hoistGenoa` (SDK.INIT-1), keyed by collection name, `{}`
when absent. A tree may hold a reference (SDK.READ-3) into a collection that `documents` has no function for. Such
a tree is refused before any publication is requested or any resolver called. The reason is
`document-resolver-missing: '<collection>', …`, each such collection once, in depth-first page
order. Every reference the tree holds is then resolved at once, with the publications (SDK.RESOLVE-1), each
`collection` and `id` once, by calling that collection's resolver with the `id`. A resolver
answering `undefined` leaves the reference out. A resolver that rejects fails the page as SDK.RESOLVE-4
says. A resolver that throws instead of returning a promise is treated as one that rejects. Refusals
and failures surface in depth-first page order, as in SDK.RESOLVE-1.

A reference value becomes, in a node's `values`, the documents its resolvers answered, in the order
of the references, and `slots` never lists it. The list `genoa.page` answers is frozen, and the
documents in it are not. Every node referencing one document is given the same
object, as `passthrough` is (SDK.INIT-2). A value the tree stores empty is an empty array, whatever its
attribute's type, and reaches the component as one. A document is what its resolver answered, so a
page crosses a process boundary only as well as its documents do.

#### SDK.RESOLVE-4 · Reading a page by name (`sdk.md`)

`genoa.page(name)` reads the tree (SDK.READ-2), verifies it and resolves it (SDK.RESOLVE-1) into one result:

```ts
type PageFailureKind = 'absent' | 'refused' | 'unreachable'

type Page =
  | { ok: true, name: string, root: ResolvedNode }
  | { ok: false, name: string, kind: PageFailureKind, reason: string }
```

| Condition | `kind` | `reason` |
| :-- | :-- | :-- |
| No tree is stored | `absent` | `page-absent: nothing is published as '<name>'` |
| The tree is refused (SDK.READ-2) | `refused` | SDK.READ-2's |
| Resolution refuses it (SDK.RESOLVE-1, SDK.RESOLVE-3) | `refused` | that refusal's |
| Reading the manifest, a key file, the tree or a publication throws an `UnreachableError` (SDK.READ-1) | `unreachable` | `<its reason>: <its message>` |
| A document resolver rejects with an `UnreachableError` | `unreachable` | `resolver-failed: <collection>/<id>: <its reason>: <its message>` |

A key file, and a manifest read again (SDK.READ-4), are read inside `genoa.page`. An outage of either is
answered as `unreachable` with `<its reason>: <its message>`.

These are the only failures answered as `unreachable`. A `Source` or a resolver signals an outage by
throwing an `UnreachableError`, which the package root exports. Any other error, such as a
`TypeError` thrown by the site's resolver, makes `genoa.page` reject with that same error. `name` is
the name asked for, in a failed page too.

#### SDK.RENDER-1 · Rendering a page (`sdk.md`)

```ts
type ComponentFunction = (props: never) => unknown
type PrebuiltComponents = Record<string, ComponentFunction>

interface NodeFailure { component: string, reason: string }

interface RenderCallOptions {
  passthrough?: Record<string, unknown>          // SDK.INIT-2
  onfailure?: (failure: NodeFailure) => void
}

type Rendered =
  | { ok: true, value: Node, failures: NodeFailure[], unmount: () => void }
  | { ok: false, reason: string }
```

`genoa.render(page, options)` renders a page into a DOM node. A page that is not `ok` answers
`{ ok: false }` with the page's `reason`. The hoisted `components` are either a record of functions
by publication name, or a renderer (SDK.RENDER-3).

Before anything renders, a page is refused in either of these cases:

| Case | Reason |
| :-- | :-- |
| A record supplies something other than a function | `component-not-a-function: '<name>' is <type>` |
| A prebuilt component is not supplied | `component-not-supplied: this page uses '<name>', …` |

A function of a record is called with one props object keyed by its attributes' prop names (SDK.PUBLICATION-2),
`{}` when it has none. Each prop that `slots` lists holds its children rendered first, in order, and
every other prop holds the node's value. A dynamic component is called positionally with its values
in parameter order, slots rendered the same way, followed by the reserved arguments (SDK.RENDER-2).

The SDK itself calls a record's functions and dynamic components. Such a node is left out, with
nothing in its place, when its component:

- throws (`component-threw: <error>`)
- trips a guard (`guard-exhausted: <guard> (limit <limit>)`)
- returns no DOM node (`component-returned-not-a-node: …`)

A node whose `mount` throws is left out the same way (SDK.RENDER-3). When a node left out is the root, the
page fails with that reason. A framework package's `mount` does not throw a component's error, which
is the framework's to handle (SDK.FRAMEWORK-1, SDK.FRAMEWORK-2). `onfailure` is called for every node fault, and
`failures` holds those met before the promise resolved.

`renderResolved(root, options)` renders a resolved node outside a hoist. Its options are
`components` (a record), `passthrough`, `document`, `fetch` (a function, no network when absent) and
`loader`. The package root exports no function that reads or resolves and renders in one call.

#### SDK.RENDER-2 · Running a dynamic component (`sdk.md`)

A dynamic component's bundle is evaluated by the hoisted `loader`, by default as a module from a
blob URL, or a data URL where blob URLs cannot be imported, once per publication within a render. Its
default export is called with its values, then the granted `fetch` or `undefined` (SDK.INIT-2),
`undefined`, the DOM facade and the call's `passthrough`. A bundle that does not evaluate
(`module-evaluation-failed: …`), has no default export (`executable-missing-export: …`), or exports
something other than a function (`executable-export-not-a-function: …`) fails its node as SDK.RENDER-1
does.

The facade builds elements, text and fragments in an inert document made from the host's, and
refuses the tags `script`, `iframe`, `object`, `embed`, `link`, `base`, `meta`, `frame`,
`frameset` and `style`, in any case (`dom-refused-tag: …`). Without a host document every call throws `no-document: …`. The
rendered page is adopted into the host document.

A resolved node carries code that rendering runs without verifying it again. A site renders only a
page its own hoist read, or one received from its own server.

#### SDK.RENDER-3 · The renderer contract (`sdk.md`)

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
functions (SDK.RENDER-1).

`genoa.view(page, options)` answers without waiting. It refuses a page that is not `ok` with its
`reason`, and a page using an unregistered component with `component-not-supplied: …` (SDK.RENDER-1).

Under `genoa.render`, each prebuilt node becomes a `div` styled `display: contents`, the mount
`host`. `mount` receives it with the node, whose slots the SDK leaves to the renderer. `mount` is given
no grant (SDK.INIT-2).

`host` is made in the environment's `document`, never in `grants.document`. A root `host` is answered
still in it, and a `host` under a dynamic parent moves with that parent (SDK.RENDER-2). When the rendered page
is placed in an element, `host` belongs to that `element.ownerDocument`, as any DOM node does. Without
an environment document a prebuilt node fails with `no-document: …`.

A `mount` that throws leaves the node out (`component-threw: <error>`). A fault given to `view.report`
reaches `onfailure`. `failures` holds it when it is reported before the render answers, during
`mount` included.

`view.render(node)` renders a subtree the same way, so prebuilt and dynamic components nest in each
other to any depth. A render owns the mounts made for it. It also owns those of every `view.render`
call made on the view its mounts were given. Its `unmount` calls each `Unmount` of all of them once,
nested ones included.

#### SDK.FRAMEWORK-1 · Registering a framework's components (`sdk.md`)

| Package | Components are registered with | The hoist is provided with |
| :-- | :-- | :-- |
| `@genoacms/svelte` | `svelte(components)` | `provideGenoa(genoa)` during component initialization |
| `@genoacms/react` | `react(components)` | `<GenoaProvider genoa={genoa}>` |
| `@genoacms/vue` | `vue(components)` | `provideGenoa(genoa)` in `setup` |

Each factory takes the framework's components by publication name and returns a renderer (SDK.RENDER-3).
Its `mount` renders the component into the host with the node's `values` as its props, so that
`<Children>` works inside it, and its `Unmount` removes it. Each package declares the SDK and its
framework as peer dependencies. The Svelte package is for Svelte 5, with runes and snippets.

A component that `mount` mounted may throw, itself or in a child it renders with `<Children>`:

- `mount` does not throw that error.
- `view.report`, and so `onfailure`, receives `{ component, reason: 'component-threw: <error>' }`.
- `component` is that of the node `mount` received.
- The node's `host` stays, holding whatever the framework left in it, and the render is `ok`, for a
  root too.
- An error of the first rendering is reported during `mount`, so `failures` holds it (SDK.RENDER-3).

#### SDK.FRAMEWORK-2 · `<GenoaPage>` and `<Children>` (`sdk.md`)

Every framework package exports both, used as in this Svelte example:

```svelte
<GenoaPage page={data.page} />

<!-- inside the Gallery component, which receives { images, children } -->
<Children nodes={children} />
```

`<GenoaPage>` takes `page`, and optionally `passthrough`, `onrefused: (reason: string) => void` and
`onfailure: (failure: NodeFailure) => void`. `<Children>` takes `nodes`, a slot's value. `passthrough`
and `onfailure` are passed to `genoa.view` (SDK.RENDER-3), and act as on a `render` call (SDK.INIT-2, SDK.RENDER-1).

| Case | Outcome |
| :-- | :-- |
| `genoa.view` refuses the page (SDK.RENDER-3) | Nothing is rendered, and `onrefused` gets the reason, or `console.error` when it is absent |
| A prebuilt node | The registered component, in the framework's own tree, with the node's `values` as props |
| A slot prop | The child nodes, which the component renders with `<Children>` |
| A dynamic node, in a browser | Rendered by `view.render`, its DOM nodes placed in an element styled `display: contents` |
| A dynamic node, rendered on a server | An empty element, filled in the browser |
| Another `page` is passed | The new page replaces the old |

A dynamic component's nodes are placed, never turned into markup. A prebuilt component's own error
inside the framework tree is handled as the framework handles any other. Neither `view.report` nor
`onfailure` receives it. Components under a dynamic node are mounted by `mount`, so SDK.FRAMEWORK-1 covers
them.

| Used outside its provider | Fails with |
| :-- | :-- |
| `<GenoaPage>` outside a provided hoist | `genoa-not-provided: GenoaPage is outside a provided hoist` |
| `<Children>` outside a `<GenoaPage>` or a mounted component | `genoa-not-provided: Children is outside a GenoaPage or a mounted component` |

### `signing.md`

#### SIGNING.VERIFY-1 · Resolving a key (`signing.md`)

As now, adding one closing sentence: "When the SDK's verifier re-reads the manifest is `sdk.md`
SDK.READ-4."

### Target diagrams

The system diagram of the documentation index gains the framework packages:

```mermaid
flowchart LR
  site[Consuming site]
  frameworks[Framework packages]
  sdk[SDK]
  components[Components and pages]
  site --> sdk
  site --> frameworks
  frameworks -->|renderer contract| sdk
  sdk -->|signed trees and publications| components
  classDef new stroke:#1a7f37,stroke-width:3px
  class frameworks new
```

The placement diagram gains the consuming site's own process:

```mermaid
flowchart LR
  subgraph consumer [A consuming site: a browser page or a server process]
    linked[SDK and framework packages, linked into the site]
  end
  npm[(npm)] -.->|installed by| linked
  linked -->|reads published documents| buckets[(Cloud Storage)]
  classDef new stroke:#1a7f37,stroke-width:3px
  class linked new
```

The component diagram of `sdk.md`:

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
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class svelte,react,vue new
  class hoist,verify,resolve,render changed
```

Scenario SDK.J-1a (rendering a verified page), changed:

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  rect rgba(154,103,0,0.15)
    C->>E: hoistGenoa({ rootPublicKey, storage, components, grants }) (SDK.INIT-1, SDK.INIT-2)
    E->>S: read and verify the key manifest (SDK.INIT-1)
    C->>E: genoa.page(name) (SDK.RESOLVE-4)
  end
  E->>S: read the tree, verify it, read its nodes (SDK.READ-2)
  E->>S: every pinned publication at once, each once (SDK.RESOLVE-1)
  E->>E: verify each against its pin, bind props or parameters (SDK.PUBLICATION-1, SDK.PUBLICATION-2, SDK.RESOLVE-1)
  rect rgba(154,103,0,0.15)
    E-->>C: a plain-data page (SDK.RESOLVE-4)
    C->>E: genoa.render(page) (SDK.RENDER-1)
  end
  E->>E: render children first, then their parents (SDK.RENDER-1, SDK.RENDER-2)
  E-->>C: the rendered page, and the nodes left out (SDK.RENDER-1)
```

Scenario SDK.J-1b (a page that references documents) changes the same way: `genoa.page(name)` resolves
the documents, then `genoa.render(page)` renders. Four scenarios are new, SDK.J-1c, SDK.J-1d, SDK.J-1e and SDK.J-1f:

```mermaid
sequenceDiagram
  participant B as Browser
  participant C as Site's server
  participant E as SDK
  participant S as Default bucket
  rect rgba(26,127,55,0.15)
    Note over B,S: SDK.J-1c, a server reads a page and a browser renders it
    C->>E: hoistGenoa({ rootPublicKey, storage }) (SDK.INIT-1)
    C->>E: genoa.page(name) (SDK.RESOLVE-4)
    E->>S: the tree and its publications (SDK.RESOLVE-1)
    E-->>C: a plain-data page (SDK.RESOLVE-4)
    C-->>B: the page, serialized (SDK.RESOLVE-1)
    B->>E: hoistGenoa({ components }), which reads nothing (SDK.INIT-1)
    B->>E: genoa.render(page) (SDK.RENDER-1)
    E-->>B: the rendered page (SDK.RENDER-1, SDK.RENDER-2)
  end
```

```mermaid
sequenceDiagram
  participant A as Application
  participant F as Framework package
  participant E as SDK
  rect rgba(26,127,55,0.15)
    Note over A,E: SDK.J-1d, a framework application shows a page
    A->>F: svelte({ Hero, Gallery }) (SDK.FRAMEWORK-1)
    A->>E: hoistGenoa with those components, then genoa.page(name)
    A->>F: provide the hoist, then GenoaPage with the page (SDK.FRAMEWORK-1, SDK.FRAMEWORK-2)
    F->>E: genoa.view(page) (SDK.RENDER-3)
    E-->>F: the root node and the view, or a refusal (SDK.RENDER-3)
    F->>F: each prebuilt node as its component, slots through Children (SDK.FRAMEWORK-2)
    opt a dynamic node
      F->>E: view.render(node) (SDK.RENDER-3)
      E-->>F: DOM nodes, which the package places (SDK.FRAMEWORK-2)
    end
  end
```

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  rect rgba(26,127,55,0.15)
    Note over C,S: SDK.J-1e, a site answers a page it cannot show
    C->>E: genoa.page(name) (SDK.RESOLVE-4)
    E->>S: read the tree (SDK.READ-2)
    alt nothing is published under the name
      E-->>C: ok false, kind absent (SDK.RESOLVE-4)
    else the tree or a publication does not verify
      E-->>C: ok false, kind refused (SDK.RESOLVE-4)
    else storage or a resolver signals an outage (SDK.READ-1)
      E-->>C: ok false, kind unreachable (SDK.RESOLVE-4)
    else any other error
      E-->>C: rejects with that error (SDK.RESOLVE-4)
    end
  end
```

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  rect rgba(26,127,55,0.15)
    Note over C,S: SDK.J-1f, a long-running site after a key rotation
    C->>E: genoa.page(name), long after the hoist (SDK.RESOLVE-4)
    E->>S: read the tree (SDK.READ-2)
    opt the copy is 60,000 ms old, or does not list the tree's keyId
      E->>S: read and verify the key manifest again (SDK.READ-4)
    end
    E->>S: the new key's file and the publications
    E-->>C: the page (SDK.RESOLVE-4)
  end
```

## Non-goals

- The preview channel that renders signed drafts — `sdk.md` SDK.U-7 and SDK.D-10. The third RFC adds it as a
  method of the hoisted answer.
- Any change to core, the publication format or the page tree format.
- Named props for dynamic components, which keep positional parameters.
- Framework packages for anything but Svelte, React and Vue.
- Server rendering of dynamic components inside `<GenoaPage>`.
- Deduplicating executables inside a serialized page.
- A compatibility layer for the removed entry points.

## Critique

**Pros**
- One call configures a site and one call reads a page, with one failure shape that maps to HTTP
  statuses.
- A bug in a resolver or a source rejects with its own error and stack, instead of looking like an
  outage.
- A render changes one `passthrough` value without repeating the hoisted ones.
- A page is data, so a server can verify and cache it, and a browser can render it without storage
  access.
- A third party integrates a framework by writing one function, the same one the official packages
  use.
- Prebuilt and dynamic components now nest in each other under a framework, which the demo wrappers
  could not do.
- A rotation reaches a running site within one request, and a revocation within 60 seconds.
- The demos lose every copied wrapper file.

**Cons & trade-offs**
- Breaking in many places at once: entry points, node shape, `isChildren`, and network access of
  dynamic components.
- Three new packages to version and publish. Their first npm publish and trusted publisher are manual
  steps for the owner.
- A browser that renders a server's page trusts that server, and verifies nothing itself.
- A page sent over the network repeats a dynamic component's code once per node that uses it.
- A prebuilt component mounted through `mount` is a separate framework root, without the
  application's router, stores or context providers.
- A failed re-read of the manifest fails verification, even though an older copy exists. This chooses
  revocation over availability.
- A page signed by a key rotated in seconds ago can wait up to 5 seconds, as core does.
- A site handles both a failed page and a rejection of `genoa.page`.
- A `Source` or resolver that throws its database client's own errors rejects, until it wraps each
  outage in `UnreachableError`.
- A render cannot remove a hoisted `passthrough` key, only override it.
- The peer range starts at `0.3.0`, the first SDK with `defineRenderer`. The packages' `0.1.0` accepts
  `0.2.1` too, because changesets refuses a range that excludes the workspace SDK, then `0.2.1`. Where a
  package manager picks that SDK, the import of `0.1.0` fails.
- An SDK `1.0.0` needs a release of each framework package that widens the range.
- The changesets option that keeps the new packages below `1.0.0` is marked experimental, and may
  change in a patch release of changesets.

**Blindspots & missed edge cases**
- **Rendering runs code from its input.** A page object taken from a URL, a message or a third party
  executes whatever it holds. SDK.RENDER-2 states the limit, and nothing enforces it.
- **Documents are not plain data by force.** A resolver that answers a class instance or a cycle gives
  a page that renders locally and fails to serialize.
- **Mismatched renderer:** a hoist registered with one framework package and shown by another's
  `<GenoaPage>` fails inside the framework, with no SDK message.
- **Faults after the answer:** dynamic components under a framework component render later.
  `failures` misses them, and only `onfailure` reports them.
- **Unmount:** a caller that drops a rendered node without calling `unmount` keeps framework roots
  alive.
- **Nested errors:** a child's error is reported under the node `mount` received, so it does not name
  the broken component.
- **Late `view.render`:** what a mount renders after its render was unmounted is not stated.
- **Moving hosts:** under a dynamic parent, a mounted host passes through the inert document before it
  is placed.
- **Detached mounting:** `genoa.render` mounts framework components before their host is in the
  document, so a component that measures itself sees no size.
- **Layout:** a dynamic subtree now sits in a `display: contents` element instead of a block `div`.
  A demo style may rely on the old box.
- **Shared values:** a dynamic component receives the page's own arrays and documents by reference,
  and can change what a later render of the same page sees.
- **Two SDK copies:** an `UnreachableError` of another installed copy fails `instanceof`, so
  `genoa.page` rejects with it.
- **Broad classification:** `httpSource` reports every rejection of its `fetch` as unreachable, a bug
  in a custom `fetch` included.
- **Shallow merge:** a nested object in a render's `passthrough` replaces the hoisted one whole, and
  a key set to `undefined` still overrides.
- **A changed `passthrough` alone:** `<GenoaPage>` reads it when it derives the view, which is when
  `page` changes. A new value with the same `page` is not applied.
- **Clock jumps:** the manifest's age is measured with the site's clock. A clock set backwards keeps a
  copy longer.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

RFC-0066 is implemented first. Names below (`attributeProps`, `nodeValues`, `documentLists`) are
those it leaves behind.

### Manifest refresh (SDK.READ-4)

New `packages/sdk/src/verify/manifestCache.ts`:

```ts
const MANIFEST_MAX_AGE_MS = 60_000
const MIN_REFRESH_INTERVAL_MS = 5_000
const MISS_TTL_MS = 60_000
const MAX_MISSES = 1_024

class ManifestCache {
  constructor (load: () => Promise<Verdict<KeyRegistry>>)
  current (): Promise<Verdict<KeyRegistry>>                  // the fresh copy, or a read
  listing (keyId: string): Promise<Verdict<KeyRegistry>>     // re-reads once for an unknown keyId
  remember (registry: KeyRegistry): void
}
```

- Use `Date.now()` and `setTimeout`, so tests drive them with `vi.useFakeTimers()`. Add no option.
- Behavior follows `packages/core/src/lib/script/signing/keyResolver.ts` (`resolve`,
  `#refreshedEntry`, `#coalescedRefresh`, `#waitThenLoad`, `#loadOnce`, `#recordAbsent`). Do not import
  from core.
- Keep core's order: `listing` notes whether a read is under way before it joins or schedules one, and
  a read with no wait starts synchronously.
- A read that throws or answers `valid: false` is not remembered, and leaves the time of the last
  accepted read unchanged. It records no id absent.
- `packages/sdk/src/verify/client.ts`: `httpSource` wraps a rejection of `fetchImpl` or
  `response.text()` as `new UnreachableError('fetch-failed', `${path}: ${String(error)}`)`, and keeps
  its status error as it is (SDK.READ-1).
- `packages/sdk/src/verify/client.ts`: `registry()` returns `current()`, `verifyDocument` uses
  `listing(header.keyId)`, and `loadRegistry()` stays public and calls `remember`. The high-water
  mark is unchanged. Delete the class comment's claim that a verifier needs no clock.

### Resolution (SDK.RESOLVE-1, SDK.RESOLVE-2, SDK.RESOLVE-3)

`packages/sdk/src/execute/resolve.ts`:

```ts
type Resolution = { ok: true, value: ResolvedNode } | { ok: false, reason: string }
const resolveTree = async (verifier: Verifier, tree: ReadablePageNode, documents: DocumentResolvers): Promise<Resolution>
const slotValues = (node: ResolvedNode): ReadonlyArray<readonly ResolvedNode[]>
```

- `resolveTree` replaces `resolvePageWith`. Delete `resolvePage`, `isChildren` and `documentLists`.
- Keep `Object.freeze` on the document list (SDK.RESOLVE-3), and the call of each resolver inside an `async`
  function, so that a synchronous throw rejects.
- A value is a slot when `isNodeList(value)` holds for the tree's data. `slots` holds its prop name
  (prebuilt) or index (dynamic).
- `componentsUsed` and `missingComponents` walk `slotValues` only.
- A node carries `uid` and `publicationId`, and no `publication`.

### Page (SDK.RESOLVE-4)

New `packages/sdk/src/page.ts`:

```ts
type Page =
  | { ok: true, name: string, root: ResolvedNode }
  | { ok: false, name: string, kind: PageFailureKind, reason: string }

const readPage = async (verifier: Verifier, name: string, documents: DocumentResolvers): Promise<Page>
```

- Every failed page carries `name`, the one `readPage` was given.

- Wrap each resolver: an `UnreachableError` it rejects with or throws becomes
  `new UnreachableError('resolver-failed', `${collection}/${id}: ${error.reason}: ${error.message}`)`.
  Any other error is rethrown unchanged.
- Catch only `UnreachableError` from `verifier.pageTree` and `resolveTree`, and answer
  `${error.reason}: ${error.message}` with `kind: 'unreachable'`. Rethrow every other error.
- `absent` reason: `page-absent: nothing is published as '${name}'`.

### Grants and renderer (SDK.INIT-2, SDK.RENDER-3)

New `packages/sdk/src/execute/grants.ts`:

```ts
type Fetch = (url: string, init?: unknown) => Promise<unknown>
interface Grants { fetch?: boolean | Fetch, passthrough?: Record<string, unknown>, document?: Document }
const grantedFetch = (grant: Grants['fetch']): Fetch | undefined
```

`true` answers `async (url, init) => await (globalThis.fetch as Fetch)(url, init)`.

New `packages/sdk/src/execute/renderer.ts`:

```ts
const RENDERER = Symbol.for('genoacms.renderer')
const defineRenderer = <C>(definition: ComponentRenderer<C>): ComponentRenderer<C>   // frozen copy with [RENDERER]: true
const isRenderer = (components: unknown): components is ComponentRenderer
```

### Rendering (SDK.RENDER-1, SDK.RENDER-2, SDK.RENDER-3)

`packages/sdk/src/execute/render.ts`:

```ts
interface RenderSettings {
  components: PrebuiltComponents | ComponentRenderer
  passthrough: Record<string, unknown>
  document?: Document
  fetch?: Fetch
  loader?: ModuleLoader
  onfailure?: (failure: NodeFailure) => void
}
const viewPage = <C>(page: Page, settings: RenderSettings): Viewed<C>
const renderPageNode = async (root: ResolvedNode, settings: RenderSettings): Promise<Rendered>
```

- A call's `passthrough` becomes `{ ...hoisted, ...call }`. Without one, the hoisted object itself is
  passed (SDK.INIT-2).
- `renderResolved(root, options)` maps its options onto `renderPageNode`. Delete the
  `globalThis.fetch` default, `renderPage` and `renderPageWith`.
- A slot is a value that `slots` lists. A prebuilt node under a renderer gets a `div` with
  `style.display = 'contents'`, and its slots are not descended into.
- With a renderer and no host document, the node fails with
  `no-document: a prebuilt component needs a document to mount in`.
- The mount host is made with `globalThis.document`, never `settings.document`. `renderPageNode` does not adopt a root
  that is a mount host into `settings.document`.
- Each render keeps one list of `Unmount`s. The view its mounts get adds to that list, through nested
  `view.render` calls.
- `view.report` appends to the render's `failures` until it answers, and always calls `onfailure`.
- `componentFor` answers the registered component. A record's up-front messages are unchanged.
- A renderer counts a component as registered when `Object.hasOwn(components, name)` and the value
  is not `undefined`.
- `render` waits one microtask before it mounts a prebuilt component. A site may call `render` from
  inside its framework's own render or effect, where React's `flushSync` does not flush.

### Hoisting (SDK.INIT-1)

`packages/sdk/src/hoist.ts`: the two overloads of SDK.INIT-1, with
`new TypeError('rootPublicKey and storage are given together or not at all')`. `documents`,
`components` and `grants` default to `{}`.

`packages/sdk/src/index.ts` adds `defineRenderer` and the types `Genoa`, `ReadingGenoa`,
`ReadingOptions`, `RenderingOptions`, `Grants`, `Page`, `PageFailureKind`, `RenderCallOptions`,
`ComponentRenderer`, `PageView`, `Viewed`, `Unmount`, `ResolvedPrebuiltNode` and
`ResolvedDynamicNode`. It drops `renderPage`, `resolvePage`, `isChildren`, `HoistOptions` and
`Resolved`.

### Framework packages (SDK.FRAMEWORK-1, SDK.FRAMEWORK-2)

Each of `packages/svelte`, `packages/react` and `packages/vue` has:

```json
{
  "name": "@genoacms/svelte",
  "version": "0.1.0",
  "type": "module",
  "license": "MIT",
  "files": ["dist"],
  "scripts": { "build": "rimraf dist && svelte-package -i src -o dist && rimraf --glob .svelte-kit \"dist/**/*.test.*\"", "prepare": "pnpm run build", "test": "vitest run" },
  "peerDependencies": { "@genoacms/sdk": ">=0.3.0 <1.0.0", "svelte": "^5.29.0" }
}
```

| Package | Peers beside the SDK | Build |
| :-- | :-- | :-- |
| `@genoacms/svelte` | `svelte ^5.29.0` | `svelte-package -i src -o dist`, then its test copies removed |
| `@genoacms/react` | `react ^19.0.0`, `react-dom ^19.0.0` | `tsc`, with `jsx: react-jsx` |
| `@genoacms/vue` | `vue ^3.5.0` | `tsc`, render functions only, no single-file components |

- The SDK peer range is `>=0.3.0 <1.0.0` in all three, not `workspace:^`, so that a minor release of
  the SDK stays inside it. In `devDependencies` the SDK stays `workspace:^`.
- `svelte-package` leaves copies of the tests in `.svelte-kit` and `dist`. The build removes them, so
  that vitest does not run them and npm does not publish them.
- Every package also lists its peers in `devDependencies`, with `vitest`, `jsdom`, `typescript` and
  `rimraf` at the SDK's versions. Svelte adds `@sveltejs/package` and `@sveltejs/vite-plugin-svelte`.
- `repository`, `author`, `bugs`, `homepage`, `LICENSE` and `exports` follow `packages/sdk`, with the
  package's own directory. The Svelte export also has the `svelte` condition.
- Messages, the same in all three:
  `genoa-not-provided: GenoaPage is outside a provided hoist` and
  `genoa-not-provided: Children is outside a GenoaPage or a mounted component`.

Shape of every package:

```ts
// svelte: provideGenoa(genoa: Genoa): void
// react:  GenoaProvider: (props: { genoa: Genoa, children: ReactNode }) => ReactNode
// vue:    provideGenoa(genoa: Genoa): void
interface GenoaPageProps {
  page: Page
  passthrough?: Record<string, unknown>
  onrefused?: (reason: string) => void
  onfailure?: (failure: NodeFailure) => void
}
interface ChildrenProps { nodes: readonly ResolvedNode[] }
```

- `GenoaPage` calls `genoa.view(page, { passthrough, onfailure })`, keeps the `view` in the
  framework's context, and renders the root node. It derives the view again when `page` changes.
- A dynamic node is a `div` with `display: contents`. In the browser it calls `view.render(node)`,
  replaces the children with `value`, and calls `unmount` when removed or replaced.
- `mount` renders a wrapper that provides the `view` context and then the component with
  `node.values`. Svelte uses `mount` and `unmount`. React uses `createRoot` and `flushSync`, with
  `onUncaughtError` calling `view.report`. Vue uses `createApp`, with `config.errorHandler` calling
  `view.report`.
- The reported failure is
  `{ component: node.component, reason: `component-threw: ${String(error)}` }`.
- `mount` catches what the framework throws and reports it, and never rethrows. Svelte wraps `mount`
  in `try`. React and Vue report through their handlers. `GenoaPage`'s own tree gets no handler.
- `Mounted.svelte` also wraps the component in a `<svelte:boundary>`. `try` does not catch what is
  thrown after `mount` returns, in an effect or an update.

### Demos

- `packages/demo-support/src/page.ts`:

```ts
interface Hoisting { components: RenderingOptions['components'], grants?: Grants }
type Outcome =
  | { ok: true, genoa: ReadingGenoa, page: Extract<Page, { ok: true }> }
  | { ok: false, reason: string, detail?: string }
const loadPage = async (settings: InstanceSettings, hoisting: Hoisting, options: LoadOptions = {}): Promise<Outcome>
```

  `absent` keeps the "Nothing is published at …" message, `refused` the "did not verify" one, and
  `unreachable` or a rejected hoist the "could not be reached" one, each with `reason` as detail.
  `loadPage` does not catch a rejection of `genoa.page`.
- `loadPage` also calls `genoa.view(page)` on a page it read. A refusal is answered as `ok: false`,
  `This application cannot show the published page.`, with the reason as detail. Without it, a
  missing component shows nothing, where the copied wrappers showed a message.
- Every demo passes `grants: { passthrough }` and grants no `fetch`: no demo component loads data.
- Svelte, React and Vue: delete `src/genoa/`. Register a plain `name → component` record through
  `svelte`, `react` or `vue`. Show the page with the provider and `GenoaPage`, and render each slot
  prop with `Children`. Slot props are typed `readonly ResolvedNode[]`.
- `demo-svelte` adds `src/components/ShownPage.svelte`, which takes `genoa` and `page`, calls
  `provideGenoa` and renders `GenoaPage`. Delete `src/components/bindings.ts` in favour of
  `src/components/index.ts`.
- Vanilla: call `genoa.render(page)` and keep the failure list.
- Demo `dev` and `build` scripts build their workspace dependencies with
  `pnpm --filter "@genoacms/demo-react^..." run build`, each with its own name.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/sdk/src/verify/manifestCache.ts`, `verify/client.ts` | Manifest refresh (SDK.READ-4), network failures of `httpSource` (SDK.READ-1). |
| `packages/sdk/src/execute/resolve.ts` | `resolveTree`, `slots`, node shape (SDK.RESOLVE-1, SDK.RESOLVE-2, SDK.RESOLVE-3). |
| `packages/sdk/src/execute/render.ts`, `renderer.ts`, `grants.ts` | Views, mounting, grants (SDK.RENDER-1, SDK.RENDER-2, SDK.RENDER-3, SDK.INIT-2). |
| `packages/sdk/src/page.ts`, `hoist.ts`, `index.ts` | `genoa.page`, the hoist overloads, exports (SDK.RESOLVE-4, SDK.INIT-1). |
| `packages/sdk/test/pages.ts` | New helper `renderTree(verifier, tree, options)` over `resolveTree` and `renderResolved`, for existing tests. |
| `packages/sdk/test/timers.ts` | New helper `pastRefreshWait(work)`, for existing tests that now meet the wait of SDK.READ-4. |
| `packages/sdk/README.md`, `packages/sdk/WRAPPERS.md` | Document the hoist, grants and the renderer contract. Replace the wrapper guide and prompt. |
| `packages/svelte/package.json`, `tsconfig.json`, `svelte.config.js`, `vitest.config.ts`, `LICENSE`, `README.md` | New package. |
| `packages/svelte/src/index.ts`, `renderer.ts`, `context.ts`, `GenoaPage.svelte`, `Node.svelte`, `DynamicNode.svelte`, `Children.svelte`, `Mounted.svelte` | Svelte integration (SDK.FRAMEWORK-1, SDK.FRAMEWORK-2). |
| `packages/react/package.json`, `tsconfig.json`, `vitest.config.ts`, `LICENSE`, `README.md` | New package. |
| `packages/react/src/index.ts`, `renderer.tsx`, `context.ts`, `GenoaPage.tsx`, `Node.tsx`, `DynamicNode.tsx`, `Children.tsx` | React integration (SDK.FRAMEWORK-1, SDK.FRAMEWORK-2). |
| `packages/vue/package.json`, `tsconfig.json`, `vitest.config.ts`, `LICENSE`, `README.md` | New package. |
| `packages/vue/src/index.ts`, `renderer.ts`, `context.ts`, `GenoaPage.ts`, `Node.ts`, `DynamicNode.ts`, `Children.ts` | Vue integration (SDK.FRAMEWORK-1, SDK.FRAMEWORK-2). |
| `packages/demo-support/src/page.ts` | `loadPage` over the hoist. |
| `packages/demo-svelte/package.json`, `src/routes/+page.svelte`, `src/components/**`, `src/genoa/**` | Use `@genoacms/svelte`, delete the wrapper. |
| `packages/demo-react/package.json`, `src/main.tsx`, `src/components/**`, `src/genoa/**` | Use `@genoacms/react`, delete the wrapper. |
| `packages/demo-vue/package.json`, `src/main.ts`, `src/components/**`, `src/genoa/**` | Use `@genoacms/vue`, delete the wrapper. |
| `packages/demo-vanilla/src/main.ts`, `package.json` | Use the hoist. Build workspace dependencies in `dev` and `build`. |
| `packages/demo-svelte/README.md`, `demo-react/README.md`, `demo-vue/README.md`, `demo-vanilla/README.md` | Describe the new wiring. |
| `packages/demo-deploy/build.sh` | Build the three framework packages before the demos. |
| `packages/docs/src/routes/guide/consumer/+page.md`, `guide/concepts/+page.md`, `guide/introduction/+page.md`, `guide/stability/+page.md` | Hoist, grants, framework packages, and `UnreachableError` from a site's own source or resolver. |
| `packages/docs/src/routes/reference/sdk/attributes/+page.md`, `reference/sdk/documents/+page.md` | New entry points and node shape. |
| `.changeset/hoisted-sdk.md` | `@genoacms/sdk` minor only. The three new packages are not listed, so their first publish is the `0.1.0` of their `package.json`. |
| `.changeset/config.json` | `"___experimentalUnsafeOptions_WILL_CHANGE_IN_PATCH": { "onlyUpdatePeerDependentsWhenOutOfRange": true }`. Without it, a minor of a peer dependency is a major for its dependents, and the new packages would first publish as `1.0.0`. |
| Tests | The test files under `## Tests`. |
| `packages/sdk/src/verify/attacks.test.ts`, `execute/attacks.test.ts` | Move off the removed `renderPage` and `resolvePage` to `renderTree` and `resolveTree`. |
| `pnpm-lock.yaml` | Updated by `pnpm install`. |
| `docs/architecture/sdk.md`, `signing.md`, `docs/README.md`, `docs/MAP.md`, `docs/rfcs/README.md` | Updated to current after the code (Steps 5). |

## Tests

Existing tests keep their assertions on verification and containment. Those that call `renderPage`,
`resolvePage`, `isChildren` or `genoa.pageTree` move to `renderTree`, `resolveTree`, `slots` or
`genoa.page`.

### `packages/sdk/src/hoist.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.INIT-1, SDK.J-1a: a reading hoist verifies the manifest before it answers` | A signed instance | `hoistGenoa({ rootPublicKey, storage })` | Answers after the manifest was read, with `page`, `render`, `view` and `verifier` |
| `SDK.INIT-1: a reading hoist rejects an absent, unreachable or refused manifest` | No manifest, a throwing source, a wrongly signed manifest | `hoistGenoa` on each | Rejects with `UnreachableError('registry-absent')`, the source's error, and the refusal reason |
| `SDK.INIT-1, SDK.J-1c: a rendering hoist reads nothing and has no page` | Components only | `hoistGenoa({ components })` | Answers `render` and `view`, and has no `page` or `verifier` |
| `SDK.INIT-1: half a configuration is refused` | Only `storage`, then only `rootPublicKey` | `hoistGenoa` | Rejects with `TypeError: rootPublicKey and storage are given together or not at all` |
| `SDK.INIT-2, SDK.RENDER-2: a dynamic component has no network unless granted` | A component that calls its data bridge, no grant, then `fetch: false` | Rendered | The node fails, and the global `fetch` is not called |
| `SDK.INIT-2: fetch true grants the environment's fetch, and a function grants itself` | `fetch: true`, then a spy | Rendered | The global `fetch` is called, then the spy |
| `SDK.INIT-2, SDK.RENDER-2: a granted document owns the rendered nodes` | `grants.document` set to a second document, a dynamic component | `genoa.render` | `value.ownerDocument` is the granted document |
| `SDK.INIT-2: a passthrough of one call is shallow-merged over the hoisted one` | Hoisted `{ a: 1, b: 1, c: { x: 1, y: 1 } }` | Rendered with `{ b: 2, c: { x: 2 } }`, then without | The component receives `{ a: 1, b: 2, c: { x: 2 } }`, then the hoisted object, unchanged |

### `packages/sdk/src/page.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RESOLVE-4, SDK.RESOLVE-1, SDK.J-1c: a page is plain data that renders after a JSON round trip` | A page with two slots and a document list | `genoa.page`, `JSON.parse(JSON.stringify(page))`, then a rendering hoist | Equal to the original, rendered the same, the documents not treated as children |
| `SDK.RESOLVE-4, SDK.J-1e: an unpublished name is absent` | No tree | `genoa.page('home')` | `kind: 'absent'`, `page-absent: nothing is published as 'home'` |
| `SDK.RESOLVE-4: a failed page carries the name asked for` | No tree for `home`, then a tampered one | `genoa.page('home')` | `ok: false` with `name: 'home'` both times |
| `SDK.RESOLVE-4, SDK.READ-2, SDK.J-1e: a tree or publication that does not verify is refused` | A tampered tree, then a tampered publication | `genoa.page` | `kind: 'refused'` with the verifier's reason |
| `SDK.RESOLVE-4, SDK.J-1e: storage that signals an outage is unreachable` | A source throwing `UnreachableError` for the tree, then for a publication, then answering non-JSON | `genoa.page` on each | `kind: 'unreachable'` with `fetch-failed: …` twice, then `not-json: …`, and no rejection |
| `SDK.RESOLVE-4, SDK.RESOLVE-3, SDK.J-1e: a resolver that signals an outage is unreachable` | A resolver rejecting with `UnreachableError('database-down', 'no route')` for one id | `genoa.page` | `kind: 'unreachable'`, `resolver-failed: authors/a1: database-down: no route` |
| `SDK.RESOLVE-4, SDK.RESOLVE-3, SDK.J-1e: an unrecognised error rejects the read` | A resolver throwing a `TypeError`, then a source throwing a plain `Error` | `genoa.page` on each | Rejects with that same error object, and answers no page |
| `SDK.RESOLVE-4: a key file that cannot be read is unreachable` | A source throwing `UnreachableError` for the key file | `genoa.page` | `kind: 'unreachable'`, `fetch-failed: …` |
| `SDK.RESOLVE-4, SDK.READ-4: a manifest that cannot be read again is unreachable` | A copy 60,000 ms old, then a throwing manifest read | `genoa.page` | `kind: 'unreachable'`, `fetch-failed: …` |
| `SDK.RESOLVE-3, SDK.RESOLVE-4: a resolver that throws at once is treated as one that rejects` | A resolver that is not `async` and throws, first an `UnreachableError`, then a `TypeError` | `genoa.page` | `unreachable` with `resolver-failed: …`, then rejects with the `TypeError` |

### `packages/sdk/src/verify/client.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.READ-1: a request or a body read that rejects is unreachable` | An `httpSource` whose `fetch` rejects, then one whose body read rejects | `read('a')` | Rejects with `UnreachableError`, reason `fetch-failed`, message `a: <error>` |
| `SDK.READ-4: a copy younger than 60,000 ms is used without a read` | A loaded verifier | A second document at 59,999 ms | One manifest read in total |
| `SDK.READ-4: a copy 60,000 ms old is read again, so a revocation takes effect` | A manifest then revoking the key | Verified again at 60,000 ms | `key-unresolvable: <keyId> is unknown or revoked` |
| `SIGNING.VERIFY-1, SDK.READ-4: a revoked or unknown key is refused before any key file is fetched` (the existing `SIGNING.VERIFY-1` test, renamed) | A manifest revoking one key, and a key it does not list | A document of each, past the 5,000 ms wait | `key-unresolvable: <keyId> is unknown or revoked`, no key file read, and one manifest read for the revoked key, two for the unknown |
| `SDK.READ-4, SDK.J-1f: an unknown keyId re-reads once and resolves a rotated key` | A rotation after the first read | A document of the new key | Accepted, after two manifest reads |
| `SDK.READ-4: the re-read waits 5,000 ms since the last one` | A read just made | A document of an unknown key | No second read before 5,000 ms, one after |
| `SDK.READ-4: an id still unknown is not asked for again for 60,000 ms` | An id no manifest lists | Verified twice, then after 60,000 ms | One extra read, none for the second, then one again |
| `SDK.READ-4: unknown ids that arrive during the wait share one read` | A read just made, ten unknown ids | Verified together | One extra manifest read, after 5,000 ms |
| `SDK.READ-4: ten unknown ids with a read allowed cost two reads` | A read 5,000 ms old, ten unknown ids | Verified together | One read at once, a second 5,000 ms later, all refused |
| `SDK.READ-4: an old copy that does not list the keyId is read twice` | A copy 60,000 ms old | A document of an unknown key | One read at once, a second 5,000 ms later, then refused |
| `SDK.READ-4: a failed read records nothing and does not start the wait anew` | Two unknown ids, a throwing read, then a working one | Verified | Both throw, then one read at once for the first id again |
| `SDK.READ-4: a keyId a newer copy lists is accepted although it was recorded absent` | An id recorded absent, then listed and read for another id | Verified | Accepted |
| `SDK.READ-4: a key listed as revoked is refused without a read` | A kept copy revoking it | Verified | Refused, no read |
| `SDK.READ-4: at most 1,024 ids are recorded absent, the oldest dropped first` | One unknown id recorded, then 5,000 ms later 1,024 more at once | 5,000 ms later one of the 1,024 is asked, then the first | No read, then one read |
| `SDK.READ-4: a failed or refused re-read is not answered from the old copy` | A copy past 60,000 ms, then a throwing read, then a rolled-back manifest | Verified | Throws, then `registry-rollback: …`, then accepted once reading works |

### `packages/sdk/src/execute/resolve.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RESOLVE-1: a resolved node names its slots by prop or by index` | A prebuilt node with two slots and a dynamic child with one | Resolved | `slots` is `['start', 'end']`, and `[0]` on the dynamic node |
| `SDK.RESOLVE-1: an empty slot is an empty array that slots does not list` | A slot stored `[]` | Resolved | The value is `[]` and `slots` is `[]` |
| `SDK.RESOLVE-1: a resolved node carries uid and publicationId and no publication` | A verified tree | Resolved | Those members present, `publication` absent |
| `SDK.RESOLVE-2: components are collected through slots only` | A document holding objects with `name` and `values` | `componentsUsed` | Lists the components of the tree alone |
| `SDK.RESOLVE-3: a document list is never a slot` | An empty and a filled reference list | Resolved | Neither is in `slots` |

### `packages/sdk/src/execute/render.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RENDER-1: a failed page renders nothing and answers its reason` | `{ ok: false, name: 'home', kind: 'absent', reason }` | `genoa.render` | `{ ok: false, reason }` |
| `SDK.RENDER-1: onfailure receives each node fault` | A child that throws | `genoa.render` with `onfailure` | Called once, `failures` holds the same entry |
| `SDK.RENDER-1, SDK.RENDER-2: renderResolved grants no network unless given a fetch` | A component that calls its bridge | `renderResolved(root)` | The node fails |

### `packages/sdk/src/execute/renderer.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RENDER-3: each prebuilt node is mounted into a contents element` | `defineRenderer` and a page with a slot | `genoa.render` | `mount` is called once for the root, with its node and a `div` styled `display: contents` |
| `SDK.RENDER-3: prebuilt and dynamic nodes nest to any depth` | Prebuilt over dynamic over prebuilt, the mount rendering children with `view.render` | `genoa.render` | All three appear, in order |
| `SDK.RENDER-3: a mount that throws leaves the node out` | A throwing `mount` for a child | Rendered | `component-threw: …` in `failures`, the rest rendered |
| `SDK.RENDER-3: a fault reported later reaches onfailure` | A `mount` calling `view.report` after a tick | Rendered with `onfailure` | `onfailure` receives it |
| `SDK.RENDER-3: unmount calls every Unmount once` | Two mounted nodes | `unmount` twice | Each `Unmount` called once |
| `SDK.RENDER-3: unmount reaches the mounts made through view.render` | A mount that renders its child with `view.render` | `unmount` of the outer render, twice | Both `Unmount`s called once |
| `SDK.RENDER-3: a fault reported during mount is in failures` | A `mount` calling `view.report` at once | Rendered with `onfailure` | In `failures`, and `onfailure` called once |
| `SDK.RENDER-3, SDK.INIT-2: a mount host is not made in the granted document` | `grants.document` set to a second document | Rendered, then appended in a third document | The host is of the environment's document, then of the third |
| `SDK.RENDER-3: a plain record with a mount key is not a renderer` | `components: { mount: fn }` | A page using a component named `mount` | `fn` is called as a component |
| `SDK.RENDER-3: view refuses an unregistered component` | A renderer lacking one name | `genoa.view(page)` | `component-not-supplied: …` |
| `SDK.RENDER-3: view refuses a failed page with its reason` | A page with `ok: false` | `genoa.view(page)` | `{ ok: false, reason }`, the page's reason |
| `SDK.RENDER-3, SDK.RENDER-1: without a document a prebuilt node fails` | No `document` | `genoa.render` | `{ ok: false }` with `no-document: …` |

### `packages/sdk/src/manifest.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RENDER-3: the SDK depends on no framework and imports none` | The package manifest and source files | Read | No `svelte`, `react` or `vue` in dependencies or imports |

### `packages/svelte/src/page.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.J-1d: GenoaPage renders components with their props and slots` | A hand-written page, a rendering hoist | Mounted under `provideGenoa` | Props and `Children` appear in order, in one tree |
| `SDK.FRAMEWORK-1: genoa.render mounts and unmounts a Svelte component` | `svelte(components)` | `genoa.render`, then `unmount` | The markup appears, then is removed |
| `SDK.FRAMEWORK-1: a component that throws while mounting is reported` | A throwing root component | `genoa.render` with `onfailure` | `ok`, with `component-threw: …` in `failures` and given to `onfailure` once |
| `SDK.FRAMEWORK-1: a child that throws is reported under the mounted node` | A throwing child in a `Gallery` slot | `genoa.render` | `ok`, the failure naming `Gallery` |
| `SDK.FRAMEWORK-2: a prebuilt component's own error is the framework's` | A throwing component in `GenoaPage` | Shown | The Svelte application gets the error, and `onfailure` is not called |
| `SDK.FRAMEWORK-2: a dynamic node is placed as DOM nodes, and a prebuilt child of it mounts` | A dynamic node with a prebuilt child and a test loader | Mounted | The dynamic element holds the Svelte component's markup |
| `SDK.FRAMEWORK-2: a refused page renders nothing and calls onrefused` | A page using an unregistered component | Mounted | No markup, the reason received |
| `SDK.FRAMEWORK-2: a new page replaces the old` | A mounted page | `page` changes | Only the new content |
| `SDK.FRAMEWORK-2: a server render has the prebuilt nodes and an empty element for a dynamic one` | A mixed page | Rendered with `svelte/server` | Prebuilt markup present, the dynamic element empty |
| `SDK.FRAMEWORK-2: outside a provided hoist the component fails` | No provider | Mounted | Throws `genoa-not-provided: GenoaPage is outside a provided hoist` |
| `SDK.FRAMEWORK-2: without onrefused a refusal reaches console.error` | A page using an unregistered component, no `onrefused` | Mounted | `console.error` gets the reason |
| `SDK.FRAMEWORK-2: GenoaPage forwards passthrough and onfailure` | Dynamic nodes, one reading `passthrough` and one throwing | Mounted with both props | The component gets the value, and `onfailure` the fault |
| `SDK.FRAMEWORK-2: Children outside a GenoaPage fails` | `Children` alone, under a provided hoist | Mounted | Throws `genoa-not-provided: Children is outside a GenoaPage or a mounted component` |

### `packages/react/src/page.test.tsx` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.J-1d: GenoaPage renders components with their props and slots` | A hand-written page, a rendering hoist | Rendered in `GenoaProvider` | Props and `Children` appear in order, in one tree |
| `SDK.FRAMEWORK-1: genoa.render mounts and unmounts a React component` | `react(components)` | `genoa.render`, then `unmount` | The markup appears, then is removed |
| `SDK.FRAMEWORK-1: a component that throws while rendering is reported` | A throwing root component | `genoa.render` with `onfailure` | `ok`, with `component-threw: …` in `failures` and given to `onfailure` once |
| `SDK.FRAMEWORK-1: a child that throws is reported under the mounted node` | A throwing child in a `Gallery` slot | `genoa.render` | `ok`, the failure naming `Gallery` |
| `SDK.FRAMEWORK-2: a prebuilt component's own error is the framework's` | A throwing component in `GenoaPage` | Rendered outside `act`, then waited for `onUncaughtError` | The React application gets the error, and `onfailure` is not called |
| `SDK.FRAMEWORK-2: a dynamic node is placed as DOM nodes, and a prebuilt child of it mounts` | A dynamic node with a prebuilt child and a test loader | Rendered | The dynamic element holds the component's markup |
| `SDK.FRAMEWORK-2: a refused page renders nothing and calls onrefused` | A page using an unregistered component | Rendered | No markup, the reason received |
| `SDK.FRAMEWORK-2: a new page replaces the old` | A rendered page | `page` changes | Only the new content |
| `SDK.FRAMEWORK-2: a server render has the prebuilt nodes and an empty element for a dynamic one` | A mixed page | `renderToString` | Prebuilt markup present, the dynamic element empty |
| `SDK.FRAMEWORK-2: outside a provided hoist the component fails` | No provider | Rendered | Throws `genoa-not-provided: GenoaPage is outside a provided hoist` |
| `SDK.FRAMEWORK-2: without onrefused a refusal reaches console.error` | A page using an unregistered component, no `onrefused` | Rendered | `console.error` gets the reason |
| `SDK.FRAMEWORK-2: GenoaPage forwards passthrough and onfailure` | Dynamic nodes, one reading `passthrough` and one throwing | Rendered with both props | The component gets the value, and `onfailure` the fault |
| `SDK.FRAMEWORK-2: Children outside a GenoaPage fails` | `Children` alone, under a provided hoist | Rendered | Throws `genoa-not-provided: Children is outside a GenoaPage or a mounted component` |

Inside `act`, React 19 rethrows an uncaught error and never calls `onUncaughtError`. So the test of a
component's own error renders outside it.

### `packages/vue/src/page.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.J-1d: GenoaPage renders components with their props and slots` | A hand-written page, a rendering hoist | Mounted under `provideGenoa` | Props and `Children` appear in order, in one tree |
| `SDK.FRAMEWORK-1: genoa.render mounts and unmounts a Vue component` | `vue(components)` | `genoa.render`, then `unmount` | The markup appears, then is removed |
| `SDK.FRAMEWORK-1: a component that throws while rendering is reported` | A throwing root component | `genoa.render` with `onfailure` | `ok`, with `component-threw: …` in `failures` and given to `onfailure` once |
| `SDK.FRAMEWORK-1: a child that throws is reported under the mounted node` | A throwing child in a `Gallery` slot | `genoa.render` | `ok`, the failure naming `Gallery` |
| `SDK.FRAMEWORK-2: a prebuilt component's own error is the framework's` | A throwing component in `GenoaPage` | Shown | The Vue application gets the error, and `onfailure` is not called |
| `SDK.FRAMEWORK-2: a dynamic node is placed as DOM nodes, and a prebuilt child of it mounts` | A dynamic node with a prebuilt child and a test loader | Mounted | The dynamic element holds the component's markup |
| `SDK.FRAMEWORK-2: a refused page renders nothing and calls onrefused` | A page using an unregistered component | Mounted | No markup, the reason received |
| `SDK.FRAMEWORK-2: a new page replaces the old` | A mounted page | `page` changes | Only the new content |
| `SDK.FRAMEWORK-2: a server render has the prebuilt nodes and an empty element for a dynamic one` | A mixed page | `renderToString` | Prebuilt markup present, the dynamic element empty |
| `SDK.FRAMEWORK-2: outside a provided hoist the component fails` | No provider | Mounted | Throws `genoa-not-provided: GenoaPage is outside a provided hoist` |
| `SDK.FRAMEWORK-2: without onrefused a refusal reaches console.error` | A page using an unregistered component, no `onrefused` | Mounted | `console.error` gets the reason |
| `SDK.FRAMEWORK-2: GenoaPage forwards passthrough and onfailure` | Dynamic nodes, one reading `passthrough` and one throwing | Mounted with both props | The component gets the value, and `onfailure` the fault |
| `SDK.FRAMEWORK-2: Children outside a GenoaPage fails` | `Children` alone, under a provided hoist | Mounted | Throws `genoa-not-provided: Children is outside a GenoaPage or a mounted component` |

## Steps

1. **Baseline:** RFC-0066 is implemented. Run the Verification commands and record the counts.
2. **Tests first:** an agent that has not seen the implementation writes the tests of `## Tests` with
   `it.fails`, with the three packages' manifests and configs, and commits them on their own.
3. **SDK:** the refresh, resolution, grants, renderer, rendering, page and hoist modules, in that
   order, then the framework packages, the demos, `build.sh`, the site docs and the changeset.
4. Remove every `it.fails` without changing an assertion, and commit with `commit-subject`. Two titles
   of RFC-0068's tests pass with this RFC alone, and lose the marker here.

   | Title | Where |
   | :-- | :-- |
   | `SDK.PREVIEW-1: genoa.page refuses a draft stored at a page's path` | The SDK |
   | `SDK.FRAMEWORK-2: a server render follows nothing` | Each framework package |

5. **Documents to current:** remove the RFC-0067 markers of `sdk.md`, fill the `- Test:` lines,
   mark SDK.F-1 and SDK.F-4 fixed, update `verified` and `docs/README.md`, regenerate `docs/MAP.md`, and set
   `status: auditing` with `commits`.

   SDK.INIT-1 and SDK.FRAMEWORK-2 of `sdk.md` carry RFC-0068's text. They stay at `State: new (RFC-0068)` with
   `Test: none yet` until RFC-0068 lands. Audit them against this RFC's `## Specification`.
6. **Audit:** as below.

**Stop points for the owner:** each new package needs a first publish on npm and a trusted publisher
before CI can release it. Do not publish, and do not change the release workflow.

## Verification

```bash
pnpm install
node docs/tools/check-docs.mjs docs
# 0 error(s)
pnpm --filter @genoacms/internal --filter @genoacms/sdk --filter @genoacms/svelte --filter @genoacms/react --filter @genoacms/vue test
# all pass, no it.fails left for RFC-0067
pnpm -r build
# 0 errors, the demos and the docs site included
pnpm --filter @genoacms/demo-svelte --filter @genoacms/demo-react --filter @genoacms/demo-vue --filter @genoacms/demo-vanilla run check
# 0 errors
node scripts/test-level.mjs unit
# all pass
```

By hand, against the development instance: run each demo's `dev` script and open the voyage site.
Each shows the same page as before, with the dynamic components drawing.

Run a falsification audit of every statement in `changes`. Run a scenario audit of SDK.J-1a, SDK.J-1b,
SDK.J-1c, SDK.J-1d, SDK.J-1e and SDK.J-1f. An agent that wrote none of the code runs both. Record them as Verification entries and name them in `audit`. Findings
are fixed by amending this RFC.
