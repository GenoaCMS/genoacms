---
title: Rendering compositions in your app
---

A **consumer** is an application that renders compositions authored in GenoaCMS. It is not a plugin and it
does not run inside the CMS: it is your own application, in your own framework, which fetches
published documents and renders them.

It needs exactly two things:

1. the instance's **root public key**, 32 bytes, embedded at build time;
2. a way to **fetch bytes** from where the instance publishes.

No account, no API token, no vendor SDK, no clock. Everything below follows from those two.

```bash
npm install @genoacms/sdk
```

## The shortest consumer that works

```js
import { hoistGenoa, httpSource } from '@genoacms/sdk'

const genoa = await hoistGenoa({
  rootPublicKey: myRootKey,          // Uint8Array, 32 bytes
  storage: httpSource('https://cdn.example.com'),
  components: { Hero, Card }         // your own components, keyed by name
})

const composition = await genoa.composition('home')
if (!composition.ok) throw new Error(`${composition.kind}: ${composition.reason}`)

const rendered = await genoa.render(composition)
if (rendered.ok) document.body.append(rendered.value)
```

`hoistGenoa` is the one place your application configures the SDK. It reads and verifies the key
manifest before it answers, and rejects when it cannot. `genoa.render` returns a **DOM node**. If
your components are React, Vue or Svelte components, see [framework packages](#Framework-packages).

| Option | |
| :--- | :--- |
| `rootPublicKey`, `storage` | How compositions are read. Given together, or not at all |
| `components` | Your own components: functions by publication name, or a framework package's renderer |
| `runtimes` | How builds for [other platforms](#Components-for-other-platforms) are shown, beside a record of components |
| `documents` | How your own documents are read: one resolver per collection |
| `grants` | What components written in the CMS are given: `fetch`, `passthrough`, `document` |
| `loader` | How a bundle's source text becomes a module |
| `platforms` | The platforms whose builds are read: `web-esmodule` and those of your runtimes when absent |
| `minimumRegistrySequence` | As a `Verifier` takes it |

Without `rootPublicKey` and `storage` nothing is read and the hoisted SDK only renders. A composition is
plain data, so a server can read it and send it to a browser that renders it. The browser then
renders what the server verified, and trusts the server for it.

## Framework packages

If your components are Svelte, React or Vue components, add the package of your framework. It names
your components to the SDK and shows the composition:

```bash
npm install @genoacms/sdk @genoacms/svelte   # Svelte 5
npm install @genoacms/sdk @genoacms/react    # React 19
npm install @genoacms/sdk @genoacms/vue      # Vue 3
```

### One module holds the SDK

Hoist once, in a module of its own, and import `genoa` wherever you need it. The key manifest is then
read once, and every page of your application shares one configuration:

```ts
// src/genoa.ts
import { hoistGenoa, httpSource } from '@genoacms/sdk'
import { svelte } from '@genoacms/svelte'    // or react, vue
import Hero from './components/Hero.svelte'
import Section from './components/Section.svelte'
import { myRootKey } from './rootKey'        // see "Where the root key comes from"

export const genoa = await hoistGenoa({
  rootPublicKey: myRootKey,
  storage: httpSource('https://cdn.example.com'),
  components: svelte({ Hero, Section })      // react({ … }), vue({ … })
})
```

The hoist rejects when the key manifest cannot be read or verified, and importing this module then
fails with it. Import it dynamically, as `await import('./genoa')`, where you want to catch that and
show a message of your own.

### Showing a composition

Provide `genoa` once, near the root of your application, and show compositions anywhere below it.

**Svelte**, here SvelteKit:

```ts
// src/routes/+page.ts
import { genoa } from '../genoa'

export const load = async () => ({ composition: await genoa.composition('home') })
```

```svelte
<!-- src/routes/+page.svelte -->
<script lang="ts">
  import { GenoaComposition, provideGenoa } from '@genoacms/svelte'
  import { genoa } from '../genoa'

  const { data } = $props()
  provideGenoa(genoa)
</script>

<GenoaComposition composition={data.composition} />
```

**React:**

```tsx
// src/App.tsx
import { GenoaComposition, GenoaProvider } from '@genoacms/react'
import { genoa } from './genoa'

const composition = await genoa.composition('home')

export const App = () =>
  <GenoaProvider genoa={genoa}>
    <GenoaComposition composition={composition} />
  </GenoaProvider>
```

**Vue:**

```vue
<!-- src/App.vue -->
<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'
import { GenoaComposition, provideGenoa } from '@genoacms/vue'
import type { Composition } from '@genoacms/sdk'
import { genoa } from './genoa'

provideGenoa(genoa)

const composition = shallowRef<Composition>()
onMounted(async () => { composition.value = await genoa.composition('home') })
</script>

<template>
  <GenoaComposition v-if="composition" :composition="composition" />
</template>
```

| `GenoaComposition` takes | |
| :--- | :--- |
| `composition` | What `genoa.composition` answered |
| `passthrough` | Merged over the hoisted `passthrough` |
| `onrefused` | Called with the reason when the composition cannot be shown. Without it the reason goes to `console.error` |
| `onfailure` | Called for each component that failed |

A composition that cannot be shown renders nothing. Show your own message from `onrefused`, or check
[`composition.ok`](#A-composition-is-read,-or-it-says-why-not) yourself.

### Writing the components

A component receives its values as props, under the **prop names** set in the CMS. The prop of a slot
holds child nodes, which the component places with `Children`:

```svelte
<!-- src/components/Section.svelte -->
<script lang="ts">
  import { Children, type ChildrenProps } from '@genoacms/svelte'

  const { title, cards }: { title: string, cards: ChildrenProps['nodes'] } = $props()
</script>

<h2>{title}</h2>
<Children nodes={cards} />
```

```tsx
// src/components/Section.tsx
import { Children, type ChildrenProps } from '@genoacms/react'

export const Section = ({ title, cards }: { title: string, cards: ChildrenProps['nodes'] }) =>
  <section>
    <h2>{title}</h2>
    <Children nodes={cards} />
  </section>
```

```vue
<!-- src/components/Section.vue -->
<script setup lang="ts">
import { Children, type ChildrenProps } from '@genoacms/vue'

defineProps<{ title: string, cards: ChildrenProps['nodes'] }>()
</script>

<template>
  <h2>{{ title }}</h2>
  <Children :nodes="cards" />
</template>
```

Under `GenoaComposition` your components live in your framework's own tree, so their errors are your
application's to catch. A component under one written in the CMS is mounted on its own, outside your
application's context, and its errors are reported to `onfailure`.

### Another framework

`defineRenderer` takes your components and one function, `mount`.
[`WRAPPERS.md`](https://github.com/GenoaCMS/genoacms/blob/main/packages/sdk/WRAPPERS.md) documents
the contract, and includes a prompt for an LLM to write a renderer for you.

## Rendering on a server

`GenoaComposition` renders on a server too. Your own components become markup there. A component written in
the CMS leaves an empty element, which the browser fills.

If the published documents are served at a URL that both sides can read, the module above already
works on both. The bucket itself [should stay private](/guide/storage-layout/), so otherwise the server
reads it directly, and the browser reads through a route of your application. Let your `package.json`
choose between the two:

```json
{
  "imports": {
    "#storage": {
      "browser": "./src/storage.ts",
      "default": "./src/storage.server.ts"
    }
  }
}
```

```ts
// src/storage.ts, in the browser
import { httpSource } from '@genoacms/sdk'

export const storage = httpSource('/artifacts')
```

`src/storage.server.ts` exports the [bucket source](#Where-the-bytes-come-from) shown below, also as
`storage`, and `src/genoa.ts` imports `storage` from `#storage`.

:::caution[The route must not serve the whole bucket]
The bucket also holds what nobody outside may read: unpublished compositions, component source, users and
roles. Match the whole path against these four, and answer 404 to anything else. The route verifies
nothing, because the browser does.

- `.genoacms/keys/public.json`
- `.genoacms/keys/public/<keyId>.json`
- `.genoacms/compositions/readables/<name>`
- `.genoacms/components/public/<uid>/<publicationId>.json`
:::

In SvelteKit, a `load` in `+page.ts` runs on the server for the first request and again in the
browser, so each side verifies the composition for itself, and [draft previews](#Previewing-drafts) work. A
`load` in `+page.server.ts` runs on the server only, and the browser renders what it was sent,
trusting your server for it.

:::caution[A server that starts during a storage outage stays broken]
A module is evaluated once. If storage is unreachable when your server first imports `src/genoa.ts`,
the rejected hoist is what every later import gets, and each page fails until the server restarts.
Let your platform's health check load a page, so that such an instance is replaced. A browser is not
affected, because a reload evaluates the module again.
:::

## Where the root key comes from

Your instance's administrator reads it from **Configuration → Signing keys → Root trust anchor**,
where it is shown as base64. It is public by construction — publishing it is what it is for — so it
belongs in your bundle:

```js
const myRootKey = Uint8Array.from(atob(import.meta.env.VITE_ROOT_PUBLIC_KEY), c => c.charCodeAt(0))
```

:::caution[The root key is a build-time constant, deliberately]
Fetching it at runtime would mean trusting whatever answered, which is the thing verification exists
to avoid. Rotating a root key therefore means **redeploying every consumer** — which is why
subordinate keys exist and do the day-to-day signing. See [signing keys](/guide/signing-keys/).
:::

## Where the bytes come from

`storage` is one method:

```ts
interface Source {
  read: (path: string) => Promise<string | undefined>
}
```

The SDK decides every path, the order they are read in, and what each is verified as. You supply
only *how* bytes are obtained — which is the part that depends on where your instance publishes and
who may read it.

**The two failure shapes are different answers and must stay apart:**

| Situation | Do |
| :--- | :--- |
| Nothing is stored at that path | return `undefined` |
| Storage could not be reached | **throw** `UnreachableError` |

Returning `undefined` for an outage would make every composition look unpublished during an incident.
`httpSource` gets this right for you: 404 is `undefined`, and a network failure or any other
unsuccessful status throws `UnreachableError`.

Reading a private bucket is a source too:

```js
import { UnreachableError } from '@genoacms/sdk'

const storage = {
  read: async (path) => {
    try {
      const [contents] = await bucket.file(path).download()
      return contents.toString('utf8')
    } catch (error) {
      if (error.code === 404) return undefined
      throw new UnreachableError('bucket-unreachable', String(error))
    }
  }
}
```

## A composition is read, or it says why not

`genoa.composition(name)` answers a composition, or why there is none to show:

```js
const composition = await genoa.composition('home')

if (composition.ok) { /* composition.root is a verified, resolved tree */ }
else if (composition.kind === 'absent')      { /* never published — answer 404 */ }
else if (composition.kind === 'refused')     { /* it exists and did not verify — composition.reason says why */ }
else if (composition.kind === 'unreachable') { /* it could not be read — answer 503 */ }
```

A signature that does not verify is **refused**, not an exception: an SDK that raised on a truncated
signature would turn a failed verification into a crashed request. `unreachable` is answered for an
`UnreachableError` only, from your source or from a resolver. It is not a verdict about any
document, and treating it as one in either direction is a bug. **Every other error rejects**, so a
bug in your own code is not reported as an outage.

:::caution[A tree that does not verify is not returned in any form]
There is no degraded shape to fall back to. The plausible tampering repoints a node at a different
component, or at an older revision of the same one, and leaves a document that looks entirely
ordinary. Rendering it would be rendering whatever was written to the bucket.
:::

## Supplying your own components

Components authored as **prebuilt** have no code in the CMS — the CMS publishes a signed
*description* of what they accept, and the code stays in your application. You supply them by name:

```js
const genoa = await hoistGenoa({ rootPublicKey: myRootKey, storage, components: { Hero, Card } })
```

The key is the component's **published name**, not the name your composition happened to use.

Each one is called with a single props object, keyed by the **prop name** set on each attribute in
the registrar. A slot's prop holds its rendered children, and a component with no attributes gets
`{}`:

```ts
const Hero = ({ title, image, body }: HeroProps) => { /* … return a Node */ }
```

Reordering attributes in the CMS changes nothing here. Their type is
`ComponentFunction = (props: never) => unknown`, so a typed function needs no cast.

Two mistakes are checked up front and **fail the whole composition** rather than one node: a component you
did not supply, and a name bound to something that is not a function. Both are facts about your
application rather than about the documents, and every other node of that component would fail
identically.

You can ask which components a composition needs:

```js
import { componentsUsed, missingComponents } from '@genoacms/sdk'

const composition = await genoa.composition('home')
if (composition.ok) {
  componentsUsed(composition.root)                        // every name this composition needs
  missingComponents(composition.root, Object.keys(mine))  // the ones you have not supplied
}
```

## Running dynamic components

**Dynamic** components are the other kind: their code was authored in the CMS, compiled, signed, and
executed by the SDK in your process. You supply no code for them — but you do decide what they can
reach, and that decision is yours rather than the CMS's.

A dynamic component is handed four things, in this order, after its own attributes:

```js
component(...attributes, net, bridge, dom, passthrough)
```

You never build the middle two. `bridge` is constructed **inside the signed artifact** and refuses
any origin the instance did not compile into it; `dom` is a facade over a document that is not your
composition. What you choose is the **grants**, and a component is given nothing you did not write there:

```js
const genoa = await hoistGenoa({
  rootPublicKey: myRootKey,
  storage,
  grants: {
    fetch: true,                              // or your own function; no network when absent
    passthrough: { formatDate, icons },       // your capabilities — see below
    document                                  // only where there is no page of its own
  }
})

await genoa.render(composition, { passthrough: { locale } })   // merged over the hoisted one
```

### `passthrough` is your security decision, not GenoaCMS's

Component code cannot reach a global, import a package, or call the network. Without a channel it can
only rearrange the values it was given, so `passthrough` is that channel: a date formatter, an icon
set, a design-system helper — whatever your application chooses to grant.

:::caution[Nothing verifies what you put in it, deliberately]
The components receiving it were compiled and signed by the CMS, and your application has almost
certainly never read them. Anything you place here is granted to code nobody on your side reviewed.
Passing `fetch` gives every component the network, and passing `document` gives it your page. A check
performed by the SDK here would be a guarantee it cannot keep.
:::

It is **one object for the whole deployment**, passed by reference to every dynamic component on the
composition, or, when a render adds keys of its own, a shallow copy made for that render. Components are authored in the CMS after your application ships, so keying capabilities by
component name would starve every component written later. A consequence worth knowing: a component
that writes to it can be read by the next one rendered. That is yours to allow or prevent — freeze
it, or hand each render a fresh copy, if you would rather it were not so.

Prebuilt components never receive it. Their code is already yours.

### What `fetch` and `document` change, and what they do not

`fetch` is the **raw capability the bridge calls**, not the bridge. Without it a component has no
network, and one that asks for it gets an error. `true` grants the environment's `fetch`; a
function of your own routes requests through your client — headers, retries, a proxy. Neither widens
what a component may ask for: the origin check is code the CMS compiled into the artifact.

`document` is what the SDK builds an **inert** document from — never the document a component
receives. Supply it for server-side rendering, where there is no page. Without any document, a
component that builds DOM fails its own node and the rest of the composition renders.

### Ceilings, and what a trip looks like

Every dynamic artifact is compiled with three bounds signed into it: **fuel** (loop iterations and
function calls), **depth** (nested calls), and **allocation** (cumulative sized allocations and
string growth). They are the instance's numbers, chosen by an administrator and covered by the
artifact's signature.

**You cannot set them, raise them, or lower them.** There is no runtime channel by which a budget
reaches a component, so there is nothing to configure and nothing for the SDK to refuse. A component
you find too expensive is a conversation with whoever administers the instance; components published
after they change a ceiling are compiled against the new one.

Exceeding a budget throws inside the component and **fails that node alone**:

```js
const rendered = await genoa.render(composition, { onfailure: failure => log(failure) })

rendered.ok         // true — the composition rendered
rendered.failures   // [{ component: 'Hero', reason: 'guard-exhausted: fuel (limit 1000000)' }]
```

The node contributes nothing to its parent's slot and nothing is put in its place — a stand-in would
be content no component produced. Read `failures` if you want to log or report them; ignoring it
renders a composition with a hole where the component was, which is the intended behavior. A trip is
deliberately distinguishable from an ordinary fault (`component-threw: …`): one is a bound doing its
job, the other is a bug.

The one exception is a trip in the composition's **root**, which leaves no composition to return and is reported as
`rendered.ok === false` carrying the guard that stopped it.

### What this does not protect you from

The bounds above are about **resource exhaustion**. What a component can reach is checked when it
is published. In TypeScript for the web, a component may use only
[names from a list](/guide/language-adapters/#Names-a-component-may-use). It may not read
`constructor`, change what it was given, or change a built-in such as `Array.prototype`.

The check sees only what is written. A member name put together while the component runs, such as
`"constr" + "uctor"`, is not seen. The runtime guards do not stop it either: they bound what a
component spends, and a few property reads spend nothing.

So this is not a sandbox. It stops mistakes and direct use, not an author who sets out to attack the
sites that show the component. If a component must not be able to reach the page, write it in
[Liquid](/guide/liquid/). Who may publish a component is an authorization question, answered in
[authorization](/guide/authorization/). Every publication is attributed and signed, so a component
that did something can be traced to who released it.

:::caution[Treat a dynamic component as code you are running]
Because that is what it is. If your application handles data a component must never see, keep it out
of the component's attributes and out of `passthrough` — that boundary is the one you control.
:::

## Components for other platforms

A component written in the CMS can be [built for `wasm`](/guide/wasm/) too. Such a module returns bytes, and
only your application knows what they mean: pixels, a sound, a level of a game. So you tell the SDK once,
for each platform, how such a build becomes something on the page.

With a framework package, you give it a component of your framework, in `runtimes`:

```ts
// src/genoa.ts
import { hoistGenoa, httpSource } from '@genoacms/sdk'
import { svelte } from '@genoacms/svelte'
import Hero from './components/Hero.svelte'
import Article from './components/Article.svelte'
import PixelCanvas from './components/PixelCanvas.svelte'
import { myRootKey } from './rootKey'

export const genoa = await hoistGenoa({
  rootPublicKey: myRootKey,
  storage: httpSource('https://cdn.example.com'),
  components: svelte({ Hero, Article }, { runtimes: { wasm: PixelCanvas } })
})
```

`react(…)` and `vue(…)` take the same second argument. The component gets three props:

| Prop | |
| :--- | :--- |
| `node` | The resolved node, with everything below it |
| `passthrough` | The `passthrough` of the render |
| `onfailure` | Reports a node that failed, as `{ component, reason }` |

`runWasm`, from `@genoacms/sdk/wasm`, runs the module and everything below it, and answers its bytes. This
component draws the [skin](/guide/wasm/#A-body) of 16 by 16 pixels:

```svelte
<!-- src/components/PixelCanvas.svelte -->
<script lang="ts">
  import type { RuntimeProps } from '@genoacms/sdk'
  import { runWasm } from '@genoacms/sdk/wasm'

  const { node, passthrough, onfailure }: RuntimeProps = $props()

  const failed = (error: Error) => { onfailure({ component: node.component, reason: error.message }) }

  const draw = (pixels: Uint8Array) => (canvas: HTMLCanvasElement) => {
    const image = new ImageData(new Uint8ClampedArray(pixels), 16, 16)
    canvas.getContext('2d')?.putImageData(image, 0, 0)
  }
</script>

{#await runWasm(node, { passthrough: passthrough.frame as Uint8Array | undefined, onfailure }).catch(failed) then pixels}
  {#if pixels}<canvas width="16" height="16" {@attach draw(pixels)}></canvas>{/if}
{/await}
```

The number of the frame comes from your application, in the `passthrough` of the composition:

```svelte
<GenoaComposition composition={data.composition} passthrough={{ frame: Uint8Array.of(3) }} />
```

A site that has no component of this kind imports nothing from `@genoacms/sdk/wasm`, and downloads nothing
more. What the SDK does with modules is in the [reference](/reference/sdk/#runWasm).

### Without a framework

Give the hoist a function for each platform, beside your other components. It gets the node, and answers a
DOM node:

```ts
// src/pixels.ts
import { hoistGenoa, httpSource, type RuntimeFunction } from '@genoacms/sdk'
import { runWasm } from '@genoacms/sdk/wasm'
import { myRootKey } from './rootKey'

export const pixels: RuntimeFunction = async (node, { document, passthrough, onfailure }) => {
  const bytes = await runWasm(node, { passthrough: passthrough.frame as Uint8Array | undefined, onfailure })
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 16
  const image = new ImageData(new Uint8ClampedArray(bytes), 16, 16)
  canvas.getContext('2d')?.putImageData(image, 0, 0)
  return canvas
}

export const genoa = await hoistGenoa({
  rootPublicKey: myRootKey,
  storage: httpSource('https://cdn.example.com'),
  runtimes: { wasm: pixels }
})
```

```ts
// src/main.ts
import { genoa } from './pixels'

const composition = await genoa.composition('home')
const rendered = await genoa.render(composition, { passthrough: { frame: Uint8Array.of(3) } })
if (rendered.ok) document.body.append(rendered.value)
```

A function that throws or answers no DOM node fails its node, as a component does. With a framework
package's renderer, give `runtimes` to the package and not to the hoist, which refuses both together.

### Reading on a server

A hoist reads builds for `web-esmodule` and for the platforms of its `runtimes`. A server that only reads, for
a browser that renders, has no runtimes, so name the platforms yourself:

```ts
import { hoistGenoa, httpSource } from '@genoacms/sdk'
import { myRootKey } from './rootKey'

export const genoa = await hoistGenoa({
  rootPublicKey: myRootKey,
  storage: httpSource('https://cdn.example.com'),
  platforms: ['web-esmodule', 'wasm']
})
```

A site that names no such platform refuses the composition with `publication-unsupported-platform: …`. A
browser that gets a composition from a server and registers nothing for it answers
`runtime-not-registered: wasm`.

### Content Security Policy

A browser whose policy limits scripts, with `script-src` or `default-src`, compiles WebAssembly only when the
policy allows it:

```
Content-Security-Policy: script-src 'self' 'wasm-unsafe-eval'
```

Without it each module fails with `module-evaluation-failed: …`. Add this source to the ones your policy
already lists.

## What a resolved composition is

`composition.root` is a tree of `ResolvedNode`, with every publication fetched, every pin checked and every
value bound to what its component takes:

```ts
type ResolvedNode = ResolvedPrebuiltNode | ResolvedDynamicNode

interface ResolvedNodeBase {
  component: string       // what the composition called it; for reporting
  name: string            // the published name — what your map is keyed by
  uid: string
  publicationId: string
}

interface ResolvedPrebuiltNode extends ResolvedNodeBase {
  type: 'prebuilt'
  values: Record<string, ResolvedValue>   // keyed by prop name
  slots: string[]                         // the props that hold child nodes
}

interface ResolvedDynamicNode extends ResolvedNodeBase {
  type: 'dynamic'
  values: ResolvedValue[]                 // in parameter order
  slots: number[]                         // the positions that hold child nodes
  executable: PublishedExecutable         // the build this node runs
}
```

Below a node with a build for another platform than `web-esmodule`, the node itself included, a
document reference stays `{ collection, id }`: your resolvers are not called for it. `missingComponents`
leaves out the prebuilt components below such a node, because its runtime supplies them.

## Compositions that reference documents

An attribute of type `documentReference` holds `{ collection, id }` references to documents of your
own database. The CMS signs the references, never the documents. You tell the SDK how to read them
in the hoist:

```js
const genoa = await hoistGenoa({
  rootPublicKey: myRootKey,
  storage: httpSource('https://cdn.example.com'),
  documents: {
    articles: async id => await db.articles.find(id),   // one resolver per collection
    authors: async id => await db.authors.find(id)
  },
  components: { Hero, Card }
})

const composition = await genoa.composition('home')
```

A component receives the documents its resolvers answered, in the order of the references. Each
document is requested once per composition, and every component referencing it is handed the same value.

| Situation | Result |
| :--- | :--- |
| A resolver answers `undefined` | The reference is left out of the list |
| A resolver throws `UnreachableError` | The composition is `unreachable` |
| A resolver rejects with anything else | `genoa.composition` rejects |
| The composition references a collection with no resolver | The composition is refused: `document-resolver-missing: 'articles'` |

## Previewing drafts

A composition editor that shows your site in a frame can hand it the saved, unpublished draft of a composition,
which your site then shows in place of the published one. It is one line, on a hoist that reads:

```js
const genoa = await hoistGenoa({ rootPublicKey: myRootKey, storage, components: svelte({ Hero }) })
genoa.preview({ origin: 'https://cms.example.com' })   // <GenoaComposition> now shows drafts of its composition
```

The composition editor sends its working copy each time its author edits it, saved or not, and again when your
site says it is ready. The browser signs each draft with a short-lived key that the CMS vouches for with a
10-minute grant for that one composition; your site verifies both. The composition's preview URL, set in the editor, must be an `http:` or `https:` URL, without a
user name or password, of a page of your site that calls `genoa.preview`. The editor posts to that
URL's origin only, so a site that redirects to another origin receives nothing.

`origin` is that of your CMS, written as a URL parser writes it: no path, no trailing slash. Drafts
are accepted from the parent window at that origin only, and each is verified against your root key
like any published document. `preview` answers a function that closes the channel.

A draft is kept in memory only and never answered from `genoa.composition`. A grant expires after ten minutes;
the editor renews it before then.

### Selecting a node from the preview

Mark the element a component draws with `useGenoaNode`, and a click on it in the preview selects the node in
the editor. Nothing is added to a published composition, and no wrapper element is drawn:

```svelte
<script>
  import { useGenoaNode } from '@genoacms/svelte'
  const editable = useGenoaNode()
</script>
<section use:editable>…</section>
```

In React, spread `useGenoaNode()` onto the element; in Vue, pass `useGenoaNode().value` to `h`.

### Following the editor's selection

The preview frames the node selected in the editor by itself. A renderer without DOM elements, such as a
3D scene, has nothing to frame, so it can ask for the selection and move to it:

```js
const focus = nodeUid => {                      // undefined: nothing is selected any more
  const mesh = artworks.get(nodeUid)
  if (mesh) moveCameraTo(mesh.position)
}

genoa.ondraft('sala-3d', draft => {
  rebuildScene(draft ?? published)
  focus(genoa.selectedNode('sala-3d'))
})
genoa.onselection('sala-3d', focus)
```

`onselection` calls the listener when the selection on that composition changes, and at once when a node is
already selected. It answers a function that stops it. `selectedNode` reads the current selection. Use
both, as above: the editor can send the selection before the draft that contains the node. Outside a
preview, `selectedNode` answers `undefined` and the listener is never called.

To select a node in the editor from your own code, such as on a click in the scene, call
`genoa.selectNode('sala-3d', nodeUid)`.

**Compositions rendered on a server** need a hoist that reads in the browser too, with `documents` resolvers
that work there. Reading the key manifest costs every visitor a request, so you may hoist only when
the site is framed (`window.parent !== window`).

### Without a framework package

Say which composition is shown, and swap it yourself:

```js
genoa.preview({ origin: 'https://cms.example.com' })

const composition = await genoa.composition('home')
genoa.ondraft('home', async draft => {          // undefined: the draft is discarded
  const next = await genoa.render(draft ?? composition)
  if (next.ok) main.replaceChildren(next.value)
  else if (!draft) main.replaceChildren()       // nothing is published to go back to
})
```

`ondraft` answers a function that says the composition is no longer shown. A composition that was never published
can be previewed too, as long as your site shows it and calls `ondraft` with its name.

### Let the CMS frame your site

The browser refuses to frame a site whose headers forbid it, and the SDK cannot tell. Allow your
CMS's origin:

```
Content-Security-Policy: frame-ancestors 'self' https://cms.example.com
```

Remove any `X-Frame-Options` header: it cannot name another origin.

## Verifying without executing

```js
import { Verifier } from '@genoacms/sdk/verify'
```

The `/verify` entry point is the portable half: it fetches and verifies and touches no DOM, executes
nothing, and is what the conformance corpus is run against. A server-side consumer, or one that only
wants a verdict, imports this and ships no executor it cannot use:

```js
import { Verifier, httpSource } from '@genoacms/sdk/verify'

const verifier = new Verifier({ rootPublicKey: myRootKey, source: httpSource('https://cdn.example.com') })
const tree = await verifier.compositionTree('home')   // undefined when never published
if (tree !== undefined && !tree.valid) log(tree.reason)
```

## A program without a browser

A consumer needs no browser, no JavaScript and no SDK. The documents are signed JSON, and a component
[built for `wasm`](/guide/wasm/) is a small module that any program can run. A native program takes five steps:

1. **Verify.** It holds the root public key, and verifies the key manifest and every document before it uses
   it.
2. **Read.** It reads the composition tree and each publication the tree pins, and refuses one that breaks a
   rule. It also refuses a node without a publication, or without a value for an attribute.
3. **Take the module.** For a dynamic node it takes the build for `wasm`, and refuses the composition when there
   is none.
4. **Call its own code.** For a prebuilt node it calls a function of its own, registered under the component's
   name, with the node's values. It refuses the composition when none is registered. Under a module, that
   function returns bytes.
5. **Run.** It runs the children of a node before the node. A child that fails is left out of its slot.

The shapes of the documents, and the order of the checks, are in
[documents a consumer receives](/reference/sdk/documents/). The signature is made over the SHA-256 digest of the
[RFC 8785](https://www.rfc-editor.org/rfc/rfc8785) form of `{ alg, keyId, type, payload }`.

### Calling a module

A module imports nothing and exports `memory`, `input`, `run`, `output` and `exhausted`:

```text
address = input(length of the values)
copy the values to memory at address
length = run()
result = copy of length bytes of memory at output()
```

The values follow each other in the order of the attributes, without padding, and `passthrough` comes last.
Numbers are little-endian, and a `u32` is a whole number of 4 bytes:

| Attribute type | Bytes |
| :--- | :--- |
| Boolean | one byte, 0 or 1 |
| Number | 8 bytes, a 64-bit float |
| String, Text, Markdown | the length in bytes as `u32`, then UTF-8 |
| Link, Storage resource | the count as `u32`, then each URL as a string |
| Document reference | the count as `u32`, then the collection and the `id` of each, as strings |
| Components | the count as `u32`, then each child's result: its length as `u32`, then its bytes |
| `passthrough` | the length as `u32`, then the bytes |

Treat the module as data you do not trust with your memory. Check that each address and length lies inside the
module's memory before you copy, and take the memory anew after `input` and `run`, because both can move it. Do
not call `output` when the length is 0.

The limits of the component are built into the module. When it stops itself, `exhausted` says why: 1 for fuel,
2 for depth, 0 for anything else. Do not call that instance again.

### The example: a game in C

[Pac-Man in C](https://github.com/GenoaCMS/genoacms/tree/main/packages/demo-c) takes these steps with OpenSSL for
the signatures and [wasm3](https://github.com/wasm3/wasm3) for the modules. Its player and ghosts are components
built for `wasm`, so their look is edited in the CMS. Its crown is a prebuilt component, which the program draws
itself.

With the game published by `pnpm --filter @genoacms/core run demo:game`, build and start it:

```sh
make -C packages/demo-c
packages/demo-c/build/pacman --from https://cdn.example.com --root-key "$ROOT_KEY"
```

The program is an example to copy from, not a library.

## What a consumer does not have to trust

Nothing between you and the instance. Every signature is checked **in your process**, against the
root key you embedded — so a proxy, a CDN, or a mirror that lied about a document is refused exactly
as a lying bucket would be.

That is why the demo applications can serve published documents through an ordinary HTTP route
without that route being part of the trusted path: it parses nothing and checks no signature, and if
it substituted a document the browser would refuse it.

A long-running application needs no restart when a key is rotated: the key manifest is read again
when it is a minute old, or when a document names a key it does not list.

:::caution[Rollback protection lasts as long as your verifier does]
A signature says a document came from the instance, **not when**. An older key registry replays a
valid signature and undoes what a newer one recorded — a revocation, above all. A `Verifier` keeps
the highest registry sequence it has seen and refuses anything below it, so the protection holds
**within one instance of the class**. A fresh page load starts with no high-water mark. Persisting it
across loads is yours to add, and needs storage the SDK deliberately does not assume.
:::

## Next

- [Components for other platforms](/reference/sdk/) — `runtimes` and `runWasm`, in detail.
- [Documents a consumer receives](/reference/sdk/documents/) — the exact shapes, field by field.
- [The attribute vocabulary](/reference/sdk/attributes/) — what a value can be.
- [What GenoaCMS stores](/guide/storage-layout/) — where these documents live in the bucket.
