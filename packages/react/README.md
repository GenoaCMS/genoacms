# `@genoacms/react`

The React integration of [`@genoacms/sdk`](../sdk/README.md). It shows a composition published by a
GenoaCMS instance with your own React 19 components.

```bash
npm install @genoacms/sdk @genoacms/react
```

## Setting up

Name your components to the SDK once, by their publication names:

```tsx
import { hoistGenoa, httpSource } from '@genoacms/sdk'
import { react, GenoaProvider, GenoaComposition } from '@genoacms/react'

const genoa = await hoistGenoa({
  rootPublicKey,
  storage: httpSource('https://storage.example.com/cms-bucket'),
  components: react({ Hero, Card })
})
const composition = await genoa.composition('home')

root.render(
  <GenoaProvider genoa={genoa}>
    <GenoaComposition composition={composition} />
  </GenoaProvider>
)
```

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

```tsx
import { Children, type ChildrenProps } from '@genoacms/react'

const Section = ({ title, cards }: { title: string, cards: ChildrenProps['nodes'] }) =>
  <section>
    <h2>{title}</h2>
    <Children nodes={cards} />
  </section>
```

`GenoaComposition` renders your components in your application's own tree, where their errors are yours to
catch with an error boundary. A component under one written in the CMS is mounted in a root of its
own: it does not see your application's context, and its errors go to `onfailure`.
