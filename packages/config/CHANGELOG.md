# @genoacms/config

## 0.5.0

### Minor Changes

- [#81](https://github.com/GenoaCMS/genoacms/pull/81) [`f2bb81f`](https://github.com/GenoaCMS/genoacms/commit/f2bb81f5ff92a6d170627bca8002fbba1cb85674) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A component written in the CMS can be created in any language the instance has configured. With several languages, the register dialog asks for one, and the agent tool `create_component` takes a `language` argument. The code editor shows the component's language. With one language nothing changes.

  An agent or a script that creates dynamic components without a language is refused once a second language is configured. The refusal lists the names to choose from.

  For code that uses `@genoacms/config/host`: the host has `languages`, and `languageNotConfigured` is exported.

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A dynamic component has targets: one body for each platform it is written for, all published together.

  Breaking: publish every dynamic component again and build every composition again, because the SDK refuses a publication made before. A language adapter declares `platforms` in its descriptor, takes a `platform` in every method and answers `platformBound`. The agent tool `save_component_source` takes `target`. A body saved while its component is being published is no longer lost.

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

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621) Thanks [@Hejtmus](https://github.com/Hejtmus)! - An authentication adapter declares how its users sign in: its first screen, and each step that follows. With several providers the user chooses one, and only that one sees what they enter. A provider can ask for a further step, such as a code.

  **Breaking for authentication adapters:** `authenticate(email, password)` is replaced by `signIn` and `respond(submission)`. An adapter that takes an email and a password changes one line: `...passwordSignIn(authenticate)` from `@genoacms/contracts/authentication`. The rejection `second-factor-required` is replaced by `unsupported-step`.

  **Breaking for adapter tests:** `runAuthenticationConformance` takes identities as `{ subject, email, steps }`, and `secondFactor` is replaced by `severalSteps`.

  `authenticationProvider` takes an optional `{ label }`, which the login page lists the provider by. Its return type, `AuthenticationProviderEntry`, is exported. Failed sign-ins are also counted for an account on the steps after its password.

  The interface says `Sign in` and `Sign out` everywhere. When a session cannot be stored, the login page says that signing in is unavailable, where it showed an error page.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`f361fcd`](https://github.com/GenoaCMS/genoacms/commit/f361fcdd5cd1f3fe7a5de52628be33606243ad5b) Thanks [@Hejtmus](https://github.com/Hejtmus)! - GenoaCMS can keep people's passkeys itself and sign them in with them, switched on by `authentication.passkeys: { origin }` in the config. `authentication.providers` may then be empty, and a person can be declared as `passkey:<subject>` in `authorization.assignments`.

  An authentication provider may no longer be named `passkey`, with the stanza or without it. A config that uses the name has to rename the provider, and its accounts with it.

### Patch Changes

- Updated dependencies [[`b3cddaf`](https://github.com/GenoaCMS/genoacms/commit/b3cddaf9928401ee7fa3c3b6b58985090dbca6b2), [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac), [`ea57a18`](https://github.com/GenoaCMS/genoacms/commit/ea57a18cf4985809e64ba217077608a6f9fa1398), [`556abbd`](https://github.com/GenoaCMS/genoacms/commit/556abbd315a77339ab474707bd5be1db5e712729), [`ec9203e`](https://github.com/GenoaCMS/genoacms/commit/ec9203e537bbd864ab497de6cbd399cc63229721), [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621)]:
  - @genoacms/contracts@0.5.0
  - @genoacms/internal@0.5.0

## 0.4.0

### Minor Changes

- [#53](https://github.com/GenoaCMS/genoacms/pull/53) [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Page webhooks: building a page sends a signed `page.built` event to the page's webhook URLs, at most 16, so a site rendered ahead of time learns what to render again (RFC-0065). URLs are set in the page's `Webhooks` dialog, or by an agent with `set_webhook_urls`. A failed delivery never fails the build: it is listed on `/configuration/webhooks`, where it can be sent again or deleted.

  An event is sent only to an origin the security policy lists in `webhookOrigins`, which is empty by default. The configuration accepts `security.webhookOrigins`, and a `webhooks` stanza with `attempts`, `attemptTimeoutSeconds`, `backoffMilliseconds` and `budgetSeconds`; a setting declared there cannot be changed on the screen. The screen requires the new permission `config:webhooks:manage`.

  In the SDK, `verifier.pageEvent` verifies and reads a received event, and `pageTreeDigest` gives the digest to compare with the event's `treeDigest`.

### Patch Changes

- Updated dependencies [[`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655), [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741), [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655)]:
  - @genoacms/internal@0.4.0
  - @genoacms/contracts@0.4.1

## 0.3.0

### Minor Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Human principals are keyed by provider, as `<provider>:<subject>`, in `users.json`, in `authorization.assignments`, in access tokens and in activity entries (RFC-0057). The configuration refuses an authentication provider key equal to `agent` or containing `:`, an assignment naming an unconfigured provider, and an assignment naming an undeclared role. Grant caching follows the live `grantCacheSeconds`, and role and account changes take effect at once in the instance that made them. The unused `config:adapters:manage` permission and the `SuperAdmin` guard are removed. A principal holding only `config:users:manage` can manage accounts and agents.

  Before deploying: delete `.genoacms/authorization/users.json`, or migrate its keys to `<provider>:<subject>`, remove any `config:adapters:manage` grant from `roles.json`, and prefix human assignments in `genoa.config` with their provider key. A `users.json` with bare subjects is quarantined and replaced, and sessions issued before the upgrade are renewed on their next request.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Secrets, configuration and CLI hygiene (RFC-0061). A missing secret is no longer cached, and creating the secrets store and reading a secret each have their own timeout (`provider/secrets-unavailable`, `provider/secret-unavailable`). `.genoacms/secrets.env` gets mode `0600` before anything is written to it, a stale lock is recovered only by the claim that moved it, and a repeated key is written once. `genoa build` prints each inline-configuration warning once and passes `--no-inline` through to the build. `genoa database` closes its host and handles cancel.

  Breaking: the configuration refuses an empty `secrets`, `authentication` or `languages` section, the value `-0`, and symbol-keyed values.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Failed sign-ins are limited before any provider is called (RFC-0031): after `signInFailuresPerPair` failures of one email from one address (default 5), or `signInFailuresPerAddress` failures from one address (default 50), within `signInWindowMinutes` (default 15), sign-in fails with `too-many-attempts`, even with the right password. A successful sign-in clears its email's failures from that address. The limits are part of the security policy and can be changed on the security screen. When the counters cannot be read, new sign-ins fail with `sign-in-unavailable` while existing sessions go on.

### Patch Changes

- Updated dependencies [[`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee)]:
  - @genoacms/contracts@0.4.0
  - @genoacms/internal@0.3.0

## 0.2.0

### Minor Changes

- [`ab0f382`](https://github.com/GenoaCMS/genoacms/commit/ab0f382117c3451173bbb43a37cd8d501b3e6409) Thanks [@Hejtmus](https://github.com/Hejtmus)! - `@genoacms/contracts` adds the logging contract, `@genoacms/contracts/logging`: a `logging` adapter
  has one method, `write(record)`, which resolves once the record is stored. `LogRecord` is
  `{ at, severity, category, labels?, payload }`, at most `MAX_RECORD_BYTES` (64 KiB) as JSON, measured
  by `recordBytes`. `defineLoggingAdapter` declares one, and adapters register their options in
  `LoggingAdapters`.

  `@genoacms/config` adds the optional stanza `logging: { providers }`, with exactly one provider
  (`config/logging-provider-count` otherwise), the helper `loggingProvider`, and `host.logging()`,
  which resolves `undefined` when the stanza is absent.

  `@genoacms/conformance` adds `runLoggingConformance(adapter, { readBack, readTimeoutMs? })`, which
  writes records and reads them back through the provider's own API.

  `@genoacms/adapter-gcp` adds `@genoacms/adapter-gcp/logging`: each record becomes one Cloud Logging
  entry of the log `logName` (`genoacms` by default), its payload as `jsonPayload` and its category and
  labels as `genoacms_*` labels.

  `@genoacms/adapter-aws` adds `@genoacms/adapter-aws/logging`: each record becomes one CloudWatch Logs
  event, the record as JSON, in a stream of its own per instance within an existing `logGroup`;
  `retentionDays` sets a retention only on a group that has none.

- [`dd48346`](https://github.com/GenoaCMS/genoacms/commit/dd4834636e9ff766080b9886528721b9a66ec07a) Thanks [@Hejtmus](https://github.com/Hejtmus)! - `secrets.prefix` lets several instances share one secrets store. Every key an instance gives the
  store, its own signing keys and the config's `secret()` keys alike, is stored as `<prefix>__<key>`;
  `env()` variables are not prefixed. Without a prefix, keys are stored as written. Setting a prefix
  on a running instance is not migrated: the instance starts with a new root key.

### Patch Changes

- Updated dependencies [[`ab0f382`](https://github.com/GenoaCMS/genoacms/commit/ab0f382117c3451173bbb43a37cd8d501b3e6409), [`260cf68`](https://github.com/GenoaCMS/genoacms/commit/260cf6815bba942244d7a0bd2a0ec461ff75e082)]:
  - @genoacms/contracts@0.3.0

## 0.1.0

### Minor Changes

- [`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a) Thanks [@Hejtmus](https://github.com/Hejtmus)! - SvelteKit 3 (RFC-0043). Core runs on SvelteKit 3.1, Vite 8 and Node 22.17 or later, and the origin is fixed at build time on every target: a deployment descriptor's `origin(options)` becomes SvelteKit's `paths.origin`, and no deploy sets an `ORIGIN` variable. `@genoacms/config/load` exports `resolveKitTarget`, which returns the adapter and the origin, in place of `resolveKitAdapter`. The Cloud Run Functions adapter 2.0.0 requires SvelteKit 3, bundles in SvelteKit's own server build, installs no polyfills, and refuses to start when `ORIGIN` is set; set `paths.origin` instead. adapter-gcp, adapter-aws and adapter-node require `@sveltejs/adapter-node` 6. Conformance accepts Vitest 4.

### Patch Changes

- Updated dependencies [[`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a)]:
  - @genoacms/contracts@0.2.0

## 0.0.5

### Patch Changes

- Updated dependencies [[`eeabe19`](https://github.com/GenoaCMS/genoacms/commit/eeabe19499974018fc510f84da7e18a7b6b79cf1), [`9b97ef1`](https://github.com/GenoaCMS/genoacms/commit/9b97ef12e59d47c8a043996a4966d91e3f271b3e)]:
  - @genoacms/contracts@0.1.0

## 0.0.4

### Patch Changes

- [`7f69446`](https://github.com/GenoaCMS/genoacms/commit/7f69446f8509938b2fa6a4e3ee43922ba8461b7e) Thanks [@Hejtmus](https://github.com/Hejtmus)! - AI agents control components and pages through an MCP endpoint, `POST /mcp`, with 18 tools. An agent is declared in `authentication.agents` or created on `/configuration/iam`, identifies itself with a bearer token alone, and never holds a configuration permission. Every save of a component header, a component body or a page carries the version it was read at, on the screens and in the tools, and a stale save is refused. The screens now refuse a header saved for an unknown component, a changed component kind, a page name of more than one level, a replaced page, a node of an unpublished component, and a node edit that rewrites a page's structure with only the content permission; a node removed from a slot leaves the page with every node below it.

- Updated dependencies [[`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0)]:
  - @genoacms/contracts@0.0.3

## 0.0.3

### Patch Changes

- [#20](https://github.com/GenoaCMS/genoacms/pull/20) [`f52ec2c`](https://github.com/GenoaCMS/genoacms/commit/f52ec2c70591368826ab0b5edf075648b6e41684) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Dynamic collections are defined per database and signed: a definition lives at `.genoacms/databases/<database>/collections/<name>` in the default bucket, is served by that database, and must be a `genoacms.collectionDefinition.v1` envelope signed by the instance's subordinate key and bound to its database and name. One that does not verify is still listed, and opening it fails with `collection/unverifiable`. `.genoacms/collections/` is no longer read, and the collections directories are no longer created. A dynamic definition can no longer replace a collection the configuration declares. `genoa database` lists and deletes in the new directories. The host gains `databaseNamed`. The markdown preview in the editors shows its content as soon as the page is interactive.

## 0.0.2

### Patch Changes

- Updated dependencies [[`f85e6ae`](https://github.com/GenoaCMS/genoacms/commit/f85e6ae53a0f23e2cd77291b4527cd1b753138f8)]:
  - @genoacms/contracts@0.0.2
