# GenoaCMS consumer demo — plain JavaScript

One CMS-authored page, fetched, verified and rendered by a plain JavaScript application holding nothing but a
32-byte public key.

One of four demos that render the same page from the same SDK. They differ **only** in how their framework shows the page.

## How it is wired

| | |
| :--- | :--- |
| **`@genoacms/sdk`** | All of it. `genoa.render` returns a DOM node, so there is no integration package. |
| **`src/components/`** | **Yours.** Plain functions returning DOM nodes, and `index.ts` naming which published component each one implements. |

The application hoists the SDK once, with its components and its grants, and reads the page with
`genoa.page`. That, and reading the bucket, is shared by all four demos and lives in
`@genoacms/demo-support`.

For a framework without a package,
[`packages/sdk/WRAPPERS.md`](../sdk/WRAPPERS.md) explains how to write a renderer.

## Running it

```bash
cp .env.example .env      # every setting is described in it
pnpm --filter @genoacms/demo-vanilla dev
```

You need the instance's root public key (CMS → *Configuration → Keys → Root trust anchor*) and a
published page. `pnpm --filter @genoacms/core run demo` publishes `demoHome`, `demoFlat` and
`demoEmpty`; `demo:clean` removes them again. Both drive a running CMS at `GENOACMS_DEMO_ORIGIN` (default `http://localhost:5173`), signed in as `GENOACMS_DEMO_EMAIL` with `GENOACMS_DEMO_PASSWORD`.

If a setting is missing, or the page is not published, or a component is not in your map, the page
says so and says what to do about it rather than rendering blank.

## The component contract

A component is a function of one **named props** object, keyed by each attribute's signed prop name
from the CMS, and a slot's prop holds its rendered children. `src/components/index.ts` maps each
published name to its function:

```ts
const demoCard = ({ title, body }: { title: string, body: string }): Node => ...
```

Your component's prop names must match the prop names set in the CMS; reordering attributes in the
CMS does not change which prop receives which value.
