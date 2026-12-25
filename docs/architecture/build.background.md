---
type: background
---

# Build, artifact and deployment: background

Why [`build.md`](build.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-6

**A build produces a self-contained, self-describing artifact.** It holds the SvelteKit output
and a generated `package.json` pinned to the installed versions, listing the packages the server
bundle imports and the adapter packages the manifest names (ARTIFACT-2). It holds no project source, no
config file and no deployment option. Targets add their own entry glue and install the dependencies
their own way (CONFIG.F-24).
*Why:* core's `dependencies` keep build tooling such as `vite` (U-6); copying that list would install
the toolchain on every function. The bundle's imports are the exact set the running server needs.
*Cost:* the scan sees only ESM `import` syntax. A `require()` left dynamic, a `createRequire` call
or a non-literal `import()` inside a bundled dependency loads a package the scan cannot find, and
fails at runtime with `ERR_MODULE_NOT_FOUND`; the CLI warns about each (ARTIFACT-3). There is no lockfile,
so transitive versions are resolved at install time and two deploys of one build can differ.

### D-7

**Explicit facts cross the process boundary, as absolute paths or names.** The CLI spawns Vite
with core as its working directory (CONFIG.F-21) and passes `GENOA_PROJECT`, `GENOA_CONFIG`, `GENOA_TARGET`,
`GENOA_MODE`, `GENOA_NO_INLINE` and `GENOA_SILENT_INLINE` (RUN-1, CLI.COMMAND-5). There are no relative directory walks.
*Why `GENOA_MODE` is explicit:* Vite's `mode` is not reliable inside a SvelteKit build: one
`vite build --mode development` resolved the Vite config eight times, and some resolutions reported
`production` (CONFIG.S-2).
*Cost:* SvelteKit writes `.svelte-kit/` and Vite writes `node_modules/.vite-temp/` inside the
installed core package, in pnpm's virtual store too (CONFIG.S-3, CONFIG.S-5). A read-only `node_modules`, as in Nix
or a container image, fails the build.

### D-8

**No provider is constructed while SvelteKit analyses the build (CONFIG.F-18).** Core reads `building`
from `$app/env`, which SvelteKit sets exactly while it runs the app during `vite build`. It is
enforced twice: each module-scope call skips its I/O while `building` (the bootstrap, and the
collection listing, COLLECTIONS.CATALOG-1), and core's runtime loader refuses to load any adapter runtime (RUN-3),
so a future module-scope call fails the build by name instead of reaching a live instance.
*Why:* any server code that runs at import time runs during the build, and the flag is the one
SvelteKit defines for this purpose.
*Cost:* each module-scope call must remember the flag. The collection listing reads as empty while
`building`, and `building` is also true while prerendering, so a prerendered page cannot reach a
provider. The loader check catches provider construction only, not a direct `fetch` or file read at
import time. A provider failure thrown outside the promise chain crashes the process instead of
degrading.

### D-9

**Local packages travel inside the artifact (CONFIG.F-19).** The build packs with `npm pack` every
runtime adapter package the manifest names, however it was installed, and every local package the
server bundle imports or a packed package depends on (VENDOR-1), and points the `package.json` at the
tarballs (VENDOR-2). Everything else installs from the registry. The artifact is always installed with
npm 9 or later: Cloud Run buildpacks and the AWS procedure do, and the Node target says so.
*Why:* the artifact installs exactly the adapter code that was loaded and tested on the developer's
machine, published or not, and a version collision with the registry cannot occur. Adapters are
packed unconditionally because yarn v1 copies a `file:` directory into `node_modules`, where it
cannot be told from a registry install (CONFIG.S-8).
*Cost:* the build needs `npm` on `PATH`, about a second per packed package. Packed packages lose
registry provenance, and their own dependencies still resolve by range. pnpm or yarn inside the
artifact would also need their own override syntax. Not covered: a local helper library installed by
yarn v1's copy, which looks like a registry package and fails the install with `E404`; pnpm
`catalog:`, yarn `patch:` and `portal:` on a name that is not packed, which fail the build (VENDOR-3); a
stale `dist/`, which is packed as it is; a credential under a name the deny list does not know;
Yarn Plug'n'Play, which has no `node_modules`; native binaries, packed as built on the build machine.

### D-10

**SvelteKit's config is the argument of `sveltekit()` in core's `vite.config.ts` (U-15, F-21).** Core has no `svelte.config.js`. `vite.config.ts` reads RUN-1's facts, calls
`resolveKitTarget()` (RUN-2), and passes its adapter and origin to `sveltekit()` with core's own
options (`vitePreprocess()`, `experimental.remoteFunctions`). RFC-0043.
*Why:* SvelteKit 3 reads no other file. The Vite config is where the `genoa()` plugin reads the
manifest, so both evaluate the config in one process.
*Cost:* the Vite config awaits the loader at the top level, so every Vite start, `vitest` included,
pays one evaluation of the config. An error in the config reads as a failed Vite config.

### D-11

**A deployment target fixes the origin at build time (U-16, F-23).** A deployment descriptor
MAY declare `origin(options)`, and its result is SvelteKit's `paths.origin` (RUN-2), which every
SvelteKit adapter reads and SvelteKit's CSRF check trusts. RFC-0043.
*Why:* SvelteKit 3 and adapter-node 6 no longer read `ORIGIN` at runtime. One mechanism serves every
target.
*Cost:* an artifact serves one origin; moving an instance to another domain needs a rebuild. The
descriptor receives unresolved options, so the origin cannot be a `secret()` or `env()` reference:
the descriptor's validation refuses one. An operator who still sets `ORIGIN` on a function gets an
error at startup on GCP (`adapter-gcp/deployment.md` GCP.SVELTEKIT-8); on AWS and Node it is ignored.

### D-12

**Core builds from what it publishes (`cli.md` CLI.F-19, CLI.COMMAND-21).** RFC-0043 amendment. What `genoa
build`, `genoa deploy`, `genoa dev` and `genoa rotate-root` load from core imports only packages core
lists in `dependencies` or `peerDependencies`. Vitest's configuration lives in core's
`vitest.config.ts`, which Vitest prefers and Vite never loads. Core lists `@sveltejs/kit` in
`peerDependencies` too, so SvelteKit treats core's `*.remote.ts` modules as remote functions when
core is installed (F-31).
*Why:* the repository builds core in place, with every devDependency installed and outside
`node_modules`, the one setting no user has. Only a build of the packed packages sees what users see.
*Cost:* core keeps two configs, and a test option written into `vite.config.ts` does nothing under
Vitest. The peer makes pnpm and npm install `@sveltejs/kit` for the project as well. The packed build
is the slowest end-to-end test.

## Author decisions

| # | Decision | Consequence |
| :-- | :-- | :-- |
| U-2 | GCP does not have to build remotely. **Build locally, ship the bundle**, still without uploading `node_modules`. | The artifact carries a generated `package.json`, and the platform installs it (D-6). |
| U-6 | Core's `dependencies` stay as they are: `vite` and the build tooling are needed where core is installed as a package and built by the user. | The artifact's `package.json` is derived from what the server bundle imports, not from core's `dependencies` (ARTIFACT-2). |
| U-10 | The live GCP spike (CONFIG.S-4) is skipped until the production config exists. | The first real GCP deploy was the GCP deployment RFC's verification; it ran on 2026-09-28. |
| U-15 | 2026-10-30: GenoaCMS moves to SvelteKit 3, including `@genoacms/sveltekit-adapter-cloud-run-functions`. | The toolchain minimums of F-26 apply to every package that builds or tests with SvelteKit. D-10 and D-11, RFC-0043. |
| U-16 | 2026-10-30: the origin is fixed at build time, on every target. Each target turns its `origin` option into SvelteKit's `paths.origin`, and the Cloud Run adapter reads `paths.origin` instead of a runtime `ORIGIN` (F-23). | D-11. Changing the origin needs a rebuild, which `genoa deploy` always does. Breaking for the Cloud Run adapter's users outside GenoaCMS (`adapter-gcp/deployment.md` GCP.D-5). |
| U-17 | 2026-10-30: core imports its own modules through `#lib` subpath imports, not the deprecated `alias` that would keep `$lib` (F-22). | A mechanical migration of every `$lib` import and `vi.mock('$lib/…')` call in core, committed on its own. |
| U-18 | 2026-10-30: the Cloud Run adapter bundles the server in Vite's own build, as adapter-node 6 does, instead of a second Rollup pass (F-24). | `adapter-gcp/deployment.md` GCP.SVELTEKIT-3 and GCP.SVELTEKIT-4 change. Svelte libraries in core's `dependencies` are bundled, not external. |
| U-19 | 2026-10-30: the Cloud Run adapter supports SvelteKit 3 only, released as 2.0.0. | Its peer dependency is `@sveltejs/kit ^3`. SvelteKit 2 users stay on 1.x. |
| U-20 | 2026-10-30: the `@genoacms/adapter-node` target gets an optional `origin` option, fixed at build time like the `gcp` and `aws` targets' (F-30). | D-11 covers every target. A server reached over plain HTTP sets `origin`; without it the origin is `https://` plus the host. RFC-0043. |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-32 | *History.* **Core's Playwright Test suite gated nothing.** It built with `genoa.config/development.ts`, which imports gitignored credential files, ran at no level and carried no statement IDs; on 2026-11-01 a SvelteKit 3.1 regression broke saving and publishing components unseen (`components/` COMPONENTS.F-20). | fixed, RFC-0045: the suite moved into `e2e/` |

## Verification

- **S-1, drift audit and Specification from the code, at `f18f6205`, 2026-11-26.** The Specification was written from `packages/config/src/environment.ts`, `src/load/kit.ts`, `src/artifact/`, core's `host.server.ts` and `hooks.server.ts`, and `packages/adapter-node/src/`. CLI.S-3 (`cli.md`) had audited the earlier text at `9f43931`: D17, D18 and D21 are corrected here, D20 is stated in VENDOR-1, and D19 is F-33. No falsification audit of these statements has run.

## History

*History.* Before the 2026-09 redesign the GCP deploy uploaded the project source and assumed a
remote build (CONFIG.F-9, CONFIG.F-15). RFC-0005, RFC-0015 and RFC-0020 implemented the local build, the CLI and
vendoring; RFC-0043 moved to SvelteKit 3. On 2026-09-27, measured on real core (CONFIG.S-6), the server
imported 12 of core's 45 `dependencies`, and the generated `package.json` installed 126 packages
(67 MB). This text was split out of `configuration.md` on 2026-10-02 and restructured under the Spec
Workflow on 2026-11-26 (S-1); its IDs gained the prefix `P`, so D9 is D-9.
