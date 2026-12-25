---
type: architecture
title: Build, artifact and deployment
namespace: BUILD
codes: [RUN, ARTIFACT, VENDOR, NODE]
verified: f18f6205
---

# Build, artifact and deployment

## Overview

What `genoa build` and `genoa deploy` do between the CLI ([`cli.md`](cli.md)) and a running
instance: the facts that cross into core's Vite and SvelteKit, the choice of the SvelteKit adapter
and origin from the deployment target, the guard that keeps the build from reaching a live instance,
and the self-contained artifact with its generated `package.json` and vendored local packages. The
GCP and AWS targets are specified in [`adapter-gcp/deployment.md`](adapter-gcp/deployment.md) and
[`adapter-aws/deployment.md`](adapter-aws/deployment.md); the Node target is here (NODE-1, NODE-2).

```mermaid
flowchart LR
  cli["genoa build / deploy"] -->|"GENOA_PROJECT, GENOA_CONFIG, GENOA_TARGET, GENOA_MODE, GENOA_NO_INLINE, GENOA_SILENT_INLINE"| vite
  subgraph core ["@genoacms/core, cwd of Vite"]
    vite["vite.config.ts"] --> kit["sveltekit(): adapter, paths.origin"]
    vite --> plugin["genoa(): virtual:genoa/manifest"]
  end
  vite -->|resolveKitTarget| target["Deployment descriptor"]
  kit --> artifact[("&lt;project&gt;/.genoacms/build")]
  cli -->|createRuntimePackage| artifact
  artifact --> vendor["vendor/: packed local packages"]
  cli -->|deploy| procedure["Target procedure"]
  procedure --> node["@genoacms/adapter-node"]
  procedure --> gcp["@genoacms/adapter-gcp/deployment"]
  procedure --> aws["@genoacms/adapter-aws/deployment"]
  click cli "cli.md"
  click plugin "configuration.md"
  click target "contracts/adapter-model.md"
  click gcp "adapter-gcp/deployment.md"
  click aws "adapter-aws/deployment.md"
```

The lifecycle, from development to a production cold start:

```
DEVELOPMENT   genoa dev            vite dev in core; genoa() loads the development manifest and watches it
                                   host.server.ts: createHost (no I/O); hooks: bootstrap through host.secrets()
BUILD         genoa build [t]      the CLI loads the config, spawns vite build in core with RUN-1's facts;
                                   vite.config.ts: resolveKitTarget (RUN-2); genoa() embeds the runtime manifest;
                                   the CLI writes .genoacms/build/package.json (ARTIFACT-1) and vendor/ (VENDOR-2)
DEPLOY        genoa deploy [t]     BUILD, then a host resolves the target's options and runs its procedure (CLI.COMMAND-8)
PRODUCTION    cold start           createHost over the embedded manifest; bootstrap; providers on first use
```

### Rejected alternatives

| Alternative | Why rejected |
| :-- | :-- |
| **Remote build on GCP** | It uploads the project source, including the config directory and credentials (CONFIG.F-9), and needs the config and a build script at the remote end. Building locally also lets CI verify exactly what ships. |
| **Runtime `package.json` = core's `dependencies`** | Would install `vite`, `vitest` and the tailwind toolchain on every function; moving them to `devDependencies` breaks users, who build core from their own install (U-6). |
| **Fully self-contained bundle, no install** | Would bundle `typescript`, `ts-morph`, `jsdom` and gRPC SDKs, which is the most fragile option. |

### Open findings

F-21 to F-31 are facts about SvelteKit 3.1.1, `@sveltejs/adapter-node` 6.0.1, Vite 8.0.12 and Vitest
4.1, read from their published packages on 2026-10-30.

| # | Finding | State |
| :-- | :-- | :-- |
| F-21 | `svelte.config.js` is no longer read. SvelteKit's config is the flat argument of the asynchronous `sveltekit()` Vite plugin (`@sveltejs/kit/src/exports/vite/index.js`). | holds; met by D-10 |
| F-22 | `$lib` is removed; the replacement is a `#lib` subpath import. `$app/environment` is deprecated in favor of `$app/env`, which exports the same `building`. | holds; met by U-17, D-8 |
| F-23 | adapter-node 6 reads no `ORIGIN`: the origin is `builder.config.paths.origin`, or else comes from `PROTOCOL_HEADER` and `HOST_HEADER` (`@sveltejs/adapter-node/src/handler.js`). Behind CloudFront the AWS target's `origin` would silently stop applying. | holds; met by D-11 |
| F-24 | adapter-node 6 no longer bundles the server a second time: the `dependencies` of `package.json` in the working directory stay external, except Svelte libraries, which are bundled. CONFIG.F-22 no longer holds. | holds; met by U-18, ARTIFACT-2 |
| F-25 | The adapter API changed: `builder.generateManifest` and `createEntries` throw, `builder.config` has no `kit` key, `rimraf` and `mkdirp` are deprecated. The Cloud Run adapter 1.x fails on SvelteKit 3. | holds; met by U-19 |
| F-26 | The toolchain minimums rise: Node ≥ 22.17, TypeScript ^6, Vite ^8.0.12, `@sveltejs/vite-plugin-svelte` ^7, Svelte ^5.57.1, Vitest ≥ 4 wherever a SvelteKit Vite config is loaded; `@genoacms/config` follows core to Vite 8. | holds; RFC-0043 |
| F-27 | `runnerImport` survives in Vite 8, still `@experimental` (CONFIG.F-25). | holds |
| F-28 | SvelteKit 3 writes its generated `tsconfig.json` to `node_modules/$app/tsconfig.json`, which the app extends as `$app/tsconfig`; several types moved (`$app/forms`, `@sveltejs/kit/hooks`); `@sveltejs/kit/node/polyfills` is removed. | holds; RFC-0043 |
| F-29 | `$env/dynamic/private` is an alias of `$app/env/private`, which exposes only variables declared with `defineEnvVars`; core reads no `$env` module. | holds |
| F-30 | adapter-node 6 assumes `https` without `PROTOCOL_HEADER`, so a server reached over plain HTTP fails SvelteKit's CSRF check on every form post. | holds; met by U-20, NODE-1 |
| F-31 | A `*.remote.*` module inside `node_modules` counts as remote only when its package lists `@sveltejs/kit` in `peerDependencies`; otherwise its server-only imports reach the client build (`@sveltejs/kit/src/exports/vite/utils.js`). | holds; met by D-12 |
| F-33 | **An adapter whose runtime lives in another package than its descriptor deploys without its runtime** (ARTIFACT-2). The artifact lists the package that owns each descriptor, at the version installed for the project, not the package of its runtime specifier, which the host then cannot import. Every adapter of the repository keeps both in one package. Found by CLI.S-3 (D19). | open |
| F-34 | **No test runs core's runtime loader or hooks while `building`** (RUN-3). Only the collection listing's guard is tested (COLLECTIONS.CATALOG-1); removing the loader's refusal or the hooks' check passes every test. Found writing RUN-3, 2026-11-26. | open |

## Specification

### The build

#### BUILD.RUN-1 · The facts Vite receives

`readGenoaEnvironment(fallbackMode, environment)` reads the facts of a build or a dev server: the
project root from `GENOA_PROJECT`, else the working directory; the config file from `GENOA_CONFIG`,
absent when unset; the target from `GENOA_TARGET`, absent when unset; the mode from `GENOA_MODE`,
else `fallbackMode`; `forbidInline` from `GENOA_NO_INLINE`, `true` when `'1'` and absent when unset
or empty; and `silentInline` from `GENOA_SILENT_INLINE`, `true` when `'1'` and absent when unset or
empty. An empty variable counts as unset. A relative `GENOA_PROJECT` or `GENOA_CONFIG` fails with
`genoa/relative-path: <variable> must be absolute`, a mode other than `development` or `production`
with `genoa/invalid-mode: GENOA_MODE must be development or production, not <mode>`, and any
non-empty `GENOA_NO_INLINE` or `GENOA_SILENT_INLINE` other than `'1'` with
`genoa/invalid-flag: <variable> must be 1 when set`. Vite's own `mode` is never read: the `genoa()`
plugin falls back to `development` for `vite dev` and `production` for `vite build`, and core's
`vite.config.ts` to `development`.

- Test: `packages/config/src/environment.test.ts`, `packages/config/src/vite/plugin.test.ts`
- Level: unit

#### BUILD.RUN-2 · The SvelteKit adapter and origin

`resolveKitTarget({ root, file?, mode, target?, forbidInline?, silentInline? })` loads the config
(CONFIG.LOADER-18), forwarding `forbidInline` and (when `silentInline` is `true`) `onWarning: () => {}` to
`loadConfig`. When it declares no deployment target, it returns neither an adapter nor an origin, or
fails with `config/no-deployment-target` when a target was requested. Otherwise the target is the
requested one, else `deployment.default`, else the first key of `deployment.targets`; an undeclared
one fails as CLI.COMMAND-7 states. It loads the target's descriptor from the project (CONFIG.LOADER-16) and returns
the SvelteKit adapter its `svelteKitAdapter()` loader's factory makes from
`svelteKitOptions(options, { outDir: <root>/.genoacms/build })`, or from `{}` without
`svelteKitOptions`, and the origin `origin(options)` returns, or none. Both receive the target's
options unresolved. Core's `vite.config.ts` passes `forbidInline` and `silentInline` from
`readGenoaEnvironment` to `resolveKitTarget`, and passes the origin to SvelteKit as `paths.origin`.

- Test: `packages/config/src/load/kit.test.ts`, `packages/core/src/vite.config.test.ts`
- Level: unit

#### BUILD.RUN-3 · No provider while SvelteKit analyses the build

While SvelteKit's `building` is true, core loads no adapter runtime: its loader fails with
`host/building: <specifier> was requested while SvelteKit analyses the build; module-scope provider
I/O must check building`. The instance bootstrap does not run.

- Test: unverified (F-34)
- Level: unit

### The artifact

#### BUILD.ARTIFACT-1 · Where the artifact is

The artifact is `<project>/.genoacms/build`, the SvelteKit adapter's output. After `vite build` the
build writes its `package.json`: `{ "name": "genoacms-runtime", "private": true, "type": "module",
"dependencies": {…}, "overrides": {…} }`, with `overrides` present only when a package was packed
(VENDOR-2), two-space indented and ending in a newline.

- Test: `packages/config/src/artifact/runtimePackage.test.ts`
- Level: unit

#### BUILD.ARTIFACT-2 · Its dependencies

`dependencies` lists, sorted by name: every package the server output imports by a bare specifier,
at the version installed where core resolves it (ARTIFACT-4); and the package of every adapter record of
the manifest that is not a deployment, at the record's version (CONFIG.LOADER-17). The server output is every
`.js` and `.mjs` file of the artifact outside `client/`; a bare specifier is the source of a static
import, an `export … from` or an `import()` with a string literal, that does not start with `.`,
`/`, `node:`, `data:` or `file:` and does not name a Node builtin; it is reduced to its package name.
A package both imported and an adapter's, at two versions, fails the build with
`build/version-conflict: <package>`. Nothing else is listed: no devDependency and no workspace
protocol.

- Test: `packages/config/src/artifact/runtimePackage.test.ts`, `packages/config/src/artifact/scan.test.ts`
- Level: unit

#### BUILD.ARTIFACT-3 · Imports the scan cannot see

The build reports, as `<file relative to the artifact>: <construct>`, every `import()` whose
argument is not a string literal, as `import(<node type>)`, and every call of `require` or
`createRequire`, with its argument as JSON or `<node type>`.

- Test: `packages/config/src/artifact/scan.test.ts`
- Level: unit

#### BUILD.ARTIFACT-4 · Installed versions

A package's installed version, from a directory, is the `version` of the first
`node_modules/<package>/package.json` found walking up from that directory, a directory itself named
`node_modules` being searched directly, as pnpm places a package's dependencies beside it. Symbolic
links are not followed for the walk. A package found nowhere fails with `build/not-installed:
<package> (from <directory>)`.

- Test: `packages/config/src/artifact/versions.test.ts`
- Level: unit

### Vendoring

#### BUILD.VENDOR-1 · What is packed

A package is **local** when no segment of its directory's real path is `node_modules`. The build
packs: every package of ARTIFACT-2's adapters, as resolved from the project root, local or not; every
local package the server output imports, as resolved from core; and, transitively, every local
package that a packed package lists in `dependencies`, `optionalDependencies` or
`peerDependencies`, never `devDependencies`. A missing optional or peer dependency is skipped; a
missing regular one fails with ARTIFACT-4's error. One name at two real paths fails with
`build/vendor-conflict: <name> is installed from <path> and from <path>`.

- Test: `packages/config/src/artifact/vendor.test.ts`
- Level: unit

#### BUILD.VENDOR-2 · How it is packed

`<artifact>/vendor/` is emptied, then each package is packed into it with `npm pack --ignore-scripts`,
in name order. A pack that fails fails the build with `build/vendor-pack-failed: <directory>:
<first line of npm's error>`. In the artifact's `package.json`, each packed package that is a
direct dependency is `file:vendor/<tarball>`, and `overrides` maps every packed name to its
tarball.

- Test: `packages/config/src/artifact/vendor.test.ts`, `packages/config/src/artifact/runtimePackage.test.ts`
- Level: unit

#### BUILD.VENDOR-3 · What is refused

A packed package fails the build when its tarball lacks a target of its `exports` or its `main`,
type declarations and patterns aside: `build/vendor-incomplete: <name> lacks <target>; build the
package before deploying`; when its tarball holds a file named `serviceAccount.json`,
`credentials.json`, `authCredentials.js`, `secrets.env`, `.env` or `.env.<anything>` other than one
ending in `.example`: `build/vendor-secret: <name> would ship <file>`; and when it depends, by
`workspace:`, `catalog:`, `link:`, `portal:` or `patch:`, on a package that is not packed:
`build/vendor-protocol: <name> depends on <dependency>@<spec>, which npm cannot install; vendor or
publish <dependency>`.

- Test: `packages/config/src/artifact/vendor.test.ts`
- Level: unit

### The Node target

#### BUILD.NODE-1 · Its descriptor

`@genoacms/adapter-node` is a deployment target whose SvelteKit adapter is `@sveltejs/adapter-node`,
loaded from its own package, writing into the artifact directory. Its options are `outDir`, a
non-empty directory given relative to the project root, inside it and not the root itself, and
`origin`, an absolute `http` or `https` origin without a path, which is the build's origin (RUN-2).
Its validation gives `unknown option '<key>'` for any other key, `origin must be an absolute http(s)
origin such as 'https://cms.example.com'`, `outDir must be a non-empty string`, and `outDir must be
a directory inside the project, given relative to its root`.

- Test: `packages/adapter-node/src/descriptor.test.js`
- Level: unit

#### BUILD.NODE-2 · Its procedure

The procedure copies the artifact, its `package.json` included, into `<project>/<outDir>`, default
`build`, over what is there, deleting nothing, and prints `GenoaCMS copied to <directory>. Install
its runtime dependencies there with: npm install --omit=dev`. A directory that is the project root
or outside it is refused with `deploy/out-dir-outside-project`, whatever the validation let through.

- Test: `packages/adapter-node/src/procedure.test.js`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-6 | A build produces a self-contained, self-describing artifact | ARTIFACT-2 | [why](build.background.md#d-6) |
| D-7 | Explicit facts cross the process boundary, as absolute paths or names | RUN-1, CLI.COMMAND-5 | [why](build.background.md#d-7) |
| D-8 | No provider is constructed while SvelteKit analyses the build | COLLECTIONS.CATALOG-1, RUN-3 | [why](build.background.md#d-8) |
| D-9 | Local packages travel inside the artifact | VENDOR-1, VENDOR-2 | [why](build.background.md#d-9) |
| D-10 | SvelteKit's config is the argument of `sveltekit()` in core's `vite.config.ts` | RUN-1, RUN-2 | [why](build.background.md#d-10) |
| D-11 | A deployment target fixes the origin at build time | RUN-2 | [why](build.background.md#d-11) |
| D-12 | Core builds from what it publishes | CLI.COMMAND-21 | [why](build.background.md#d-12) |
