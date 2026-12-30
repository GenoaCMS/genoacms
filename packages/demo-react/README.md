# GenoaCMS consumer demo — React

One CMS-authored composition, fetched, verified and rendered by a React application holding nothing but a
32-byte public key.

One of four demos that render the same composition from the same SDK. They differ **only** in how their framework shows the composition.

## How it is wired

| | |
| :--- | :--- |
| **`@genoacms/react`** | The integration: `react(components)` for the hoist, and `GenoaProvider`, `GenoaComposition` and `Children`. Nothing of it is copied into this application. |
| **`src/components/`** | **Yours.** Ordinary React components, and `index.tsx` naming which published component each one implements. |

## The hoist

`src/genoa.ts` hoists the SDK once, and everything imports it from there:

```ts
import { hoistGenoa, httpSource } from '@genoacms/sdk'
import { react } from '@genoacms/react'

export const genoa = await hoistGenoa({
  rootPublicKey,
  storage: httpSource(origin),
  components: react(components),
  grants: { passthrough }
})

if (cmsOrigin) genoa.preview({ origin: cmsOrigin })
```

The settings come from `src/env.ts`. `src/App.tsx` imports it and shows the composition, by name, so its drafts are followed:

```tsx
import { genoa } from './genoa'

const composition = await genoa.composition(compositionName)

<GenoaProvider genoa={genoa}>
  <GenoaComposition composition={composition} onrefused={setRefused} />
</GenoaProvider>
```

`src/main.tsx` imports `src/App.tsx` dynamically inside a `try`, so a bad setting or a hoist that rejects is shown as a sentence.

The parsing of the settings, the sentences shown when something fails, the styles and reading the
bucket are shared by all four demos and live in `@genoacms/demo-support`. Nothing there calls the SDK
for you.

For a framework without a package,
[`packages/sdk/WRAPPERS.md`](../sdk/WRAPPERS.md) explains how to write a renderer.

## Previewing drafts

With `VITE_GENOACMS_CMS_ORIGIN` set to the CMS's origin, the application calls
`genoa.preview({ origin })` after the hoist. A composition editor of that origin, framing this site, may then
post a signed draft of the saved composition, and `<GenoaComposition>` shows it in place of the published composition. Unset, the preview is off.

The editor sends the saved composition each time its author saves it. Set the composition's preview URL, in the
editor, to the address of this site.

## Running it

```bash
cp .env.example .env      # every setting is described in it
pnpm --filter @genoacms/demo-react dev
```

You need the instance's root public key (CMS → *Configuration → Keys → Root trust anchor*) and a
published composition. `pnpm --filter @genoacms/core run demo` publishes `demoHome`, `demoFlat` and
`demoEmpty`; `demo:clean` removes them again. Both drive a running CMS at `GENOACMS_DEMO_ORIGIN` (default `http://localhost:5173`), signed in as `GENOACMS_DEMO_EMAIL` with `GENOACMS_DEMO_PASSWORD`.

If a setting is missing, or the composition is not published, or a component is not in your map, the composition
says so and says what to do about it rather than rendering blank.

## The component contract

A component receives its values as **named props**, keyed by each attribute's signed prop name from
the CMS, and renders a slot with `<Children nodes={…} />`. `src/components/index.tsx` maps each
published name to your React component:

```ts
const components = { demoCard: DemoCard }
```

Your component's prop names must match the prop names set in the CMS; reordering attributes in the
CMS does not change which prop receives which value.
