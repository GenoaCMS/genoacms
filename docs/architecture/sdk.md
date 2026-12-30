---
type: architecture
title: Consumer SDK
namespace: SDK
codes: [INIT, READ, PUBLICATION, RESOLVE, RENDER, FRAMEWORK, PREVIEW]
verified: 1392028f
---

# Consumer SDK

## Overview

`@genoacms/sdk` is what a consuming site runs to show a composition built in GenoaCMS. It reads the signed
composition tree and the publications it pins from the bucket, verifies both, joins each node's values to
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
  editor[Composition editor of the CMS]
  bucket[(Default bucket)]
  db[(The site's database)]
  site -->|hoistGenoa| hoist
  site -->|GenoaComposition| frameworks
  frameworks -->|renderer contract| render
  hoist --> verify
  hoist -->|composition| resolve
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
document covers what the SDK does with a composition tree and the publications it pins, and what those
packages do. Out of scope, and specified elsewhere: resolving keys, the key manifest and the
consumer's mark ([`signing.md`](signing.md) SIGNING.VERIFY); the envelope ([`signing.md`](signing.md) SIGNING.ENVELOPE); what
core writes into a tree and a publication ([`components/`](components/README.md) COMPONENTS.TREE, COMPONENTS.PUBLICATION); and how the
composition editor builds, signs and sends a draft ([`components/`](components/README.md) COMPONENTS.PREVIEW).

### Use cases

```mermaid
flowchart LR
  site[Consuming site]
  author[Author]
  subgraph sdk [SDK]
    J-1([Render a composition])
    J-2([Preview a saved composition])
  end
  site --- J-1 & J-2
  author --- J-2
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Render a composition | Consuming site | |
| J-2 | Preview a saved composition | Author, Consuming site | |

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-5 | **A server that renders from a module-level hoist answers every request with an error after one storage outage at its start, until it is restarted.** Breaks nothing stated: INIT-1 has the hoist reject, and D-6 leaves retrying to the site. A module that hoists with top-level `await` cannot retry: the runtime keeps its rejection and gives it to every later import, so the SvelteKit demo, rendered on the server, still answers 500 after storage is back, in its dev server, its preview and its function handler. A browser is not affected, since a reload evaluates the module again. The fix is a change of INIT-1 that lets a server's hoist answer while storage is unreachable: `hoistGenoa({ rootPublicKey, storage, components, onUnreachable: 'defer' })`, after which `genoa.composition` answers `unreachable` (RESOLVE-4) until a read of the manifest succeeds (READ-4), while a refused manifest still rejects. Found 2026-12-14 by rendering the SvelteKit demo on the server against a store that was down for its first request. | open |

## Specification

### Initialization

#### SDK.INIT-1 · Hoisting the SDK

`hoistGenoa` is the one place a site configures the SDK:

```ts
interface RenderingOptions {
  components?: PrebuiltComponents | ComponentRenderer   // RENDER-1, RENDER-3
  runtimes?: Record<string, RuntimeFunction>            // by platform, RENDER-4
  grants?: Grants                                       // INIT-2
  loader?: ModuleLoader                                 // RENDER-2
}

interface ReadingOptions extends RenderingOptions {
  rootPublicKey: Uint8Array
  storage: Source                                       // READ-1
  documents?: Record<string, (id: string) => Promise<unknown>>   // RESOLVE-3
  platforms?: readonly string[]                         // RESOLVE-5, PUBLICATION-1
  minimumRegistrySequence?: number                      // signing.md SIGNING.VERIFY-2
}

function hoistGenoa (options: ReadingOptions): Promise<ReadingGenoa>
function hoistGenoa (options: RenderingOptions): Promise<Genoa>

interface Genoa {
  render: (composition: Composition, options?: RenderCallOptions) => Promise<Rendered>   // RENDER-1
  view: <C>(composition: Composition, options?: RenderCallOptions) => Viewed<C>          // RENDER-3
  ondraft: (name: string, show: (draft?: DraftComposition) => void) => () => void  // PREVIEW-2
  selectNode: (composition: string, nodeUid: string) => void                      // PREVIEW-5
  /** The node of `composition` selected in the composition editor, or `undefined` when none is, or outside a preview. */
  selectedNode: (composition: string) => string | undefined                       // PREVIEW-6
  /** Calls `listener` when the node of `composition` selected in the composition editor changes, with `undefined` when none is selected any more, and at once when one already is. Answers a function that stops it. */
  onselection: (composition: string, listener: (nodeUid?: string) => void) => () => void  // PREVIEW-6
}

interface ReadingGenoa extends Genoa {
  verifier: Verifier
  composition: (name: string) => Promise<Composition>                                    // RESOLVE-4
  preview: (options: PreviewOptions) => () => void                         // PREVIEW-2
}
```

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Reading hoist | `rootPublicKey` and `storage` are given | A `Verifier` of them reads and verifies the key manifest before the hoist answers |
| Rendering hoist | Neither is given | Nothing is read, and the answer has no `composition`, `verifier` or `preview` |
| Half configured | Only one of the two is given | Rejects with `TypeError: rootPublicKey and storage are given together or not at all` |
| Runtimes twice | `runtimes` beside a renderer | Rejects as RENDER-4 says |
| Manifest unreadable | Reading it throws (READ-1) | Rejects with that error, `UnreachableError('registry-absent')` when there is none |
| Manifest refused | It does not verify (`signing.md` SIGNING.VERIFY-2, SIGNING.VERIFY-3) | Rejects with an `Error` whose message is the refusal's reason |

- Test: `packages/sdk/src/hoist.test.ts`
- Level: unit

#### SDK.INIT-2 · Grants to components written in the CMS

```ts
interface Grants {
  fetch?: boolean | ((url: string, init?: unknown) => Promise<unknown>)
  passthrough?: Record<string, unknown>
  document?: Document
}
```

Grants reach dynamic components only, and are set once for every composition. A prebuilt component receives
none of them.

| Grant | Value | What a dynamic component gets |
| :-- | :-- | :-- |
| `fetch` | absent or `false` | No network: its data bridge's request throws |
| `fetch` | `true` | The environment's global `fetch`, behind the origins signed into its bundle |
| `fetch` | a function | That function, behind the same origins |
| `passthrough` | absent | `{}`, the same object for every component of one render |
| `passthrough` | an object | That object, by reference, when the call gives none |
| `document` | absent or a `Document` | Its nodes made for that document, or for the environment's when absent (RENDER-2) |

`passthrough` MAY also be given to one `render` or `view` call. It is shallow-merged over the hoisted
object for that call: the call's keys win, and every other hoisted key stays. The hoisted object is
not changed. No other grant differs between calls.

`document` is only what a dynamic component receives, and the function that shows a build for another platform (RENDER-4). It does not choose the document a mount host is
made in (RENDER-3).

- Test: `packages/sdk/src/hoist.test.ts`, `packages/sdk/src/execute/renderer.test.ts`
- Level: unit

### Reading the tree

#### SDK.READ-1 · Reading documents

A `Source` is `{ read(path) }`, answering a document's text, or `undefined` when there is none.
`httpSource(baseURL, fetch?)` reads `<baseURL without trailing slashes>/<path>` with `fetch`, or the
global `fetch`: a 404 answers `undefined`, another status that is not OK throws
`UnreachableError('fetch-failed', '<path>: HTTP <status>')`. A request or a body read that rejects
throws `UnreachableError('fetch-failed', '<path>: <error>')`. A document that is not JSON throws
`UnreachableError('not-json', '<path> is not JSON')`. A `Source` of the site's own says it cannot
reach storage by throwing an `UnreachableError`. The paths are those of
[`components.md`](components/README.md) COMPONENTS.CATALOG-1: a composition tree at `.genoacms/compositions/readables/<name>`, a
publication at `.genoacms/components/public/<uid>/<publicationId>.json`.

- Test: `packages/sdk/src/verify/client.test.ts`
- Level: unit

#### SDK.READ-2 · Reading a composition tree

`verifier.compositionTree(name)` answers `undefined` when no tree is stored, `{ valid: false, reason }` when
it does not verify as `genoacms.compositionTree.v1` (`signing.md` SIGNING.VERIFY-1) or is not a tree, and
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
| `nodeUid`, which only a draft holds (PREVIEW-1), is absent or a non-empty string | `node-uid-invalid` |
| `data` is an object | `node-missing-data` |
| every value of `data` is a boolean, a number, a string, an array of strings, an array of references — READ-3 (References in a tree) — or an array of nodes | `node-attribute-not-a-value (at '<name>')`, or a child's reason followed by ` (at '<name>')` |

An empty array reads as an array of strings.

- Test: `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/compositionTree.test.ts`, `packages/sdk/src/composition.test.ts`
- Level: unit

#### SDK.READ-3 · References in a tree

A value of `data` MAY also be an array of references, each an object with exactly the members
`collection` and `id`, both non-empty strings ([`components.md`](components/README.md) COMPONENTS.TREE-5). A non-empty array is
read as strings when all its members are strings, as references when all are references, and as
nodes otherwise. Walking a tree (`walkTree`, `pinnedPublications`) visits nodes only.

- Test: `packages/sdk/src/verify/compositionTree.test.ts`
- Level: unit

#### SDK.READ-4 · A long-lived verifier re-reads the key manifest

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

- Test: `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/composition.test.ts`
- Level: unit

### Publications

#### SDK.PUBLICATION-1 · Reading a publication

`verifier.component({ uid, publicationId, type? })` answers `undefined` when nothing is published
there, and otherwise verifies it as `genoacms.componentPublication.v1` and refuses, with the reason
shown:

| Rule | Reason |
| :-- | :-- |
| `uid`, `publicationId`, `publisherId` and `name` are non-empty strings, `publishedAt` a number, `note` a string, `attributes` an object, `attributeOrder` an array of strings | `publication-missing-<member in kebab case>`, such as `publication-missing-publication-id` (`publication-not-an-object` for a payload that is not one) |
| `type` is `prebuilt` or `dynamic` | `publication-unknown-type` |
| a prebuilt one has no `executables` | `publication-unexpected-executables: …` |
| a dynamic one has a non-empty `executables`, each with a non-empty `platform` and `executableCode`, a number `compiledAt` and guard `ceilings`, no two of one platform | `publication-missing-executables`, `executable-…`, `publication-duplicate-platforms: …` |
| each executable then has an `encoding` of `text` or `base64` | `executable-unknown-encoding` |
| and a boolean `platformBound` | `executable-missing-platform-bound` |
| `uid`, `publicationId` and, when given, `type` equal the pin's | `publication-wrong-component: …`, `publication-wrong-publication: …`, `publication-wrong-type: …` |
| a dynamic one has a bundle for one of the verifier's `platforms` (default `['web-esmodule']`) | `publication-unsupported-platform: this SDK runs <platforms>, and this publication was built for <platforms>` |

A valid answer carries the publication, and when it is dynamic the bundle for the first of the verifier's `platforms` that it has.

- Test: `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/publication.test.ts`
- Level: unit

#### SDK.PUBLICATION-2 · A publication's parameters

Every publication binds each `uid` in `attributeOrder` to its composition-data key `schema.title`.
Reading a publication's parameters refuses when `attributeOrder` names an attribute `attributes`
does not describe (`publication-unknown-attribute: …`), an attribute has no `schema` object
(`publication-attribute-missing-schema: <uid>`) or no string `title`
(`publication-attribute-unnamed: …`), or two titles are equal once trimmed
(`publication-duplicate-attribute-name: …`).

For a **dynamic** publication, `attributeNames(publication)` returns those `schema.title` keys in
`attributeOrder` (positional parameters). For a **prebuilt** publication,
`attributeProps(publication)` returns `Array<{ name: string, key: string }>`, where `key` is
`schema.title` and `name` is `attribute.name`, refusing any attribute whose `name` does not qualify
(`components.md` COMPONENTS.CATALOG-15), checked in `attributeOrder` in this order per attribute:

| Case | Condition | Refusal |
| :-- | :-- | :-- |
| Missing prop name | `attribute.name` is not a non-empty string | `publication-attribute-missing-prop-name: <uid>` |
| Invalid prop name | `attribute.name` fails `^[A-Za-z][A-Za-z0-9_]*$` | `publication-attribute-invalid-prop-name: <uid>: "<name>"` |
| Reserved prop name | `attribute.name` is one of `key`, `ref`, `is`, `passthrough`, `constructor`, `hasOwnProperty`, `isPrototypeOf`, `propertyIsEnumerable`, `toLocaleString`, `toString`, `valueOf` | `publication-attribute-reserved-prop-name: <uid>: "<name>"` |
| Duplicate prop name | Two attributes carry the same `attribute.name` | `publication-duplicate-prop-name: "<name>"` |

- Test: `packages/sdk/src/verify/publication.test.ts`
- Level: unit

### Resolution

#### SDK.RESOLVE-1 · Resolving a composition

Reading a composition (RESOLVE-4) resolves its verified tree into plain data: each node's publication is read,
checked against its pin, and joined with the node's values.

```ts
interface ResolvedNodeBase {
  component: string                 // what the composition calls it
  name: string                      // what the publication calls it
  uid: string
  publicationId: string
  nodeUid?: string                  // the tree's, only in a draft (PREVIEW-5)
}

interface ResolvedPrebuiltNode extends ResolvedNodeBase {
  type: 'prebuilt'
  values: Record<string, ResolvedValue>   // keyed by prop name (PUBLICATION-2)
  slots: string[]                         // the keys of `values` that hold child nodes
  executable?: never
}

interface ResolvedDynamicNode extends ResolvedNodeBase {
  type: 'dynamic'
  values: ResolvedValue[]                 // in parameter order (PUBLICATION-2)
  slots: number[]                         // the indices of `values` that hold child nodes
  executable: PublishedExecutable         // the build RESOLVE-5 chooses
}

type ResolvedNode = ResolvedPrebuiltNode | ResolvedDynamicNode

type ResolvedValue =
  boolean | number | string | readonly string[] | readonly ResolvedNode[] | readonly unknown[]
```

For a prebuilt node, each attribute's value is read from `node.data` as an own property under its
`schema.title` key and stored in `values` under its prop `name` (PUBLICATION-2). For a dynamic node, each
value is read under `schema.title` and stored in `values` in `attributeOrder`. `slots` lists, in
`attributeOrder`, each value that holds one or more child nodes. A slot the tree stores empty is an
empty array that `slots` does not list. The SDK adds no class instance, function or symbol to a
resolved node, so it survives JSON whenever its documents do (RESOLVE-3).

Every publication the tree pins is requested before any node is resolved, and each `uid` and
`publicationId` is fetched and verified once. A slot's value becomes its nodes resolved, in order.
Resolution refuses the composition with the first fault in depth-first composition order:

| Fault | Reason |
| :-- | :-- |
| A node was never published | `node-unpublished: …` |
| Nothing is published at a pin | `node-publication-absent: …` |
| PUBLICATION-1 or PUBLICATION-2 refuses a publication | its reason |
| A node gets no build (RESOLVE-5) | `publication-unsupported-platform: …`. It names the platforms of the hoist, or under a dynamic node, when the publication has a build for one of them, the platform of that node's build |
| The node holds no value for a parameter | `node-missing-attribute: …` |

A failure to read a document fails the whole resolution (RESOLVE-4). The package root exports no
function that resolves a tree on its own.

- Test: `packages/sdk/src/execute/resolve.test.ts`, `packages/sdk/src/composition.test.ts`
- Level: unit

#### SDK.RESOLVE-2 · The prebuilt components a composition needs

`componentsUsed(root)` lists the publication names of a resolved tree, each once, in the order first
met. It descends into the values that each node's `slots` lists, and into no other value.
`missingComponents(root, supplied)` lists those of prebuilt nodes that `supplied` lacks, and leaves out what stands below a node whose build is for another platform than
`web-esmodule` (RENDER-4). Whether a
value is a slot is told by `slots` alone, never by what the value holds.

- Test: `packages/sdk/src/execute/resolve.test.ts`
- Level: unit

#### SDK.RESOLVE-3 · Resolving documents

A composition resolves with the `documents` given to `hoistGenoa` (INIT-1), keyed by collection name, `{}`
when absent. A tree may hold a reference (READ-3) into a collection that `documents` has no function for. Such
a tree is refused before any publication is requested or any resolver called. The reason is
`document-resolver-missing: '<collection>', …`, each such collection once, in depth-first composition
order. Every reference the tree holds is then resolved at once, with the publications (RESOLVE-1), each
`collection` and `id` once, by calling that collection's resolver with the `id`. A hoist with more platforms than `web-esmodule` does both later, and for fewer references (RESOLVE-5). A resolver
answering `undefined` leaves the reference out. A resolver that rejects fails the composition as RESOLVE-4
says. A resolver that throws instead of returning a promise is treated as one that rejects. Refusals
and failures surface in depth-first composition order, as in RESOLVE-1.

A reference value becomes, in a node's `values`, the documents its resolvers answered, in the order
of the references, and `slots` never lists it. The list `genoa.composition` answers is frozen, and the
documents in it are not. Every node referencing one document is given the same
object, as `passthrough` is (INIT-2). A value the tree stores empty is an empty array, whatever its
attribute's type, and reaches the component as one. A document is what its resolver answered, so a
composition crosses a process boundary only as well as its documents do.

- Test: `packages/sdk/src/execute/resolve.test.ts`, `packages/sdk/src/hoist.test.ts`, `packages/sdk/src/composition.test.ts`, `packages/sdk/src/preview/channel.test.ts`
- Level: unit

#### SDK.RESOLVE-4 · Reading a composition by name

`genoa.composition(name)` reads the tree (READ-2), verifies it and resolves it (RESOLVE-1) into one result:

```ts
type CompositionFailureKind = 'absent' | 'refused' | 'unreachable'

type Composition =
  | { ok: true, name: string, root: ResolvedNode }
  | { ok: false, name: string, kind: CompositionFailureKind, reason: string }
```

| Condition | `kind` | `reason` |
| :-- | :-- | :-- |
| No tree is stored | `absent` | `composition-absent: nothing is published as '<name>'` |
| The tree is refused (READ-2) | `refused` | READ-2's |
| Resolution refuses it (RESOLVE-1, RESOLVE-3) | `refused` | that refusal's |
| Reading the manifest, a key file, the tree or a publication throws an `UnreachableError` (READ-1) | `unreachable` | `<its reason>: <its message>` |
| A document resolver rejects with an `UnreachableError` | `unreachable` | `resolver-failed: <collection>/<id>: <its reason>: <its message>` |

A key file, and a manifest read again (READ-4), are read inside `genoa.composition`. An outage of either is
answered as `unreachable` with `<its reason>: <its message>`.

These are the only failures answered as `unreachable`. A `Source` or a resolver signals an outage by
throwing an `UnreachableError`, which the package root exports. Any other error, such as a
`TypeError` thrown by the site's resolver, makes `genoa.composition` reject with that same error. `name` is
the name asked for, in a failed composition too.

- Test: `packages/sdk/src/composition.test.ts`
- Level: unit

#### SDK.RESOLVE-5 · Which build a node gets

A dynamic node gets one build of its publication. Under a dynamic node, prebuilt ones between looked through, it is the build for the same platform
as that node's, or else the first of the hoist's platforms whose build is not platform-bound (COMPONENTS.PUBLICATION-8). With no dynamic node above, it is the
first of the hoist's platforms the publication has a build for. With none, the composition is refused with `publication-unsupported-platform: …` (PUBLICATION-1).
One publication can so give two nodes different builds.

The hoist's platforms are its option `platforms`, or else `web-esmodule` and then the names of its `runtimes` (RENDER-4). A server that only reads, for a browser that
renders, names them with `platforms`.

A node with a build for another platform than `web-esmodule`, and every node below it, keeps its document references as `{ collection, id }`. RESOLVE-3 looks
none of them up, and asks for no function for their collections. So a hoist with more platforms than `web-esmodule` knows only after reading the publications which
functions it needs: it refuses a missing one then, and calls the others after that.

- Test: `packages/sdk/src/execute/resolve.test.ts`, `packages/sdk/src/hoist.test.ts`, `packages/sdk/src/preview/channel.test.ts`
- Level: unit

### Rendering

#### SDK.RENDER-1 · Rendering a composition

```ts
type ComponentFunction = (props: never) => unknown
type PrebuiltComponents = Record<string, ComponentFunction>

interface NodeFailure { component: string, reason: string }

interface RenderCallOptions {
  passthrough?: Record<string, unknown>          // INIT-2
  onfailure?: (failure: NodeFailure) => void
}

type Rendered =
  | { ok: true, value: Node, failures: NodeFailure[], unmount: () => void }
  | { ok: false, reason: string }
```

`genoa.render(composition, options)` renders a composition into a DOM node. A composition that is not `ok` answers
`{ ok: false }` with the composition's `reason`. The hoisted `components` are either a record of functions
by publication name, or a renderer (RENDER-3).

Before anything renders, a composition is refused in any of these cases:

| Case | Reason |
| :-- | :-- |
| A record supplies something other than a function | `component-not-a-function: '<name>' is <type>` |
| A prebuilt component is not supplied | `component-not-supplied: this composition uses '<name>', …` |
| Nothing shows a platform of the composition | `runtime-not-registered: <platform>` (RENDER-4) |

A function of a record is called with one props object keyed by its attributes' prop names (PUBLICATION-2),
`{}` when it has none. Each prop that `slots` lists holds its children rendered first, in order, and
every other prop holds the node's value. A dynamic component is called positionally with its values
in parameter order, slots rendered the same way, followed by the reserved arguments (RENDER-2).

When a node carries `nodeUid` and renders to a DOM `Element`, that element gets the attribute
`data-genoa-node` with its value. Nothing is wrapped around it, and without `nodeUid` nothing is added.

The SDK itself calls a record's functions, those of `runtimes`, and dynamic components. Such a node is left out, with
nothing in its place, when its component:

- throws (`component-threw: <error>`)
- trips a guard (`guard-exhausted: <guard> (limit <limit>)`)
- returns no DOM node (`component-returned-not-a-node: …`)

A node whose `mount` throws is left out the same way (RENDER-3). When a node left out is the root, the
composition fails with that reason. A framework package's `mount` does not throw a component's error, which
is the framework's to handle (FRAMEWORK-1, FRAMEWORK-2). `onfailure` is called for every node fault, and
`failures` holds those met before the promise resolved.

`renderResolved(root, options)` renders a resolved node outside a hoist. Its options are
`components` (a record), `runtimes`, `passthrough`, `document`, `fetch` (a function, no network when absent) and
`loader`. The package root exports no function that reads or resolves and renders in one call.

- Test: `packages/sdk/src/execute/render.test.ts`, `packages/sdk/src/execute/renderer.test.ts`
- Level: unit

#### SDK.RENDER-2 · Running a dynamic component

A dynamic component's bundle is evaluated by the hoisted `loader`, by default as a module from a
blob URL, or a data URL where blob URLs cannot be imported, once per publication within a render. Its
default export is called with its values, then the granted `fetch` or `undefined` (INIT-2),
`undefined`, the DOM facade and the call's `passthrough`. A bundle that does not evaluate
(`module-evaluation-failed: …`), has no default export (`executable-missing-export: …`), or exports
something other than a function (`executable-export-not-a-function: …`) fails its node as RENDER-1
does.

The facade builds elements, text and fragments in an inert document made from the host's, and
refuses the tags `script`, `iframe`, `object`, `embed`, `link`, `base`, `meta`, `frame`,
`frameset` and `style`, in any case (`dom-refused-tag: …`). Without a host document every call throws `no-document: …`. The
rendered composition is adopted into the host document.

A resolved node carries code that rendering runs without verifying it again. A site renders only a
composition its own hoist read, or one received from its own server.

- Test: `packages/sdk/src/execute/dom.test.ts`, `packages/sdk/src/execute/module.test.ts`, `packages/sdk/src/execute/render.test.ts`, `packages/sdk/src/hoist.test.ts`
- Level: unit

#### SDK.RENDER-3 · The renderer contract

A framework takes part by implementing one function, `mount`, and a second one if its components can show builds for other platforms (RENDER-4). `@genoacms/sdk` imports no framework,
and depends on none.

```ts
type Unmount = () => void

interface ComponentRenderer<C = unknown> {
  components: Readonly<Record<string, C>>        // by publication name
  mount: (component: C, node: ResolvedPrebuiltNode, host: Element, view: CompositionView<C>) => Unmount | void
  runtimes?: Readonly<Record<string, C>>         // by platform
  mountRuntime?: (component: C, props: RuntimeProps, host: Element, view: CompositionView<C>) => Unmount | void
}

interface RuntimeProps {
  node: ResolvedDynamicNode
  passthrough: Record<string, unknown>
  onfailure: (failure: NodeFailure) => void
}

interface CompositionView<C = unknown> {
  componentFor: (node: ResolvedPrebuiltNode) => C
  render: (node: ResolvedNode) => Promise<Rendered>
  report: (failure: NodeFailure) => void
}

type Viewed<C = unknown> =
  | { ok: true, root: ResolvedNode, view: CompositionView<C> }
  | { ok: false, reason: string }

function defineRenderer<C> (definition: ComponentRenderer<C>): ComponentRenderer<C>
```

`defineRenderer` throws `TypeError: runtimes need mountRuntime` for `runtimes` alone. A node of such a platform gets a `host` as a prebuilt one does, and `mountRuntime` is called with it, under the same rules as `mount`.

Only an object `defineRenderer` returned is read as a renderer. Any other `components` is a record of
functions (RENDER-1).

`genoa.view(composition, options)` answers without waiting. It refuses a composition that is not `ok` with its
`reason`, and a composition using an unregistered component with `component-not-supplied: …` (RENDER-1).

Under `genoa.render`, each prebuilt node becomes a `div` styled `display: contents`, the mount
`host`. `mount` receives it with the node, whose slots the SDK leaves to the renderer. `mount` is given
no grant (INIT-2).

`host` is made in the environment's `document`, never in `grants.document`. A root `host` is answered
still in it, and a `host` under a dynamic parent moves with that parent (RENDER-2). When the rendered composition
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

#### SDK.RENDER-4 · Other runtimes

The SDK runs `web-esmodule` itself. For any other platform the site says how a build becomes a DOM node, with a function or a component of its
framework:

```ts
// a function: (node, { document, passthrough, onfailure }) => Node | Promise<Node>
hoistGenoa({ rootPublicKey, storage, components: { Hero }, runtimes: { wasm: drawPixels } })

// a component, with the props node, passthrough and onfailure
hoistGenoa({ rootPublicKey, storage, components: svelte({ Hero }, { runtimes: { wasm: PixelCanvas } }) })
```

| Case | Outcome |
| :-- | :-- |
| a node of that platform is the root, or stands under a prebuilt or `web-esmodule` node | the function or component is called with the resolved node, everything below it included |
| a node of that platform stands under one of the same platform | not called: what was called for the outer one runs it too |
| nothing is registered for the platform of a node | `genoa.composition` refuses the composition (RESOLVE-5). `render` and `view` refuse one a server read with `runtime-not-registered: <platform>`, for the first such node in composition order |
| `runtimes` is given beside a framework's renderer | the hoist rejects with `TypeError: a renderer brings its own runtimes` |
| the function throws or rejects, or answers no DOM node | the node is left out, as RENDER-1 says |

`passthrough` and `onfailure` are those of the render (INIT-2, RENDER-1). In a draft, what it renders carries the node's `nodeUid` as every node's does (PREVIEW-5).
Prebuilt components below such a node are the runtime's to supply, so RENDER-1 does not ask for them.

The build was verified like every other (PUBLICATION-1).

- Test: `packages/react/src/composition.test.tsx`, `packages/sdk/src/execute/render.test.ts`, `packages/sdk/src/hoist.test.ts`, `packages/svelte/src/composition.test.ts`, `packages/vue/src/composition.test.ts`
- Level: unit

#### SDK.RENDER-5 · Running a WebAssembly build

`@genoacms/sdk/wasm` runs a build for `wasm` as `wasm.md` WASM.MODULE-1 to WASM.MODULE-3 say, and everything below it:

```ts
function runWasm (node: ResolvedNode, options?: {
  components?: Record<string, (props: Record<string, unknown>) => Uint8Array>   // prebuilt ones, by publication name
  passthrough?: Uint8Array                                                      // empty when absent
  onfailure?: (failure: NodeFailure) => void
}): Promise<Uint8Array>
```

```svelte
<!-- PixelCanvas.svelte: the runtime a site registers for wasm -->
<script lang="ts">
  import { runWasm } from '@genoacms/sdk/wasm'
  let { node, onfailure } = $props()
  const failed = (error: Error) => { onfailure({ component: node.component, reason: error.message }) }
</script>

{#await runWasm(node, { components: { ScoreBoard }, onfailure }).catch(failed) then pixels}
  {#if pixels}<canvas {@attach canvas => draw(canvas, pixels)}></canvas>{/if}
{/await}
```

| Fault | Reason |
| :-- | :-- |
| the module stops with `exhausted` 1 or 2 | `guard-exhausted: <guard> (limit <limit>)`, with the guard `fuel` or `depth` |
| the build is no base64 or no module, asks for an import, or lacks an export of WASM.MODULE-1 | `module-evaluation-failed: <error>` |
| the module stops with `exhausted` 0 or while its instance is made, an address is outside its memory, or a prebuilt component's function throws | `component-threw: <error>` |
| a node has a build for another platform | `unsupported-platform: <platform>` |
| a prebuilt component is not among `components` | `component-not-supplied: '<name>'` |
| its function returns something else than bytes | `component-returned-no-bytes: '<name>'` |

The children of a node run before it, and a prebuilt component's function gets a slot as `Uint8Array[]`. A fault of the outer node rejects with an `Error` whose message is the reason, and a render whose runtime function rejects with it reports that reason as it is (RENDER-1, RENDER-4). One of a node below leaves that node out of its slot, and is given to `onfailure`. A module is compiled once
for each publication, and each run makes an instance of its own. A site that does not import `@genoacms/sdk/wasm` loads none of it.

- Test: `packages/sdk/src/execute/render.test.ts`, `packages/sdk/src/manifest.test.ts`, `packages/sdk/src/wasm/run.test.ts`
- Level: integration

### Framework packages

#### SDK.FRAMEWORK-1 · Registering a framework's components

| Package | Components are registered with | The hoist is provided with |
| :-- | :-- | :-- |
| `@genoacms/svelte` | `svelte(components)` | `provideGenoa(genoa)` during component initialization |
| `@genoacms/react` | `react(components)` | `<GenoaProvider genoa={genoa}>` |
| `@genoacms/vue` | `vue(components)` | `provideGenoa(genoa)` in `setup` |

Each factory takes the framework's components by publication name and returns a renderer (RENDER-3). Its second argument, `{ runtimes }`, takes components by platform (RENDER-4), each mounted with the props `node`, `passthrough` and `onfailure`.
Its `mount` renders the component into the host with the node's `values` as its props, so that
`<Children>` works inside it, and its `Unmount` removes it. Each package declares the SDK and its
framework as peer dependencies. The Svelte package is for Svelte 5, with runes and snippets. Each also
exports `useGenoaNode` and `useGenoaNodeUid` (PREVIEW-5).

A component that `mount` or `mountRuntime` mounted may throw, itself or in a child it renders with `<Children>`:

- Neither throws that error.
- `view.report`, and so `onfailure`, receives `{ component, reason: 'component-threw: <error>' }`.
- `component` is that of the node it received.
- The node's `host` stays, holding whatever the framework left in it, and the render is `ok`, for a
  root too.
- An error of the first rendering is reported during `mount`, so `failures` holds it (RENDER-3).

- Test: `packages/svelte/src/composition.test.ts`, `packages/react/src/composition.test.tsx`, `packages/vue/src/composition.test.ts`
- Level: unit

#### SDK.FRAMEWORK-2 · `<GenoaComposition>` and `<Children>`

Every framework package exports both, used as in this Svelte example:

```svelte
<GenoaComposition composition={data.composition} />

<!-- inside the Gallery component, which receives { images, children } -->
<Children nodes={children} />
```

`<GenoaComposition>` takes `composition`, and optionally `passthrough`, `onrefused: (reason: string) => void` and
`onfailure: (failure: NodeFailure) => void`. `<Children>` takes `nodes`, a slot's value. `passthrough`
and `onfailure` are passed to `genoa.view` (RENDER-3), and act as on a `render` call (INIT-2, RENDER-1).

| Case | Outcome |
| :-- | :-- |
| `genoa.view` refuses the composition (RENDER-3) | Nothing is rendered, and `onrefused` gets the reason, or `console.error` when it is absent |
| A prebuilt node | The registered component, in the framework's own tree, with the node's `values` as props |
| A slot prop | The child nodes, which the component renders with `<Children>` |
| A dynamic node, in a browser | Rendered by `view.render`, its DOM nodes placed in an element styled `display: contents` |
| A dynamic node, rendered on a server | An empty element, filled in the browser |
| A node with a `nodeUid`, only in a draft | Its component gets it from the node's context (PREVIEW-5), with nothing wrapped around it. A dynamic node's element gets it as `data-genoa-node` |
| Another `composition` is passed, with no draft shown | The new composition replaces the old |
| A draft of `composition.name` is handed over (PREVIEW-3) | It is shown in place of `composition`, as another composition would be |
| A `composition` of the same name is passed while a draft is shown | The draft stays |
| The draft is discarded (PREVIEW-2) | `composition` is shown again |
| A `composition` of another name is passed | The draft is dropped, and the new composition is shown |
| A `composition` of the dropped draft's name is passed later | `composition` is shown, until `ondraft` hands over a draft |

A dynamic component's nodes are placed, never turned into markup. A prebuilt component's own error
inside the framework tree is handled as the framework handles any other. Neither `view.report` nor
`onfailure` receives it. Components under a dynamic node are mounted by `mount`, so FRAMEWORK-1 covers
them.

| Used outside its provider | Fails with |
| :-- | :-- |
| `<GenoaComposition>` outside a provided hoist | `genoa-not-provided: GenoaComposition is outside a provided hoist` |
| `<Children>` outside a `<GenoaComposition>` or a mounted component | `genoa-not-provided: Children is outside a GenoaComposition or a mounted component` |

In a browser, a mounted `<GenoaComposition>` says that `composition.name` is shown, with `genoa.ondraft` (PREVIEW-2),
whether `composition` is `ok` or not. It stops saying so when it is unmounted or given another name. A
server render says nothing.

- Test: `packages/svelte/src/composition.test.ts`, `packages/react/src/composition.test.tsx`, `packages/vue/src/composition.test.ts`
- Level: unit

### Preview

#### SDK.PREVIEW-1 · A signed composition draft

A composition draft is a signed envelope (`signing.md` SIGNING.ENVELOPE-1) of the type `genoacms.compositionDraft.v1`, signed by
the key that a preview grant delegates (PREVIEW-4). Its payload has exactly these members:

```ts
interface CompositionDraft {
  draft: true
  name: string             // the composition's name
  signedAt: number         // when it was signed, ms since the Unix epoch; orders drafts (PREVIEW-3)
  root: ReadableCompositionNode   // READ-2, READ-3
}
```

`root` is the tree that building the composition as it stands in the editor would write
([`components.md`](components/README.md) COMPONENTS.TREE-2, COMPONENTS.TREE-3, COMPONENTS.TREE-5), each node with its `nodeUid` (READ-2). A draft is never a published composition: `verifier.compositionTree`, and so `genoa.composition`, refuses one with
`envelope-wrong-type: expected genoacms.compositionTree.v1, found genoacms.compositionDraft.v1` (READ-2).

`verifier.compositionDraft(candidate: unknown, grant: unknown, now?: number): Promise<Verdict<CompositionDraft>>`,
exported from `@genoacms/sdk/verify`, verifies the grant and then the envelope with the grant's key (PREVIEW-4).
It then refuses with the first of these. A draft is valid as long as its grant is.

| Case | Reason |
| :-- | :-- |
| The payload is not an object with exactly those four members | `composition-draft-malformed: payload` |
| `draft` is not `true` | `composition-draft-malformed: draft` |
| `name` is not a non-empty string | `composition-draft-malformed: name` |
| `signedAt` is not a non-negative safe integer (`Number.isSafeInteger`) | `composition-draft-malformed: signedAt` |
| `root` is not a tree (READ-2) | `composition-draft-malformed: root: <READ-2's reason>` |

- Test: `packages/sdk/src/verify/compositionDraft.test.ts`
- Level: unit (wanted e2e: core's run frames a site that does not run the SDK)

#### SDK.PREVIEW-2 · The preview channel

```ts
interface PreviewOptions { origin: string }   // the origin of the composition editor's window

type PreviewMessage =
  // the editor to the site; `draft` is the envelope of PREVIEW-1, `grant` that of PREVIEW-4
  | { protocol: 'genoacms.preview.v1', kind: 'draft', id: string, draft: unknown, grant: unknown }
  | { protocol: 'genoacms.preview.v1', kind: 'highlight', composition: string, nodeUid: string | null }
  // the site to the editor
  | { protocol: 'genoacms.preview.v1', kind: 'ready', composition: string }
  | { protocol: 'genoacms.preview.v1', kind: 'accepted', id: string }
  | { protocol: 'genoacms.preview.v1', kind: 'refused', id: string, reason: string }
  | { protocol: 'genoacms.preview.v1', kind: 'select', composition: string, nodeUid: string }   // PREVIEW-5
```

`genoa.preview({ origin })` (INIT-1) opens the channel, and returns a function that closes it.
`genoa.ondraft(name, show)` says that the composition `name` is shown, and returns a function that says it
no longer is. No channel is open until `preview` is called.

| Case | Outcome |
| :-- | :-- |
| `origin` does not parse, or is not an `http:` or `https:` origin as a URL parser writes it | `preview` throws `TypeError: preview origin must be an origin such as https://cms.example.com` |
| There is no window, or the window has no parent window | Nothing is listened to and nothing is sent |
| A `message` event from the parent window, its `origin` exactly equal to `origin`, holding a `draft` message with a string `id` | Handled by PREVIEW-3 |
| The same, holding a `highlight` message with a string `composition` and a `nodeUid` that is a string or `null` | Handled by PREVIEW-5 and PREVIEW-6 |
| Any other `message` event, whatever its `data` | Ignored, with no reply |
| `preview` is called again, with a valid `origin` | The earlier channel is closed, as in the next row, and the new one opened |
| The channel is closed | Later messages are ignored, a draft still being resolved is dropped with no reply, and each listener holding a draft is given `undefined` |

`preview` judges `origin` first, before it looks for a window or touches an open channel. So an
invalid one throws on a server too, and a call that throws leaves the open channel working. The close
function of a channel that a later `preview` replaced does nothing.

Every message the site sends goes to the parent window, with `origin` as its target origin. An open
channel sends `ready` on every `ondraft` call, also for a composition shown again. On opening, it sends one
for each composition name already shown.

A listener added for a name whose draft is held is given that draft during the `ondraft` call. The
sender of drafts answers each `ready` with its latest draft of that composition, when it has one (issue
#30). So a composition shown again, its draft forgotten (PREVIEW-3), shows the published composition until the sender
answers.

- Test: `packages/sdk/src/preview/channel.test.ts`, `packages/sdk/src/hoist.test.ts`
- Level: unit (wanted e2e: core's run frames a site that does not run the SDK)

#### SDK.PREVIEW-3 · Showing a draft

```pseudo
draft = verifier.compositionDraft(message.draft, message.grant)  // PREVIEW-1, PREVIEW-4
require a listener of draft.name
require draft.signedAt is not older than the one shown for draft.name
composition = resolve draft.root with the hoisted documents      // RESOLVE-1, RESOLVE-3
require that genoa.view(composition) accepts it                  // RENDER-3
require the listener and the order again
call every listener of draft.name with composition               // kept in memory only
send accepted with the message's id
```

A listener is given a `DraftComposition`, `{ ok: true, name, root }`, which is a `Composition` (RESOLVE-4), or
`undefined` when the draft is discarded (PREVIEW-2). The SDK keeps a draft in memory only: it writes it
to no storage, web storage included, and to no cache. `genoa.composition` never answers it. A failed
requirement sends `refused` with the message's `id` and this reason:

| Case | Reason |
| :-- | :-- |
| PREVIEW-1 or PREVIEW-4 refuses the draft or its grant | that refusal's, or the envelope's |
| No listener has the draft's name | `preview-composition-not-shown: '<name>'` |
| A draft signed later is already shown for the name | `preview-draft-superseded: '<name>'` |
| Resolution refuses it (RESOLVE-1, RESOLVE-3) | that refusal's |
| `genoa.view` refuses it (RENDER-3) | `genoa.view`'s |
| Reading fails as RESOLVE-4 answers `unreachable` | the `unreachable` reason of RESOLVE-4 |
| Anything else is thrown | `preview-failed: <error>`, and the error goes to `console.error` |

So that typing causes no reads, a verified publication is kept in memory while the key that signed it is
trusted (READ-4), and a document read for a draft until the channel closes. A read that failed is not kept.

A refused draft changes neither what is shown nor its time. A draft of a name with no listener is
refused before any publication it pins is read.

The order is judged again when a draft's resolution finishes. So a draft older than the one shown is
never shown, whatever order they finish in. Only a later `signedAt` supersedes. Of drafts of one composition
with an equal `signedAt`, the one that finishes resolving last is shown.

The shown draft and its time are kept while the name has a listener. They are forgotten when its last
listener is gone, or the channel is closed. A listener that throws is reported to `console.error`, and
the others are still called.

- Test: `packages/sdk/src/preview/channel.test.ts`
- Level: unit (wanted e2e: core's run frames a site that does not run the SDK)

#### SDK.PREVIEW-4 · Delegated preview grant

A preview grant is a signed envelope (`signing.md` SIGNING.ENVELOPE-1) of the type `genoacms.previewGrant.v1`,
signed by a subordinate key (`signing.md` SIGNING.REGISTRY-7). Its payload has exactly these six members:

```ts
interface PreviewGrant {
  composition: string       // non-empty composition name the grant is scoped to
  alg: 'ML-DSA-65'   // algorithm of the delegated ephemeral key
  keyId: string      // 16-char lowercase hex SHA-256 prefix of publicKey (signing.md SIGNING.ENVELOPE-4)
  publicKey: string  // canonical padded base64 of the raw 1952-byte ML-DSA-65 public key
  issuedAt: number   // non-negative safe integer, ms since Unix epoch
  expiresAt: number  // safe integer > issuedAt, at most issuedAt + 900_000
}
```

`verifier.previewGrant(candidate: unknown, now?: number): Promise<Verdict<VerifiedPreviewGrant>>`,
exported from `@genoacms/sdk/verify`, verifies the envelope (`signing.md` SIGNING.VERIFY-1, SIGNING.ENVELOPE-5, SIGNING.ENVELOPE-6) and
then refuses with the first matching rule (`now` defaults to `Date.now()`). Base64 decoding checks
re-encoding equality so non-canonical trailing bits are refused.

| Case | Reason |
| :-- | :-- |
| The payload is not an object with those exact six members | `preview-grant-malformed: payload` |
| `composition` is not a non-empty string | `preview-grant-malformed: composition` |
| `alg` is not `'ML-DSA-65'` | `preview-grant-malformed: alg` |
| `publicKey` is not canonical padded base64 of 1952 bytes | `preview-grant-malformed: publicKey` |
| `keyId` does not equal the 16-char lowercase hex SHA-256 prefix of `publicKey` | `preview-grant-malformed: keyId` |
| `issuedAt` or `expiresAt` is not a non-negative safe integer, or `expiresAt <= issuedAt` | `preview-grant-malformed: lifetime` |
| `expiresAt - issuedAt > 900_000` | `preview-grant-ttl-exceeded` |
| `now >= expiresAt` | `preview-grant-expired` |

Verified grants are cached in memory keyed by the SHA-256 hex digest of the full grant envelope
(signature included), bounded to 32 entries (oldest evicted first). Before reusing a cached grant,
the verifier checks `now < cached.expiresAt` and checks `cached.issuerKeyId` against the manifest
(respecting READ-4's 60,000 ms refresh and revocations).

`verifier.compositionDraft(candidate: unknown, grant: unknown, now?: number): Promise<Verdict<CompositionDraft>>`
verifies `grant` first, then verifies `candidate` as `genoacms.compositionDraft.v1` against
`{ alg: grant.alg, publicKey }` requiring `candidate.keyId === grant.keyId`
(`preview-grant-key-mismatch`), and refuses `draft.name !== grant.composition` with
`preview-grant-wrong-composition: '<name>'`.

- Test: `packages/sdk/src/verify/previewGrant.test.ts`, `packages/sdk/src/verify/compositionDraft.test.ts`
- Level: unit

#### SDK.PREVIEW-5 · Interactive node selection and highlight

Published trees omit `nodeUid`, so production renders zero preview attributes. In preview drafts,
framework packages provide the active node's `nodeUid` via context (without adding any wrapper
element or mutating component props) and export two helpers:

| Package | Element binding (`data-genoa-node` in preview; no-op in production) | Raw UID helper (for Three.js / custom click) |
| :-- | :-- | :-- |
| `@genoacms/svelte` | `const editable = useGenoaNode()` → `<el use:editable>` | `useGenoaNodeUid(): () => string \| undefined` |
| `@genoacms/react` | `<el {...useGenoaNode()}>` | `useGenoaNodeUid(): string \| undefined` |
| `@genoacms/vue` | `<el v-bind="useGenoaNode()">` | `useGenoaNodeUid(): ComputedRef<string \| undefined>` |

For dynamic nodes and vanilla `genoa.render` element results, the SDK stamps `data-genoa-node`
directly on the rendered element (or dynamic host) when `node.nodeUid` is present. `genoa.selectNode(composition, nodeUid)`
posts `{ protocol: 'genoacms.preview.v1', kind: 'select', composition, nodeUid }` when the preview channel
is open and is a no-op otherwise.

While `genoa.preview({ origin })` (PREVIEW-2) is open, the channel attaches a capture-phase `click`
listener, `pointermove`/`pointerleave`, `scroll`/`resize` listeners, and a `MutationObserver` +
`ResizeObserver`, maintaining two non-interactive `position: fixed` overlays (hover and selection). Measuring an
element with `[data-genoa-node]` uses `getBoundingClientRect()`, descending through any
`display: contents` host (such as a dynamic node) with a `Range` fallback if empty.

| Event | Outcome |
| :-- | :-- |
| Pointer moves over an element inside `[data-genoa-node]` | Hover overlay frames the matched element's bounding rect and records pointer coordinates |
| Pointer leaves the document (`pointerleave`) | Clears pointer coordinates and hides the hover overlay |
| Capture-phase click inside `[data-genoa-node]` on a composition with a shown draft | Calls `preventDefault()` and `stopPropagation()`, and posts `{ protocol: 'genoacms.preview.v1', kind: 'select', composition, nodeUid }` to the parent |
| Component calls `genoa.selectNode(composition, nodeUid)` while channel is open | Posts `{ protocol: 'genoacms.preview.v1', kind: 'select', composition, nodeUid }` to the parent |
| Parent posts `highlight` for a shown composition with `nodeUid` | Stores `nodeUid`, frames `[data-genoa-node="<nodeUid>"]` in the selection overlay, and scrolls it into view |
| Parent posts `highlight` for an unshown composition, `nodeUid: null`, or unknown `nodeUid` | Clears selection overlay (unshown composition is ignored without error) |
| DOM mutates after an async/framework render, or layout resizes/scrolls | `MutationObserver`/`ResizeObserver` and scroll/resize listeners recompute the selection overlay and re-target/re-measure the hover overlay |
| The preview channel closes | Disconnects observers and removes all listeners and both overlay elements |

The same `highlight` message also updates the selection state in PREVIEW-6.

- Test: `packages/sdk/src/preview/channel.test.ts`, `packages/sdk/src/execute/render.test.ts`, `packages/svelte/src/composition.test.ts`, `packages/react/src/composition.test.tsx`, `packages/vue/src/composition.test.ts`
- Level: unit

#### SDK.PREVIEW-6 · Observing the editor's selection

`Genoa` exposes `selectedNode(composition)` and `onselection(composition, listener)` (INIT-1), fed by the existing `highlight` message (PREVIEW-2). The hoisted SDK holds at most one selection, `{ composition, nodeUid }`, beside the draft board, so listeners may be added before `preview` and survive a reopened channel. The SDK does not check that `nodeUid` exists in any tree.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Selection set or changed | `highlight` carries a string `nodeUid` differing from the held `{ composition, nodeUid }` | Held selection is replaced; listeners of a replaced other composition receive `undefined`, then listeners of `composition` receive `nodeUid` |
| Duplicate highlight | `highlight` repeats the currently held `composition` and `nodeUid` | Ignored; no listener is called |
| Selection cleared for held composition | `highlight` carries `nodeUid: null` for the held `composition` | Held selection is cleared; listeners of `composition` receive `undefined` |
| Clear for another composition | `highlight` carries `nodeUid: null` for another composition, or when none is held | Ignored; held selection and listeners are unchanged |
| Before draft or listener | `highlight` arrives with no draft shown or no listener for `composition` | Held anyway so `selectedNode(composition)` answers `nodeUid` when a draft or listener arrives |
| Channel closed | `preview` close function runs or channel is replaced | Held selection is cleared and listeners of the held composition receive `undefined`; listeners remain registered |
| Subscribe while selected | `onselection(composition, listener)` is called while `composition` holds `nodeUid` | `listener(nodeUid)` runs synchronously during `onselection` |
| Subscribe while unselected | `onselection(composition, listener)` is called while `composition` has no selection | `listener` is not called |
| Local `selectNode` | Site calls `genoa.selectNode(composition, nodeUid)` (PREVIEW-5) | Does not change `selectedNode`; the editor's `highlight` remains the source of truth |
| Outside preview | Rendering-only hoist, production, or server | `selectedNode(composition)` returns `undefined` and `onselection` never calls `listener` |

Multiple listeners for a composition are independent, and each stop function is idempotent. A listener stopped during delivery is not called. A listener that throws is reported with `console.error` and the remaining listeners still run. If a newer selection replaces or clears the held one during delivery, remaining listeners are not given the stale value.

- Test: `packages/sdk/src/preview/selection.test.ts`, `packages/sdk/src/preview/channel.test.ts`, `packages/sdk/src/hoist.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | Verifying and rendering are separate halves | READ-1 | [why](sdk.background.md#d-1) |
| D-2 | A fault in the documents fails the composition; a fault in a component's code is contained | RESOLVE-1, RENDER-1 | [why](sdk.background.md#d-2) |
| D-3 | Each publication is fetched and verified once, and all at once | RESOLVE-1 | [why](sdk.background.md#d-3) |
| D-4 | The site resolves documents, one resolver per collection | RESOLVE-3, INIT-1 | [why](sdk.background.md#d-4) |
| D-5 | A missing resolver refuses the composition; a missing document is left out | RESOLVE-3 | [why](sdk.background.md#d-5) |
| D-6 | Initialization fails when the key manifest cannot be trusted | INIT-1 | [why](sdk.background.md#d-6) |
| D-7 | A site configures the SDK once, and reads a composition in one call | RESOLVE-4 | [why](sdk.background.md#d-7) |
| D-8 | Values arrive by prop name, not by position |  | [why](sdk.background.md#d-8) |
| D-9 | A framework integration is a package of its own, on a public renderer contract | RENDER-3 | [why](sdk.background.md#d-9) |
| D-16 | A component's error in a framework's own tree is the framework's | FRAMEWORK-1, FRAMEWORK-2, RENDER-1 | [why](sdk.background.md#d-16) |
| D-11 | A composition names its slots | RESOLVE-1 | [why](sdk.background.md#d-11) |
| D-12 | Nothing is granted that the site did not write | INIT-2 | [why](sdk.background.md#d-12) |
| D-10 | A composition shown can be replaced by a signed draft, on request |  | [why](sdk.background.md#d-10) |
| D-13 | A draft is a signed document type of its own, with the flag inside | PREVIEW-1 | [why](sdk.background.md#d-13) |
| D-14 | A draft has no expiry, and lives only in memory | PREVIEW-1, PREVIEW-3 | [why](sdk.background.md#d-14) |
| D-15 | The site says which composition it shows, and a draft arrives as a composition | PREVIEW-2, PREVIEW-3 | [why](sdk.background.md#d-15) |
| D-17 | The DOM facade mediates creation only | RENDER-2 | [why](sdk.background.md#d-17) |
| D-18 | The facade refuses `style` | RENDER-2 | [why](sdk.background.md#d-18) |
| D-19 | The facade is always passed, and takes any text value | RENDER-2 | [why](sdk.background.md#d-19) |
| D-20 | The default loader picks the URL by the host | RENDER-2 | [why](sdk.background.md#d-20) |
| D-21 | What a component returns or throws is recognized by shape, not by `instanceof` | RENDER-1 | [why](sdk.background.md#d-21) |
| D-22 | The SDK's verification shares only the signature library with core |  | [why](sdk.background.md#d-22) |
| D-23 | The React package unmounts a root in a later microtask | FRAMEWORK-1 | [why](sdk.background.md#d-23) |
| D-24 | A publication's description is signed with its code | PUBLICATION-1, PUBLICATION-2 | [why](sdk.background.md#d-24) |
| D-25 | A delegated preview grant scopes an ephemeral keypair to one composition and a short lifetime | PREVIEW-4 | [why](sdk.background.md#d-25) |
| D-26 | Preview drafts verify through one delegated path, replacing server-signed drafts | PREVIEW-1, PREVIEW-3, PREVIEW-4 | [why](sdk.background.md#d-26) |
| D-27 | Preview node binding uses framework context actions/hooks with zero wrapper `<div>` elements | INIT-1, READ-2, RESOLVE-1, RENDER-1, FRAMEWORK-1, FRAMEWORK-2, PREVIEW-5 | [why](sdk.background.md#d-27) |
| D-28 | Click-to-select, two overlays, and publication caching live inside the preview session | PREVIEW-2, PREVIEW-3, PREVIEW-5, READ-4 | [why](sdk.background.md#d-28) |
| D-29 | Editor selection state lives on the hoisted SDK beside the draft board | INIT-1, PREVIEW-6 | [why](sdk.background.md#d-29) |
| D-30 | A site says how another runtime becomes a DOM node | RENDER-4, RENDER-5, RESOLVE-5 | [why](sdk.background.md#d-30) |

## Scenarios

### SDK.J-1a · A site renders a verified composition

INIT-1, INIT-2, RESOLVE-4, READ-2, PUBLICATION-1, PUBLICATION-2, RESOLVE-1, RENDER-1, RENDER-2.

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  C->>E: hoistGenoa({ rootPublicKey, storage, components, grants }) (INIT-1, INIT-2)
  E->>S: read and verify the key manifest (INIT-1)
  C->>E: genoa.composition(name) (RESOLVE-4)
  E->>S: read the tree, verify it, read its nodes (READ-2)
  E->>S: every pinned publication at once, each once (RESOLVE-1)
  E->>E: verify each against its pin, bind props or parameters (PUBLICATION-1, PUBLICATION-2, RESOLVE-1)
  E-->>C: a plain-data composition (RESOLVE-4)
  C->>E: genoa.render(composition) (RENDER-1)
  E->>E: render children first, then their parents (RENDER-1, RENDER-2)
  E-->>C: the rendered composition, and the nodes left out (RENDER-1)
```

### SDK.J-1b · A site renders a composition that references documents

INIT-1, READ-3, RESOLVE-3, RESOLVE-4, RENDER-1.

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  participant D as The site's database
  C->>E: hoistGenoa({ rootPublicKey, storage, documents }) (INIT-1)
  E->>S: read and verify the key manifest, before it answers (INIT-1)
  C->>E: genoa.composition(name) (RESOLVE-4)
  E->>E: read the references in the tree (READ-3)
  par
    E->>S: the pinned publications (RESOLVE-1)
  and
    E->>D: each referenced document once, through its collection's resolver (RESOLVE-3)
  end
  E-->>C: the composition, each node holding its documents (RESOLVE-3, RESOLVE-4)
  C->>E: genoa.render(composition) (RENDER-1)
  E-->>C: the rendered composition (RENDER-1)
```

### SDK.J-1c · A server reads a composition and a browser renders it

INIT-1, RESOLVE-1, RESOLVE-4, RENDER-1, RENDER-2.

```mermaid
sequenceDiagram
  participant B as Browser
  participant C as Site's server
  participant E as SDK
  participant S as Default bucket
  C->>E: hoistGenoa({ rootPublicKey, storage }) (INIT-1)
  C->>E: genoa.composition(name) (RESOLVE-4)
  E->>S: the tree and its publications (RESOLVE-1)
  E-->>C: a plain-data composition (RESOLVE-4)
  C-->>B: the composition, serialized (RESOLVE-1)
  B->>E: hoistGenoa({ components }), which reads nothing (INIT-1)
  B->>E: genoa.render(composition) (RENDER-1)
  E-->>B: the rendered composition (RENDER-1, RENDER-2)
```

### SDK.J-1d · A framework application shows a composition

FRAMEWORK-1, FRAMEWORK-2, RENDER-3.

```mermaid
sequenceDiagram
  participant A as Application
  participant F as Framework package
  participant E as SDK
  A->>F: svelte({ Hero, Gallery }) (FRAMEWORK-1)
  A->>E: hoistGenoa with those components, then genoa.composition(name)
  A->>F: provide the hoist, then GenoaComposition with the composition (FRAMEWORK-1, FRAMEWORK-2)
  F->>E: genoa.view(composition) (RENDER-3)
  E-->>F: the root node and the view, or a refusal (RENDER-3)
  F->>F: each prebuilt node as its component, slots through Children (FRAMEWORK-2)
  opt a dynamic node
    F->>E: view.render(node) (RENDER-3)
    E-->>F: DOM nodes, which the package places (FRAMEWORK-2)
  end
```

### SDK.J-1e · A site answers a composition it cannot show

RESOLVE-4, READ-1, READ-2.

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  C->>E: genoa.composition(name) (RESOLVE-4)
  E->>S: read the tree (READ-2)
  alt nothing is published under the name
    E-->>C: ok false, kind absent (RESOLVE-4)
  else the tree or a publication does not verify
    E-->>C: ok false, kind refused (RESOLVE-4)
  else storage or a resolver signals an outage (READ-1)
    E-->>C: ok false, kind unreachable (RESOLVE-4)
  else any other error
    E-->>C: rejects with that error (RESOLVE-4)
  end
```

### SDK.J-1f · A long-running site shows a composition signed after a key rotation

READ-4, RESOLVE-4.

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  C->>E: genoa.composition(name), long after the hoist (RESOLVE-4)
  E->>S: read the tree (READ-2)
  opt the copy is 60,000 ms old, or does not list the tree's keyId
    E->>S: read and verify the key manifest again (READ-4)
  end
  E->>S: the new key's file and the publications
  E-->>C: the composition (RESOLVE-4)
```

### SDK.J-1g · A website shows a component built for WebAssembly

RESOLVE-5, RENDER-4, RENDER-5.

```mermaid
sequenceDiagram
  participant C as Consuming site
  participant E as SDK
  participant W as The site's runtime for wasm
  C->>E: hoistGenoa with runtimes: wasm (RENDER-4)
  C->>E: genoa.composition(name), genoa.render(composition)
  E->>E: pick each node's build (RESOLVE-5)
  E->>W: the outermost wasm node, all below it included (RENDER-4)
  W->>E: runWasm(node) (RENDER-5)
  E-->>W: bytes
  W-->>E: a canvas with them drawn
  E-->>C: the rendered composition
```

### SDK.J-2a · A site shows the draft of a composition

INIT-1, PREVIEW-1, PREVIEW-2, PREVIEW-3, PREVIEW-4, RESOLVE-1, FRAMEWORK-2.

```mermaid
sequenceDiagram
  actor A as Author
  participant P as Composition editor
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  A->>P: open the composition in the editor
  P->>C: load the site in a frame
  C->>E: hoistGenoa, then genoa.preview({ origin }) (INIT-1, PREVIEW-2)
  C->>E: show the composition, with GenoaComposition or genoa.ondraft(name) (FRAMEWORK-2, PREVIEW-2)
  E-->>P: ready, with the composition's name (PREVIEW-2)
  P->>E: the draft and its grant (PREVIEW-1, PREVIEW-2, PREVIEW-4)
  loop each later edit
    A->>P: edit the composition
    P->>E: the draft and its grant (PREVIEW-1, PREVIEW-2, PREVIEW-4)
  end
  Note over P,E: the editor answers each ready with its latest draft (PREVIEW-2)
  E->>S: read the signing key's file and the pinned publications (PREVIEW-3, RESOLVE-1)
  E-->>C: the draft as a composition, held in memory only (PREVIEW-3)
  C-->>A: the draft, in place of the published composition (FRAMEWORK-2)
  E-->>P: accepted (PREVIEW-3)
```

### SDK.J-2b · A site refuses a draft

PREVIEW-1, PREVIEW-2, PREVIEW-3, PREVIEW-4.

```mermaid
sequenceDiagram
  participant P as Composition editor
  participant E as SDK
  P->>E: a draft message (PREVIEW-2)
  alt no valid grant of this instance, or not a draft it covers
    E-->>P: refused, with the reason (PREVIEW-1, PREVIEW-4)
  else another composition than the one shown, or an older draft
    E-->>P: refused, preview-composition-not-shown or preview-draft-superseded (PREVIEW-3)
  else a component the site lacks, or a publication it cannot use
    E-->>P: refused, with the reason (PREVIEW-3)
  end
  Note over E: what is shown stays (PREVIEW-3)
```

### SDK.J-2c · Live delegated preview and click-to-select

PREVIEW-1, PREVIEW-2, PREVIEW-3, PREVIEW-4, PREVIEW-5.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Composition editor (browser)
  participant C as CMS server
  participant S as SDK in preview frame
  A->>E: open composition editor
  E->>C: request 10-minute delegated preview grant
  C-->>E: signed genoacms.previewGrant.v1 envelope (PREVIEW-4)
  A->>E: edit an attribute while typing
  E->>S: postMessage({ kind: 'draft', id, draft, grant }) (PREVIEW-2)
  S->>S: verify grant and delegated draft signature (PREVIEW-4)
  S-->>A: render live draft, data-genoa-node set on the components' own elements (PREVIEW-5)
  A->>S: click a component in preview
  S->>E: postMessage({ kind: 'select', composition, nodeUid }) (PREVIEW-5)
  E->>S: postMessage({ kind: 'highlight', composition, nodeUid }) (PREVIEW-5)
```

### SDK.J-2d · A non-DOM renderer follows the editor's selection

INIT-1, PREVIEW-2, PREVIEW-6.

```mermaid
sequenceDiagram
  actor A as Author
  participant P as Composition editor
  participant C as Consuming site
  participant E as SDK
  C->>E: genoa.ondraft(composition, show) and genoa.onselection(composition, focus) (INIT-1, PREVIEW-6)
  C->>E: genoa.preview({ origin }) (PREVIEW-2)
  A->>P: select a node in the editor
  P->>E: postMessage({ kind: 'highlight', composition, nodeUid }) (PREVIEW-2)
  E->>C: focus(nodeUid) (PREVIEW-6)
  P->>E: postMessage({ kind: 'draft', id, draft, grant }) (PREVIEW-2)
  E->>C: show(draft)
  C->>E: genoa.selectedNode(composition) (PREVIEW-6)
  E-->>C: nodeUid (PREVIEW-6)
  C->>E: close preview channel (PREVIEW-2)
  E->>C: focus(undefined) (PREVIEW-6)
```
