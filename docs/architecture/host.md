---
type: architecture
title: The host
namespace: HOST
codes: [SERVICE]
verified: 7584051c
---

# The host

## Overview

The host is the per-process object that holds a manifest ([`configuration.md`](configuration.md)
CONFIG.LOADER-17) and constructs providers on first use. Core creates one over the runtime manifest the build
embeds, and the CLI one over the manifest it loaded, for `genoa deploy` and `genoa database`.
Adapters never see it: a runtime receives its resolved options and a context (CONTRACT.D-16). How it resolves
the references in those options, and constructs the secrets store, is in [`secrets.md`](secrets.md).

```mermaid
flowchart LR
  manifest[(Runtime manifest)] --> host
  subgraph cfg ["@genoacms/config/host"]
    host[createHost]
    constructions[Constructions, per provider]
    resolve[Option resolution]
  end
  core["core: host.server.ts"] -->|load = opaque import| host
  cli["genoa deploy, genoa database"] -->|load = importFromProject| host
  host --> constructions --> resolve
  resolve --> secrets["Secret references"]
  constructions -->|create| runtimes["Adapter runtimes"]
  click secrets "secrets.md"
  click runtimes "contracts/adapter-model.md"
  click cli "cli.md"
  click manifest "configuration.md"
```

### Rejected alternatives

| Alternative | Why rejected |
| :-- | :-- |
| **Eager resolution of every provider at cold start** | Pays for providers a request never uses, and makes readiness depend on every key existing. |

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-2 | **When the secret store refuses a read or an adapter fails to start, the error is not a `HostError` and does not say which provider failed.** Breaks SERVICE-3: every failure of a construction is a `HostError` whose code is the prefix of its message. Cause: `readFromStore` turns only a timeout into one, and what `load` or `create` throws passes unchanged. Found 2026-12-22 by the review of RFC-0078's draft. For agents, that RFC tells such an error apart by where it was thrown. | open |

## Specification

### Construction

#### HOST.SERVICE-1 · A host does no I/O when created

`createHost({ manifest, load, projectRoot?, secretTimeoutMs?, environment? })` returns a host without
loading a runtime, constructing a provider or reading a secret. `load(specifier)` resolves to the
runtime module, `projectRoot` defaults to the manifest's `source.root`, `secretTimeoutMs` to 10 000
and `environment` to `process.env`. A manifest whose `version` is not 1 is refused with the
`HostError` `host/unsupported-manifest: manifest version <version> is not supported`.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### HOST.SERVICE-2 · One construction per provider

`storage(name)`, `database(name)`, `authentication(name)` and `language(name)` construct the provider
`name` of their service once per host: every call, concurrent first calls included, gets the same
promise. A construction that rejects is forgotten, so the next call constructs again. Two providers
naming one adapter are two constructions, each with its own options and resources.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### HOST.SERVICE-3 · What a construction does

A construction of the provider `name` of `<service>`, whose path is `<service>.providers.<name>`, fails with
`provider/not-found: <path>` when the service has no such provider, and with
`provider/unknown-adapter: <path>.adapter: <specifier> is not in the manifest`
when the manifest has no runtime for its adapter. SERVICE-5 says which provider and path a language has. Otherwise it resolves the entry's options (SECRETS.REFERENCE-2),
loads the adapter's runtime with `load`, and returns what `create(resolvedOptions, { name, resources,
projectRoot })` returns. `resources` are, in key order, the buckets bound to the provider for
storage, the databases bound to it for a database, and empty otherwise. Every failure is a
`HostError` whose `code` is the message's prefix.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### HOST.SERVICE-4 · Routing

`storageForBucket(bucket)` constructs the storage provider of `storage.buckets.<bucket>`, or fails
with `bucket/not-found: <bucket>`. `databaseForCollection(collection)` constructs the provider of
the first database, in key order, whose `collections` holds a reference with that `name`, or fails
with `database/not-found: <collection>`. `databaseNamed(database)` constructs the provider of
`database.databases.<database>`, or fails with `database/not-found: <database>`.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### HOST.SERVICE-5 · Languages

`language(name)` constructs the entry of `languages.providers` whose adapter declares `name`: the `language` of its record in
the manifest (`configuration.md` CONFIG.LOADER-17). Its path is `languages.providers[<index>]`. When no entry has it, the call
fails before constructing anything with `language/not-configured: No language adapter is configured for '<name>'.
Configured languages: <languages in the order of the config, comma-separated>.`, or `… No language adapters are
configured at all.` when there are none. When the constructed adapter's `language` is not `name`, it fails with
`language/mismatch: <path>.adapter: <specifier> declares '<name>', and its runtime is for '<language>'`.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### HOST.SERVICE-6 · The config's data

These members are read from the manifest on every access, never copied. Reading them constructs nothing.

| Member | Value |
| :-- | :-- |
| `authorization`, `security` | the manifest's stanza |
| `webhooks` | the manifest's stanza, or `{}` when absent |
| `cookieName` | `authentication.cookieName` |
| `agents` | `authentication.agents`, unresolved, `{}` when absent |
| `defaultBucket` | `storage.defaultBucket` |
| `pathDelimiter` | `storage.pathDelimiter`, `'|->'` when absent |
| `buckets`, `databases` | their names in key order |
| `collections` | every collection of every database (databases in key order, collections in array order) |
| `authenticationProviderKeys` | provider keys in key order |
| `authenticationProviderLabels` | an object with each provider's `label`, or its key when it has none, by provider key |
| `passkeys` | `authentication.passkeys`, `undefined` when absent |

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### HOST.SERVICE-7 · Closing

`close()` waits until every pending construction has settled, then forgets every construction and
every cached secret, so a later call constructs again.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### HOST.SERVICE-8 · The host ships inside the server bundle

`@genoacms/config/host` imports neither Vite, nor `import-meta-resolve`, nor the loader, nor the
file system or path modules of Node: it runs in a production artifact, where none of them is
installed or has a project to read.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### HOST.SERVICE-9 · The logging provider

`logging()` resolves to `undefined` when the config has no `logging` stanza
(`activity.md` ACTIVITY.LOG-4). Otherwise it constructs the one provider of `logging.providers` once per
host, as SERVICE-2 and SERVICE-3 construct a provider, with empty `resources`, and resolves to the
`LoggingAdapter` its runtime creates (`contracts/logging.md` CONTRACT.LOGGING-1). When `logging.providers` has
not exactly one provider, it fails with the `HostError` `logging/provider-count: exactly one logging
provider is allowed, found <n>`.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### HOST.SERVICE-10 · Configured languages

`languages` is the list of the languages the adapters of `languages.providers` declare (SERVICE-5), in the order of the config,
read from the manifest as SERVICE-6 says. `platformsOf(language)` answers the platforms its adapter declares, in their order, read from the
manifest in the same way. A language that is not configured fails with the message of SERVICE-5. Reading either constructs no adapter.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-3 | The host constructs providers; adapters never see the config |  | [why](host.background.md#d-3) |
