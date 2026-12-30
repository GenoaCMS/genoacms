# @genoacms/cli

## 0.5.0

### Minor Changes

- [#81](https://github.com/GenoaCMS/genoacms/pull/81) [`556abbd`](https://github.com/GenoaCMS/genoacms/commit/556abbd315a77339ab474707bd5be1db5e712729) Thanks [@Hejtmus](https://github.com/Hejtmus)! - `languages.providers` is now a list, and each language adapter declares which language it is for. A config of the old form does not load any more: change it.

  ```ts
  // before
  export const languages = {
    providers: {
      typescript: languageProvider("@genoacms/language-adapter-ts", {
        target: "es2020",
      }),
    },
  };

  // after
  export const languages = {
    providers: [
      languageProvider("@genoacms/language-adapter-ts", { target: "es2020" }),
    ],
  };
  ```

  For language adapters: the descriptor needs `language`, such as `'typescript'`. Update the adapter together with `@genoacms/config`.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`da5e755`](https://github.com/GenoaCMS/genoacms/commit/da5e755d7fad00eceb9279eb8671b3b5a6ce4acc) Thanks [@Hejtmus](https://github.com/Hejtmus)! - People set up a passkey from a setup link and sign in with it, so an instance with `authentication.passkeys` needs no other way to sign in. `genoa passkey-link <subject>` makes the link, which works once and for 24 hours. `genoa passkey-reset` ends every passkey, setup link and session signed in with a passkey, and `genoa rotate-root` now does the same. People add and remove their own passkeys in Configuration, and a manager adds a person and makes their setup link in Roles and access.

### Patch Changes

- [#72](https://github.com/GenoaCMS/genoacms/pull/72) [`5dc9854`](https://github.com/GenoaCMS/genoacms/commit/5dc985452f04361f663c0ad080bdbda409b5ec34) Thanks [@Hejtmus](https://github.com/Hejtmus)! - `genoa init` works with pnpm 9 to 12 and with Yarn. In an empty directory it runs `pnpm init` without the option pnpm refuses, and Yarn adds packages with `yarn add`. On pnpm 11 and later it refuses the build scripts of `esbuild` and `protobufjs` in `pnpm-workspace.yaml`, which otherwise fail the install; entries you already have are kept.

- Updated dependencies [[`f2bb81f`](https://github.com/GenoaCMS/genoacms/commit/f2bb81f5ff92a6d170627bca8002fbba1cb85674), [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac), [`ea57a18`](https://github.com/GenoaCMS/genoacms/commit/ea57a18cf4985809e64ba217077608a6f9fa1398), [`556abbd`](https://github.com/GenoaCMS/genoacms/commit/556abbd315a77339ab474707bd5be1db5e712729), [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621), [`f361fcd`](https://github.com/GenoaCMS/genoacms/commit/f361fcdd5cd1f3fe7a5de52628be33606243ad5b)]:
  - @genoacms/config@0.5.0
  - @genoacms/internal@0.5.0

## 0.4.1

### Patch Changes

- Updated dependencies [[`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655), [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741), [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655)]:
  - @genoacms/internal@0.4.0
  - @genoacms/config@0.4.0

## 0.4.0

### Minor Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Human principals are keyed by provider, as `<provider>:<subject>`, in `users.json`, in `authorization.assignments`, in access tokens and in activity entries (RFC-0057). The configuration refuses an authentication provider key equal to `agent` or containing `:`, an assignment naming an unconfigured provider, and an assignment naming an undeclared role. Grant caching follows the live `grantCacheSeconds`, and role and account changes take effect at once in the instance that made them. The unused `config:adapters:manage` permission and the `SuperAdmin` guard are removed. A principal holding only `config:users:manage` can manage accounts and agents.

  Before deploying: delete `.genoacms/authorization/users.json`, or migrate its keys to `<provider>:<subject>`, remove any `config:adapters:manage` grant from `roles.json`, and prefix human assignments in `genoa.config` with their provider key. A `users.json` with bare subjects is quarantined and replaced, and sessions issued before the upgrade are renewed on their next request.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Secrets, configuration and CLI hygiene (RFC-0061). A missing secret is no longer cached, and creating the secrets store and reading a secret each have their own timeout (`provider/secrets-unavailable`, `provider/secret-unavailable`). `.genoacms/secrets.env` gets mode `0600` before anything is written to it, a stale lock is recovered only by the claim that moved it, and a repeated key is written once. `genoa build` prints each inline-configuration warning once and passes `--no-inline` through to the build. `genoa database` closes its host and handles cancel.

  Breaking: the configuration refuses an empty `secrets`, `authentication` or `languages` section, the value `-0`, and symbol-keyed values.

### Patch Changes

- Updated dependencies [[`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee)]:
  - @genoacms/internal@0.3.0
  - @genoacms/config@0.3.0

## 0.3.3

### Patch Changes

- Updated dependencies [[`ab0f382`](https://github.com/GenoaCMS/genoacms/commit/ab0f382117c3451173bbb43a37cd8d501b3e6409), [`dd48346`](https://github.com/GenoaCMS/genoacms/commit/dd4834636e9ff766080b9886528721b9a66ec07a)]:
  - @genoacms/config@0.2.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a)]:
  - @genoacms/config@0.1.0

## 0.3.1

### Patch Changes

- Updated dependencies []:
  - @genoacms/config@0.0.5

## 0.3.0

### Minor Changes

- [#22](https://github.com/GenoaCMS/genoacms/pull/22) [`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The storage contract gains `ObjectNotFoundError`: reading or deleting a missing object rejects with `storage/not-found` on every adapter. A directory's name is `''` or ends in `/`, and other names are refused with `storage/not-a-directory`. Listings page with an opaque `next` token, and core and `genoa database` follow every page. `gzip` is removed from `UploadOptions`. The MinIO adapter now serves any S3-compatible server that honours conditional writes (tested against RustFS), and the conformance suite checks the whole storage contract.

### Patch Changes

- Updated dependencies [[`7f69446`](https://github.com/GenoaCMS/genoacms/commit/7f69446f8509938b2fa6a4e3ee43922ba8461b7e)]:
  - @genoacms/config@0.0.4

## 0.2.0

### Minor Changes

- [#20](https://github.com/GenoaCMS/genoacms/pull/20) [`f52ec2c`](https://github.com/GenoaCMS/genoacms/commit/f52ec2c70591368826ab0b5edf075648b6e41684) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Dynamic collections are defined per database and signed: a definition lives at `.genoacms/databases/<database>/collections/<name>` in the default bucket, is served by that database, and must be a `genoacms.collectionDefinition.v1` envelope signed by the instance's subordinate key and bound to its database and name. One that does not verify is still listed, and opening it fails with `collection/unverifiable`. `.genoacms/collections/` is no longer read, and the collections directories are no longer created. A dynamic definition can no longer replace a collection the configuration declares. `genoa database` lists and deletes in the new directories. The host gains `databaseNamed`. The markdown preview in the editors shows its content as soon as the page is interactive.

### Patch Changes

- Updated dependencies [[`f52ec2c`](https://github.com/GenoaCMS/genoacms/commit/f52ec2c70591368826ab0b5edf075648b6e41684)]:
  - @genoacms/config@0.0.3

## 0.1.0

### Minor Changes

- [#14](https://github.com/GenoaCMS/genoacms/pull/14) [`69f955d`](https://github.com/GenoaCMS/genoacms/commit/69f955d367d23b45a1beae7fb9442264e4ba2d42) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Help, version and guidance (RFC-0028): `-h`/`--help` and `<command> --help` print the usage, `-v`/`--version` the version, `-c` and `-m` are short for `--config` and `--mode`, and `--mode` takes `dev` and `prod`. An unknown command, or no command outside a terminal, fails with the usage instead of opening the menu. A production `build` or `deploy` refused for a development-only adapter names the config it loaded and how to name the production one. An empty `--config` is refused, a failed deploy step says so instead of `Canceled`, and Vite no longer inherits the shell's `GENOA_*` variables. `init`'s AWS suite scaffolds `@genoacms/adapter-aws/secrets`, and `roles` lists the declared roles for an assignment.

### Patch Changes

- [`54b23b1`](https://github.com/GenoaCMS/genoacms/commit/54b23b170d2f39343283d9a29009686ef58fbcd2) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The installed command is `genoa`, as the documentation says (RFC-0034). `bin` was a bare path, which npm and pnpm link as `cli`, so `npx genoa` failed after `npm install -D @genoacms/cli`.

- [#18](https://github.com/GenoaCMS/genoacms/pull/18) [`022de8b`](https://github.com/GenoaCMS/genoacms/commit/022de8b6100baca3d2b695a8d1b89baa3ad88d40) Thanks [@Hejtmus](https://github.com/Hejtmus)! - `init`'s `collections.ts` example declares `primaryKey: { key: 'id', schema: { type: 'string' } }`, the shape the database contract declares and the AWS and Postgres adapters read, instead of a bare `'id'`.

- Updated dependencies []:
  - @genoacms/config@0.0.2
