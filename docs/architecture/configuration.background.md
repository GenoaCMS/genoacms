---
type: background
---

# Configuration: background

Why [`configuration.md`](configuration.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**The config is data.** A config file is a module that evaluates to a plain, JSON-serializable
object. It may import helpers, shared modules and collection files. It does not import adapters, and
it holds a credential value only through `inline()`. The loader evaluates it on a developer machine
or a CI runner and produces the manifest. Every later phase reads the manifest, never the module.
*Why:* it removed the import cycle between the config and the adapters (F-2), the bundle of the
config (F-6) and SDK loading at build time (F-7).
*Cost:* the config cannot compute anything at runtime; nothing needs to. One build evaluates it in
three places (the CLI, core's Vite config, the Vite plugin), each memoized in its process (LOADER-18).
`runnerImport` is experimental in Vite (F-25), so a breaking change there hits the loader; it is
isolated in one module, and a fallback such as `jiti` is a one-module swap.

### D-28

**Languages are a list, and each adapter declares which one it is for (FILE-3, LOADER-1, LOADER-16, LOADER-26).**
*Why:* buckets and databases name their provider by its key, so those keys carry something. Nothing in the config
refers to a language, and its key had one right value, which the adapter knew already. A wrong key passed every rule and failed
when a component was opened (HOST.SERVICE-5). The descriptor declares the language, so that the loader and the host
know it without loading a compiler.
*Cost:* every config changes, and every language adapter has to declare its language. The descriptor and the
runtime both name it, so the host still compares them. `languages` is written differently from the other
stanzas. An instance cannot have two adapters for one language, which it could not have before either.

## Author decisions

| # | Decision | Consequence |
| :-- | :-- | :-- |
| U-1 | Development and production use **separate config files**, selected explicitly. | No profile or overlay mechanism inside one file. |
| U-5 | `database.defaultDatabase` is history. | Dropped: every example config wrote it and nothing read it. |
| U-7 | Core's development config keeps its providers and its gitignored credential files, imported and wrapped in `inline()`. | Core's CI cannot load `genoa.config/development.ts`; the unit tests use `genoa.config/test.ts`, whose credentials are `env()` references no test resolves. A config that uses `secret()` or `env()` loads with no credential present. |
| U-8 | GCP deployment of core uses a separate production config. | `packages/core/genoa.config/production.ts`. |
| U-9 | `--config` is optional on every command, `genoa deploy` included. | Without it the default lookup applies (FILE-1). A development config chosen by mistake for a production build fails LOADER-13, and the CLI names the production config (CLI.COMMAND-19). |
| U-12 | A project's configuration lives in **one place**: a single root file `genoa.config.ts`, or one directory `genoa.config/` holding every config file, the modules they share and local credential files. In the directory form the files are named after their environment: `development.ts` and `production.ts`. | The default lookup (FILE-1) never finds a production config, which is always named with `--config genoa.config/production.ts`. Core and `genoa init` use the directory form. *Cost:* `genoa.config/index.ts` is not a config; two layouts stay supported; the symmetric names suggest a mode-based default that does not exist; when both forms exist the root file wins silently; the U-9 guard works only when the development config holds a `developmentOnly` adapter. Core's `.npmignore` covers `/genoa.config`, so anything moved out of it must be listed again. |
| U-13 | 2026-12-12: close all three open loader findings (`F-29` to `F-31`): reject missing or empty `secrets.providers`, `authentication.providers` and `languages.providers`; reject `-0` and own symbol-keyed properties in `LOADER-2`; propagate `GENOA_NO_INLINE` into Vite and emit each production `inline()` warning once per `genoa build` (RFC-0061). | LOADER-1, LOADER-2, LOADER-9, LOADER-14, BUILD.RUN-1, CLI.COMMAND-5, CLI.COMMAND-7 |
| U-14 | 2026-12-13, RFC-0065. The config MAY declare the webhook delivery settings in a `webhooks` stanza; a declared setting binds and the screen shows it locked (`webhooks.md` WEBHOOKS.SETTINGS-2). The loader refuses a stanza with an unknown member or a value out of bounds, so a bad declaration never reaches a build. `security` gains `webhookOrigins`, seeding the policy's (`signing.md` SIGNING.POLICY-1). The host reads the stanza as it reads `security`. | FILE-3, LOADER-23, `host.md` HOST.SERVICE-6 |
| U-15 | 2026-12-26: `languages.providers` is an array, and the adapter says which language it is for. | D-28; FILE-3, LOADER-1, LOADER-16, LOADER-17, LOADER-26, HOST.SERVICE-5, CONTRACT.ADAPTER-1 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* Where the config lived was inferred from `cwd`, a `../../..` walk gated on `GENOA_BUILD`, and `GENOA_CONFIG_PATH`. | fixed, redesign: the facts of BUILD.RUN-1 |
| F-2 | *History.* Importing `@genoacms/cloudabstraction` evaluated the user's config and every adapter it named, SDKs included, through an import cycle that worked only because the config did not await its adapter imports. | fixed, redesign (D-1) |
| F-3 | *History.* Each adapter hardcoded its own published specifier, which had to match `adapterPath` in the config. | fixed, redesign (HOST.D-3) |
| F-4 | *History.* `getProvider` returned the first entry not yet marked initialized and mutated the shared config: the result depended on call order. | fixed, redesign (HOST.D-3) |
| F-5 | *History.* Adapters were module-level singletons, so two providers naming one adapter shared one client. | fixed, redesign (HOST.D-3, HOST.SERVICE-2) |
| F-6 | *History.* A rollup bundle of the config was read only by the Node deployment; GCP loaded the raw config from uploaded source. | fixed, redesign (D-1) |
| F-7 | *History.* `svelte.config.js` imported the whole config, and so every SDK, to read which SvelteKit adapter to use, so `vite build` needed real credentials. | fixed, redesign (CONTRACT.D-16, BUILD.RUN-2) |
| F-8 | *History.* The config's types drifted from the loader: a one-parameter `Config` given three arguments, a type that did not exist, the old singular `adapter:` shape. | fixed, redesign (FILE-3, CONTRACT.D-16) |
| F-9 | *History.* **The GCP deploy uploaded the service-account key**: it archived the project root, `genoa.config/gcp/serviceAccount.json` included. | fixed, redesign: only the artifact leaves the machine (BUILD.U-2) |
| F-10 | *History.* The default deployment provider was decided twice, in `svelte.config.js` and in the CLI; deployment providers were looked up by name, every other service by `adapterPath`. | fixed, redesign (BUILD.RUN-2, CLI.COMMAND-7) |
| F-11 | *History.* `adapter-secrets-env` resolved `.env` against `cwd`, which under `genoa run` was the installed core, and core had to set `envDir: false`. | fixed, RFC-0006 (SECRETS.DEVSTORE-3) |
| F-12 | *History.* The config was evaluated by two processes with two working directories, reconciled by `../../..`. | fixed, redesign (BUILD.RUN-1) |
| F-13 | *History.* `@genoacms/cloudabstraction` mixed the service contracts, a config loader and a rollup build tool, so every adapter inherited rollup. | fixed, RFC-0001 and RFC-0016 (CONTRACT.U-18) |
| F-14 | *History.* `adapter-aws` was written against a config shape that no longer existed and could not run. | fixed, RFC-0013 |
| F-15 | *History.* The GCP deploy injected a snippet that did not exist and assumed a remote build of uploaded source. | fixed, RFC-0015 (BUILD.U-2) |
| F-16 | *History.* `SecretReference` and `isSecretReference` were declared and never called: no resolution existed. | fixed, RFC-0004 (SECRETS.REFERENCE-2) |
| F-17 | *History.* The Cloud Run SvelteKit adapter needed a gitignored `files/` directory built before use. | fixed, RFC-0043 (BUILD.U-18) |
| F-18 | *History.* **Every build ran the instance's startup I/O**: SvelteKit runs the built server to analyse it, which ran the bootstrap and the collection listing against the configured storage, and crashed without credentials. | fixed, RFC-0019 (BUILD.D-8, BUILD.RUN-3) |
| F-19 | *History.* The artifact's `package.json` named versions the registry did not have, or had with other code. | fixed, RFC-0020 (BUILD.D-9) |
| F-22 | *History.* Both SvelteKit adapters re-bundled the server with rollup and left external exactly the `dependencies` of `package.json` in `process.cwd()`. | changed by SvelteKit 3: BUILD.F-24 |
| F-29 | *History.* **A config without a secrets store, or without authentication or language providers, loads** (LOADER-1, LOADER-9). `secrets: {}`, `authentication: {}` and `languages: {}` pass every rule. The missing store surfaces only at the first request, as `secrets/provider-count` from SECRETS.REFERENCE-7, which the bootstrap logs and swallows. Found by CLI.S-3 (D13). | fixed, RFC-0061 (`5b69234a`) |
| F-30 | *History.* **`-0` and symbol-keyed properties pass the data rule** (LOADER-2). The rule walks the values rather than comparing a JSON round trip: `-0` becomes `0` in the build, and a symbol-keyed property is dropped without an issue. Found by CLI.S-3 (D14). | fixed, RFC-0061 (`5b69234a`) |
| F-31 | *History.* **`genoa build` printed each inline warning multiple times and did not pass `--no-inline` to Vite** (LOADER-14, CLI.COMMAND-7). Both the CLI and Vite's process (plus SvelteKit's post-build workers, each in its own module instance) loaded the config and printed `config/inline` warnings, while `--no-inline` was checked only in the CLI. Fixed by letting `genoa build` print warnings once during its own load and passing `GENOA_SILENT_INLINE=1` (and `GENOA_NO_INLINE=1` with `--no-inline`) into Vite so Vite and SvelteKit's workers stay silent on duplicates and enforce `--no-inline`. Found by CLI.S-3 (D16). | fixed, RFC-0061 (`5b69234a`) |

## Verification

S-1 to S-8 were run on 2026-09-26 and 2026-09-27, before any RFC of the redesign, with Node 24.21,
Vite 7.3.6, SvelteKit 2.70.2, `@sveltejs/adapter-node` 5.5.7, the repository's Cloud Run SvelteKit
adapter, pnpm 10.6 and npm 11.19. S-1 to S-5 used a fake installed core in a separate project with a
fake adapter whose runtime imported a fake SDK carrying a marker string, configured as two
providers; S-6 used a real build of core at `9592593`. No repository file was changed.

| # | Assumption | Result |
| :-- | :-- | :-- |
| S-1 | An opaque runtime `import()` in core survives `vite build` and both SvelteKit adapters, and resolves from the artifact's `node_modules` after install. | **Pass.** The SDK marker was absent from both outputs; after `npm install` of the generated `package.json`, both artifacts served, and two providers on one adapter were two instances. |
| S-2 | `runnerImport` loads a TypeScript config with imports from a script, from a SvelteKit config and from a Vite plugin. | **Pass, with two corrections.** TypeScript, JSON, `.js` credential modules and nested imports load in 66–80 ms, and a type-only adapter import loads nothing. Its import graph excludes the config file itself. The plugin's `configResolved` fired eight times per build with inconsistent `mode`, which led to `GENOA_MODE` (BUILD.D-7) and memoization (LOADER-18). |
| S-3 | An absolute `out` outside core works for both SvelteKit adapters. | **Pass.** SvelteKit still writes `.svelte-kit/` inside core, and Vite `node_modules/.vite-temp/`, both new files inside the installed package. |
| S-4 | A Cloud Run function runs from the build plus a generated `package.json` with `"main": "function.js"`. | **Local pass.** The live deploy was skipped until the production config existed (BUILD.U-10); the author deployed core to GCP on 2026-09-28, and it serves. |
| S-5 | In a pnpm project, core resolves the project's adapter packages in Vite dev and in the build. | **Pass**, with default hoisting and `hoist: false`. Importing `@sveltejs/adapter-node` by name from core failed under `hoist: false`, which led to the deployment descriptor's loader functions (CONTRACT.D-16). |
| S-6 | A bare-specifier scan of the server output finds every external. | **Pass** on real core: 12 externals, no `require` or `createRequire`, and only known non-literal imports; the generated `package.json` installed 126 packages (67 MB). Core was not booted from the installed artifact. |
| S-7 | Descriptors and deploy-time modules load from the project root even when the loading code lives in another package. | **Pass with `import-meta-resolve`** under strict pnpm. `runnerImport` was rejected for this: it closes its module runner, and a descriptor's lazy `import()` then fails. |
| S-8 | A packed local package installs from the artifact with npm, without the registry (BUILD.D-9). | **Pass** for `npm pack --ignore-scripts` with `overrides`, with npm 11.19, 10.9.2 and 9.9.4; without `overrides`, `workspace:^` and nested ranges fail. yarn v1 copies a `file:` directory into `node_modules`, indistinguishable from a registry install, which is why adapters are vendored unconditionally. Run on 2026-09-27 at `15bcbd5`. |
| S-9 | 2026-11-26: the Specification below was written from the code at `f18f6205`, rule by rule, from `packages/config/src/load/` and `src/vite/`. CLI.S-3 (`cli.md`) had audited the earlier text against the code at `9f43931`; its items D13, D14 and D16 are F-29 to F-31, and D15 is stated in LOADER-17 and LOADER-18. No falsification audit of these statements has run. | stated as found |

## History

*History.* Until 2026-09 the config was a module that imported its adapters, which read the whole
config back through `@genoacms/cloudabstraction` (F-1 to F-19). The redesign of 2026-09-26 replaced
the external proposal `genoacms-config-architecture.md` (2026-09-10): it kept the proposal's core
decisions and corrected the parts that did not match the repository or did not type-check, among
them a claim that the config bundle was dead, a GCP deploy described as uploading the build, types
that left optional secrets unresolved, and dev loading through `ssrLoadModule` before a dev server
exists. Its goals were any platform through an adapter, several providers per service including two
of one adapter, credentials kept in a secret manager and resolved at runtime, a build that
constructs no client, and every existing capability preserved. A table of preserved functionality
mapped each capability before to its form after; the ones still visible are the stanzas of FILE-3,
the host's routing and data (HOST.SERVICE-4, HOST.SERVICE-6), lazy construction per provider (HOST.SERVICE-2), the CLI's
commands (`cli.md`) and the conformance suites run against a factory (`contracts/conformance.md`).
RFC-0001 to RFC-0020 implemented it, RFC-0018 the one directory of U-12, and nothing was released
before, so no migration existed.

*History.* On 2026-10-02 this document was split by subject, without changing the content that
moved: the adapter model and the service contracts to [`contracts/`](contracts/README.md) (U4, D2,
D4, U14, F20, Q5 and Q6), the host to [`host.md`](host.md) (D3), secrets to
[`secrets.md`](secrets.md) (U3, U11, D5), the build to [`build.md`](build.md) (U2, U6, U10, D6 to
D9), the CLI to [`cli.md`](cli.md), and authentication on GCP and self-owned stores (U13) to
[`adapter-gcp/authentication-identity-platform.md`](adapter-gcp/authentication-identity-platform.md)
GCP.U-1 and [`identities.md`](identities.md) IDENTITY.U-1.

*History.* On 2026-11-26 the five documents of the split were restructured under the Spec Workflow
(S-9). Their IDs had been unprefixed and shared; each keeps its number under its document's prefix:
`K` here, `D` in `host.md`, `S` in `secrets.md` and `P` in `build.md`, so D1 is D-1 and S-1 is S-1.
The adapter model's three IDs clashed with the contracts register and were renumbered: U4 is CONTRACT.U-18,
D2 CONTRACT.D-16 and D4 CONTRACT.D-17. The constraints R1 to R8 are F-21 to F-28. Frozen RFCs keep the old IDs.
