---
type: architecture
title: Secret references and the secrets provider
prefix: S
codes: [REF, DST]
verified: a003d616
---

# Secret references and the secrets provider

## Design

### Role

How a credential reaches an adapter. A config writes a credential option as a reference:
`secret('KEY')` reads the configured secrets store, `env('VAR')` the process environment, and
`inline(value)` carries the value in the config itself. The loader checks where references stand
([`configuration.md`](configuration.md) LDR-5 to LDR-8, LDR-14), and the host resolves them just
before it constructs a provider ([`host.md`](host.md) HST-3). This document covers the references,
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

### Use cases

```mermaid
flowchart LR
  operator[Operator]
  subgraph secrets [Secrets]
    SJ1([Run several instances on one store])
  end
  operator --- SJ1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| SJ1 | Run several instances on one store | Operator | |

### Scenarios

**SJ1a. An instance under a prefix keeps its secrets apart.** REF-9. The operator gives each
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
  H->>S: getSecret('SHOP__GENOACMS_ROOT_KEY_SEED') (REF-9)
  S-->>H: undefined
  C->>H: setSecretIfAbsent('GENOACMS_ROOT_KEY_SEED', seed)
  H->>S: setSecretIfAbsent('SHOP__GENOACMS_ROOT_KEY_SEED', seed) (REF-9)
  C->>H: resolve env('ADMIN_USERS')
  H-->>C: the variable ADMIN_USERS, not prefixed (REF-9)
  C-->>O: the store holds only SHOP__ names for this instance (REF-9)
```

### Decisions

| # | Decision | Consequence |
| :-- | :-- | :-- |
| SU3 | Inline credentials stay allowed, but only when written explicitly. | `inline()` exists, and a production build warns once per inline field (LDR-14). |
| SU11 | `packages/core/.env` held the dev instance's signing seeds. The author moved it once, by hand, to `packages/core/.genoacms/secrets.env` when core switched stores. | No path override and no fallback in code. Agents never read or move secret files. |
| SU12 | Several instances share one secrets store, each under a prefix of its own: `secrets.prefix`, joined to a key as `<prefix>__<key>`, applied to every key the host gives the store and never to an `env()` variable. A prefix set on an instance that already holds secrets is not migrated. Decided 2026-11-26, issue #28; RFC-0050. | REF-9, LDR-22. An instance that sets or changes its prefix meets an empty store: it mints a new root key, and nothing signed before verifies. |
| SU13 | 2026-12-12: close all five open secrets findings (`SF1` to `SF5`): do not cache missing secret reads, exclude secrets-store construction from the per-secret read timeout, expire stale `.lock` files safely, collapse duplicate keys on rewrite, and tighten existing dev secrets file permissions to `0600` (RFC-0061). | SD9, REF-4, REF-5, DST-3, DST-6, DST-7 |

**SD5. Secrets are typed references, resolved by the host just before construction.**
`secret('KEY')`, `env('VAR')` and `inline(value)` are the only ways to fill a credential option.
Each adapter's option types say which fields are credentials, and its descriptor says the same at
runtime (`secretOptions`). The secrets provider's own options admit `env()` and `inline()` only:
the bootstrap rule, stated by the type (CD16), by the loader (LDR-7) and by the host (REF-7).
*Why:* a credential then exists in one form the loader can check and the host can resolve, never as
a bare value someone has to recognize.
*Cost:* the first use of each provider costs a secret round trip at cold start, unless `env()` or
the platform's own identity is used. A secret several providers use is fetched once, but its
timeout fails every provider waiting on it at the same moment, which reads as correlated failures
in the logs.

**SD6. Resolved values are held in three places only.** The adapter's closure after `create`, the
host's per-process cache, keyed by secret name, and the options object passed to `create`. A value
is never held in the manifest (except `inline()`), in the Vite module graph, or in an error message
(REF-6). The signing seeds and the registry sequence, which core reads through `host.secrets()`
directly ([`signing.md`](signing.md)), bypass the cache.
*Why:* every other place a credential lands is a place it can leak from: a build, a log, a
terminal.
*Cost:* an error names the path and the reference, which is less than an operator debugging a
malformed credential would like to see.

**SD7. Rotation takes effect on restart.** Resolved values are cached for the life of the process.
A constructed client holds its credential whatever the cache does, so rotation means
reconstructing the provider, and the honest unit of that is the process. On serverless platforms the
next cold start reads the new version; a long-running Node server applies it on restart, which every
deploy does.
*Why:* reconstructing live clients under load is a source of bugs, and a reload endpoint is an
attack surface.
*Cost:* no live rotation for secrets that already resolved; a missing key is not cached (SD9).

**SD8. The host applies the prefix, not the adapters.** `host.secrets()` returns
the configured store wrapped, so that each key its caller names reaches the adapter as
`<prefix>__<key>` (REF-9). Core's own names, such as `GENOACMS_ROOT_KEY_SEED`
([`signing.md`](signing.md)), and the config's `secret()` keys keep their spelling; only the stored
name changes. The prefix has no `__` and ends in a letter or a digit (LDR-22), so the stored name
determines its prefix, and two instances of different prefixes never name the same secret.
*Why:* one place applies it, for every store, the third-party ones included, and the adapters'
contracts ([`adapter-gcp/secrets.md`](adapter-gcp/secrets.md),
[`adapter-aws/secrets.md`](adapter-aws/secrets.md)) keep taking a key verbatim. A config copied to
another instance changes in one line.
*Cost:* whatever reaches the store without the host, a cloud console, a script or a consumer
reading the key manifest's mark (`signing.md` VFY-2), must write the prefixed name. An instance
without a prefix still shares names with any `secret()` key that contains `__`.

**SD9. Missing secrets are not cached, store construction has its own deadline, and the dev store self-heals stale locks, duplicate keys and loose file modes (SU13; SF1 to SF5; REF-4, REF-5, DST-3, DST-6, DST-7).**
- `SecretCache` keeps only resolved string values; an `undefined` resolution is evicted once settled (concurrent callers still coalesce on the in-flight read), so a secret provisioned after a failed attempt is seen without restarting the process (SF1).
- `readSecret` bounds `host.secrets()` construction with its own `secretTimeoutMs` deadline failing with `provider/secrets-unavailable: secrets store did not initialize within <ms> ms`, and then bounds `store.getSecret(key)` with a separate `secretTimeoutMs` deadline failing with `provider/secret-unavailable: <path> → <key>: no answer within <ms> ms`, so slow store construction neither consumes a secret's read deadline nor wedges startup indefinitely (SF2).
- `adapter-secrets-env` writes a unique per-claim token into `<path>.lock`. A lock file whose `mtime` is at least 30 s old is treated as stale: a waiter atomically renames it to a unique sibling, re-`stat`s the renamed file to verify its `ino` and `mtimeMs` still match the stale entry (restoring it with `link` if a concurrent waiter already replaced the lock with a fresh one), and unlinks it only when confirmed stale; `releaseLock` unlinks `<path>.lock` only when it still holds the caller's own token (SF3). `upsertEntry` replaces the first occurrence of a key and drops all later duplicate lines so reads and writes agree (SF4). `writeEnvFile` tightens an existing file's permissions to `0600` before writing its content so a pre-existing hand-created file never briefly holds new secrets under wider permissions (SF5).
*Why:* each of SF1 to SF5 is a self-inflicted operational trap (sticky missing secrets, misleading timeouts, wedged dev lockfiles after a crash, silent value reversion after restart, and leaked dev permissions).
*Cost:* repeated failed constructions referencing an absent secret ask the store again; a process paused for more than 30 s while holding the dev lockfile could have its lock broken by another process.

**Recommended production form.** The cloud's secrets adapter with `credentials` omitted, which uses
the platform's own identity (on Cloud Run, the function's service account). Every other credential
is then a `secret()`, and no credential exists in the config or the environment. Operators who want
no round trip can mount secrets as environment variables and write `env()`. `env()` is not a second
store: it is read-only, and the single store is about where writes go.

### Rejected alternatives

| Alternative | Why rejected |
| :-- | :-- |
| **`secret.json()` or sniffing a value's first character** | Ambiguous. JSON decoding is declared per option in the descriptor (REF-3). |
| **Several secrets providers** | A write would have no defensible target. `env()` covers read-only platform secrets. |
| **Baking resolved secrets into the build** | The artifact would be a credential. `inline()` is the explicit, warned version of this, for operators who accept the trade. |
| **TTL-based live rotation, a reload socket** | SD7. |

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| SF1 | *History.* **A secret set after the first failed read is not seen until the process restarts** (REF-5). A missing key is cached: the construction that failed is retried on the next call, but the retry reads the cached absence and fails with `secrets/missing` again without asking the store. The text before 2026-11-26 said the rejection was not cached, so the next call retried; the code's comment calls caching the absence deliberate (SD7). A timeout or an error is retried against the store. Found by LS3 (D23). | fixed, RFC-0061 (`5b69234a`) |
| SF2 | *History.* **A slow store construction counts against the first secret's timeout** (REF-4). The deadline covers constructing the secrets store as well as `getSecret`, so a store slow to construct fails the first provider with `provider/secret-unavailable`, naming a secret the store was never asked for. Found by LS3 (D24). | fixed, RFC-0061 (`5b69234a`) |
| SF3 | *History.* **A lock file left by a crashed process blocks every later claim** (DST-6). The lock is never broken: each `setSecretIfAbsent` fails after 5 s with `secrets-env/lock-timeout` until someone removes the file. Found by LS3 (D25). | fixed, RFC-0061 (`5b69234a`) |
| SF4 | *History.* **A key written twice in the development file keeps its old value after a restart** (DST-7). A write replaces the first line holding the key, and a read takes the last, so in a file edited by hand to hold `KEY=` twice, `setSecret` and a rotation take effect only in the writing instance. Found reading the code, 2026-11-26. | fixed, RFC-0061 (`5b69234a`) |
| SF5 | *History.* **An existing development file keeps its permissions** (DST-3). Mode `0600` applies only when the file is created; a file created by hand with wider permissions stays readable by others. Found by LS3 (D25). | fixed, RFC-0061 (`5b69234a`) |

### History

*History.* Before the 2026-09 redesign, `SecretReference` was declared and never resolved (KF16),
and the development store resolved `.env` against `cwd` (KF11). RFC-0004 added resolution in the
host and RFC-0006 ported the development store to `.genoacms/secrets.env`. This text was split out
of `configuration.md` on 2026-10-02 and restructured under the Spec Workflow on 2026-11-26 (SS1);
D5 became SD5, and U3 and U11 SU3 and SU11.

### Verification

- **SS1, drift audit and Specification from the code, at `f18f6205`, 2026-11-26.** The Specification was written from `packages/config/src/references.ts`, `src/host/` and `packages/adapter-secrets-env/src/`. LS3 (`cli.md`) had audited the earlier text at `9f43931`; its D23 to D25 are SF1 to SF3 and SF5. No falsification audit of these statements has run.
- **SS2, falsification audit of REF-4, REF-5, DST-3, DST-6, DST-7, `configuration.md` LDR-1, LDR-2, LDR-9, LDR-14, `build.md` BLD-1, BLD-2, and `cli.md` CLI-5, CLI-7, CLI-10 as RFC-0061 changed them (`5b69234a`), 2026-12-12.** Run by a fresh agent on another model family that wrote none of the code, with 37 targeted mutations (28 killed, 0 equivalent, 9 test gaps, 0 code defects). Closed all 9 surviving gaps in `a3d92c4f`: stale-fetch identity guard after `clear()` (`host.test.ts`), 30 s non-stale lock boundary, exact `lock-timeout` error text, and `ino`/`mtimeMs` restore interleavings (`adapter-secrets-env/src/runtime.test.js`), missing-stanza isolation and `+0` acceptance (`loader.test.ts`), and `forbidInline`/`silentInline` forwarding in `packages/core/vite.config.ts` (`packages/core/src/vite.config.test.ts`).

## Specification

### References

#### REF-1 · The three references

`secret(key)` returns `{ $secret: key }`, and throws the error of REF-8 for a key outside the
portable rule. `env(variable)` returns `{ $env: variable }`, and throws
`config/invalid-env-reference: env() needs a variable name` for an empty name. `inline(value)`
returns `{ $inline: value }`. A value is a reference only when it is a plain object with exactly one
own key: `$secret` holding a string, `$env` holding a string, or `$inline` holding anything.

- Test: `packages/config/src/references.test.ts`
- Level: unit

#### REF-2 · Resolving a provider's options

When the host constructs a provider, it resolves each option the descriptor lists in
`secretOptions`, and copies every other option unchanged. An `inline()` option resolves to its value,
never decoded. An `env()` option resolves to the variable of the host's environment, or fails with
`secrets/env-missing: <path> reads <variable>, which is not set`. A `secret()` option resolves to the
store's `getSecret(key)`, or fails, when that is `undefined`, with `secrets/missing: <path> points
at '<key>', which the configured secret store does not hold. Set it before starting GenoaCMS.`,
which REF-9 extends under an instance prefix. A listed option present without a reference fails
with `config/bare-secret: <path> is a credential field and holds no reference`. `<path>` is
`<service>.providers.<name>.options.<option>`. The options of one provider are resolved
concurrently.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### REF-3 · JSON credentials

An option listed as `'json'` is parsed as JSON after a `secret()` or `env()` reference is read; one
listed as `'string'` is passed as read. A value that does not parse fails with
`secrets/invalid-json: <path> is declared JSON and is not valid JSON`, which holds neither the value
nor the parser's message.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### REF-4 · A bounded wait for the store

Constructing the secrets store for a `secret()` reference is bounded by the host's `secretTimeoutMs`;
when the bound passes first, construction fails with `provider/secrets-unavailable: secrets store
did not initialize within <ms> ms`. Once the store is constructed, each `getSecret` call for a
`secret()` reference has its own `secretTimeoutMs` bound; when that bound passes first, the
construction fails with `provider/secret-unavailable: <path> → <key>: no answer within <ms> ms`.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### REF-5 · One read per secret

Within one host, each secret key that resolves to a value is read from the store once: concurrent
and later resolutions of that key, by any provider, share the first read until `close()` (HST-7).
Concurrent callers for a missing key share the in-flight read, but a read that resolves to
`undefined`, rejects or times out is not cached, so the next resolution reads from the store again.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### REF-6 · No value in an error

No error of the loader or the host holds a resolved value or an option's value. They name config
paths, provider names, variable names and secret keys.

- Test: `packages/config/src/host/host.test.ts` (unverified: the loader's messages, which LDR-15 states and no test checks against a credential)
- Level: unit

### The secrets provider

#### REF-7 · The store is constructed from env() and inline() only

`host.secrets()` constructs the one provider of `secrets.providers`, once per host as HST-2 states,
with no resources. It fails with `secrets/provider-count: exactly one secrets provider is allowed,
found <n>` when there is not exactly one, and with `config/bootstrap-secret: the secrets provider
cannot be configured with secret()` when one of its listed options is a `secret()` reference,
without asking any store.

- Test: `packages/config/src/host/host.test.ts`
- Level: unit

#### REF-8 · The portable secret key

A secret key matches `^[A-Za-z_][A-Za-z0-9_]*$`: the names every supported store and an environment
variable accept. `@genoacms/contracts/secrets` exports the pattern as `SECRET_KEY_PATTERN`,
`isValidSecretKey(key)`, and `assertValidSecretKey(key)`, which throws `invalid-secret-key: '<key>'
must match ^[A-Za-z_][A-Za-z0-9_]*$` and never normalizes a key.

- Test: `packages/contracts/src/secrets.test.js`
- Level: unit

#### REF-9 · An instance prefix

When the config sets `secrets.prefix` to `<prefix>`, the store that `host.secrets()`
returns calls its adapter with `<prefix>__<key>` wherever its caller passes `<key>`, in
`getSecret`, `setSecret`, `setSecretIfAbsent` and `deleteSecret`, and the value passes
unchanged. Each call resolves to what the adapter's call resolves to, and rejects with what it rejects
with. A `secret()` reference resolves through that store (REF-2), and its `secrets/missing` message
then ends `It is stored as '<prefix>__<key>'.` Without `secrets.prefix`, each key reaches the
adapter as given. An `env()` reference is never prefixed. For any two prefixes that differ, no
pair of keys gives the same stored name.

- Test: `packages/config/src/host/prefixedStore.test.ts`, `packages/config/src/host/host.test.ts`, `packages/core/e2e/signIn.test.ts`
- Level: unit, e2e

### The development store

#### DST-1 · Its descriptor

`@genoacms/adapter-secrets-env` is a secrets adapter whose runtime is
`@genoacms/adapter-secrets-env/runtime`. It is `developmentOnly`, so a production build refuses it
(LDR-13). Its one option is `path`, a non-empty string; its validation gives `unknown option
'<key>'` for any other key and `path must be a non-empty string` for another `path`.

- Test: `packages/adapter-secrets-env/src/descriptor.test.js`
- Level: unit

#### DST-2 · It needs the project

Its runtime fails to construct without `projectRoot` in the context, which a production artifact
lacks, with `secrets-env/no-project-root: this adapter is for development only; configure a secret
manager for deployment`.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

#### DST-3 · Its file

The store is the file at `path`, default `.genoacms/secrets.env`, resolved against the project root.
A read of a missing file reads as empty. A write creates the file with mode `0600`, and its
directory with mode `0700`, when they do not exist, and tightens an existing file's mode to `0600`
before writing its new content so wider permissions do not persist.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

#### DST-4 · What a read sees

`getSecret(key)` answers from the store's own writes first: the value it last wrote, or `undefined`
after it deleted the key. For a key it has not written or deleted, it answers the process
environment's variable when one is set, and otherwise reads the file afresh, so another process's
write is seen. The store never writes the process environment.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

#### DST-5 · Writes and deletions

`setSecret(key, value)` writes the key to the file and resolves to `true`. `deleteSecret(key)` removes
every line of the key from the file and resolves to `true` when the key was in the file, in the
store's own writes or in the environment, and to `false` otherwise; the key then reads as absent in
this store. Writes of one store run one at a time, so concurrent writes lose none.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit

#### DST-6 · Claims across processes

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

#### DST-7 · The file's format

The file holds `KEY=value` lines, optionally prefixed with `export `, with keys of the portable rule
(REF-8). It is read with a leading byte-order mark dropped and CRLF or lone CR line ends read as LF;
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

#### DST-8 · Keys in every method

Every method of the store refuses a key outside the portable rule with the error of REF-8, before
reading or writing anything.

- Test: `packages/adapter-secrets-env/src/runtime.test.js`
- Level: unit
