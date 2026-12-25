---
type: background
---

# Secret references and the secrets provider: background

Why [`secrets.md`](secrets.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-5

**Secrets are typed references, resolved by the host just before construction.**
`secret('KEY')`, `env('VAR')` and `inline(value)` are the only ways to fill a credential option.
Each adapter's option types say which fields are credentials, and its descriptor says the same at
runtime (`secretOptions`). The secrets provider's own options admit `env()` and `inline()` only:
the bootstrap rule, stated by the type (CONTRACT.D-16), by the loader (CONFIG.LOADER-7) and by the host (REFERENCE-7).
*Why:* a credential then exists in one form the loader can check and the host can resolve, never as
a bare value someone has to recognize.
*Cost:* the first use of each provider costs a secret round trip at cold start, unless `env()` or
the platform's own identity is used. A secret several providers use is fetched once, but its
timeout fails every provider waiting on it at the same moment, which reads as correlated failures
in the logs.

### D-6

**Resolved values are held in three places only.** The adapter's closure after `create`, the
host's per-process cache, keyed by secret name, and the options object passed to `create`. A value
is never held in the manifest (except `inline()`), in the Vite module graph, or in an error message
(REFERENCE-6). The signing seeds and the registry sequence, which core reads through `host.secrets()`
directly ([`signing.md`](signing.md)), bypass the cache.
*Why:* every other place a credential lands is a place it can leak from: a build, a log, a
terminal.
*Cost:* an error names the path and the reference, which is less than an operator debugging a
malformed credential would like to see.

### D-7

**Rotation takes effect on restart.** Resolved values are cached for the life of the process.
A constructed client holds its credential whatever the cache does, so rotation means
reconstructing the provider, and the honest unit of that is the process. On serverless platforms the
next cold start reads the new version; a long-running Node server applies it on restart, which every
deploy does.
*Why:* reconstructing live clients under load is a source of bugs, and a reload endpoint is an
attack surface.
*Cost:* no live rotation for secrets that already resolved; a missing key is not cached (D-9).

### D-8

**The host applies the prefix, not the adapters.** `host.secrets()` returns
the configured store wrapped, so that each key its caller names reaches the adapter as
`<prefix>__<key>` (REFERENCE-9). Core's own names, such as `GENOACMS_ROOT_KEY_SEED`
([`signing.md`](signing.md)), and the config's `secret()` keys keep their spelling; only the stored
name changes. The prefix has no `__` and ends in a letter or a digit (CONFIG.LOADER-22), so the stored name
determines its prefix, and two instances of different prefixes never name the same secret.
*Why:* one place applies it, for every store, the third-party ones included, and the adapters'
contracts ([`adapter-gcp/secrets.md`](adapter-gcp/secrets.md),
[`adapter-aws/secrets.md`](adapter-aws/secrets.md)) keep taking a key verbatim. A config copied to
another instance changes in one line.
*Cost:* whatever reaches the store without the host, a cloud console, a script or a consumer
reading the key manifest's mark (`signing.md` SIGNING.VERIFY-2), must write the prefixed name. An instance
without a prefix still shares names with any `secret()` key that contains `__`.

### D-9

**Missing secrets are not cached, store construction has its own deadline, and the dev store self-heals stale locks, duplicate keys and loose file modes (U-13; F-1 to F-5; REFERENCE-4, REFERENCE-5, DEVSTORE-3, DEVSTORE-6, DEVSTORE-7).**
- `SecretCache` keeps only resolved string values; an `undefined` resolution is evicted once settled (concurrent callers still coalesce on the in-flight read), so a secret provisioned after a failed attempt is seen without restarting the process (F-1).
- `readSecret` bounds `host.secrets()` construction with its own `secretTimeoutMs` deadline failing with `provider/secrets-unavailable: secrets store did not initialize within <ms> ms`, and then bounds `store.getSecret(key)` with a separate `secretTimeoutMs` deadline failing with `provider/secret-unavailable: <path> → <key>: no answer within <ms> ms`, so slow store construction neither consumes a secret's read deadline nor wedges startup indefinitely (F-2).
- `adapter-secrets-env` writes a unique per-claim token into `<path>.lock`. A lock file whose `mtime` is at least 30 s old is treated as stale: a waiter atomically renames it to a unique sibling, re-`stat`s the renamed file to verify its `ino` and `mtimeMs` still match the stale entry (restoring it with `link` if a concurrent waiter already replaced the lock with a fresh one), and unlinks it only when confirmed stale; `releaseLock` unlinks `<path>.lock` only when it still holds the caller's own token (F-3). `upsertEntry` replaces the first occurrence of a key and drops all later duplicate lines so reads and writes agree (F-4). `writeEnvFile` tightens an existing file's permissions to `0600` before writing its content so a pre-existing hand-created file never briefly holds new secrets under wider permissions (F-5).
*Why:* each of F-1 to F-5 is a self-inflicted operational trap (sticky missing secrets, misleading timeouts, wedged dev lockfiles after a crash, silent value reversion after restart, and leaked dev permissions).
*Cost:* repeated failed constructions referencing an absent secret ask the store again; a process paused for more than 30 s while holding the dev lockfile could have its lock broken by another process.

### D-10

**Recommended production form.** The cloud's secrets adapter with `credentials` omitted, which uses
the platform's own identity (on Cloud Run, the function's service account). Every other credential
is then a `secret()`, and no credential exists in the config or the environment. Operators who want
no round trip can mount secrets as environment variables and write `env()`. `env()` is not a second
store: it is read-only, and the single store is about where writes go.

## Author decisions

| # | Decision | Consequence |
| :-- | :-- | :-- |
| U-3 | Inline credentials stay allowed, but only when written explicitly. | `inline()` exists, and a production build warns once per inline field (CONFIG.LOADER-14). |
| U-11 | `packages/core/.env` held the dev instance's signing seeds. The author moved it once, by hand, to `packages/core/.genoacms/secrets.env` when core switched stores. | No path override and no fallback in code. Agents never read or move secret files. |
| U-12 | Several instances share one secrets store, each under a prefix of its own: `secrets.prefix`, joined to a key as `<prefix>__<key>`, applied to every key the host gives the store and never to an `env()` variable. A prefix set on an instance that already holds secrets is not migrated. Decided 2026-11-26, issue #28; RFC-0050. | REFERENCE-9, CONFIG.LOADER-22. An instance that sets or changes its prefix meets an empty store: it mints a new root key, and nothing signed before verifies. |
| U-13 | 2026-12-12: close all five open secrets findings (`F-1` to `F-5`): do not cache missing secret reads, exclude secrets-store construction from the per-secret read timeout, expire stale `.lock` files safely, collapse duplicate keys on rewrite, and tighten existing dev secrets file permissions to `0600` (RFC-0061). | D-9, REFERENCE-4, REFERENCE-5, DEVSTORE-3, DEVSTORE-6, DEVSTORE-7 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* **A secret set after the first failed read is not seen until the process restarts** (REFERENCE-5). A missing key is cached: the construction that failed is retried on the next call, but the retry reads the cached absence and fails with `secrets/missing` again without asking the store. The text before 2026-11-26 said the rejection was not cached, so the next call retried; the code's comment calls caching the absence deliberate (D-7). A timeout or an error is retried against the store. Found by CLI.S-3 (D23). | fixed, RFC-0061 (`5b69234a`) |
| F-2 | *History.* **A slow store construction counts against the first secret's timeout** (REFERENCE-4). The deadline covers constructing the secrets store as well as `getSecret`, so a store slow to construct fails the first provider with `provider/secret-unavailable`, naming a secret the store was never asked for. Found by CLI.S-3 (D24). | fixed, RFC-0061 (`5b69234a`) |
| F-3 | *History.* **A lock file left by a crashed process blocks every later claim** (DEVSTORE-6). The lock is never broken: each `setSecretIfAbsent` fails after 5 s with `secrets-env/lock-timeout` until someone removes the file. Found by CLI.S-3 (D25). | fixed, RFC-0061 (`5b69234a`) |
| F-4 | *History.* **A key written twice in the development file keeps its old value after a restart** (DEVSTORE-7). A write replaces the first line holding the key, and a read takes the last, so in a file edited by hand to hold `KEY=` twice, `setSecret` and a rotation take effect only in the writing instance. Found reading the code, 2026-11-26. | fixed, RFC-0061 (`5b69234a`) |
| F-5 | *History.* **An existing development file keeps its permissions** (DEVSTORE-3). Mode `0600` applies only when the file is created; a file created by hand with wider permissions stays readable by others. Found by CLI.S-3 (D25). | fixed, RFC-0061 (`5b69234a`) |

## Verification

- **S-1, drift audit and Specification from the code, at `f18f6205`, 2026-11-26.** The Specification was written from `packages/config/src/references.ts`, `src/host/` and `packages/adapter-secrets-env/src/`. CLI.S-3 (`cli.md`) had audited the earlier text at `9f43931`; its D23 to D25 are F-1 to F-3 and F-5. No falsification audit of these statements has run.
- **S-2, falsification audit of REFERENCE-4, REFERENCE-5, DEVSTORE-3, DEVSTORE-6, DEVSTORE-7, `configuration.md` CONFIG.LOADER-1, CONFIG.LOADER-2, CONFIG.LOADER-9, CONFIG.LOADER-14, `build.md` BUILD.RUN-1, BUILD.RUN-2, and `cli.md` CLI.COMMAND-5, CLI.COMMAND-7, CLI.COMMAND-10 as RFC-0061 changed them (`5b69234a`), 2026-12-12.** Run by a fresh agent on another model family that wrote none of the code, with 37 targeted mutations (28 killed, 0 equivalent, 9 test gaps, 0 code defects). Closed all 9 surviving gaps in `a3d92c4f`: stale-fetch identity guard after `clear()` (`host.test.ts`), 30 s non-stale lock boundary, exact `lock-timeout` error text, and `ino`/`mtimeMs` restore interleavings (`adapter-secrets-env/src/runtime.test.js`), missing-stanza isolation and `+0` acceptance (`loader.test.ts`), and `forbidInline`/`silentInline` forwarding in `packages/core/vite.config.ts` (`packages/core/src/vite.config.test.ts`).

## History

*History.* Before the 2026-09 redesign, `SecretReference` was declared and never resolved (CONFIG.F-16),
and the development store resolved `.env` against `cwd` (CONFIG.F-11). RFC-0004 added resolution in the
host and RFC-0006 ported the development store to `.genoacms/secrets.env`. This text was split out
of `configuration.md` on 2026-10-02 and restructured under the Spec Workflow on 2026-11-26 (S-1);
D5 became D-5, and U3 and U11 U-3 and U-11.
