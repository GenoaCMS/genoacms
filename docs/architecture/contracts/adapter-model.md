---
type: architecture
title: The adapter model
codes: [ADAPTER]
verified: 7584051c
---

# The adapter model

## Overview

What an adapter is, as `@genoacms/contracts` types it: a descriptor and a runtime per service, the
references that fill credential options, the registries that type each provider entry, and the
packages and their dependency direction. What each service's instance must do is in the service's
own contract document ([`README.md`](README.md)); how the loader checks a descriptor is in
[`configuration.md`](../configuration.md), and how the host calls a runtime in
[`host.md`](../host.md).

```mermaid
flowchart BT
  adapters["@genoacms/adapter-*: descriptor (SDK-free), runtime (SDKs)"] --> contracts["@genoacms/contracts"]
  config["@genoacms/config: ., ./load, ./host, ./vite, ./build"] --> contracts
  core["@genoacms/core: host.server.ts, vite.config.ts"] --> config
  cli["@genoacms/cli"] --> config
  conformance["@genoacms/conformance"] --> contracts
  contracts --> internal["@genoacms/internal: LanguageAdapter"]
  click config "../configuration.md"
  click cli "../cli.md"
  click conformance "conformance.md"
```

An adapter imports only `@genoacms/contracts` and its own SDKs. Nothing imports a config file except
the loader, and nothing imports an adapter runtime except the host's loader, after the manifest
exists. `@genoacms/config/host` does not import Vite, because it ships inside the server bundle
(HOST.SERVICE-8). The conformance suites have their own package, so `contracts` stays free of test tooling.
`LanguageAdapter` stays in `@genoacms/internal/languageAdapter`, whose types it is built from;
`@genoacms/contracts` depends on `internal` for it.

### Rejected alternatives

| Alternative | Why rejected |
| :-- | :-- |
| **A generated table of literal `import()`s** (the external proposal) | A literal import is bundled by the SvelteKit adapter with its cloud SDK (CONFIG.F-23). |
| **Adapter `validate` inside the runtime module** (the external proposal) | Loads SDKs at build time and brings CONFIG.F-7 back. Solved by D-16. |
| **Generic `Config<Extension>` typing** | One type parameter cannot type heterogeneous provider collections (CONFIG.F-8). Module augmentation keyed by specifier scales without coupling. |
| **Three packages (contracts, loader, host)** | No consumer wants the loader without the host's types, or the reverse. Subpath exports keep Vite out of `./host`. |
| **Linking `@genoacms/core` from outside the project** | Adapter resolution relies on the walk-up from the installed core (D-17); a `link:` or `file:` core elsewhere is not supported. |

### Open findings

None.

## Specification

### Descriptors and runtimes

#### CONTRACT.ADAPTER-1 · A service adapter

```ts
interface AdapterDescriptor<Kind extends string, O extends object> {
  readonly kind: Kind
  readonly runtime: string            // bare specifier of the runtime module, never relative
  readonly secretOptions?: { readonly [K in keyof O]?: SecretEncoding }   // top-level credential options
  readonly developmentOnly?: boolean  // refused by a production build (CONFIG.LOADER-13)
  readonly validate?: (options: unknown) => string[]   // reasons the unresolved options are invalid
}

interface LanguageDescriptor<O extends object> extends AdapterDescriptor<'language', O> {
  readonly language: string           // the language it is for, non-empty; its runtime's instance has the same
  readonly platforms: readonly string[]   // what it compiles for, at least one; the first is offered first
}

interface AdapterContext {
  readonly name: string               // the provider's key, or its language; for messages, never for lookup
  readonly resources: readonly string[]   // HOST.SERVICE-3
  readonly projectRoot?: string       // absent in a production artifact
}

interface AdapterRuntime<O extends object, Instance> {   // the runtime module's default export
  readonly create: (options: Resolved<O>, ctx: AdapterContext) => Instance | Promise<Instance>
}
```

A `secretOptions` key that is not an option name is a type error, and so is a language descriptor without
`language` or `platforms`.

- Test: `packages/contracts/src/adapter.test-d.ts`, `packages/language-adapter-ts/src/descriptor.test.ts`
- Level: unit

#### CONTRACT.ADAPTER-2 · A deployment target

```ts
type SvelteKitAdapterFactory = (options?: Record<string, unknown>) => { name: string, adapt: (builder: never) => unknown }

interface DeploymentDescriptor<O extends object> {
  readonly kind: 'deployment'
  readonly svelteKitAdapter: () => Promise<{ default: SvelteKitAdapterFactory }>
  readonly svelteKitOptions?: (options: O, ctx: { outDir: string }) => Record<string, unknown>
  readonly origin?: (options: O) => string | undefined
  readonly procedure: () => Promise<{ default: DeployProcedure<O> }>
  readonly secretOptions?: { readonly [K in keyof O]?: SecretEncoding }
  readonly validate?: (options: unknown) => string[]
}

interface DeployContext {
  readonly projectRoot: string
  readonly buildDir: string           // the artifact (BUILD.ARTIFACT-1)
  readonly workDir: string            // exists and is empty when the procedure starts
  readonly target: string             // the target's key in deployment.targets
}

type DeployProcedure<O extends object> = (options: Resolved<O>, ctx: DeployContext) => Promise<void>
```

`svelteKitOptions` and `origin` receive the options unresolved (BUILD.RUN-2); the procedure receives them
resolved (CLI.COMMAND-8). A SvelteKit adapter whose `adapt` takes SvelteKit's `Builder` is a
`SvelteKitAdapterFactory`.

- Test: `packages/contracts/src/adapter.test-d.ts`
- Level: unit

### References and registries

#### CONTRACT.ADAPTER-3 · References and resolved options

```ts
interface SecretRef { readonly $secret: string }
interface EnvRef { readonly $env: string }
interface InlineRef<T> { readonly $inline: T }
type Secret<T = string> = SecretRef | EnvRef | InlineRef<T>   // a credential option; T is its resolved type
type BootstrapSecret<T = string> = EnvRef | InlineRef<T>       // a credential of the secrets provider itself
type SecretEncoding = 'string' | 'json'

type ResolvedValue<V> =
  [V] extends [SecretRef | EnvRef | InlineRef<infer T>] ? T :
  V extends ReadonlyArray<infer E> ? Array<ResolvedValue<E>> :
  V extends object ? Resolved<V> : V
type Resolved<O> = {
  [K in keyof O]: ResolvedValue<NonNullable<O[K]>> | (undefined extends O[K] ? undefined : never)
}
```

An optional credential resolves to its type and stays optional.

- Test: `packages/contracts/src/adapter.test-d.ts`
- Level: unit

#### CONTRACT.ADAPTER-4 · Registries

`StorageAdapters`, `DatabaseAdapters`, `AuthenticationAdapters`, `SecretsAdapters`,
`LoggingAdapters`, `LanguageAdapters` and `DeploymentTargets` are interfaces an adapter augments, mapping its descriptor
specifier to its option type. `OptionsOf<R, S>` is `R[S]` for a registered specifier and
`Record<string, unknown>` for any other, so an unregistered adapter configures unchecked.

- Test: `packages/contracts/src/adapter.test-d.ts`
- Level: unit

### Helpers

#### CONTRACT.ADAPTER-5 · Stamping the kind

`defineStorageAdapter`, `defineDatabaseAdapter`, `defineAuthenticationAdapter`,
`defineSecretsAdapter`, `defineLoggingAdapter`, `defineLanguageAdapter` and `defineDeploymentTarget`
return a frozen copy of the descriptor they are given with `kind` set to `storage`, `database`,
`authentication`, `secrets`, `logging`, `language` or `deployment`, replacing any `kind` it had, every other property kept. `defineRuntime`
and `defineDeployProcedure` return their argument.

- Test: `packages/contracts/src/define.test.js`
- Level: unit

#### CONTRACT.ADAPTER-6 · The bootstrap rule in the types

`defineSecretsAdapter<O>` does not compile when any option of `O`, at any depth, accepts a
`SecretRef`; options of `BootstrapSecret` compile.

- Test: `packages/contracts/src/adapter.test-d.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-16 | Adapters are two modules: a descriptor and a runtime | ADAPTER-1 | [why](adapter-model.background.md#d-16) |
| D-17 | Adapter runtimes are loaded by bare specifier at runtime, not bundled | BUILD.ARTIFACT-2 | [why](adapter-model.background.md#d-17) |
| D-26 | One JSON rule, stated once: only an option declared as `json` is parsed | SECRETS.REFERENCE-3 | [why](adapter-model.background.md#d-26) |
