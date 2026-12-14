# GenoaCMS consumer demo — SvelteKit

One CMS-authored page, fetched, verified and rendered by a SvelteKit application holding nothing but a
32-byte public key.

One of four demos that render the same page from the same SDK. They differ **only** in how their framework shows the page.

## How it is wired

| | |
| :--- | :--- |
| **`@genoacms/svelte`** | The integration: `svelte(components)` for the hoist, and `provideGenoa`, `GenoaPage` and `Children`. Nothing of it is copied into this application. |
| **`src/components/`** | **Yours.** Ordinary SvelteKit components, `index.ts` naming which published component each one implements, and `ShownPage.svelte`, which provides the hoisted SDK and shows the page. |

The application hoists the SDK once, with its components and its grants, and reads the page with
`genoa.page`. That, and reading the bucket, is shared by all four demos and lives in
`@genoacms/demo-support`.

For a framework without a package,
[`packages/sdk/WRAPPERS.md`](../sdk/WRAPPERS.md) explains how to write a renderer.

## Running it

```bash
cp .env.example .env      # every setting is described in it
pnpm --filter @genoacms/demo-svelte dev
```

You need the instance's root public key (CMS → *Configuration → Keys → Root trust anchor*) and a
published page. `pnpm --filter @genoacms/core run demo` publishes `demoHome`, `demoFlat` and
`demoEmpty`; `demo:clean` removes them again. Both drive a running CMS at `GENOACMS_DEMO_ORIGIN` (default `http://localhost:5173`), signed in as `GENOACMS_DEMO_EMAIL` with `GENOACMS_DEMO_PASSWORD`.

If a setting is missing, or the page is not published, or a component is not in your map, the page
says so and says what to do about it rather than rendering blank.

## What SvelteKit adds

The published documents are served by a **real route** — `src/routes/artifacts/[...path]/+server.ts` — rather than by the dev-server middleware the
other three use. A route survives `vite build`, so this demo can be built and previewed the way
it would actually be deployed.

The page is fetched in the browser and **not in `load`**, deliberately. SvelteKit would happily
verify on the server and send the result down — and that is exactly what must not happen here.
The claim is that a consumer verifies *for itself*; a page that arrived already verified has had
that done on its behalf by something the browser cannot check.

## The component contract

A component receives its values as **named props**, keyed by each attribute's signed prop name from
the CMS, and renders a slot with `<Children nodes={…} />`. `src/components/index.ts` maps each
published name to your Svelte component:

```ts
const components = { demoCard: DemoCard }
```

Your component's prop names must match the prop names set in the CMS; reordering attributes in the
CMS does not change which prop receives which value.
