# `@genoacms/svelte`

The Svelte integration of [`@genoacms/sdk`](../sdk/README.md). It shows a composition published by a
GenoaCMS instance with your own Svelte 5 components.

```bash
npm install @genoacms/sdk @genoacms/svelte
```

## Setting up

Name your components to the SDK once, by their publication names:

```ts
import { hoistGenoa, httpSource } from '@genoacms/sdk'
import { svelte } from '@genoacms/svelte'

const genoa = await hoistGenoa({
  rootPublicKey,
  storage: httpSource('https://storage.example.com/cms-bucket'),
  components: svelte({ Hero, Card })
})
const composition = await genoa.composition('home')
```

Provide the hoisted SDK in a component, and show compositions anywhere below it:

```svelte
<script lang="ts">
  import { provideGenoa, GenoaComposition } from '@genoacms/svelte'

  let { genoa, composition } = $props()
  provideGenoa(genoa)
</script>

<GenoaComposition {composition} />
```

`provideGenoa` reads the hoist once, when the component is created.

## `GenoaComposition`

| Prop | |
| :--- | :--- |
| `composition` | What `genoa.composition` answered |
| `passthrough` | Merged over the hoisted `passthrough`, read when `composition` changes |
| `onrefused` | Called with the reason when the composition cannot be shown; `console.error` without it |
| `onfailure` | Called for each component that failed |

A composition that was not read, or that uses a component you did not supply, shows nothing.

## Your components

A component receives its values as props, under the prop names set in the CMS. A slot's prop is a
list of nodes, rendered with `Children`:

```svelte
<script lang="ts">
  import { Children, type ChildrenProps } from '@genoacms/svelte'

  let { title, cards }: { title: string, cards: ChildrenProps['nodes'] } = $props()
</script>

<h2>{title}</h2>
<Children nodes={cards} />
```

`GenoaComposition` renders your components in Svelte's own tree, where their errors are yours to catch with
`<svelte:boundary>`. A component under one written in the CMS is mounted on its own: it does not see
your application's context, and its errors go to `onfailure`.
