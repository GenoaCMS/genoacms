---
type: architecture
title: Configuration
namespace: CONFIG
codes: [FILE, LOADER]
verified: 7584051c
---

# Configuration

## Overview

A project describes its instance in `genoa.config`: which adapters provide each service, the
buckets and databases they serve, the collections, the authorization it declares and the security
defaults it seeds. `@genoacms/config` turns that file into a **manifest**, which every later phase
reads instead of the file: the CLI, core's Vite config, the `genoa()` Vite plugin and, inside the
build, the host. This document covers the config file, the loader's rules and the manifest. How
the host constructs providers from the manifest is in [`host.md`](host.md), how credentials reach
them in [`secrets.md`](secrets.md), what an adapter is in
[`contracts/adapter-model.md`](contracts/adapter-model.md), the build and the artifact in
[`build.md`](build.md), and the commands in [`cli.md`](cli.md).

```mermaid
flowchart LR
  file["genoa.config/development.ts, production.ts, …"] --> loader
  subgraph config ["@genoacms/config"]
    loader["loadConfig (./load)"]
    plugin["genoa() (./vite)"]
    host["createHost (./host)"]
  end
  loader -->|resolves from the project| descriptors["Adapter descriptors"]
  loader --> manifest[(Manifest)]
  manifest --> plugin
  manifest --> cli["genoa (CLI)"]
  manifest --> build["vite.config.ts: the deployment target"]
  plugin -->|virtual:genoa/manifest| host
  host --> secrets["Secret references"]
  click descriptors "contracts/adapter-model.md"
  click host "host.md"
  click secrets "secrets.md"
  click build "build.md"
  click cli "cli.md"
```

### Core's own configs

`packages/core/genoa.config/` holds one config per use, sharing `collections.js`,
`authorization.ts`, `security.ts` and `languages.ts`. `development.ts` is the default (FILE-1): the
development store, GCP storage and Firestore with the gitignored service account wrapped in
`inline()` (U-7), the array adapter, and a Node target. `production.ts` deploys to GCP: every
Google provider authenticates as the function's service account, users live in Identity Platform,
and the deploy credential is the target's `inline()`, which never enters the build (LOADER-19).
`test.ts` is the unit tests' config and `e2e.ts` the end-to-end tests'. `gcp.ts`, `aws.ts` and
`self-hosted.ts` are examples the documentation site checks.

### Rejected alternatives

| Alternative | Why rejected |
| :-- | :-- |
| **Environment overlays in one config file** | The author chose separate files (U-1). Composition across files is plain TypeScript imports. |
| **Config as JSON or YAML** | Collection definitions use schema helpers, and configs share modules. A module that evaluates to data keeps composition and gets every property of a static format through the manifest. |

### Open findings

F-1 to F-19 are the system as it was before the 2026-09 redesign (S-1 to S-8, RFC-0001 to
RFC-0020), kept short. F-21 to F-28 are facts about the tools that the design relies on.

| # | Finding | State |
| :-- | :-- | :-- |
| F-21 | SvelteKit loads its config from `process.cwd()`; from SvelteKit 3 it is the argument of `sveltekit()` in the Vite config, which Vite also loads from `process.cwd()` (`@sveltejs/kit/src/core/config/index.js`, BUILD.F-21). | holds; met by BUILD.RUN-1 |
| F-23 | With Vite running in core, only packages in core's `dependencies` stay external, so a literal `import('@genoacms/adapter-…')` in core would be bundled with its SDK. | holds; met by CONTRACT.D-17 |
| F-24 | Cloud Run functions build a container with buildpacks, which run `npm install` on the uploaded `package.json`; uploading `node_modules` is never needed (GCP platform behavior). | holds; met by BUILD.D-6 |
| F-25 | Vite exports `runnerImport(moduleId, inlineConfig)`, which evaluates a TypeScript module and its imports without a dev server, marked `@experimental` in Vite 7 and 8 (`vite/dist/node/index.d.ts`, BUILD.F-27). | holds; used by FILE-2 |
| F-26 | `@genoacms/adapter-secrets-env` is development only (`adapter-secrets-env/README.md`). | holds; SECRETS.DEVSTORE-1 |
| F-27 | The `authorization` stanza is authority, re-read on every resolution, and `security` seeds the signed policy; the stanzas' doc comments say so and are kept verbatim. | holds; FILE-3, HOST.SERVICE-6 |
| F-28 | Core's `build` script builds `language-adapter-ts` through pnpm and works only in the monorepo, so the CLI does not run core's npm scripts. | holds; CLI.COMMAND-5 |

## Specification

### The config file

#### CONFIG.FILE-1 · Where the config is

A config file named explicitly (`--config`, `GENOA_CONFIG`) is used as given. Otherwise the loader
takes the first file that exists under the project root, in this order: `genoa.config.ts`,
`genoa.config.mts`, `genoa.config.js`, `genoa.config.mjs`, `genoa.config/development.ts`,
`genoa.config/development.mts`, `genoa.config/development.js`, `genoa.config/development.mjs`. No
other file is found by default, `genoa.config/index.*` and `genoa.config/production.*` included.
When none exists, the load fails with the `ConfigError` `config/not-found`, whose one issue reads
`no config file under <root>; looked for: <the eight paths, comma-separated>`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.FILE-2 · Evaluating the config

The file is evaluated with Vite's module runner, rooted at the project, with no Vite config file:
TypeScript, JSON imports and plain `.js` modules load, and a type-only import loads nothing. A file
that throws while evaluating fails the load with `config/evaluation-failed`: `<file> failed to
evaluate: <first line of the error>`. A file whose default export is not a plain object fails with
`config/not-an-object`: `<file> must default-export a plain object`. The import graph is recorded:
the file itself first, then every file it imported.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.FILE-3 · The config's shape

`@genoacms/config` exports these types, including `AuthorizationConfig`, `SecurityConfig`, and `WebhooksConfig`. Their meanings are specified in [`authorization.md`](authorization.md), [`signing.md`](signing.md), and [`webhooks.md`](webhooks.md).

```ts
interface ProviderEntry<S extends string = string, O = unknown> { readonly adapter: S, readonly options: O }
type Providers = Record<string, ProviderEntry>
type AuthenticationProviders = Record<string, ProviderEntry & { readonly label?: string }>
type LanguageProviders = readonly ProviderEntry[]

interface Config<AP extends AuthenticationProviders, DP extends Providers, SP extends Providers,
  XP extends Providers, LP extends LanguageProviders, TP extends Providers> {
  authentication: {
    providers: AP                     // offered on the login page in key order, each by its label (CONTRACT.SIGNIN-15)
    cookieName: string
    agents?: Record<string, { label: string, token: Secret<string> }>   // keyed by agent:<name>
    passkeys?: { origin: string, label?: string }   // passkeys.md
  }
  database: { providers: DP, databases: Record<string, { provider: keyof DP & string, collections: CollectionReference[] }> }
  storage: {
    providers: SP
    buckets: Record<string, { provider: keyof SP & string }>
    defaultBucket: string
    pathDelimiter?: string            // segment separator in storage browser URLs; default '|->'
  }
  secrets: { providers: XP, prefix?: string }   // exactly one provider; prefix by SECRETS.REFERENCE-9
  logging?: { providers: Providers }            // exactly one provider when present (activity.md ACTIVITY.LOG-4)
  languages: { providers: LP }        // a list: each adapter declares its language (CONTRACT.ADAPTER-1)
  deployment?: { targets: TP, default?: keyof TP & string }   // a build requires a target
  authorization: AuthorizationConfig
  security: SecurityConfig
  webhooks?: WebhooksConfig           // webhooks.md WEBHOOKS.SETTINGS-1; a declared setting binds (WEBHOOKS.SETTINGS-2)
}

type WebhooksConfig = Partial<Record<'attempts' | 'attemptTimeoutSeconds' | 'backoffMilliseconds' | 'budgetSeconds', number>>
```

Under `tsc --strict`, a bucket or database naming a provider not in its `providers` is an error, as is a `deployment.default` naming no target.

- Test: unverified (the types are checked by `tsc` in `packages/config/test/types/config.test.ts`, which writes no report)
- Level: unit

#### CONFIG.FILE-4 · Authoring helpers

`defineConfig(config)` returns its argument. `storageProvider`, `databaseProvider`,
`authenticationProvider`, `secretsProvider`, `loggingProvider`, `languageProvider` and
`deploymentTarget` each take an adapter specifier and its options and return `{ adapter, options }`. Each types the options by its
service's registry (CONTRACT.D-16): a registered specifier takes its registered option type, a bare object
in a `Secret` field is a type error, and `secretsProvider` refuses `secret()` in any field (SECRETS.REFERENCE-7).
`authenticationProvider` takes a third, optional argument `{ label?: string }` and returns
`{ adapter, options, label }`, without `label` when none is given.
The helpers evaluate inside a config file.

- Test: `packages/config/src/load/loader.test.ts` (unverified: the type errors, which `tsc` checks in `packages/config/test/types/config.test.ts` without a report)
- Level: unit

### The loader's rules

`loadConfig({ root, file?, mode, forbidInline?, onWarning? })` evaluates the config (FILE-2), loads
its descriptors (LOADER-16) and applies LOADER-1 to LOADER-14, LOADER-22 to LOADER-26 and the agent rules of
[`agent-access.md`](agent-access.md) (AGENT.ACCOUNT-1, AGENT.ACCOUNT-5), then builds the manifest (LOADER-17). A provider
entry is each value of `authentication.providers`, `database.providers`, `storage.providers`,
`secrets.providers`, `logging.providers`, `languages.providers` and `deployment.targets`; its path is
`<stanza>.<providers or targets>.<key>`, and `languages.providers[<index>]` for a language.

#### CONFIG.LOADER-1 · Stanzas and provider entries

`authentication`, `database`, `storage`, `secrets`, `languages`, `authorization` and `security` are
plain objects, or the issue `config/missing-stanza` at the stanza's name reads `is required and must
be an object`. When `authentication` is a plain object, `authentication.providers` is a plain object
with at least one key, or `config/missing-providers` at `authentication.providers` reads `at least
one provider is required`. With `authentication.passkeys` present, `authentication.providers` may be
empty. When `languages` is a plain object, `languages.providers` is an array with at least one entry:

| `languages.providers` | Issue at `languages.providers` |
| :-- | :-- |
| absent, `undefined`, or `[]` | `config/missing-providers`: `at least one provider is required` |
| anything else that is no array | `config/invalid-providers`: `must be an array of languageProvider() entries: each adapter declares its own language` |

A provider entry is `{ adapter: <non-empty string>, options: <plain object> }`, or the issue
`config/invalid-provider-entry` at its path reads `must be { adapter: '<descriptor specifier>',
options: { … } }`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-2 · Data only

Every value of the config, at any depth, is `null`, a boolean, a string, a finite number other than
`-0`, an array (with no own symbol keys) or a plain object with string keys only. Any other value
gives the issue `config/not-serializable` at its path, reading:
- `is undefined: remove the key or give it a value`,
- `is -0, which JSON cannot represent` for `-0` (`Object.is(value, -0)`),
- `is <value>, which JSON cannot represent` for a non-finite number,
- `is a function: the config must evaluate to data`,
- `is a <bigint or symbol>, which JSON cannot represent`,
- `is an instance of <class name>, which does not survive JSON`,
- and for each own symbol-keyed property `sym` on a plain object or array, at `<path>.<String(sym)>`
  (or `<String(sym)>` at the root): `has a symbol key, which JSON cannot represent`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-3 · Each adapter under its own service

A provider entry whose descriptor's `kind` is not the kind of the place it is configured in
(`authentication`, `database`, `storage`, `secrets`, `language` under `languages`, `deployment`
under `deployment.targets`) gives `config/kind-mismatch` at `<path>.adapter`: `<specifier> is a
<kind> adapter, configured under <stanza>`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-4 · The descriptor's validation

Each entry's unresolved options are passed to its descriptor's `validate`, when it has one, and
each reason it returns is an issue `config/invalid-options` at `<path>.options`. A `validate` that
throws gives the one reason `validate threw: <its message>`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-5 · Credential fields hold references

Each option the descriptor lists in `secretOptions` that is present holds a `secret()`, `env()` or
`inline()` reference (SECRETS.REFERENCE-1), or the issue `config/bare-secret` at `<path>.options.<option>` reads
`is a credential field: use secret(), env() or inline(), not a bare value`. An absent credential
option is allowed.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-6 · References only in credential fields

A reference anywhere other than a listed credential option of an entry whose descriptor loaded, or
an agent's `token` (AGENT.ACCOUNT-1), gives `config/misplaced-reference` at its path: `a secret(), env() or
inline() reference is only allowed in a credential field the adapter declares`. The values under an
entry whose descriptor did not load are not checked by this rule.

- Test: `packages/config/src/load/loader.test.ts`, `packages/config/src/load/agents.test.ts`
- Level: unit

#### CONFIG.LOADER-7 · The bootstrap rule

A `secret()` reference at any depth of the secrets provider's options gives
`config/bootstrap-secret` at its path: `the secrets provider cannot be configured with secret():
nothing exists yet to resolve it; use env() or inline()`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-8 · Secret keys

Every `secret()` key in the config matches the portable key rule (SECRETS.REFERENCE-8), or the issue
`config/invalid-secret-key` at its path reads `secret key must match ^[A-Za-z_][A-Za-z0-9_]*$`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-9 · One secrets store

When `secrets` is a plain object, `secrets.providers` is a plain object with exactly one key, or the
issue `config/secrets-provider-count` at `secrets.providers` reads `exactly one provider is allowed,
found <n>` (`0` when `secrets.providers` is absent or not a plain object).

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-22 · The secrets prefix

`secrets.prefix` is absent, or a string of at most 64 characters matching
`^[A-Za-z][A-Za-z0-9]*(_[A-Za-z0-9]+)*$`: it starts with a letter, holds no `__`, and does not end
in `_`. Any other value gives the issue `config/invalid-secrets-prefix` at `secrets.prefix`,
reading `must match ^[A-Za-z][A-Za-z0-9]*(_[A-Za-z0-9]+)*$ and be at most 64 characters`. The
manifest carries it in `config.secrets.prefix` (LOADER-17), and the host applies it (`secrets.md`
SECRETS.REFERENCE-9).

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-10 · Names that must exist

Each bucket's `provider` is a key of `storage.providers`, and each database's `provider` a key of
`database.providers`, or the issue `config/unknown-provider` at
`storage.buckets.<bucket>.provider` or `database.databases.<database>.provider` reads `must name a
key of storage.providers` or `must name a key of database.providers`. A `deployment.default` that
is present is a key of `deployment.targets`, or the same code at `deployment.default` reads `must
name a key of deployment.targets`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-11 · The default bucket

`storage.defaultBucket` is a key of `storage.buckets`, or the issue `config/unknown-bucket` at
`storage.defaultBucket` reads `must name a key of storage.buckets`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-12 · No integer-like keys

A provider key, bucket name or database name matching `^(0|[1-9][0-9]*)$` gives `config/integer-key`
at its path: `integer-like keys are reordered by JavaScript, which would change the order providers
are offered in; use a name`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-26 · One adapter for a language

Two entries of `languages.providers` whose adapters declare the same `language` (LOADER-16) give, for each entry after
the first, `config/duplicate-language` at its `<path>.adapter`: `<specifier> is for '<language>', and so is
languages.providers[<index of the first>]`. The same adapter twice is refused alike.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-24 · A provider's label

The `label` of an entry of `authentication.providers` is absent, or a string of 1 to 64 characters with
no line break and no whitespace at either end. Any other value gives the issue `config/invalid-label` at
`authentication.providers.<key>.label`, reading `must be 1 to 64 characters on one line, without
surrounding whitespace`. The manifest carries it with the entry (LOADER-17).

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-25 · The passkeys stanza

`authentication.passkeys` is absent, or a plain object with the member `origin`, optionally `label`, and no other. Otherwise the issue
`config/invalid-passkeys` is at `authentication.passkeys`, or at the member:

| Member | Rule | Reads |
| :-- | :-- | :-- |
| the stanza | a plain object | `must be an object` |
| `origin` | a string equal to the origin a URL parser reads from it, whose host is a name and no IP address, with `https:`, or `http:` for the host `localhost` | `must be the origin people open the CMS at, such as https://cms.example.com` |
| `label` | LOADER-24's rule | LOADER-24's reason |
| any other | none allowed | `is not a passkey setting` |

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-13 · Development-only adapters

In `production` mode, an entry whose descriptor is `developmentOnly` gives `config/development-only`
at `<path>.adapter`: `<specifier> is for development only; a production build cannot use it`. In
`development` mode it is allowed.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-14 · Inline values in production

In `production` mode, each `inline()` reference outside the `deployment` stanza is reported at its
path as `is inline: this value is written into the build`: as the warning `config/inline`, or, with
`forbidInline`, as the error `config/inline-forbidden`. In `development` mode, and under
`deployment`, an `inline()` reference is neither. `genoa build` prints each warning once during its
own `loadConfig` check and passes `GENOA_SILENT_INLINE=1` into Vite so Vite and SvelteKit's build
workers suppress duplicate inline warnings, and passes `GENOA_NO_INLINE=1` when `--no-inline` is set
so Vite also refuses inline values.

- Test: `packages/config/src/load/loader.test.ts`, `packages/config/src/vite/plugin.test.ts`, `packages/cli/src/build.test.js`
- Level: unit

#### CONFIG.LOADER-23 · The webhooks stanza

`webhooks` is optional. When present it is a plain object, or the issue `config/invalid-webhooks`
at `webhooks` reads `must be an object`. Each of its members is one of the settings of
`webhooks.md` WEBHOOKS.SETTINGS-1, or the same issue at `webhooks.<member>` reads `is not a webhook setting`;
and each is an integer within that setting's bounds, or the same issue at `webhooks.<setting>`
reads `must be an integer from <min> to <max>`.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

### Issues and the manifest

#### CONFIG.LOADER-15 · Every issue at once

A load that finds any error rejects with one `ConfigError` whose `code` is `config/invalid` and
whose `issues` list every error found: rules in the order LOADER-1 to LOADER-14 and then the agent rules,
paths in document order, each `{ code, path, message }`. Its message is `config/invalid:` followed
by one line per issue, `  - <path>: <message>`, the path and colon left out for an issue without
one. Warnings are not errors: each is passed to `onWarning`, or printed to standard error as
`[genoacms] <path> <message>`, and the load succeeds when only warnings were found. No message of
the loader holds an option's value.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-16 · Descriptors load from the project

Each distinct `adapter` specifier of a well-formed entry is resolved with Node's ESM algorithm as if
imported from `<root>/package.json`, and imported natively, wherever `@genoacms/config` is installed;
no runtime module is loaded. A specifier that does not resolve or import gives
`config/descriptor-not-found` at the first entry's `<path>.adapter`: `cannot load <specifier>: <first
line of the error>`. A module whose default export is not a descriptor gives `config/descriptor-invalid`:
`<specifier>: <reasons>`, a reason being `its default export is not a descriptor object`, `kind
<kind as JSON> is not a service kind`, the service kinds being `storage`, `database`, `authentication`,
`secrets`, `logging`, `language` and `deployment`, `a deployment descriptor needs svelteKitAdapter and procedure
functions`, `runtime must be a non-empty bare specifier`, or, for a language
descriptor, `language must be a non-empty string` and `platforms must be a non-empty array of distinct non-empty strings`. A descriptor with several reasons has them in this order, with `; ` between. The descriptor's package is the
specifier's first segment, or first two for a scoped name, and its version is that of the nearest
`package.json` above the resolved file that carries that name.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-17 · The manifest

A load that finds no error resolves to a manifest:

```ts
interface Manifest {
  readonly version: 1
  readonly mode: 'development' | 'production'
  readonly config: SerializedConfig          // the evaluated config, references as their $… objects
  readonly adapters: Readonly<Record<string, {        // one record per distinct descriptor specifier
    readonly kind: 'storage' | 'database' | 'authentication' | 'secrets' | 'logging' | 'language' | 'deployment'
    readonly runtime?: string                          // absent for deployment descriptors
    readonly language?: string                         // language descriptors only: the language they declare
    readonly platforms?: readonly string[]             // language descriptors only: the platforms they declare, in their order
    readonly secretOptions: Readonly<Record<string, 'string' | 'json'>>   // {} when none
    readonly developmentOnly: boolean
    readonly package: string                           // the descriptor's package (LOADER-16)
    readonly version: string
  }>>
  readonly source?: { readonly root: string, readonly file: string, readonly dependencies: readonly string[] }
}
```

`source` is present in `development` mode only, and its `dependencies` is FILE-2's import graph, the
config file first.

- Test: `packages/config/src/load/loader.test.ts`
- Level: unit

#### CONFIG.LOADER-18 · One load per file, mode and inline rule

Within one process, calls to `loadConfig` with the same config file, mode and `forbidInline` return
the very same promise, so the config is evaluated and its warnings reported once. A load that
rejects is forgotten, and the next call loads again. `clearLoadCache()` forgets every load.

- Test: `packages/config/src/load/loader.test.ts`, `packages/config/src/vite/plugin.test.ts`
- Level: unit

#### CONFIG.LOADER-19 · The runtime manifest

`toRuntimeManifest(manifest)` returns a new object, leaving its argument unchanged: the manifest
without `config.deployment`, without the adapter records of kind `deployment`, and with `source`
reduced to `{ root, file }`, absent when the manifest has none. It is what the build embeds, so no
deployment option, inline or not, enters the build.

- Test: `packages/config/src/manifest.test.ts`
- Level: unit

#### CONFIG.LOADER-20 · The manifest in Vite

The `genoa()` Vite plugin loads the config once per Vite config resolution, with the project, file
and mode of BUILD.RUN-1 (the mode falling back to `development` for `vite dev` and `production` for `vite
build`), and serves `virtual:genoa/manifest`, a module exporting `manifest`, the runtime manifest
(LOADER-19). It resolves no other id.

- Test: `packages/config/src/vite/plugin.test.ts`
- Level: unit

#### CONFIG.LOADER-21 · Config edits restart the dev server

In the dev server, the plugin watches the files of `source.dependencies`. A change to one of them
forgets every load (LOADER-18) and restarts the server, which then loads the edited config. A change to
any other file does neither.

- Test: `packages/config/src/vite/plugin.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | The config is data | LOADER-18 | [why](configuration.background.md#d-1) |
| D-28 | Languages are a list, and each adapter declares which one it is for | FILE-3, LOADER-1, LOADER-16, LOADER-26 | [why](configuration.background.md#d-28) |
