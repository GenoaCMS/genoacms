# `@genoacms/vue`

The Vue integration of [`@genoacms/sdk`](../sdk/README.md). It shows a page published by a GenoaCMS
instance with your own Vue 3 components.

```bash
npm install @genoacms/sdk @genoacms/vue
```

## Setting up

Name your components to the SDK once, by their publication names:

```ts
import { hoistGenoa, httpSource } from '@genoacms/sdk'
import { vue } from '@genoacms/vue'

const genoa = await hoistGenoa({
  rootPublicKey,
  storage: httpSource('https://storage.example.com/cms-bucket'),
  components: vue({ Hero, Card })
})
const page = await genoa.page('home')
```

Provide the hoisted SDK in a component, and show pages anywhere below it:

```vue
<script setup lang="ts">
import { provideGenoa, GenoaPage } from '@genoacms/vue'
import type { Genoa, Page } from '@genoacms/sdk'

const props = defineProps<{ genoa: Genoa, page: Page }>()
provideGenoa(props.genoa)
</script>

<template>
  <GenoaPage :page="page" />
</template>
```

`provideGenoa` reads the hoist once, when the component is set up.

## `GenoaPage`

| Prop | |
| :--- | :--- |
| `page` | What `genoa.page` answered |
| `passthrough` | Merged over the hoisted `passthrough`, read when `page` changes |
| `onrefused` | Called with the reason when the page cannot be shown; `console.error` without it |
| `onfailure` | Called for each component that failed |

A page that was not read, or that uses a component you did not supply, shows nothing.

## Your components

A component receives its values as props, under the prop names set in the CMS. A slot's prop is a
list of nodes, rendered with `Children`:

```vue
<script setup lang="ts">
import { Children, type ChildrenProps } from '@genoacms/vue'

defineProps<{ title: string, cards: ChildrenProps['nodes'] }>()
</script>

<template>
  <h2>{{ title }}</h2>
  <Children :nodes="cards" />
</template>
```

`GenoaPage` renders your components in your application's own tree, where their errors are yours to
catch with `onErrorCaptured`. A component under one written in the CMS is mounted in an application of
its own: it does not see your application's plugins or provided values, and its errors go to
`onfailure`.
