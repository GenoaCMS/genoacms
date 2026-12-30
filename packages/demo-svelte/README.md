# GenoaCMS consumer demo — SvelteKit

One CMS-authored composition, fetched, verified and rendered by a SvelteKit application holding nothing but a
32-byte public key.

One of four demos that render the same composition from the same SDK. They differ **only** in how their framework shows the composition.

## How it is wired

| | |
| :--- | :--- |
| **`@genoacms/svelte`** | The integration: `svelte(components)` for the hoist, and `provideGenoa`, `GenoaComposition` and `Children`. Nothing of it is copied into this application. |
| **`src/components/`** | **Yours.** Ordinary SvelteKit components, `index.ts` naming which published component each one implements. |

## The hoist

`src/lib/genoa.ts` hoists the SDK once, and everything imports it from there:

```ts
import { hoistGenoa } from '@genoacms/sdk'
import { svelte } from '@genoacms/svelte'
import { storage } from '#storage'

export const genoa = await hoistGenoa({
  rootPublicKey,
  storage,
  components: svelte(components),
  grants: { passthrough }
})

if (cmsOrigin) genoa.preview({ origin: cmsOrigin })
```

The settings come from `src/lib/env.ts`. The composition is read in a universal `load`, so it runs on the server
and again in the browser:

```ts
// src/routes/+page.ts
export const load: PageLoad = async () => {
  const { genoa } = await import('#lib/genoa.js')
  const { compositionName } = await import('#lib/env.js')
  return { composition: await genoa.composition(compositionName) }
}
```

```svelte
<!-- src/routes/+page.svelte -->
<script lang="ts">
  import { genoa } from '#lib/genoa.js'

  const { data }: PageProps = $props()
  provideGenoa(genoa)
</script>

<GenoaComposition composition={data.composition} />
```

The composition is shown by name, so its drafts are followed. A bad setting or a hoist that rejects fails the
import. `src/hooks.client.ts` and `src/hooks.server.ts` turn the error into a sentence, and
`src/routes/+error.svelte` shows it.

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
pnpm --filter @genoacms/demo-svelte dev
```

You need the instance's root public key (CMS → *Configuration → Keys → Root trust anchor*) and a
published composition. `pnpm --filter @genoacms/core run demo` publishes `demoHome`, `demoFlat` and
`demoEmpty`; `demo:clean` removes them again. Both drive a running CMS at `GENOACMS_DEMO_ORIGIN` (default `http://localhost:5173`), signed in as `GENOACMS_DEMO_EMAIL` with `GENOACMS_DEMO_PASSWORD`.

If a setting is missing, or the composition is not published, or a component is not in your map, the composition
says so and says what to do about it rather than rendering blank.

## What SvelteKit adds

The published documents are served by a **real route** — `src/routes/artifacts/[...path]/+server.ts` — rather than by the dev-server middleware the
other three use. A route survives `vite build`, so this demo can be built and previewed the way
it would actually be deployed.

**The page is rendered on the server and verified again in the browser.** The server's HTML is what a
visitor sees first. The browser then hoists with the same root key, reads the composition itself and hydrates
with what it verified, so nothing the server read is taken on trust: a document the browser refuses
replaces the server's rendering with the refusal. For that reason the composition is read in `+page.ts` and
not in `+page.server.ts`, whose data the browser would be handed.

The two sides differ only in where they read from, which `#storage` in `package.json` selects. The
browser reads `/artifacts`; the server, which cannot fetch a relative URL, reads the bucket behind
that route (`src/lib/storage.server.ts`). An absolute `VITE_GENOACMS_ORIGIN` is read by both.

A component written in the CMS is an empty element in the server's HTML, filled in the browser. A
server whose storage is unreachable when it first hoists answers errors until it restarts (SDK.F-5 in
`docs/architecture/sdk.md`).

## The component contract

A component receives its values as **named props**, keyed by each attribute's signed prop name from
the CMS, and renders a slot with `<Children nodes={…} />`. `src/components/index.ts` maps each
published name to your Svelte component:

```ts
const components = { demoCard: DemoCard }
```

Your component's prop names must match the prop names set in the CMS; reordering attributes in the
CMS does not change which prop receives which value.
