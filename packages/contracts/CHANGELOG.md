# @genoacms/contracts

## 0.5.0

### Minor Changes

- [#73](https://github.com/GenoaCMS/genoacms/pull/73) [`b3cddaf`](https://github.com/GenoaCMS/genoacms/commit/b3cddaf9928401ee7fa3c3b6b58985090dbca6b2) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The listing of a collection has a search that the database runs over the whole collection. It replaces the filter, which covered only the loaded documents. Mark the fields to search with `uiSchema: { title: { searchable: true } }`; the document id is always searchable. Firestore matches the start of a text, case included; DynamoDB any part of it, case included; PostgreSQL any part of it, ignoring case.

  For database adapters: `textSearch` is a new required member, `getCollection` takes `search`, and the conformance suite checks both.

  For agents: `list_documents` accepts a condition on the key field from a principal limited to some fields, and a query that needs an index answers a reference in place of the store's error, which is logged under it.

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

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`ec9203e`](https://github.com/GenoaCMS/genoacms/commit/ec9203e537bbd864ab497de6cbd399cc63229721) Thanks [@Hejtmus](https://github.com/Hejtmus)! - An authentication adapter can ask for a passkey as a step of a sign-in: a step of kind `webauthn`, whose answer `respond` gets as `credential`. GenoaCMS does not check the credential, so the adapter has to verify it completely. A first screen cannot offer the step. The step needs HTTPS or `localhost`.

  For authentication adapters written in TypeScript: `Step` now has two kinds, so code that reads `option.step.fields` of a challenge has to check `kind` first.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621) Thanks [@Hejtmus](https://github.com/Hejtmus)! - An authentication adapter declares how its users sign in: its first screen, and each step that follows. With several providers the user chooses one, and only that one sees what they enter. A provider can ask for a further step, such as a code.

  **Breaking for authentication adapters:** `authenticate(email, password)` is replaced by `signIn` and `respond(submission)`. An adapter that takes an email and a password changes one line: `...passwordSignIn(authenticate)` from `@genoacms/contracts/authentication`. The rejection `second-factor-required` is replaced by `unsupported-step`.

  **Breaking for adapter tests:** `runAuthenticationConformance` takes identities as `{ subject, email, steps }`, and `secondFactor` is replaced by `severalSteps`.

  `authenticationProvider` takes an optional `{ label }`, which the login page lists the provider by. Its return type, `AuthenticationProviderEntry`, is exported. Failed sign-ins are also counted for an account on the steps after its password.

  The interface says `Sign in` and `Sign out` everywhere. When a session cannot be stored, the login page says that signing in is unavailable, where it showed an error page.

### Patch Changes

- Updated dependencies [[`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac), [`ea57a18`](https://github.com/GenoaCMS/genoacms/commit/ea57a18cf4985809e64ba217077608a6f9fa1398)]:
  - @genoacms/internal@0.5.0

## 0.4.1

### Patch Changes

- Updated dependencies [[`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655), [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741), [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655)]:
  - @genoacms/internal@0.4.0

## 0.4.0

### Minor Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The collection editor no longer writes defaults into an existing document when it is opened: absent keys stay absent, defaults are seeded only when a document or list item is created, and a cleared number is removed rather than saved as `0` (RFC-0058). Validation errors name the field they belong to.

  Breaking: `reference()` from `@genoacms/contracts/schemas` marks the referenced collection with `x-reference` instead of `description`. Schemas written by hand with `description` as the reference must use `x-reference`.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A storage request the provider refuses fails with the new `StorageAccessDeniedError` (`storage/access-denied`) from `@genoacms/contracts/storage`, keeping the provider's error as its `cause` (RFC-0060). The Cloud Storage, S3 and MinIO adapters map their 403 and `AccessDenied` answers, and Cloud Storage its signing denials, to it. Core answers such a denial with 403, and every error page shows an error ID that matches the server log line holding the full cause.

### Patch Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The authentication contract and its conformance suite are tightened (RFC-0062). `isRejection` accepts only the contract's rejection reasons, and the conformance suite checks rejections, throttling and token non-disclosure more strictly.

  Breaking: the array authentication adapter refuses options other than `credentials`, a `credentials` value that is not an array, an entry without a non-empty string `subject` or `email` or a string `password`, and a repeated `email` or `subject`, naming the entries by index. Emails and passwords are matched exactly, case included.

- Updated dependencies [[`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee)]:
  - @genoacms/internal@0.3.0

## 0.3.0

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

### Patch Changes

- [`260cf68`](https://github.com/GenoaCMS/genoacms/commit/260cf6815bba942244d7a0bd2a0ec461ff75e082) Thanks [@Hejtmus](https://github.com/Hejtmus)! - `CollectionReference` declares the optional `uiSchema`, keyed by field name, with `showPreview`.
  The collection listing already honoured it; config authors now get its type.

## 0.2.0

### Minor Changes

- [`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a) Thanks [@Hejtmus](https://github.com/Hejtmus)! - SvelteKit 3 (RFC-0043). Core runs on SvelteKit 3.1, Vite 8 and Node 22.17 or later, and the origin is fixed at build time on every target: a deployment descriptor's `origin(options)` becomes SvelteKit's `paths.origin`, and no deploy sets an `ORIGIN` variable. `@genoacms/config/load` exports `resolveKitTarget`, which returns the adapter and the origin, in place of `resolveKitAdapter`. The Cloud Run Functions adapter 2.0.0 requires SvelteKit 3, bundles in SvelteKit's own server build, installs no polyfills, and refuses to start when `ORIGIN` is set; set `paths.origin` instead. adapter-gcp, adapter-aws and adapter-node require `@sveltejs/adapter-node` 6. Conformance accepts Vitest 4.

## 0.1.0

### Minor Changes

- [#25](https://github.com/GenoaCMS/genoacms/pull/25) [`eeabe19`](https://github.com/GenoaCMS/genoacms/commit/eeabe19499974018fc510f84da7e18a7b6b79cf1) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The database contract's audit findings (RFC-0042). Documents hold only values every store can hold: well-formed strings without U+0000, numbers of 0 or magnitude 1e-130 to 1e126, no array directly inside an array, no sparse array and no circular reference. The key field is ignored before any check, also when `undefined`. An ID a store cannot hold reads as absent and deleting it sends no request. Query parameters are checked strictly (`limit` at most 1000, no unknown keys), and Firestore refuses a page token that does not fit the query, DynamoDB and Postgres one that is not their kind of ID. Postgres quotes field names literally and answers an empty page for a field with no column; DynamoDB no longer sends an empty `ExpressionAttributeValues`.

- [#25](https://github.com/GenoaCMS/genoacms/pull/25) [`9b97ef1`](https://github.com/GenoaCMS/genoacms/commit/9b97ef12e59d47c8a043996a4966d91e3f271b3e) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The database contract (RFC-0042). `getCollection` returns a page, `{ documents, next }`, and filters with typed comparison conditions (`==`, `!=`, `<`, `<=`, `>`, `>=`) compared by JSON type, strings by their UTF-8 bytes. The store assigns every ID, the key is a read-only field of `data` equal to the ID, updating a missing document throws `DocumentNotFoundError`, and a value that is not JSON is refused before any request. `@genoacms/contracts/database` exports the errors and `isDocumentNotFound`, and `@genoacms/contracts/database/query` the helpers adapters share. Breaking for database adapters: `QueryParams` and `getCollection`'s result change, and Firestore and DynamoDB documents now carry the key field in `data`. `runDatabaseConformance` takes `{ collection, prefix }`.

## 0.0.3

### Patch Changes

- [#22](https://github.com/GenoaCMS/genoacms/pull/22) [`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The storage contract gains `ObjectNotFoundError`: reading or deleting a missing object rejects with `storage/not-found` on every adapter. A directory's name is `''` or ends in `/`, and other names are refused with `storage/not-a-directory`. Listings page with an opaque `next` token, and core and `genoa database` follow every page. `gzip` is removed from `UploadOptions`. The MinIO adapter now serves any S3-compatible server that honours conditional writes (tested against RustFS), and the conformance suite checks the whole storage contract.

## 0.0.2

### Patch Changes

- [#18](https://github.com/GenoaCMS/genoacms/pull/18) [`f85e6ae`](https://github.com/GenoaCMS/genoacms/commit/f85e6ae53a0f23e2cd77291b4527cd1b753138f8) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A collection's `schema` and `primaryKey.schema` are typed by the contract's own `JsonSchema`, a structural JSON Schema object, instead of ajv's `JSONSchemaType<any>`, which refused every ordinary schema. The contract no longer refers to ajv.
