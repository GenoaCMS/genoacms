---
type: rfc
number: 94
title: Languages declared by their adapters
status: auditing
commits: [f2fe6801, 556abbd3]
audit: []
depends: []
architecture: [architecture/configuration.md, architecture/host.md, architecture/contracts/adapter-model.md]
changes: [CONTRACT.ADAPTER-1 breaking, CONFIG.FILE-3 breaking, CONFIG.LOADER-1 breaking, CONFIG.LOADER-16 breaking, CONFIG.LOADER-17 compatible, CONFIG.LOADER-26 added, HOST.SERVICE-3 compatible, HOST.SERVICE-5 breaking]
written-against: f608c4bb
commit-subject: "feat(config)!: languages are a list, each declared by its adapter (RFC-0094)"
---

# RFC-0094: Languages declared by their adapters

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

`languages.providers` becomes a list, and each language adapter says itself which language it is for. Until now the config repeated
the language as a key. A wrong key was accepted, and failed when somebody opened a component.

```ts
// before
export const languages = {
  providers: { typescript: languageProvider('@genoacms/language-adapter-ts', { target: 'es2020' }) }
}

// after
export const languages = {
  providers: [languageProvider('@genoacms/language-adapter-ts', { target: 'es2020' })]
}
```

An adapter declares its language beside its runtime:

```ts
export default defineLanguageAdapter<TypeScriptLanguageOptions>({
  language: 'typescript',
  runtime: '@genoacms/language-adapter-ts/runtime',
  validate
})
```

RFC-0092 (a component's language) and RFC-0093 (the Liquid adapter) build on it, so it is implemented first.

## Specification

### Where the changes are

Green is new, amber is changed, and the rest stays as it is.

```mermaid
flowchart LR
  file["Config file<br/>CONFIG.FILE-3"] --> rules["Loader's rules<br/>CONFIG.LOADER-1"]
  descriptor["Language descriptor<br/>CONTRACT.ADAPTER-1"] --> load["Loading descriptors<br/>CONFIG.LOADER-16"]
  file --> load
  load --> unique["One adapter for a language<br/>CONFIG.LOADER-26"]
  rules --> manifest[("Manifest<br/>CONFIG.LOADER-17")]
  unique --> manifest
  manifest --> host["Host<br/>HOST.SERVICE-3, HOST.SERVICE-5"]
  host -->|the adapter of a language| core[Core]
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class unique new
  class file,rules,descriptor,load,manifest,host changed
```

### Decisions

CONFIG.D-28 (languages are a list) holds the main decision. These are about this part.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| The descriptor declares the language, not only the runtime | The loader and the host then know it without loading a compiler | The runtime names it too, and the host compares them |
| The old form is refused with a message, and not read any more | Two forms would have to be tested and explained for good | Every instance edits one file when it updates |
| Two adapters for one language are refused | A component records only its language, so nothing could choose between them | None, a record could not hold two either |

### `architecture/contracts/adapter-model.md`

#### CONTRACT.ADAPTER-1 · A service adapter

A language's descriptor has a type of its own, and one comment changes:

```ts
interface LanguageDescriptor<O extends object> extends AdapterDescriptor<'language', O> {
  readonly language: string           // the language it is for, non-empty; its runtime's instance has the same
}

interface AdapterContext {
  readonly name: string               // the provider's key, or its language; for messages, never for lookup
}
```

> A `secretOptions` key that is not an option name is a type error, and so is a language descriptor without `language`.

### `architecture/configuration.md`

#### CONFIG.FILE-3 · The config's shape

```ts
type LanguageProviders = readonly ProviderEntry[]

interface Config<…, LP extends LanguageProviders, …> {
  languages: { providers: LP }        // a list: each adapter declares its language (CONTRACT.ADAPTER-1)
}
```

An entry's path, in every issue, is `languages.providers[<index>]`.

#### CONFIG.LOADER-1 · Stanzas and provider entries

The rule for `languages` is no longer that of `authentication`. When `languages` is a plain object, `languages.providers` is an
array with at least one entry:

| `languages.providers` | Issue at `languages.providers` |
| :-- | :-- |
| absent, `undefined`, or `[]` | `config/missing-providers`: `at least one provider is required` |
| anything else that is no array | `config/invalid-providers`: `must be an array of languageProvider() entries: each adapter declares its own language` |

#### CONFIG.LOADER-16 · Descriptors load from the project

A module is not a descriptor for one more reason, `language must be a non-empty string`, for a language descriptor. It comes after
the reason about `runtime` when it has both, with `; ` between.

#### CONFIG.LOADER-17 · The manifest

An adapter's record gets one member:

```ts
readonly language?: string            // language descriptors only: the language they declare
```

#### CONFIG.LOADER-26 · One adapter for a language

Two entries of `languages.providers` whose adapters declare the same `language` (CONFIG.LOADER-16) give, for each entry after the
first, `config/duplicate-language` at its `<path>.adapter`: `<specifier> is for '<language>', and so is languages.providers[<index of
the first>]`. The same adapter twice is refused alike.

### `architecture/host.md`

#### HOST.SERVICE-3 · What a construction does

The path of a provider is `<service>.providers.<name>`, as before. HOST.SERVICE-5 (languages) says which provider and path a language has.

#### HOST.SERVICE-5 · Languages

`language(name)` constructs the entry of `languages.providers` whose adapter declares `name`: the `language` of its record in
the manifest (CONFIG.LOADER-17). Its path is `languages.providers[<index>]`.

| Case | Outcome |
| :-- | :-- |
| no entry declares `name` | before constructing anything, `language/not-configured: No language adapter is configured for '<name>'. Configured languages: <in the order of the config, comma-separated>.` |
| there is no entry at all | the same, ending in `No language adapters are configured at all.` |
| the constructed adapter is for another language | `language/mismatch: <path>.adapter: <specifier> declares '<name>', and its runtime is for '<language>'` |

## Non-goals

- Lists for the other services. Buckets, databases, sign-ins and deployments name their provider by its key.
- Choosing between two adapters for one language.
- A command that rewrites a config.

## Critique

**Pros**
- A language is named in one place that people write, the adapter. A config cannot get it wrong any more.
- The languages have an order that the author sees, and the registrar offers them in it (RFC-0092).

**Cons & trade-offs**
- Every config stops loading until its `languages` is edited. The refusal says what to write, and the change is one line.
- `languages` looks different from the six stanzas beside it. Somebody who copies the pattern gets the same refusal.
- A language adapter written by somebody else is refused until it declares its language.

**Blindspots & missed edge cases**
- An instance that updates `@genoacms/config` and not its language adapter is told `language must be a non-empty string`. The message names the package, and does not say to update it.
- The runtime of an adapter may be for another language than its descriptor says. Only opening or publishing a component shows it, as today.
- Every stored component says `typescript`, whatever the key was. With a wrong key they could not be opened, and now they can.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

`packages/contracts/src/`: `LanguageDescriptor` stands beside `AdapterDescriptor` and is exported. The code of
`defineLanguageAdapter` does not change, and its type does:

```ts
declare function defineLanguageAdapter<O extends object> (d: Omit<LanguageDescriptor<O>, 'kind'>): LanguageDescriptor<O>
```

`packages/config/src/`:

- `config.ts`: `LanguageProviders`, exported, bounds `LP` in `Config` and `defineConfig`, and stands for it in `SerializedConfig`.
- `load/descriptors.ts`: `providerSlots` reads a list for `languages`, with the path `languages.providers[<index>]`. `ProviderSlot.key` becomes optional, and a language's slot has none.
- That matters for CONFIG.LOADER-12 (integer keys): an index would be refused as an integer key. `integerKeys` looks only at slots with a key.
- `load/descriptors.ts`: `Descriptor` gets `language?: string`, and `descriptorShapeReasons` collects both reasons of a language descriptor.
- `load/rules.ts`: `languages` leaves `REQUIRED_PROVIDER_STANZAS`. A rule of its own follows `missingProviders`, and `duplicateLanguages` follows `integerKeys`. It looks at resolved slots of kind `language` under `languages`.
- `load/manifest.ts` and `manifest.ts`: the record's `language`, left out for any other kind.
- `host/routing.ts`: `ConstructedService` loses `languages`, and a pure `languageEntries(manifest)` is new.
- `host/index.ts`: `language(name)` finds its entry there, and constructs it through the same cache, with the key `languages:<name>`. An entry whose adapter has no record in the manifest is no configured language.

```ts
interface LanguageEntry { readonly language: string, readonly path: string, readonly entry: ProviderEntry }
// HOST.SERVICE-5
const languageEntries = (manifest: RuntimeManifest): LanguageEntry[]
```

`version` of the manifest stays 1: the build that writes a manifest embeds the host that reads it.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/contracts/src/adapter.d.ts`, `index.d.ts` | The descriptor's type |
| `packages/config/src/config.ts`, `index.ts`, `manifest.ts` | The types |
| `packages/config/src/load/descriptors.ts`, `rules.ts`, `manifest.ts` | The loader |
| `packages/config/src/host/routing.ts`, `index.ts` | The host |
| `packages/language-adapter-ts/src/descriptor.ts` | `language: 'typescript'` |
| `packages/core/genoa.config/languages.ts` | The list, and its comment |
| `packages/cli/src/templates/languages.ts` | The same |
| `packages/core/src/lib/script/components/language.server.ts` | Its comment |
| `packages/config/README.md`, `packages/adapter-gcp/README.md`, `packages/adapter-aws/README.md`, `packages/adapter-minio/README.md` | The examples |
| In `packages/docs/src/routes/guide/`: `language-adapters/+page.md`, `adapters/+page.md`, `config/services/+page.md`, `config/providers/+page.md` | The list, the declared language, `ctx.name`, and the two new codes |
| `packages/config/src/testing/fixtures.ts` | Its config and fake descriptor |
| `packages/cli/src/main.test.js`, `packages/cli/e2e/publishedPackages.test.js` | The same |
| The test files below | The tests below |
| `.changeset/languages-are-a-list.md` | A minor for `contracts`, `config`, `core`, `cli` and `language-adapter-ts`, with the before and after of the Summary |

## Tests

### `packages/config/src/load/loader.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONFIG.LOADER-1, CONFIG.LOADER-17: languages are a list, and the manifest has the language each adapter declares` | Two language adapters | The config loads | `config.languages.providers` is the same list, and each record has its `language`. No other record has one |
| `CONFIG.LOADER-1: a languages stanza without a provider is refused: $name` | Absent, and `[]` | It loads | One issue, `config/missing-providers` at `languages.providers` |
| `CONFIG.LOADER-1, CONFIG.LOADER-2: a languages stanza without a provider is refused: undefined` | `undefined`, written out | It loads | That issue, and `config/not-serializable` |
| `CONFIG.LOADER-1: languages that are no list are refused: $name` | The old record, `{}`, a text and `null` | It loads | One issue, `config/invalid-providers` with its exact message |
| `CONFIG.LOADER-1, CONFIG.LOADER-3, CONFIG.LOADER-4: an issue of a language names its index` | A second entry that is malformed, a storage adapter, or has wrong options | It loads | The path begins with `languages.providers[1]` |
| `CONFIG.LOADER-12: a language's place in the list is no integer key` | Two languages | It loads | It loads without any issue |
| `CONFIG.LOADER-16: a language descriptor without its language is refused: $name` | Absent, `''` and a number. One lacks `runtime` too | It loads | `config/descriptor-invalid` with the exact reasons, in their order |
| `CONFIG.LOADER-26: two adapters for one language are refused` | Three entries for one language, one of them the same adapter again | It loads | Two issues, at `[1]` and `[2]`, both naming `[0]` |

Two tests there give `languages` a record today. The one of empty stanzas leaves `languages` out, and the one of passkeys gives it `[]`.
Both pass with the present loader too.

### `packages/config/src/host/host.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HOST.SERVICE-5, HOST.SERVICE-2: a language is found by what its adapter declares` | Two languages | `language` of the second, twice | Its adapter, constructed once, with `name` its language. The first was not loaded |
| `HOST.SERVICE-5: explains an unconfigured language` | Two, and none configured | `language('kotlin')` | Both exact messages, the languages in the order of the config, and nothing was loaded |
| `HOST.SERVICE-5: refuses a runtime for another language than its descriptor declares` | A runtime for `kotlin` | `language('typescript')` | `language/mismatch` with the exact message |
| `HOST.SERVICE-5, HOST.SERVICE-2: a refused runtime is constructed again at the next call` | A runtime for `kotlin`, then one for `typescript` | `language('typescript')`, twice | A refusal, then the adapter |
| `HOST.SERVICE-3, HOST.SERVICE-5: a failure names the language's place in the config` | An option that is an `env()` reference to nothing | `language` | The message holds `languages.providers[1].options` |

The present test of HOST.SERVICE-5 goes. These replace it.

### `packages/contracts/src/adapter.test-d.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.ADAPTER-1: a language descriptor declares its language` | One with `language`, and one without | `defineLanguageAdapter` | The first is a `LanguageDescriptor`, and the second is a type error |

### `packages/language-adapter-ts/src/descriptor.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.ADAPTER-1: the descriptor and the runtime name the same language` | The descriptor, and the runtime's instance | They are compared | Both are `typescript` |

`packages/config/test/types/config.test.ts`, which `tsc` checks without a report, takes a list and refuses the record.

## Steps

1. Baseline: the unit tests of `contracts`, `config`, `cli` and `language-adapter-ts`, and `node docs/tools/check-docs.mjs docs`.
2. Tests: the tests above, by another agent than the implementer, marked as expected failures where they fail today. Each writes its own `languages`. The fake descriptors declare a language already, which nothing reads yet. The three tests named above are changed or replaced here.
3. Code: the contract, the loader, the host, then the configs. The base configs of the tests turn into lists in this commit, because today's loader refuses them. The type tests come with it too, because they cannot be marked. No assertion changes.
4. Documents: the eight statements become current, and this RFC is `auditing`.

## Verification

```bash
pnpm --filter @genoacms/contracts run test
pnpm --filter @genoacms/config run test
pnpm --filter @genoacms/config run check
pnpm --filter @genoacms/language-adapter-ts run test
pnpm --filter @genoacms/language-adapter-ts run build   # core reads the built descriptor
pnpm --filter @genoacms/cli exec vitest run src   # its e2e test rebuilds the packages, so it runs alone
pnpm --filter @genoacms/core run test:unit
GENOA_CONFIG=$PWD/packages/core/genoa.config/test.ts pnpm --filter @genoacms/core run check
node docs/tools/check-docs.mjs docs   # 0 error(s)
```

A falsification audit of the eight statements is due (WORKFLOW §6.3). It is deferred with the others.
