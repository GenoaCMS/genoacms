# Writing a framework renderer

`@genoacms/sdk` reads a composition, verifies it and binds each value to what its component takes. What is
left is framework-shaped: putting *your framework's* component on the screen.

`@genoacms/react`, `@genoacms/vue` and `@genoacms/svelte` do that for three frameworks. For another
one, you write a **renderer**, on the same public contract those three use. There is a prompt at the
end you can hand to an LLM to write it for you.

## The contract is one function

```ts
import { defineRenderer } from '@genoacms/sdk'

const solid = components => defineRenderer({
  components,                                  // by publication name
  mount (component, node, host, view) {
    // put `component` into the `host` element, with node.values as its props
    return () => { /* remove what was added */ }
  }
})

const genoa = await hoistGenoa({ rootPublicKey, storage, components: solid({ Hero, Card }) })

const composition = await genoa.composition('home')
if (composition.ok) {
  const rendered = await genoa.render(composition)
  if (rendered.ok) main.append(rendered.value)    // rendered.unmount() removes it again
}
```

That is a working integration. `genoa.render` renders the whole composition to a DOM node, calling `mount`
for each prebuilt node that is the root or sits under a component written in the CMS.

| Argument | |
| :--- | :--- |
| `component` | The entry of `components` under `node.name` |
| `node` | The resolved node: `values` keyed by prop name, and `slots`, the keys that hold child nodes |
| `host` | An element to mount into. It has `display: contents` and is not yet in the document |
| `view` | What the renderer asks the SDK for, below |

Four rules:

1. **Pass `node.values` as the props.** They are keyed by the prop names set in the CMS.
2. **Render slots yourself.** For each name in `node.slots` the value is an array of child nodes.
   Render them through `view`, in your framework.
3. **Return a function that removes what you added**, so that the SDK can clean up.
4. **Let a failure be known.** A `mount` that throws fails its node. An error your framework catches
   later goes to `view.report({ component: node.component, reason })`.

## `view`

```ts
interface CompositionView<C> {
  componentFor: (node: ResolvedPrebuiltNode) => C          // your component for a prebuilt node
  render: (node: ResolvedNode) => Promise<Rendered>        // a subtree as a DOM node
  report: (failure: NodeFailure) => void                   // a component error your framework caught
}
```

A **dynamic** component is compiled to a function that returns a DOM node and takes its slot as
`Node[]`. It cannot be a component of your framework. When a child's `type` is `'dynamic'`, call
`view.render(child)`, place the returned node into an element, and call its `unmount` when the
element goes away:

```ts
const rendered = await view.render(child)
if (rendered.ok) {
  element.replaceChildren(rendered.value)
  // later: rendered.unmount()
}
```

Place the node, never its markup: `innerHTML` or `{@html}` would discard every event handler the
component attached.

## Components for other platforms

A component written in the CMS can be built for another platform than the browser, such as `wasm`. The site says
how such a build is shown, and a renderer can let it say so with a component of your framework. Take
the components by platform, and give both of these:

```ts
const solid = (components, { runtimes } = {}) => defineRenderer({
  components,
  runtimes,                                    // by platform
  mount (component, node, host, view) { /* as above */ },
  mountRuntime (component, props, host, view) {
    // put `component` into `host`, with `props` as its props: node, passthrough and onfailure
    return () => { /* remove what was added */ }
  }
})
```

The rules of `mount` hold. `defineRenderer` throws a `TypeError` for `runtimes` without `mountRuntime`. A renderer that
gives neither goes on working, and a site cannot register such components with it.

## Rendering in your framework's own tree

`genoa.render` gives a DOM node. A framework usually wants the composition inside its own component tree, so
that context, routing and error boundaries work. `genoa.view(composition)` is for that:

```ts
const viewed = genoa.view(composition, { onfailure })
if (!viewed.ok) refuse(viewed.reason)
else show(viewed.root, viewed.view)
```

Your composition component walks `viewed.root`: a prebuilt node becomes your framework's element from
`view.componentFor(node)`, and a dynamic one a host element filled through `view.render(node)`. Put
`view` in context, so that a consumer's component can render its slot with a `Children` component
and receive only its own props.

The source of `packages/react`, `packages/vue` and `packages/svelte` shows each of these.

## A prompt for an LLM

Copy this, fill in the framework, and paste it.

> I am writing a renderer for `@genoacms/sdk`, a headless CMS client SDK, for
> **&lt;FRAMEWORK&gt;**.
>
> ```ts
> type ResolvedNode =
>   | { type: 'prebuilt', name: string, component: string, values: Record<string, unknown>, slots: string[] }
>   | { type: 'dynamic', name: string, component: string, values: unknown[], slots: number[] }
>
> interface CompositionView<C> {
>   componentFor: (node: ResolvedPrebuiltNode) => C
>   render: (node: ResolvedNode) => Promise<
>     | { ok: true, value: Node, unmount: () => void }
>     | { ok: false, reason: string }>
>   report: (failure: { component: string, reason: string }) => void
> }
>
> defineRenderer<C>({
>   components: Record<string, C>,   // by publication name
>   mount (component: C, node: ResolvedPrebuiltNode, host: Element, view: CompositionView<C>): (() => void) | void
> })
> ```
>
> A site uses it as `hoistGenoa({ components: myRenderer({ Hero }) })`, then either
> `genoa.render(composition)` for a DOM node, or `genoa.view(composition, { onfailure })`, which answers
> `{ ok: true, root, view }` or `{ ok: false, reason }`.
>
> Write the renderer, a `Children` component taking `nodes`, and a `GenoaComposition` component taking
> `composition`, following these rules exactly:
>
> 1. `mount` mounts the component into `host` with `node.values` as its props, and returns a function
>    that removes it. Errors the framework catches go to `view.report`.
> 2. For each prop named in `node.slots`, the value is an array of child nodes, which the component
>    renders with `<Children nodes={…} />`.
> 3. A prebuilt child renders as the framework's component from `view.componentFor(child)`.
> 4. A dynamic child renders as an element with `display: contents`, filled with the node from
>    `view.render(child)`. Never use `innerHTML` or an equivalent. Call `unmount` when the element
>    goes away, also when the render finishes after it has gone.
> 5. Pass `view` through context, not through the props of a consumer's components.
> 6. `GenoaComposition` asks `genoa.view` again only when `composition` changes, and tells the application when the
>    answer is a refusal.
>
> Write idiomatic **&lt;FRAMEWORK&gt;**. Explain any place where the framework cannot express one of
> these rules directly.

## Selecting a node

A resolved node of a preview draft carries `nodeUid`. A wrapper provides it to the component it renders
(context in Svelte, a provider in React, `provide` in Vue) with **no wrapper element**, and exports
`useGenoaNode()`, which gives a component the `data-genoa-node` attribute for it — only when `nodeUid` is
present — and `useGenoaNodeUid()`. A dynamic node's host element carries the attribute itself.

## Server rendering

Components build DOM nodes, so rendering needs a document. A server can read a composition with a hoist that
has `rootPublicKey` and `storage`, and send it to a browser whose hoist has only `components`: a composition
is plain data. The browser then renders what the *server* verified, so the server is the consumer and
the browser trusts it. To have the browser verify for itself, read the composition there.

## Publishing a renderer

A renderer is an ordinary package that depends on `@genoacms/sdk`. There is nothing to register and
no plugin interface.
