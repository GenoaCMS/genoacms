# `@genoacms/sdk`

The client SDK for GenoaCMS. It reads what a CMS instance has published, verifies every signature
against the instance's root public key, and renders published compositions.

It needs two things: the instance's **root public key**, 32 bytes you embed at build time, and a way
to **read** the instance's storage. It holds no credentials, calls no GenoaCMS service and names no
storage vendor.

```bash
npm install @genoacms/sdk
```

## Rendering a composition

`hoistGenoa` is the one place a site configures the SDK. A composition is then one call to read and one to
render:

```ts
import { hoistGenoa, fromBase64, httpSource } from '@genoacms/sdk'

const rootPublicKey = fromBase64('<the root public key, as the CMS shows it>')
if (rootPublicKey === undefined) throw new Error('the root public key is not base64')

const genoa = await hoistGenoa({
  rootPublicKey,
  storage: httpSource('https://storage.example.com/cms-bucket'),
  components: { Hero, Card }        // your own components, keyed by published name
})

const composition = await genoa.composition('home')
if (!composition.ok) throw new Error(`${composition.kind}: ${composition.reason}`)

const rendered = await genoa.render(composition)
if (rendered.ok) document.body.append(rendered.value)
```

`hoistGenoa` reads and verifies the key manifest before it answers, and rejects when it cannot.

The root key is shown in the CMS under *Configuration → Keys → Root trust anchor*, as base64. It is
the whole trust decision: rotating the root means rebuilding every consumer with the new key.

With React, Vue or Svelte, add the framework package and keep your own components:
[`@genoacms/react`](../react/README.md), [`@genoacms/vue`](../vue/README.md),
[`@genoacms/svelte`](../svelte/README.md).

## The options

| Option | |
| :--- | :--- |
| `rootPublicKey`, `storage` | How compositions are read. Given together, or not at all |
| `components` | Your own components: functions by publication name, or a framework package's renderer |
| `documents` | How your own documents are read: one resolver per collection, called with the id |
| `grants` | What components written in the CMS are given: `fetch`, `passthrough`, `document` |
| `loader` | How a bundle's source text becomes a module |
| `platforms`, `minimumRegistrySequence` | As a `Verifier` takes them |

Without `rootPublicKey` and `storage` nothing is read and the hoisted SDK only renders. A composition is
plain data, so a server can read it and send it to a browser that renders it.

## A composition is read, or it says why not

`genoa.composition(name)` answers one of two shapes:

| `composition.ok` | `composition.kind` | |
| :--- | :--- | :--- |
| `true` | | `composition.root` is the resolved tree |
| `false` | `absent` | Nothing is published under the name |
| `false` | `refused` | Something is there and it did not verify. Do not render it in any form |
| `false` | `unreachable` | It could not be read. This is not a verdict about any document |

`unreachable` is answered for an `UnreachableError` only. `httpSource` throws one for a network
failure and for any unsuccessful status but 404. Every other error rejects, so a bug in your code is
not reported as an outage. A `storage` or a resolver of your own throws `UnreachableError` to be
answered that way:

```ts
import { UnreachableError } from '@genoacms/sdk'

const storage = {
  read: async (path) => {
    try {
      return await bucket.readText(path)          // undefined when nothing is stored
    } catch (error) {
      throw new UnreachableError('bucket-unreachable', String(error))
    }
  }
}
```

## Keys and rollback

A verifier reads the key manifest again when its copy is a minute old, or when a document names a key
the copy does not list, so a rotated key is picked up without a restart.

A signature says a document came from the instance, not when. A `Verifier` keeps the highest key
registry `sequence` it has seen and refuses an older registry, but only for its own lifetime: a new
page load starts with no memory of it. Persisting it is up to you.

## Components and grants

A composition node is either a **prebuilt** component, whose code lives in your application, or a
**dynamic** component, authored in the CMS and executed from its signed bundle. A composition that uses a
prebuilt component you did not supply is refused.

A prebuilt component takes one props object, keyed by the prop names set in the CMS, and returns a
DOM node. A slot's prop holds its rendered children.

A dynamic component gets nothing you did not write in `grants`:

```ts
const genoa = await hoistGenoa({
  rootPublicKey,
  storage,
  grants: {
    fetch: true,                     // or your own function; no network when absent
    passthrough: { formatDate }      // handed to every dynamic component
  }
})

await genoa.render(composition, { passthrough: { locale } })   // merged over the hoisted one
```

It reaches the network only through a bridge compiled into its signed bundle, which allows the
origins the CMS signed into it and no others. `fetch` sets what that bridge calls and cannot widen
the list. Whatever you put in `passthrough` is granted to code nobody on your side reviewed, so what
goes there is your security decision: passing your own `fetch` there gives every CMS-authored
component the whole network.

A node whose code fails is left out, reported in `rendered.failures` and to `onfailure`; the rest of
the composition renders. `rendered.unmount()` removes what a framework package mounted.

## Previewing drafts

A site can show the saved, unpublished draft of a composition in place. It opts in on a hoist that reads,
naming the origin of the composition editor's window:

```ts
genoa.preview({ origin: 'https://cms.example.com' })   // answers a function that closes it
```

A framework package's `<GenoaComposition>` then shows drafts of its composition. Without one, say which composition is
shown with `genoa.ondraft`, and swap it:

```js
genoa.preview({ origin: 'https://cms.example.com' })

const composition = await genoa.composition('home')
genoa.ondraft('home', async draft => {          // undefined: the draft is discarded
  const next = await genoa.render(draft ?? composition)
  if (next.ok) main.replaceChildren(next.value)
  else if (!draft) main.replaceChildren()       // nothing is published to go back to
})
```

The composition editor sends its working copy — saved or not — each time its author edits it, to the origin of the
composition's preview URL. Set that URL, in the editor, to a page of your site that calls `genoa.preview`.

### Who signs a draft

The editor's browser creates an ephemeral ML-DSA-65 key, and the CMS answers with a **preview grant**
(`genoacms.previewGrant.v1`): the instance's signing key vouches for that public key, for one composition, for ten
minutes. The browser signs each draft with the ephemeral key and sends it with the grant. The SDK verifies
the grant first, then the draft against the key the grant delegates, and refuses a draft of any composition but
the granted one. A grant that has expired, or whose key does not match, is refused
(`preview-grant-expired`, `preview-grant-key-mismatch`, `preview-grant-wrong-composition`).

### Selecting a node

A draft node carries the editor's `nodeUid`. A framework package's `useGenoaNode` stamps
`data-genoa-node` on the element a component chooses, in drafts only, and adds no wrapper element:

| Package | Use |
| :--- | :--- |
| `@genoacms/svelte` | `const editable = useGenoaNode()` then `<section use:editable>` |
| `@genoacms/react` | `<section {...useGenoaNode()}>` |
| `@genoacms/vue` | `const attrs = useGenoaNode()` then `h('section', attrs.value)` |

`useGenoaNodeUid()` answers the uid itself, for a renderer that has no HTML elements. In a preview, a click
on a stamped element selects that node in the editor, and `genoa.selectNode(composition, nodeUid)` does the same
from code. The editor frames the selected node while it is shown.

A renderer without a DOM, such as a 3D canvas, follows the editor's selection with `genoa.selectedNode(composition)`
and `genoa.onselection(composition, listener)`. A listener is called at once when a node is already selected, and
with `undefined` when none is any more:

```ts
const focus = (nodeUid?: string) => { const mesh = artworks.get(nodeUid ?? ''); if (mesh) moveCameraTo(mesh.position) }
genoa.ondraft('sala-3d', draft => { rebuildScene(draft ?? published); focus(genoa.selectedNode('sala-3d')) })
genoa.onselection('sala-3d', focus)
```

### The messages

The site talks to its parent window only, and hears only that window at exactly `origin`. Every
message carries `protocol: 'genoacms.preview.v1'`.

| From | `kind` | Members | |
| :--- | :--- | :--- | :--- |
| editor | `draft` | `id`, `draft`, `grant` | A draft signed by the granted ephemeral key, and its grant |
| editor | `highlight` | `composition`, `nodeUid` | Frame this node, or none when `nodeUid` is `null` |
| site | `select` | `composition`, `nodeUid` | The author clicked this node |
| site | `ready` | `composition` | The composition is shown. The editor answers with its latest draft of it |
| site | `accepted` | `id` | The draft reached the composition's listeners |
| site | `refused` | `id`, `reason` | What is shown stays |

### A draft

A draft is a signed envelope of the type `genoacms.compositionDraft.v1`, signed by a subordinate key, whose
payload has exactly these members:

```ts
interface CompositionDraft {
  draft: true
  name: string             // the composition's name
  signedAt: number         // ms since the Unix epoch: an older draft never replaces a newer one
  root: ReadableCompositionNode   // the tree publishing the composition would write
}
```

`verifier.compositionDraft(envelope)` verifies and reads one. A draft is never a published composition:
`genoa.composition` refuses one. It has no expiry, and the SDK keeps it in memory only.

## Two entry points

- `@genoacms/sdk`: everything, starting with `hoistGenoa`.
- `@genoacms/sdk/verify`: fetching and verifying only. Nothing in it touches the DOM or executes
  code, so a server can use it without shipping an executor.

A framework with no package here takes one function, `mount`:
[`WRAPPERS.md`](https://github.com/GenoaCMS/genoacms/blob/main/packages/sdk/WRAPPERS.md) explains
how. The [consumer guide](https://genoacms.js.org/guide/consumer/) covers every option.
