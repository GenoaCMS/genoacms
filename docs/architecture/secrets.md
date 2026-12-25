---
type: architecture
title: Secret references and the secrets provider
namespace: SECRETS
codes: [REFERENCE, DEVSTORE]
verified: a003d616
---

# Secret references and the secrets provider

## Overview

How a credential reaches an adapter. A config writes a credential option as a reference:
`secret('KEY')` reads the configured secrets store, `env('VAR')` the process environment, and
`inline(value)` carries the value in the config itself. The loader checks where references stand
([`configuration.md`](configuration.md) CONFIG.LOADER-5 to CONFIG.LOADER-8, CONFIG.LOADER-14), and the host resolves them just
before it constructs a provider ([`host.md`](host.md) HOST.SERVICE-3). This document covers the references,
their resolution, the one secrets provider, and `@genoacms/adapter-secrets-env`, the development
store. The Secret Manager store is in [`adapter-gcp/secrets.md`](adapter-gcp/secrets.md), and the
AWS one in [`adapter-aws/secrets.md`](adapter-aws/secrets.md).

```mermaid
flowchart LR
  config["genoa.config: secret(), env(), inline()"] --> loader["Loader rules"]
  loader --> manifest[(Manifest)]
  manifest --> host[Host]
  host -->|"1. env() and inline() only"| store[Secrets provider]
  host -->|"2. secret(): getSecret"| store
  host -->|"resolved options"| runtime["Adapter runtime: create"]
  store --- devstore["adapter-secrets-env (development)"]
  store --- gcp["adapter-gcp/secrets"]
  store --- aws["adapter-aws/secrets"]
  click loader "configuration.md"
  click host "host.md"
  click gcp "adapter-gcp/secrets.md"
  click aws "adapter-aws/secrets.md"
```

### Rejected alternatives

| Alternative | Why rejected |
| :-- | :-- |
| **`secret.json()` or sniffing a value's first character** | Ambiguous. JSON decoding is declared per option in the descriptor (REFERENCE-3). |
| **Several secrets providers** | A write would have no defensible target. `env()` covers read-only platform secrets. |
| **Baking resolved secrets into the build** | The artifact would be a credential. `inline()` is the explicit, warned version of this, for operators who accept the trade. |
| **TTL-based live rotation, a reload socket** | D-7. |

### Use cases

```mermaid
flowchart LR
  operator[Operator]
  subgraph secrets [Secrets]
    J-1([Run several instances on one store])
  end
  operator --- J-1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Run several instances on one store | Operator | |

### Open findings

None.

## Specification

### References

#### SECRETS.REFERENCE-1 · The three references

`secret(key)` returns `{ $secret: key }`, and throws the error of REFERENCE-8 for a key outside the
portable rule. `env(variable)` returns `{ $env: variable }`, and throws
`config/invalid-env-reference: env() needs a variable name` for an empty name. `inline(value)`
returns `{ $inline: value }`. A value is a reference only when it is a plain object with exactly one
own key: `$secret` holding a string, `$env` holding a string, or `$inline` holding anything.

- Test: `packages/config/src/references.test.ts`
- Level: unit

#### SECRETS.REFERENCE-2 · Resolving a provider's options

When the host constructs a provider, it resolves each option the descriptor lists in
`secretOptions`, and copies every other option unchanged. An `inline()` option resolves to its value,
never decoded. An `env()` option resolves to the variable of the host's environment, or fails with
`secrets/env-missing: <path> reads <variable>, which is not set`. A `secret()` option resolves to the
store's `getSecret(key)`, or fails, when that is `undefined`, with `secrets/missing: <path> points
at '<key>', which the configured secret store does not hold. Set it before starting GenoaCMS.`,
which REFERENCE-9 extends under an instance prefix. A listed option present without a reference fails
with `config/bare-secret: <path> is a credential field and holds no reference`. `<path>` is
`<service>.providers.<name>.options.<option>`. The options of one provider are resolved
concurrently.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### SECRETS.REFERENCE-3 · JSON credentials

An option listed as `'json'` is parsed as JSON after a `secret()` or `env()` reference is read; one
listed as `'string'` is passed as read. A value that does not parse fails with
`secrets/invalid-json: <path> is declared JSON and is not valid JSON`, which holds neither the value
nor the parser's message.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### SECRETS.REFERENCE-4 · A bounded wait for the store

Constructing the secrets store for a `secret()` reference is bounded by the host's `secretTimeoutMs`;
when the bound passes first, construction fails with `provider/secrets-unavailable: secrets store
did not initialize within <ms> ms`. Once the store is constructed, each `getSecret` call for a
`secret()` reference has its own `secretTimeoutMs` bound; when that bound passes first, the
construction fails with `provider/secret-unavailable: <path> → <key>: no answer within <ms> ms`.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### SECRETS.REFERENCE-5 · One read per secret

Within one host, each secret key that resolves to a value is read from the store once: concurrent
and later resolutions of that key, by any provider, share the first read until `close()` (HOST.SERVICE-7).
Concurrent callers for a missing key share the in-flight read, but a read that resolves to
`undefined`, rejects or times out is not cached, so the next resolution reads from the store again.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### SECRETS.REFERENCE-6 · No value in an error

No error of the loader or the host holds a resolved value or an option's value. They name config
paths, provider names, variable names and secret keys.

- Test: `packages/config/src/host/host.test.ts` (unverified: the loader's messages, which CONFIG.LOADER-15 states and no test checks against a credential)
- Level: unit

### The secrets provider

#### SECRETS.REFERENCE-7 · The store is constructed from env() and inline() only

`host.secrets()` constructs the one provider of `secrets.providers`, once per host as HOST.SERVICE-2 states,
with no resources. It fails with `secrets/provider-count: exactly one secrets provider is allowed,
found <n>` when there is not exactly one, and with `config/bootstrap-secret: the secrets provider
cannot be configured with secret()` when one of its listed options is a `secret()` reference,
without asking any store.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### SECRETS.REFERENCE-8 · The portable secret key

A secret key matches `^[A-Za-z_][A-Za-z0-9_]*$`: the names every supported store and an environment
variable accept. `@genoacms/contracts/secrets` exports the pattern as `SECRET_KEY_PATTERN`,
`isValidSecretKey(key)`, and `assertValidSecretKey(key)`, which throws `invalid-secret-key: '<key>'
must match ^[A-Za-z_][A-Za-z0-9_]*$` and never normalizes a key.

- Test: `packages/contracts/src/secrets.test.js`
- Level: unit

#### SECRETS.REFERENCE-9 · An instance prefix

When the config sets `secrets.prefix` to `<prefix>`, the store that `host.secrets()`
returns calls its adapter with `<prefix>__<key>` wherever its caller passes `<key>`, in
`getSecret`, `setSecret`, `setSecretIfAbsent` and `deleteSecret`, and the value passes
unchanged. Each call resolves to what the adapter's call resolves to, and rejects with what it rejects
with. A `secret()` reference resolves through that store (REFERENCE-2), and its `secrets/missing` message
then ends `It is stored as '<prefix>__<key>'.` Without `secrets.prefix`, each key reaches the
adapter as given. An `env()` reference is never prefixed. For any two prefixes that differ, no
pair of keys gives the same stored name.

- Test: `packages/config/src/host/prefixedStore.test.ts`, `packages/config/src/host/host.test.ts`, `packages/core/e2e/signIn.test.ts`
- Level: unit, e2e

### The development store

#### SECRETS.DEVSTORE-1 · Its descriptor

`@genoacms/adapter-secrets-env` is a secrets adapter whose runtime is
`@genoacms/adapter-secrets-env/runtime`. It is `developmentOnly`, so a production build refuses it
(CONFIG.LOADER-13). Its one option is `path`, a non-empty string; its validation gives `unknown option
'<key>'` for any other key and `path must be a non-empty string` for another `path`.

- Test: `packages/adapter-secrets-env/src/descriptor.test.js`
- Level: unit

#### SECRETS.DEVSTORE-2 · It needs the project

Its runtime fails to construct without `projectRoot` in the context, which a production artifact
lacks, with `secrets-env/no-project-root: this adapter is for development only; configure a secret
manager for deployment`.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

#### SECRETS.DEVSTORE-3 · Its file

The store is the file at `path`, default `.genoacms/secrets.env`, resolved against the project root.
A read of a missing file reads as empty. A write creates the file with mode `0600`, and its
directory with mode `0700`, when they do not exist, and tightens an existing file's mode to `0600`
before writing its new content so wider permissions do not persist.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

#### SECRETS.DEVSTORE-4 · What a read sees

`getSecret(key)` answers from the store's own writes first: the value it last wrote, or `undefined`
after it deleted the key. For a key it has not written or deleted, it answers the process
environment's variable when one is set, and otherwise reads the file afresh, so another process's
write is seen. The store never writes the process environment.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

#### SECRETS.DEVSTORE-5 · Writes and deletions

`setSecret(key, value)` writes the key to the file and resolves to `true`. `deleteSecret(key)` removes
every line of the key from the file and resolves to `true` when the key was in the file, in the
store's own writes or in the environment, and to `false` otherwise; the key then reads as absent in
this store. Writes of one store run one at a time, so concurrent writes lose none.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

#### SECRETS.DEVSTORE-6 · Claims across processes

`setSecretIfAbsent(key, value)` writes the key and resolves to `true` only when the key is in
neither the file, nor the store's own writes, nor the environment; otherwise it resolves to `false`
and writes nothing. It holds the lock file `<path>.lock`, created exclusively with a unique
per-claim token, from the read to the write, so of racing claims from several stores or processes
exactly one wins. A lock file whose modification time is at least 30 s old is treated as stale: a
waiter atomically renames it to a unique sibling, re-`stat`s the sibling to confirm its `ino` and
`mtimeMs` still match the stale entry (restoring it with `link` if a concurrent waiter already
replaced the lock), and unlinks the sibling only when confirmed stale before retrying exclusive
creation. On release, the holder unlinks `<path>.lock` only when it still contains its own token. A
non-stale lock it cannot take within 5 s fails the claim with
`secrets-env/lock-timeout: <lock path> is held; remove it if no process owns it`.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

#### SECRETS.DEVSTORE-7 · The file's format

The file holds `KEY=value` lines, optionally prefixed with `export `, with keys of the portable rule
(REFERENCE-8). It is read with a leading byte-order mark dropped and CRLF or lone CR line ends read as LF;
a key written several times reads as its last line. A double-quoted value has `\n` read as a newline
and any other backslash escape as the character it escapes; a single-quoted value is taken as
written; an unquoted value is trimmed and ends at a `#` preceded by whitespace. A write replaces
the first line of its key in place and removes any later lines of the same key, or appends one when
absent, keeps every other line, comment and blank line, and writes LF line ends. It writes a value
unquoted unless it is empty, has leading or trailing whitespace, or holds `"`, `'`, `#`, a newline
or a backslash; then it writes it double-quoted, with backslash, `"` and newline escaped, so that
every value reads back as written.

- Test: `packages/adapter-secrets-env/src/envFile.test.js`
- Level: unit

#### SECRETS.DEVSTORE-8 · Keys in every method

Every method of the store refuses a key outside the portable rule with the error of REFERENCE-8, before
reading or writing anything.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-5 | Secrets are typed references, resolved by the host just before construction | CONFIG.LOADER-7, REFERENCE-7 | [why](secrets.background.md#d-5) |
| D-6 | Resolved values are held in three places only | REFERENCE-6 | [why](secrets.background.md#d-6) |
| D-7 | Rotation takes effect on restart |  | [why](secrets.background.md#d-7) |
| D-8 | The host applies the prefix, not the adapters | REFERENCE-9, CONFIG.LOADER-22 | [why](secrets.background.md#d-8) |
| D-9 | Missing secrets are not cached, store construction has its own deadline, and the dev store self-heals stale locks, duplicate keys and loose file modes | REFERENCE-4, REFERENCE-5, DEVSTORE-3, DEVSTORE-6, DEVSTORE-7 | [why](secrets.background.md#d-9) |
| D-10 | Recommended production form: the cloud's secrets adapter under the platform's own identity |  | [why](secrets.background.md#d-10) |

## Scenarios

### SECRETS.J-1a · An instance under a prefix keeps its secrets apart

REFERENCE-9. The operator gives each
instance its own `secrets.prefix`. When an instance first starts, its host asks the store for its
root key's seed under the prefixed name, finds none, and claims it there, so the seed another
instance holds under its own prefix, or under none, is never read or overwritten. A credential read
with `env()` keeps its name.

```mermaid
sequenceDiagram
  actor O as Operator
  participant C as GenoaCMS core
  participant H as Host
  participant S as Secrets store
  O->>C: start the instance whose config sets secrets.prefix: 'SHOP'
  C->>H: getSecret('GENOACMS_ROOT_KEY_SEED')
  H->>S: getSecret('SHOP__GENOACMS_ROOT_KEY_SEED') (REFERENCE-9)
  S-->>H: undefined
  C->>H: setSecretIfAbsent('GENOACMS_ROOT_KEY_SEED', seed)
  H->>S: setSecretIfAbsent('SHOP__GENOACMS_ROOT_KEY_SEED', seed) (REFERENCE-9)
  C->>H: resolve env('ADMIN_USERS')
  H-->>C: the variable ADMIN_USERS, not prefixed (REFERENCE-9)
  C-->>O: the store holds only SHOP__ names for this instance (REFERENCE-9)
```
