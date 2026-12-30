---
title: Components for other platforms
---

What `@genoacms/sdk` offers for builds that are not for the web. See
[rendering compositions in your app](/guide/consumer/) for the rest.

## Which build a node gets

A component written in the CMS can have a build for several platforms. A node gets the build for the same
platform as the component above it. With none, it gets the first platform of the hoist whose build does not
need its own platform. With no such component above it, it gets the first platform of the hoist that it
has a build for.

The platforms of a hoist are its option `platforms`, or else `web-esmodule` and then the platforms of its
`runtimes`.

## `runtimes`

The SDK runs `web-esmodule` itself. For each other platform your application says how a build becomes a DOM
node. An entry for `web-esmodule` is ignored.

```ts
interface RenderingOptions {
  runtimes?: Record<string, RuntimeFunction>   // by platform
}

type RuntimeFunction = (node: ResolvedDynamicNode, context: {
  document: Document
  passthrough: Record<string, unknown>
  onfailure: (failure: NodeFailure) => void
}) => Node | Promise<Node>
```

`renderResolved` takes `runtimes` too. `document` is `grants.document`, or else the page's own.

| Case | What happens |
| :--- | :--- |
| A node of the platform is the root, or stands under a prebuilt or web component | Its runtime is called with the node and everything below it |
| It stands under a node that has a runtime | Nothing: the outer runtime runs it too |
| Nothing is registered for it | The composition is refused: `runtime-not-registered: <platform>` |
| The function throws or rejects, or answers no DOM node | The node is left out, and reported |
| There is no document | The node is left out: `no-document: …` |
| `runtimes` is given beside a framework's renderer | The hoist rejects: `a renderer brings its own runtimes` |

### In a renderer

A framework package takes the components as its second argument, `svelte(components, { runtimes })`, and
the same for `react` and `vue`. A renderer of your own gives both of these, or neither:

```ts
interface ComponentRenderer<C> {
  runtimes?: Readonly<Record<string, C>>        // by platform
  mountRuntime?: (component: C, props: RuntimeProps, host: Element, view: CompositionView<C>) => Unmount | void
}

interface RuntimeProps {
  node: ResolvedDynamicNode
  passthrough: Record<string, unknown>
  onfailure: (failure: NodeFailure) => void
}
```

`defineRenderer` throws `TypeError: runtimes need mountRuntime` for `runtimes` alone.

## `runWasm`

```ts
import { runWasm } from '@genoacms/sdk/wasm'

function runWasm (node: ResolvedNode, options?: {
  components?: Record<string, (props: Record<string, unknown>) => Uint8Array>   // prebuilt ones, by publication name
  passthrough?: Uint8Array                                                      // empty when absent
  onfailure?: (failure: NodeFailure) => void
}): Promise<Uint8Array>
```

The children of a node run before it, in the order of their slot, and every module gets `passthrough`. A
prebuilt component below a module is a function of yours that gets the node's values as props, with each slot
as `Uint8Array[]`, and answers bytes:

```ts
// src/scores.ts
import type { ResolvedNode } from '@genoacms/sdk'
import { runWasm } from '@genoacms/sdk/wasm'

const ScoreText = ({ score }: Record<string, unknown>): Uint8Array =>
  new TextEncoder().encode(`score: ${String(score)}`)

export const bytesOf = async (node: ResolvedNode): Promise<Uint8Array> =>
  await runWasm(node, {
    components: { ScoreText },
    onfailure: failure => { console.warn(failure.component, failure.reason) }
  })
```

`node` fails by rejecting with an `Error` whose message is the reason. A node below that fails is left out of its
slot, and given to `onfailure`.

| Reason | When |
| :--- | :--- |
| `guard-exhausted: <guard> (limit <limit>)` | The module stopped at its limit of `fuel` or `depth` |
| `module-evaluation-failed: <error>` | The build is no module, asks for an import, or lacks an export |
| `component-threw: <error>` | The module stopped otherwise, gave an address outside its memory, or your function threw |
| `unsupported-platform: <platform>` | A node has a build for another platform |
| `component-not-supplied: '<name>'` | A prebuilt component is not among `components` |
| `component-returned-no-bytes: '<name>'` | Your function returned something else than bytes |

A module is compiled once for each publication, and each run makes an instance of its own, so equal values
give equal bytes. It runs in the page's own thread, so a heavy one holds the page while it runs.
