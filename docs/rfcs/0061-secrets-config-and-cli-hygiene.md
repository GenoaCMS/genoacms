---
type: rfc
number: 61
title: Secrets, config loader, and CLI hygiene
status: auditing
commits: [5b69234a, a3d92c4f]
audit: [SS2]
depends: []
architecture: [architecture/secrets.md, architecture/configuration.md, architecture/build.md, architecture/cli.md]
changes: [REF-4 compatible, REF-5 compatible, DST-3 compatible, DST-6 compatible, DST-7 compatible, LDR-1 breaking, LDR-2 breaking, LDR-9 breaking, LDR-14 compatible, BLD-1 compatible, BLD-2 compatible, CLI-5 compatible, CLI-7 compatible, CLI-10 compatible]
commit-subject: "fix(config,adapter-secrets-env,cli): fix secrets caching/locks/file hygiene, config loader checks, and CLI database lifecycle (RFC-0061)"
---

# RFC-0061: Secrets, config loader, and CLI hygiene

## Summary

Closes 10 open findings across secrets (`SF1`–`SF5`, clearing `docs/architecture/secrets.md`),
configuration loading (`KF29`–`KF31`, clearing `docs/architecture/configuration.md`), and the CLI
(`LF17`–`LF18` in `docs/architecture/cli.md`):

1. **Secrets host resolution (`SF1`, `SF2`).**
   - `SecretCache` (`packages/config/src/host/secretCache.ts`) stops caching `undefined` (missing)
     results: concurrent callers still coalesce on an in-flight read, resolved strings stay cached
     until `close()`, and an `undefined` resolution evicts itself on settle so a secret added later
     is seen without restarting (`SF1`, `REF-5`).
   - `readSecret` (`packages/config/src/host/resolve.ts`) bounds `deps.secrets()` construction with
     its own `secretTimeoutMs` deadline failing with `provider/secrets-unavailable: secrets store
     did not initialize within <ms> ms`, and then bounds `store.getSecret(key)` with a separate
     `secretTimeoutMs` deadline failing with `provider/secret-unavailable: <path> → <key>: no answer
     within <ms> ms` (`SF2`, `REF-4`). Slow store construction neither consumes a secret's read
     budget nor wedges startup indefinitely.
2. **Development secrets store (`SF3`, `SF4`, `SF5`).**
   - `acquireLock` / `releaseLock` (`packages/adapter-secrets-env/src/runtime.js`) write a unique
     per-claim token (`${process.pid}:${randomUUID()}`) into `<path>.lock`. A lock file whose
     `mtime` is at least `30_000` ms old is treated as stale: a waiter records `(ino, mtimeMs)`,
     atomically renames `<path>.lock` to a unique sibling, re-`stat`s the renamed sibling and
     compares `(ino, mtimeMs)` (restoring via `link` if a concurrent waiter already replaced the
     lock with a fresh one!), and unlinks the sibling only when confirmed stale. `releaseLock`
     unlinks `<path>.lock` only when its content still matches the caller's own token (`SF3`,
     `DST-6`).
   - `upsertEntry` (`packages/adapter-secrets-env/src/envFile.js`) replaces the first matching line
     for `key` and removes all subsequent duplicate lines for `key`, so writes and reads agree after
     restart (`SF4`, `DST-7`).
   - `writeEnvFile` (`packages/adapter-secrets-env/src/runtime.js`) tightens an existing file's
     permissions to `0600` (`chmod(envPath, 0o600)`, ignoring `ENOENT`) *before* writing the new
     content, and still passes `mode: 0o600` on creation so a pre-existing file never briefly holds
     newly written secrets under wider permissions (`SF5`, `DST-3`).
3. **Config loader rules and Vite build integration (`KF29`, `KF30`, `KF31`).**
   - Reject missing or empty `secrets.providers` (`config/secrets-provider-count`, `exactly one
     provider is allowed, found 0`), and add `missingProviders` to `RULES` (right after
     `missingStanzas`) rejecting missing or empty `authentication.providers` and
     `languages.providers` (`config/missing-providers`, `at least one provider is required`)
     (`KF29`, `LDR-1`, `LDR-9`). Update `packages/cli/e2e/publishedPackages.test.js` fixture and
     `packages/docs/src/routes/guide/config/services/+page.md` error code table.
   - Reject `-0` (`Object.is(value, -0)` → `is -0, which JSON cannot represent`) and own
     symbol-keyed properties on plain objects and arrays (`has a symbol key, which JSON cannot
     represent`) in `LDR-2` (`KF30`).
   - Add `GENOA_NO_INLINE` (`'1'` → `forbidInline: true`) and `GENOA_SILENT_INLINE` (`'1'` →
     `silentInline: true`) to `GenoaEnvironment` / `readGenoaEnvironment`, forward both from CLI
     `build` (`genoaEnvironment`) into Vite, forward both through `resolveKitTarget` and the
     `genoa()` Vite plugin to `loadConfig`, and let CLI's own `loadConfig` print each production
     `config/inline` warning once while Vite and SvelteKit's build workers suppress duplicates via
     `GENOA_SILENT_INLINE=1` (`KF31`, `LDR-14`, `BLD-1`, `BLD-2`, `CLI-5`, `CLI-7`).
4. **CLI `database` command (`LF17`, `LF18`).**
   - Move `await host.storageForBucket(host.defaultBucket)` inside the `try / finally` block that
     closes `host`, so a failure opening storage still closes the host (`LF17`, `CLI-10`).
   - Handle `@clack/prompts` `isCancel(...)` on both the mode menu (exit cleanly) and the collection
     menu (return without calling `deleteObject`), and loop back to the mode menu after deleting a
     collection or choosing `add` (`LF18`, `CLI-10`).

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/config/src/host/secretCache.ts` | Evict cache entry when `fetching` resolves to `undefined` (in addition to rejections) (`SF1`) |
| `packages/config/src/host/resolve.ts` | Bound `deps.secrets()` construction with `withTimeout(..., deps.timeoutMs, () => new HostError('provider/secrets-unavailable', ...))`, then bound `store.getSecret(key)` separately with `provider/secret-unavailable` (`SF2`) |
| `packages/config/src/host/host.test.ts` | Update `REF-5` test to assert missing secrets are retried (not cached), and add `REF-4` tests for slow-but-within-limit store construction succeeding and hung store construction failing with `provider/secrets-unavailable` |
| `packages/adapter-secrets-env/src/envFile.js` | Update `upsertEntry` to replace the first line of `key` and drop all later lines of `key` (`SF4`) |
| `packages/adapter-secrets-env/src/envFile.test.js` | Add `DST-7` test verifying `upsertEntry` removes duplicate lines for `key` while keeping comments/order |
| `packages/adapter-secrets-env/src/runtime.js` | Pre-write `chmod(envPath, FILE_MODE)` (ignoring `ENOENT`) in `writeEnvFile` (`SF5`); token-owned lockfile with `ino`+`mtimeMs` verified stale-lock break and ownership-checked `releaseLock` (`SF3`) |
| `packages/adapter-secrets-env/src/runtime.test.js` | Add `DST-3` test for tightening an existing `0644` file to `0600` on write, and `DST-6` tests for breaking a stale lock, refusing to steal a freshly replaced lock (interleaving test), and ownership-checked release |
| `packages/config/src/load/rules.ts` | Add `missingProviders` rule right after `missingStanzas` (`LDR-1`), tighten `secretsProviderCount` when `secrets.providers` is missing (`LDR-9`), and reject `-0` and own symbol keys on objects and arrays (`LDR-2`) |
| `packages/config/src/environment.ts` | Read `GENOA_NO_INLINE` (`'1'` → `forbidInline: true`, unset/empty → omitted, any other value throws `genoa/invalid-flag`) (`KF31`, `BLD-1`) |
| `packages/config/src/environment.test.ts` | Unit tests for `GENOA_NO_INLINE` (`BLD-1`) |
| `packages/config/src/load/kit.ts` | Accept optional `forbidInline?: boolean` on `KitAdapterRequest` and forward to `loadConfig` (`BLD-2`) |
| `packages/config/src/load/kit.test.ts` | Unit test verifying `resolveKitTarget` forwards `forbidInline` to `loadConfig` (`BLD-2`) |
| `packages/config/src/vite/index.ts` | Forward `forbidInline: environment.forbidInline` from `readGenoaEnvironment` to `loadConfig` (`KF31`, `LDR-14`) |
| `packages/config/src/vite/plugin.test.ts` | Unit test verifying `genoa()` respects `GENOA_NO_INLINE=1` in production mode (`LDR-14`, `BLD-1`) |
| `packages/config/src/load/loader.test.ts` | Unit tests for `KF29` (empty `secrets`/`authentication`/`languages` stanzas) and `KF30` (`-0` and symbol-keyed properties on objects and arrays) |
| `packages/core/vite.config.ts` | Forward `forbidInline` from `readGenoaEnvironment('development')` to `resolveKitTarget` (`KF31`) |
| `packages/cli/src/environment.js` | Accept optional `noInline?: boolean` and set `GENOA_NO_INLINE: '1'` only when `noInline === true` (`CLI-5`) |
| `packages/cli/src/environment.test.js` | Unit tests for `noInline` / `GENOA_NO_INLINE` (`CLI-5`) |
| `packages/cli/src/build.js` | Pass `onWarning: () => {}` to CLI's `loadConfig` call and pass `noInline` to `genoaEnvironment` (`KF31`, `CLI-7`) |
| `packages/cli/src/build.test.js` | Update `CLI-7` test assertions for `onWarning` suppression and `GENOA_NO_INLINE: '1'` propagation |
| `packages/cli/src/database.js` | Move `storageForBucket` inside `try / finally` closing `host` (`LF17`); handle `isCancel` on both menus and loop after deletion (`LF18`) |
| `packages/cli/src/database.test.js` | Update existing tests to supply `'exit'` after `'delete'` and add `CLI-10` tests for `storageForBucket` failure closing host, cancelling mode menu, cancelling collection menu, and returning to menu after deletion |
| `packages/cli/e2e/publishedPackages.test.js` | Populate `languages: { providers: { ts: languageProvider('@genoacms/language-adapter-ts', {}) } }` and include `@genoacms/language-adapter-ts` in `INSTALLED` so `CLI-21` passes under `KF29` |
| `packages/cli/README.md`, `packages/config/README.md`, `packages/docs/src/routes/guide/config/services/+page.md`, `packages/docs/src/routes/reference/config/+page.md` | Document `config/missing-providers` error code and `GENOA_NO_INLINE` environment variable |

## Specification

### Normative statement changes

#### REF-4 · A bounded wait for the store (`docs/architecture/secrets.md`)

Constructing the secrets store for a `secret()` reference is bounded by the host's `secretTimeoutMs`;
when the bound passes first, construction fails with `provider/secrets-unavailable: secrets store
did not initialize within <ms> ms`. Once the store is constructed, each `getSecret` call for a
`secret()` reference has its own `secretTimeoutMs` bound; when that bound passes first, the
construction fails with `provider/secret-unavailable: <path> → <key>: no answer within <ms> ms`.

#### REF-5 · One read per secret (`docs/architecture/secrets.md`)

Within one host, each secret key that resolves to a value is read from the store once: concurrent
and later resolutions of that key, by any provider, share the first read until `close()` (HST-7).
Concurrent callers for a missing key share the in-flight read, but a read that resolves to
`undefined`, rejects or times out is not cached, so the next resolution reads from the store again.

#### DST-3 · Its file (`docs/architecture/secrets.md`)

The store is the file at `path`, default `.genoacms/secrets.env`, resolved against the project root.
A read of a missing file reads as empty. A write creates the file with mode `0600`, and its
directory with mode `0700`, when they do not exist, and tightens an existing file's mode to `0600`
before writing its new content so wider permissions do not persist.

#### DST-6 · Claims across processes (`docs/architecture/secrets.md`)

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

#### DST-7 · The file's format (`docs/architecture/secrets.md`)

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

#### LDR-1 · Stanzas and provider entries (`docs/architecture/configuration.md`)

`authentication`, `database`, `storage`, `secrets`, `languages`, `authorization` and `security` are
plain objects, or the issue `config/missing-stanza` at the stanza's name reads `is required and must
be an object`. When `authentication` is a plain object, `authentication.providers` is a plain object
with at least one key, or `config/missing-providers` at `authentication.providers` reads `at least
one provider is required`; the same holds for `languages.providers` when `languages` is a plain
object. A provider entry is `{ adapter: <non-empty string>, options: <plain object> }`, or the issue
`config/invalid-provider-entry` at its path reads `must be { adapter: '<descriptor specifier>',
options: { … } }`.

#### LDR-2 · Data only (`docs/architecture/configuration.md`)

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

#### LDR-9 · One secrets store (`docs/architecture/configuration.md`)

When `secrets` is a plain object, `secrets.providers` is a plain object with exactly one key, or the
issue `config/secrets-provider-count` at `secrets.providers` reads `exactly one provider is allowed,
found <n>` (`0` when `secrets.providers` is absent or not a plain object).

#### LDR-14 · Inline values in production (`docs/architecture/configuration.md`)

In `production` mode, each `inline()` reference outside the `deployment` stanza is reported at its
path as `is inline: this value is written into the build`: as the warning `config/inline`, or, with
`forbidInline`, as the error `config/inline-forbidden`. In `development` mode, and under
`deployment`, an `inline()` reference is neither. `genoa build` prints each warning once during its
own `loadConfig` check and passes `GENOA_SILENT_INLINE=1` into Vite so Vite and SvelteKit's build
workers suppress duplicate inline warnings, and passes `GENOA_NO_INLINE=1` when `--no-inline` is set
so Vite also refuses inline values.

#### BLD-1 · The facts Vite receives (`docs/architecture/build.md`)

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

#### BLD-2 · The SvelteKit adapter and origin (`docs/architecture/build.md`)

`resolveKitTarget({ root, file?, mode, target?, forbidInline?, silentInline? })` loads the config
(LDR-18), forwarding `forbidInline` and (when `silentInline` is `true`) `onWarning: () => {}` to
`loadConfig`. When it declares no deployment target, it returns neither an adapter nor an origin, or
fails with `config/no-deployment-target` when a target was requested. Otherwise the target is the
requested one, else `deployment.default`, else the first key of `deployment.targets`; an undeclared
one fails as CLI-7 states. It loads the target's descriptor from the project (LDR-16) and returns
the SvelteKit adapter its `svelteKitAdapter()` loader's factory makes from
`svelteKitOptions(options, { outDir: <root>/.genoacms/build })`, or from `{}` without
`svelteKitOptions`, and the origin `origin(options)` returns, or none. Both receive the target's
options unresolved. Core's `vite.config.ts` passes `forbidInline` and `silentInline` from
`readGenoaEnvironment` to `resolveKitTarget`, and passes the origin to SvelteKit as `paths.origin`.

#### CLI-5 · Environment for Vite (`docs/architecture/cli.md`)

`dev`, `build` and `rotate-root` hand Vite `GENOA_PROJECT` (the root) and `GENOA_MODE`, plus
`GENOA_CONFIG` (the resolved `--config`) only when `--config` is given, `GENOA_TARGET` and
`GENOA_SILENT_INLINE=1` only for `build`, and `GENOA_NO_INLINE=1` only for `build` with `--no-inline`;
an unset value is never an empty string (`build.md` PD7). No `GENOA_*` variable of the CLI's own
environment reaches Vite: those it does not set are removed (LF12). Vite runs from core's own
installation, with core as its working directory; a non-zero exit fails with
`cli/vite-failed: vite <arguments> exited with <code>`.

#### CLI-7 · build (`docs/architecture/cli.md`)

Loads the config with the mode, printing any production `config/inline` warnings once and refusing
inline values with `--no-inline` (`configuration.md` LDR-14). The target is the positional target,
else `deployment.default`, else the first declared target. A config without targets fails with the
`ConfigError` `config/no-deployment-target`, and an undeclared target with `config/unknown-target`,
whose issue at `deployment.targets` reads `<target> is not a deployment target; known: <names>`. It
runs `vite build` in core with the environment of CLI-5 (passing `GENOA_SILENT_INLINE=1` so Vite and
SvelteKit's build workers do not repeat inline warnings, and `GENOA_NO_INLINE=1` when `--no-inline`
was passed), then writes the artifact's `package.json` into `<root>/.genoacms/build` (`build.md`
PD9), warning about every import the dependency scan cannot see and listing the packages packed into
the artifact.

#### CLI-10 · database (`docs/architecture/cli.md`)

Loads the config, creates the host, and inside `try / finally` (always closing the host even when
opening storage fails) opens the default bucket's storage provider and runs the menu in a loop:
- delete a collection: lists the objects in `.genoacms/databases/<database>/collections/` of that
  bucket, following every page, for each database of the configuration in key order, offers each as
  `<database>/<file name>` plus `Exit`, deletes the one chosen (doing nothing if cancelled via
  `isCancel` or `Exit`), and returns to the mode menu;
- continue: shows the mode menu again;
- exit or prompt cancellation (`isCancel`): ends the loop and closes the host.
Adding a collection is offered but does nothing (LF7) and returns to the mode menu.

### Implementation details

1. **`packages/config/src/host/secretCache.ts`:**
   ```ts
   const fetching = fetch().then(
     value => {
       if (value === undefined && entries.get(key) === fetching) entries.delete(key)
       return value
     },
     error => {
       if (entries.get(key) === fetching) entries.delete(key)
       throw error
     }
   )
   entries.set(key, fetching)
   return await fetching
   ```
2. **`packages/config/src/host/resolve.ts`:**
   ```ts
   async function readSecret (key: string, path: string, deps: ResolveDeps): Promise<string> {
     const store = await withTimeout(
       deps.secrets(),
       deps.timeoutMs,
       () => new HostError('provider/secrets-unavailable', `secrets store did not initialize within ${deps.timeoutMs} ms`)
     )
     const value = await deps.cache.get(key, async () => await withTimeout(
       store.getSecret(key),
       deps.timeoutMs,
       () => new HostError('provider/secret-unavailable', `${path} → ${key}: no answer within ${deps.timeoutMs} ms`)
     ))
     // ...
   }
   ```
3. **`packages/adapter-secrets-env/src/runtime.js`:**
   - Constants: `STALE_LOCK_MS = 30_000`.
   - `writeEnvFile`: call `await ensureDirectory()`, then `try { await chmod(envPath, FILE_MODE) } catch (error) { if (error.code !== 'ENOENT') throw error }`, then `await writeFile(envPath, content, { encoding: 'utf-8', mode: FILE_MODE })`.
   - `acquireLock()` creates `const token = \`${process.pid}:${randomUUID()}\`` and writes `token`
     with `{ flag: 'wx', mode: FILE_MODE }`, returning `token` on success.
   - `tryBreakStaleLock(lockPath)`:
     1. `const before = await stat(lockPath)` (return on `ENOENT`).
     2. If `Date.now() - before.mtimeMs < STALE_LOCK_MS`, return.
     3. `const stalePath = \`${lockPath}.stale.${process.pid}.${randomUUID()}\``
     4. `await rename(lockPath, stalePath)` (return on `ENOENT`).
     5. `const moved = await stat(stalePath)` (return on `ENOENT`).
     6. If `moved.ino !== before.ino || moved.mtimeMs !== before.mtimeMs`: a concurrent waiter
        already replaced the lock between `stat` and `rename`! Restore with
        `try { await link(stalePath, lockPath) } catch (e) { if (e.code !== 'EEXIST') throw e }`,
        then `await unlink(stalePath)` (ignoring `ENOENT`), and return.
     7. Otherwise `await unlink(stalePath)` (ignoring `ENOENT`).
   - `releaseLock(token)`:
     1. Read `lockPath` (`utf-8`); on `ENOENT`, return.
     2. Only if the read content equals `token`, call `await unlink(lockPath)` (ignoring `ENOENT`).
4. **`packages/config/src/load/rules.ts`:**
   - `const REQUIRED_PROVIDER_STANZAS = ['authentication', 'languages'] as const`
   - New rule `missingProviders (ctx: RuleContext): ConfigIssue[]`:
     ```ts
     function missingProviders (ctx: RuleContext): ConfigIssue[] {
       return REQUIRED_PROVIDER_STANZAS.flatMap(stanza => {
         if (!isPlainObject(ctx.config[stanza])) return []
         const providers = recordAt(ctx.config, stanza, 'providers')
         if (providers !== undefined && Object.keys(providers).length > 0) return []
         return [issue('config/missing-providers', `${stanza}.providers`, 'at least one provider is required')]
       })
     }
     ```
   - `RULES` order: `[missingStanzas, missingProviders, invalidProviderEntries, unserializableValues, ...]`
     (keeping `LDR-1` rules together before `LDR-2`!).
   - `secretsProviderCount`: when `isPlainObject(ctx.config.secrets)`, compute `count = providers ===
     undefined ? 0 : Object.keys(providers).length`; emit `config/secrets-provider-count` if
     `count !== 1`.
   - `unserializableValues`: walk arrays and plain objects, emitting `config/not-serializable` for
     `serializationProblem(value) !== undefined` (including `Object.is(value, -0)`) AND for each
     symbol in `Object.getOwnPropertySymbols(value)` on both plain objects and arrays.

## Non-goals

- Do not implement "Add a collection" in `genoa database` (`LF7` remains open/undecided).
- Do not change `secrets.prefix` format or host prefixing (`REF-9`, `LDR-22`).
- Do not change live secret rotation semantics for already-resolved string values (`SD7`).

## Tests

- `packages/config/src/host/host.test.ts` (unit) › `REF-5: a missing secret is not cached and a later resolution sees a secret added afterwards` & `REF-4: slow store construction does not consume secretTimeoutMs while a hung store fails with provider/secrets-unavailable`.
- `packages/adapter-secrets-env/src/runtime.test.js` (unit) › `DST-3: writing tightens permissions of an existing file to 0600 before writing`.
- `packages/adapter-secrets-env/src/runtime.test.js` (unit) › `DST-6: expires a stale lock, refuses to steal a concurrently replaced fresh lock, and only releases its own token`: includes a test forcing the stale-check → replacement interleaving and confirming `releaseLock` does not unlink a lock owned by another token.
- `packages/adapter-secrets-env/src/envFile.test.js` (unit) › `DST-7: upsertEntry replaces the first occurrence and drops later duplicate keys`.
- `packages/config/src/load/loader.test.ts` (unit) › `LDR-1, LDR-9: empty secrets, authentication, and languages stanzas are refused` & `LDR-2: -0 and own symbol-keyed properties on objects and arrays are refused as not serializable`.
- `packages/config/src/environment.test.ts` (unit) › `BLD-1: GENOA_NO_INLINE and GENOA_SILENT_INLINE set forbidInline and silentInline when 1 and reject other non-empty values`.
- `packages/config/src/load/kit.test.ts` (unit) › `BLD-2: resolveKitTarget forwards forbidInline and silentInline to loadConfig`.
- `packages/config/src/vite/plugin.test.ts` (unit) › `LDR-14, BLD-1: genoa plugin refuses inline credentials when GENOA_NO_INLINE=1 and suppresses inline warnings when GENOA_SILENT_INLINE=1`.
- `packages/cli/src/environment.test.js` (unit) › `CLI-5: genoaEnvironment sets GENOA_NO_INLINE only when noInline is true and GENOA_SILENT_INLINE only when silentInline is true`.
- `packages/cli/src/build.test.js` (unit) › `CLI-7, LDR-14: build prints inline warnings once on its own load and forwards GENOA_SILENT_INLINE=1 (and GENOA_NO_INLINE=1 with --no-inline)`.
- `packages/cli/src/database.test.js` (unit) › `CLI-10: closes the host when storageForBucket rejects, handles cancellation on mode and collection menus, and returns to menu after deletion`.

## Steps

1. Baseline: run unit tests for `config`, `adapter-secrets-env`, `cli`, and `core`.
2. Write/update tests from §Tests, then implement changes in `adapter-secrets-env`, `config`, `core/vite.config.ts`, `cli`, and docs (`README` / guide pages).
3. Run §Verification (`config`, `adapter-secrets-env`, `cli`, `core`, `docs:check`).
4. Update architecture docs (`secrets.md`, `configuration.md`, `build.md`, `cli.md` current statements and `SF1`–`SF5`, `KF29`–`KF31`, `LF17`–`LF18` fixed) and set RFC status to `auditing` with `commits`.
5. Run cross-provider falsification audit, fix any findings, record audit entry, and mark `implemented`.

## Verification

```bash
pnpm --filter @genoacms/adapter-secrets-env run test
# passes including DST-3, DST-6, DST-7 tests
pnpm --filter @genoacms/config run build && pnpm --filter @genoacms/config run test
# builds and passes including REF-4, REF-5, LDR-1, LDR-2, LDR-9, LDR-14, BLD-1, BLD-2 tests
pnpm --filter @genoacms/cli run test
# passes including CLI-5, CLI-7, CLI-10 tests
pnpm --filter @genoacms/core run test:unit
# passes
node docs/tools/map.mjs docs && node docs/tools/check-docs.mjs docs
# 0 error(s), 0 warning(s)
```

A falsification audit of `REF-4`, `REF-5`, `DST-3`, `DST-6`, `DST-7`, `LDR-1`, `LDR-2`, `LDR-9`,
`LDR-14`, `BLD-1`, `BLD-2`, `CLI-5`, `CLI-7`, and `CLI-10` by an agent from a different model family
that did not write the code, recorded in Verification and named in `audit`.

## Critique

**Pros**
- Clears every remaining open finding in `docs/architecture/secrets.md` (`SF1`–`SF5`) and
  `docs/architecture/configuration.md` (`KF29`–`KF31`), plus both lifecycle/cancellation bugs in
  `genoa database` (`LF17`–`LF18`).
- Separates store construction and secret read deadlines while keeping both bounded, so a hung
  secrets store fails cleanly with `provider/secrets-unavailable` instead of wedging startup or
  blaming an unrelated secret key.
- Token-owned lockfile recovery (`stat` → `rename` → `ino`/`mtimeMs` check with `link` restore +
  token-verified `releaseLock`) prevents stealing a freshly acquired lock under concurrent waiters.

**Cons & trade-offs**
- `KF29` and `KF30` are `breaking` loader rule tightenings: previously accepted configs with
  `authentication: {}`, `languages: {}`, `secrets: {}`, `-0`, or symbol-keyed properties now fail
  at load time.
- If `genoa build` fails in `chooseTarget` (before spawning Vite), suppressing CLI warnings means
  any `config/inline` warning is not printed before the `config/unknown-target` error.
- `chmod(0o600)` is POSIX-specific; on Windows, Node's `chmod` does not enforce Unix group/other
  permission bits, though it succeeds without throwing.

**Blindspots & missed edge cases**
- On filesystems without POSIX hard-link support or with coarse `mtime` resolution, restoring a
  raced lock via `link(stalePath, lockPath)` could fall back to a brief lockless window if `link`
  throws `EPERM`/`ENOTSUP` (acceptable for a local development-only store; handle `EEXIST` cleanly).
- A legitimate holder suspended by the OS (e.g., laptop sleep) for more than 30 s while holding
  `.lock` could have its lock broken by another process; token-checked `releaseLock` ensures the
  waking holder never deletes the new holder's lock.
- Tightening `writeEnvFile` with pre-write `chmod` still relies on POSIX `umask`/`mode: 0o600` for
  newly created files.
