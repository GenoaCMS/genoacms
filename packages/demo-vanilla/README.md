# GenoaCMS consumer demo — plain JavaScript

One CMS-authored page, fetched, verified and rendered by a plain JavaScript application holding nothing but a
32-byte public key.

One of four demos that render the same page from the same SDK. They differ **only** in how their framework shows the page.

## How it is wired

| | |
| :--- | :--- |
| **`@genoacms/sdk`** | All of it. `genoa.render` returns a DOM node, so there is no integration package. |
| **`src/components/`** | **Yours.** Plain functions returning DOM nodes, and `index.ts` naming which published component each one implements. |

## The hoist

`src/genoa.ts` hoists the SDK once, and everything imports it from there:

```ts
import { hoistGenoa, httpSource } from '@genoacms/sdk'

export const genoa = await hoistGenoa({
  rootPublicKey,
  storage: httpSource(origin),
  components,
  grants: { passthrough }
})

if (cmsOrigin) genoa.preview({ origin: cmsOrigin })
```

The settings come from `src/env.ts`. `src/page.ts` imports it, reads the page and swaps in drafts:

```ts
import { genoa } from './genoa'

const page = await genoa.page(pageName)

const show = async (draft?: DraftPage) => {
  const next = await genoa.render(draft ?? page)
  if (next.ok) main.replaceChildren(next.value, ...failureNote(next.failures))
  else if (!draft) main.replaceChildren(refusalBox(notRendered(next.reason)))
}

await show()
genoa.ondraft(page.name, draft => { void show(draft) })
```

`src/main.ts` imports `src/page.ts` dynamically inside a `try`, so a bad setting or a hoist that rejects is shown as a sentence.

The parsing of the settings, the sentences shown when something fails, the styles and reading the
bucket are shared by all four demos and live in `@genoacms/demo-support`. Nothing there calls the SDK
for you.

For a framework without a package,
[`packages/sdk/WRAPPERS.md`](../sdk/WRAPPERS.md) explains how to write a renderer.

## Previewing drafts

With `VITE_GENOACMS_CMS_ORIGIN` set to the CMS's origin, the application calls
`genoa.preview({ origin })` after the hoist. A page editor of that origin, framing this site, may then
post a signed draft of the saved page, and `genoa.ondraft` renders it in place of the published page. Unset, the preview is off.

The editor sends the saved page each time its author saves it. Set the page's preview URL, in the
editor, to the address of this site.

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
