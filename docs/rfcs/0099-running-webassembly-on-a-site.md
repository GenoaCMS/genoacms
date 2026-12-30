---
type: rfc
number: 99
title: Running WebAssembly on a site
status: auditing
commits: [ace288b1, 1392028f]
audit: []
depends: [96, 98]
architecture: [architecture/sdk.md, architecture/wasm.md]
changes: [SDK.RESOLVE-5 added, SDK.RENDER-4 added, SDK.RENDER-5 added, SDK.INIT-1 compatible, SDK.PUBLICATION-1 compatible, SDK.RESOLVE-1 compatible, SDK.RESOLVE-2 compatible, SDK.RESOLVE-3 compatible, SDK.RENDER-1 compatible, SDK.RENDER-3 compatible, SDK.FRAMEWORK-1 compatible]
written-against: 060d1d44
commit-subject: "feat: a site runs components built for other platforms (RFC-0099)"
---

# RFC-0099: Running WebAssembly on a site

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A site can show components that were built for a platform other than the browser's own. It says once how such a build becomes something on the page, with a function or a component of
its framework. For `wasm` the SDK brings `runWasm`, which runs the module and everything below it, and answers its bytes (issue #70).

```svelte
<!-- PixelCanvas.svelte -->
<script lang="ts">
  import { runWasm } from '@genoacms/sdk/wasm'
  let { node, passthrough, onfailure } = $props()
  const failed = (error: Error) => { onfailure({ component: node.component, reason: error.message }) }
</script>

{#await runWasm(node, { passthrough: passthrough.frame, onfailure }).catch(failed) then pixels}
  {#if pixels}<canvas {@attach canvas => draw(canvas, pixels)}></canvas>{/if}
{/await}
```

```ts
const genoa = await hoistGenoa({
  rootPublicKey, storage,
  components: svelte({ Hero, Article }, { runtimes: { wasm: PixelCanvas } })
})
```

A site that registers nothing behaves as before.

## Specification

### Where the changes are

Each block names the statements that change in it. Green is new, amber is changed.

```mermaid
flowchart TB
  hoist["Hoisting<br/>SDK.INIT-1"]
  publication["Reading a publication<br/>SDK.PUBLICATION-1"]
  build["Which build a node gets<br/>SDK.RESOLVE-5"]
  resolve["Resolving<br/>SDK.RESOLVE-1, SDK.RESOLVE-2, SDK.RESOLVE-3"]
  render["Rendering<br/>SDK.RENDER-1, SDK.RENDER-3"]
  runtimes["Other runtimes<br/>SDK.RENDER-4"]
  wasm["runWasm<br/>SDK.RENDER-5"]
  frameworks["Framework packages<br/>SDK.FRAMEWORK-1"]
  hoist -->|platforms| build
  resolve --> publication
  resolve --> build
  hoist -->|runtimes| render
  frameworks -->|runtimes| render
  render --> runtimes
  runtimes -.->|the site calls| wasm
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class build,runtimes,wasm new
  class hoist,publication,resolve,render,frameworks changed
```

The full text of SDK.RESOLVE-5 (which build a node gets), SDK.RENDER-4 (other runtimes) and SDK.RENDER-5 (running a WebAssembly build) is in the architecture document. The changes to the
others follow below.

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| The site says how a build becomes a DOM node | Only the site knows what the bytes mean: pixels, sound, a level | Two sites can show one component differently |
| The build follows the node above | A module cannot hold a DOM node, and its parent has to run it | One publication can give two nodes different builds |
| `runWasm` is an import of its own | A site without modules loads none of it | One more address to know |
| Each run makes a new instance | Equal values then give an equal picture, whatever ran before | A few dozen microseconds for each run |

### Hoisting and resolving

#### SDK.INIT-1 · Hoisting the SDK

`RenderingOptions` gets a member:

```ts
interface RenderingOptions {
  runtimes?: Record<string, RuntimeFunction>   // by platform, RENDER-4
}

type RuntimeFunction = (node: ResolvedDynamicNode, context: {
  document: Document
  passthrough: Record<string, unknown>
  onfailure: (failure: NodeFailure) => void
}) => Node | Promise<Node>
```

It stands beside a record of components. Beside a renderer the hoist rejects, as SDK.RENDER-4 says. Without `platforms`, the hoist reads builds for `web-esmodule`, and then
for the platforms of its runtimes.

#### SDK.PUBLICATION-1 · Reading a publication

The bundle a valid answer carries is the one for the first of the verifier's `platforms` that the publication has, no longer the first in the publication's own order. With one
platform nothing changes.

#### SDK.RESOLVE-1 · Resolving a composition

The `executable` of a dynamic node is the build SDK.RESOLVE-5 chooses. In its table of faults, `publication-unsupported-platform: …` is a fault of the node:

| The node stands | `<platforms>` the message says the SDK runs |
| :-- | :-- |
| under no dynamic node, or without a build for any platform of the hoist | those of the hoist |
| under a dynamic node, with a build for a platform of the hoist | the platform of that node's build |

#### SDK.RESOLVE-2 · The prebuilt components a composition needs

`missingComponents` leaves out what stands below a node whose build is for another platform than `web-esmodule`. `componentsUsed` lists it as before.

#### SDK.RESOLVE-3 · Resolving documents

With more platforms than `web-esmodule`, the hoist looks for missing functions after the publications are read, and before it calls any. Only references of nodes that keep none (SDK.RESOLVE-5)
count. With `web-esmodule` alone nothing changes.

### Rendering

#### SDK.RENDER-1 · Rendering a composition

One more case refuses a composition before anything renders, `runtime-not-registered: <platform>` (SDK.RENDER-4). A node of another platform fails like any other: it is left out, with its
reason. `renderResolved` takes `runtimes` too.

#### SDK.RENDER-3 · The renderer contract

A renderer may bring runtimes. Both members are optional, so an existing renderer goes on working:

```ts
interface ComponentRenderer<C = unknown> {
  runtimes?: Readonly<Record<string, C>>        // by platform
  mountRuntime?: (component: C, props: RuntimeProps, host: Element, view: CompositionView<C>) => Unmount | void
}

interface RuntimeProps {
  node: ResolvedDynamicNode
  passthrough: Record<string, unknown>
  onfailure: (failure: NodeFailure) => void
}
```

A node of such a platform gets a mount `host` as a prebuilt one does, and `mountRuntime` is called with it. `defineRenderer` throws `TypeError: runtimes need mountRuntime` when the first is given
without the second.

#### SDK.FRAMEWORK-1 · Registering a framework's components

`svelte`, `react` and `vue` take a second argument, `{ runtimes }`, with components by platform. Each is mounted with the props `node`, `passthrough` and
`onfailure`. What it throws is reported as the error of any component that `mount` mounted.

## Non-goals

- Drawing, playing or timing anything: the SDK answers bytes, and the site does the rest.
- Keeping an instance between runs, for animation. A site can run a module itself (WASM.MODULE-1).
- Running modules on a server while rendering there.
- A program without a browser: the next RFC.
- Runtimes for `web-esmodule`: the SDK runs it itself, and an entry for it is ignored.

## Critique

**Pros**
- One small contract serves every platform to come. The SDK knows no platform by name but its own.
- What a module does wrong is reported as for any component: the node, and a reason.
- A site that uses none of it downloads nothing more.

**Cons & trade-offs**
- A hoist with runtimes asks for documents one step later, since it has to know the builds first.
- Bytes have no type. A component and a site that disagree show nonsense, and no message.
- A browser with a strict content policy needs `'wasm-unsafe-eval'`. Without it each module fails with `module-evaluation-failed: …`.

**Blindspots & missed edge cases**
- A module runs in the page's own thread: one within its ceiling can still hold a page for a while.
- A server that reads for a browser has to name the platforms itself. Forgotten, the composition is refused there with a reason that says which platforms it runs.
- Compiled modules stay until the page is left. A preview that publishes often gathers some.
- A draft that changes one value runs every module of the subtree again.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

**Which build (SDK.RESOLVE-5).** `verify/publication.ts` gets a pure function, and `runnableOn` uses it:

```ts
interface BuildAsked { platforms: readonly string[], under?: string }
/** The platforms a node may get a build for, in the order they are asked. */
const buildFor = (publication: ComponentPublication, asked: BuildAsked): Read<PublishedExecutable>
```

With `under` it takes the build for that platform, or the first of `platforms` whose build is not platform-bound. The verifier keeps refusing a publication without a build for any of
its platforms, and the hoist gives it the platforms of SDK.RESOLVE-5.

**The hoist.** Without `platforms` they are `web-esmodule` and then each registered runtime but `web-esmodule`. The runtimes are those of the renderer, when `components` is one, or else the option. The verifier, `readComposition`
and the preview get the same list. A runtime is registered when it is an own property that is a function, or for a renderer one that is not `undefined`. `missingRuntimes` asks the same function.

**Resolving.** `resolveTree` in `execute/resolve.ts` gets `platforms`. The build of the nearest dynamic node above goes down with `resolveNode`, and is not kept anywhere else.

- With `web-esmodule` alone, the order of today stays: missing functions, then publications and documents together.
- With more, `startFetching` requests the publications alone. A walk from the root then awaits each and finds the nodes that keep references. A publication that fails ends that branch of the walk, since resolving reports it. Then come the missing functions, the documents, and the resolution.
- A node that keeps references gets them as a frozen list of `{ collection, id }`.

**Rendering.** `execute/render.ts`:

- `renderNode` calls a new `renderElsewhere` for a dynamic node whose `executable.platform` is not `web-esmodule`. It awaits the function, inside the same containment as `invoke`, or mounts with `mountRuntime`.
- `missingRuntimes(root, registered)` in `execute/resolve.ts` lists the platforms of the outermost such nodes. `compositionRefusal` uses the first, after the refusal of components.
- The context's `onfailure` is `reportFailure` with the render's scope, so `failures` holds it. A function gets as `document` what a component for the web gets, `workshop.host`, so that `grants.document` and `renderResolved` hold.
- `mountRuntime` gets its host as a prebuilt component does: after `callerStackUnwound`, from `mountHost`. A missing document fails the node with `no-document: …` in both.
- `marked` stamps `nodeUid` on the result, a mount host too.
- `reasonFor` answers the message of a `RunFailure` as it is. That class is in `execute/failure.ts`, for `render.ts` and `wasm/`.

**`runWasm`.** A new folder `src/wasm/`, exported as `@genoacms/sdk/wasm`:

| File | What it does |
| :-- | :-- |
| `values.ts` | writes the values as WASM.MODULE-2 says. How a value is written follows from the value itself: `slots` tells the children, an item with `collection` a reference, and an empty list is the same for all |
| `module.ts` | decodes the build, compiles it once for each `uid` and `publicationId`, makes an instance, calls it, and checks each address |
| `run.ts` | the children first, then the node. It answers bytes, or throws a `RunFailure` |
| `index.ts` | `runWasm` and its types |

- A compilation that failed is not kept.
- After a trap `exhausted` is read from the instance. Any other error, such as an address outside the memory, is `component-threw: …`, whatever `exhausted` says, and so is a trap whose `exhausted` cannot be read. The limit in the reason is that of the build's `ceilings`.
- A prebuilt component's function gets a new object with the node's `values`, its slots as `Uint8Array[]`.
- A slot of a prebuilt node below is run like any other.
- `sideEffects: false` holds, and `src/index.ts` leads to nothing of the folder. `manifest.test.ts` checks it.

**Framework packages.** Each `mountInto` splits into the part that mounts a component with given props and the two callers, `mount` with `node.values` and `mountRuntime` with the
runtime's props. The factories take `(components, { runtimes } = {})`. `RenderOptions` gets `runtimes`, and `@genoacms/sdk` exports `RuntimeFunction` and `RuntimeProps`. The three packages ask for `@genoacms/sdk` `>=0.5.0`, since an older one would ignore their runtimes.

**Docs.** `guide/consumer` gets the section "Components for other platforms", with the example of the Summary, the content policy, and a function for a site without a framework.
`reference/sdk` is a new page, which describes `runtimes` and `runWasm`. `WRAPPERS.md`, the guide for authors of a renderer, describes `mountRuntime`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/sdk/src/wasm/**` | New: `runWasm` |
| `packages/sdk/src/execute/resolve.ts`, `render.ts`, `renderer.ts`, `failure.ts` | Builds, runtimes, reasons |
| `packages/sdk/src/hoist.ts`, `composition.ts`, `index.ts`, `preview/accept.ts` | The option, and the platforms where trees are resolved |
| `packages/sdk/src/verify/publication.ts`, `client.ts` | `buildFor` |
| `packages/sdk/package.json` | The export `./wasm` |
| `scripts/test-level.mjs` | `run.test.ts` is of the level `integration`, beside the test of Liquid, and so are the tests of `src/wasm/` in `language-adapter-ts`, which RFC-0098 left out |
| `packages/svelte/src/renderer.ts`, `Mounted.svelte`, `packages/react/src/renderer.tsx`, `packages/vue/src/renderer.ts` | The second argument |
| `packages/{svelte,react,vue}/package.json` | The version of the SDK they ask for |
| `packages/sdk/WRAPPERS.md` | `runtimes` and `mountRuntime` |
| `packages/docs/src/routes/guide/consumer/+page.md`, `guide/wasm/+page.md`, `reference/sdk/+page.md`, and the list of pages | The guide and the reference |
| The test files below | The tests |
| `.changeset/runtimes.md` | A minor for `sdk`, `svelte`, `react` and `vue` |

## Tests

Modules are built by the TypeScript adapter, as in `liquid.test.ts` for templates. A few are written as bytes, for faults no adapter makes. `web` and `wasm` are components with one build,
`both` has the two. A `pixels` runtime answers a `canvas`.

### `packages/sdk/src/execute/resolve.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RESOLVE-5: which build a node gets: $name` | Nothing, `web`, `wasm`, a prebuilt under each, above `both`; the platforms in both orders | The tree is resolved | The `executable` of each row, and the first platform where nothing is above |
| `SDK.RESOLVE-5: one publication gives two nodes different builds` | `both` under `web`, and under `wasm` | The tree is resolved | Two builds, and one request |
| `SDK.RESOLVE-5: under another platform a node gets a build that is not bound to its own` | `wasm` under `web` | The tree is resolved | The build for `wasm` |
| `SDK.RESOLVE-5, SDK.RESOLVE-1: no build for a node: $name` | `web` under `wasm`; `wasm` without a runtime for it | The tree is resolved | The exact reason, naming the platforms |
| `SDK.RESOLVE-5, SDK.RESOLVE-3: references stay under another platform` | `wasm` and a prebuilt below it, each with a reference; no function for their collection | The tree is resolved | `{ collection, id }` in both, a frozen list, and no refusal |
| `SDK.RESOLVE-3: a missing function is refused before any is called, with more platforms` | A `web` with a reference into an unknown collection, another into a known one | The tree is resolved | `document-resolver-missing: …`, and no call |
| `SDK.RESOLVE-3: with web-esmodule alone the refusal comes before any request` | The same, one platform | The tree is resolved | The same reason, and no publication was requested |
| `SDK.RESOLVE-1: the first fault in composition order, with more platforms` | Two faulty publications, the later one answered first | The tree is resolved | The reason of the first |
| `SDK.RESOLVE-2: components below another platform are not missing` | A prebuilt under `wasm`, one beside it | `missingComponents`, `componentsUsed` | The one beside, then both |

### `packages/sdk/src/execute/render.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RENDER-4: a runtime gets the resolved node, and its answer stands in the tree: $name` | `wasm` as root, under a prebuilt, under a `web`, with `wasm` below | It is rendered | One call with the whole subtree, and the canvas in its place |
| `SDK.RENDER-4: what a runtime is given` | `grants`, a call's `passthrough` | It is rendered | The document, the merged `passthrough`, and an `onfailure` whose failure is in `failures` and reaches the site's |
| `SDK.RENDER-4: a runtime that fails leaves the node out: $name` | It throws, rejects, answers a text | It is rendered | The exact reason, and the rest of the tree |
| `SDK.RENDER-4: without a document a runtime is not called` | No document anywhere | It is rendered | `no-document: …`, and no call |
| `SDK.RENDER-4: nothing registered: $name` | None, a text in its place, an inherited property | `render`, and `view` | `runtime-not-registered: wasm`, and nothing ran |
| `SDK.RENDER-4, SDK.PREVIEW-5: what a runtime renders carries the node` | A draft's `nodeUid` | It is rendered | `data-genoa-node` |
| `SDK.RENDER-1: a prebuilt component below another platform is not asked for` | One under `wasm`, not supplied | It is rendered | It is not refused |
| `SDK.RENDER-1, SDK.RENDER-5: the reason of a run is reported as it is` | A runtime that throws what `runWasm` rejects with | It is rendered | `guard-exhausted: fuel (limit 1000)`, with nothing before it |

### `packages/sdk/src/execute/renderer.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RENDER-3: a renderer mounts a runtime` | A renderer with `runtimes` | It is rendered, then unmounted | `mountRuntime` with the props and a host, its `Unmount` called once |
| `SDK.RENDER-3: runtimes need mountRuntime` | `runtimes` alone | `defineRenderer` | The `TypeError` |
| `SDK.RENDER-3: a mountRuntime that throws leaves the node out` | One that throws | It is rendered | `component-threw: …` |

### `packages/sdk/src/hoist.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.INIT-1, SDK.RESOLVE-5: the platforms follow the runtimes: $name` | None, `wasm`, a renderer's, an entry for `web-esmodule`, one that is `undefined`, `platforms` given | A composition with a `wasm` node is read | Read where `wasm` is registered or named. Elsewhere the reason names `web-esmodule` once |
| `SDK.RENDER-4: runtimes beside a renderer` | Both | The hoist | It rejects with the exact `TypeError` |
| `SDK.INIT-1: a hoist for rendering alone runs what a server read` | A composition read with `platforms`, sent as JSON | It is rendered with `runtimes` | The canvas |

### `packages/sdk/src/verify/publication.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PUBLICATION-1: the bundle is chosen in the verifier's order` | A publication with two builds, the platforms in both orders | `verifier.component` | The first asked for |

### `packages/sdk/src/wasm/run.test.ts` (integration)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RENDER-5, WASM.MODULE-2: a module gets each value: $type` | A component with one attribute of each type, and empty lists | `runWasm` | The bytes the body made of them |
| `SDK.RENDER-5: children run first, in the order of the slot` | Three levels, a prebuilt between | `runWasm` with `components` | The joined bytes |
| `SDK.RENDER-5: a prebuilt component gets its slots as bytes` | One with a slot and a text | `runWasm` | Its function was called once, with those props |
| `SDK.RENDER-5: passthrough reaches every module, and is empty when absent` | Two levels | `runWasm` with and without it | The bytes, and length 0 |
| `SDK.RENDER-5: a fault of the outer node: $name` | Each row of the table of faults | `runWasm` | It rejects with an `Error` whose message is the exact reason |
| `SDK.RENDER-5: a fault below leaves that node out` | Three children, the second endless | `runWasm` | The other two in the slot, and one failure with its component |
| `SDK.RENDER-5: an address outside the memory is refused: $name` | Modules written as bytes: `input`, `output` or the length beyond the end, a negative one, one that claims to be exhausted | `runWasm` | `component-threw: …`, and nothing was read |
| `SDK.RENDER-5: the memory is taken anew when it grew` | A body that grows it, a large value | `runWasm` | The right bytes |
| `SDK.RENDER-5: a module is compiled once for each publication` | One node in three places, two publications of a component | `runWasm`, twice | Two compilations |
| `SDK.RENDER-5: a compilation that failed is tried again` | A browser that fails once | `runWasm`, twice | The reason, then the bytes |
| `SDK.RENDER-5, WASM.MODULE-1: a result of no bytes is not asked for` | A module whose `output` stops | `runWasm` | No bytes, and no failure |
| `SDK.RENDER-5: a run does not see the one before` | A body with a static counter | `runWasm`, twice | Equal bytes |

### `packages/sdk/src/preview/channel.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PREVIEW-3, SDK.RESOLVE-5: a draft gets the builds of the hoisted runtimes` | A draft with a `wasm` node that holds a reference, a runtime for it, no function for the collection | The draft is sent | It is accepted, with that build and the reference as it was |

### `packages/sdk/src/manifest.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.RENDER-5: the package root loads nothing of wasm` | The sources, and `package.json` | The imports of `src/index.ts` are followed | None leads into the folder, and `./wasm` is exported with its types |

### `packages/svelte/src/composition.test.ts` (unit)

The same three tests stand in `packages/react/src/composition.test.tsx` and `packages/vue/src/composition.test.ts`. In React the second one renders outside `act`, which would throw the error itself instead of
reporting it.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-1, SDK.RENDER-4: a component is the runtime of a platform` | A composition with a `wasm` node under a component | `<GenoaComposition>` | The component got `node`, `passthrough` and `onfailure`, and stands in its place |
| `SDK.FRAMEWORK-1: a runtime component that throws is reported` | One that throws | `<GenoaComposition>` | `onfailure` with `component-threw: …`, and the rest is shown |
| `SDK.FRAMEWORK-1: a runtime component goes with its composition` | A shown one | Another composition is passed | It was unmounted |

## Steps

1. Baseline: the tests of `sdk`, `svelte`, `react` and `vue`, and `node docs/tools/check-docs.mjs docs`. RFC-0096 and RFC-0098 are committed.
2. Tests: the tests above, marked as expected failures, by another agent than the implementer.
3. Code, in this order: the build of a node, resolving, `runWasm`, rendering, the hoist, the framework packages. The markers go, and no assertion changes.
4. The guide and the reference.
5. Documents: the statements in `changes` become current with their tests, and this RFC is `auditing`.

## Verification

```bash
pnpm --filter @genoacms/language-adapter-ts run build
pnpm --filter @genoacms/sdk run build
pnpm --filter @genoacms/sdk --filter @genoacms/svelte --filter @genoacms/react --filter @genoacms/vue run test
node docs/tools/check-docs.mjs docs       # 0 error(s)
node docs/tools/check-diagrams.mjs docs   # 0 error(s)
```

A falsification audit of the statements is due (WORKFLOW §6.3). It is deferred with the others.
