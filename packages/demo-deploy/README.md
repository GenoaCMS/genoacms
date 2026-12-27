# Deploying the consumer demos

Four Firebase Hosting sites, one per demo, and one functions codebase:

- https://genoacms-demo-svelte.web.app
- https://genoacms-demo-react.web.app
- https://genoacms-demo-vue.web.app
- https://genoacms-demo-vanilla.web.app

What runs where, and why, is in [`docs/architecture/demos.md`](../../docs/architecture/demos.md).

## Building

```bash
VITE_GENOACMS_ROOT_PUBLIC_KEY='…' ./build.sh
```

Take the key from the CMS, under *Configuration → Keys → Root trust anchor*. These are optional:

| Variable | Default | |
| :--- | :--- | :--- |
| `VITE_GENOACMS_COMPOSITION` | `siteHome` | the composition the demos show |
| `VITE_GENOACMS_CMS_ORIGIN` | unset | the CMS's origin, which turns on the preview of drafts |
| `GENOACMS_BUCKET` | `genoacms` | the bucket the functions read |

The `VITE_` variables are baked into each site, so changing one needs a new build. The build writes:

- `public/{svelte,react,vue,vanilla}`: one Hosting root per site. `public/svelte` has no `index.html`, and
  should not: its HTML comes from the function `demoSvelte`.
- `functions/svelte`: the SvelteKit server, without what Hosting serves.
- `functions/artifacts.js`, `functions/bucket.js`: copied from `demo-support`. Change them there.
- `functions/.env`: `GENOACMS_BUCKET`. It holds no secret.

## Deploying

From this directory:

```bash
firebase deploy
```

Before each upload, `leakcheck.mjs` searches the files for the service account in the demos' `.env` files, and
stops the deployment when it finds it. It also stops with exit code 2 when no demo has a `.env` with
`GENOACMS_CREDENTIALS`, because then it has nothing to search for.

The four sites already exist. A project started from scratch needs them first:

```bash
firebase hosting:sites:create genoacms-demo-svelte
firebase hosting:sites:create genoacms-demo-react
firebase hosting:sites:create genoacms-demo-vue
firebase hosting:sites:create genoacms-demo-vanilla
```

Keep `hosting.site` on every entry of `firebase.json`. The project's default site is `genoacms`, which serves
something else, and an entry without a `site` would overwrite it.

The functions' service account needs `roles/storage.objectViewer` on the bucket. In this project it already
has it. Without it, every document is answered with `502`, and the demos say that storage could not be reached.
