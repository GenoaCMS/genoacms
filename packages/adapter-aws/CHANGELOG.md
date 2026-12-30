# @genoacms/adapter-aws

## 0.13.0

### Minor Changes

- [#73](https://github.com/GenoaCMS/genoacms/pull/73) [`b3cddaf`](https://github.com/GenoaCMS/genoacms/commit/b3cddaf9928401ee7fa3c3b6b58985090dbca6b2) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The listing of a collection has a search that the database runs over the whole collection. It replaces the filter, which covered only the loaded documents. Mark the fields to search with `uiSchema: { title: { searchable: true } }`; the document id is always searchable. Firestore matches the start of a text, case included; DynamoDB any part of it, case included; PostgreSQL any part of it, ignoring case.

  For database adapters: `textSearch` is a new required member, `getCollection` takes `search`, and the conformance suite checks both.

  For agents: `list_documents` accepts a condition on the key field from a principal limited to some fields, and a query that needs an index answers a reference in place of the store's error, which is logged under it.

### Patch Changes

- Updated dependencies [[`b3cddaf`](https://github.com/GenoaCMS/genoacms/commit/b3cddaf9928401ee7fa3c3b6b58985090dbca6b2), [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac), [`556abbd`](https://github.com/GenoaCMS/genoacms/commit/556abbd315a77339ab474707bd5be1db5e712729), [`ec9203e`](https://github.com/GenoaCMS/genoacms/commit/ec9203e537bbd864ab497de6cbd399cc63229721), [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621)]:
  - @genoacms/contracts@0.5.0

## 0.12.0

### Minor Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Deploys default to Node 24: `nodejs24` on Cloud Run functions and `nodejs24.x` on Lambda, which also gains an optional `runtime` setting (RFC-0063).

  A GCP deploy now makes the function public by default, granting `roles/run.invoker` to `allUsers` on its Cloud Run service, so a fresh deploy answers instead of failing Cloud Run's IAM check. Set `allowUnauthenticated: false` to keep it private. The deploying identity needs `run.services.getIamPolicy` and `run.services.setIamPolicy`, for example through `roles/run.admin`, unless `allowUnauthenticated` is `false`.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A storage request the provider refuses fails with the new `StorageAccessDeniedError` (`storage/access-denied`) from `@genoacms/contracts/storage`, keeping the provider's error as its `cause` (RFC-0060). The Cloud Storage, S3 and MinIO adapters map their 403 and `AccessDenied` answers, and Cloud Storage its signing denials, to it. Core answers such a denial with 403, and every error page shows an error ID that matches the server log line holding the full cause.

### Patch Changes

- Updated dependencies [[`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee)]:
  - @genoacms/contracts@0.4.0

## 0.11.0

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

- Updated dependencies [[`ab0f382`](https://github.com/GenoaCMS/genoacms/commit/ab0f382117c3451173bbb43a37cd8d501b3e6409), [`260cf68`](https://github.com/GenoaCMS/genoacms/commit/260cf6815bba942244d7a0bd2a0ec461ff75e082)]:
  - @genoacms/contracts@0.3.0

## 0.10.0

### Minor Changes

- [`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a) Thanks [@Hejtmus](https://github.com/Hejtmus)! - SvelteKit 3 (RFC-0043). Core runs on SvelteKit 3.1, Vite 8 and Node 22.17 or later, and the origin is fixed at build time on every target: a deployment descriptor's `origin(options)` becomes SvelteKit's `paths.origin`, and no deploy sets an `ORIGIN` variable. `@genoacms/config/load` exports `resolveKitTarget`, which returns the adapter and the origin, in place of `resolveKitAdapter`. The Cloud Run Functions adapter 2.0.0 requires SvelteKit 3, bundles in SvelteKit's own server build, installs no polyfills, and refuses to start when `ORIGIN` is set; set `paths.origin` instead. adapter-gcp, adapter-aws and adapter-node require `@sveltejs/adapter-node` 6. Conformance accepts Vitest 4.

### Patch Changes

- Updated dependencies [[`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a)]:
  - @genoacms/contracts@0.2.0

## 0.9.0

### Minor Changes

- [#25](https://github.com/GenoaCMS/genoacms/pull/25) [`eeabe19`](https://github.com/GenoaCMS/genoacms/commit/eeabe19499974018fc510f84da7e18a7b6b79cf1) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The database contract's audit findings (RFC-0042). Documents hold only values every store can hold: well-formed strings without U+0000, numbers of 0 or magnitude 1e-130 to 1e126, no array directly inside an array, no sparse array and no circular reference. The key field is ignored before any check, also when `undefined`. An ID a store cannot hold reads as absent and deleting it sends no request. Query parameters are checked strictly (`limit` at most 1000, no unknown keys), and Firestore refuses a page token that does not fit the query, DynamoDB and Postgres one that is not their kind of ID. Postgres quotes field names literally and answers an empty page for a field with no column; DynamoDB no longer sends an empty `ExpressionAttributeValues`.

- [#25](https://github.com/GenoaCMS/genoacms/pull/25) [`9b97ef1`](https://github.com/GenoaCMS/genoacms/commit/9b97ef12e59d47c8a043996a4966d91e3f271b3e) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The database contract (RFC-0042). `getCollection` returns a page, `{ documents, next }`, and filters with typed comparison conditions (`==`, `!=`, `<`, `<=`, `>`, `>=`) compared by JSON type, strings by their UTF-8 bytes. The store assigns every ID, the key is a read-only field of `data` equal to the ID, updating a missing document throws `DocumentNotFoundError`, and a value that is not JSON is refused before any request. `@genoacms/contracts/database` exports the errors and `isDocumentNotFound`, and `@genoacms/contracts/database/query` the helpers adapters share. Breaking for database adapters: `QueryParams` and `getCollection`'s result change, and Firestore and DynamoDB documents now carry the key field in `data`. `runDatabaseConformance` takes `{ collection, prefix }`.

### Patch Changes

- Updated dependencies [[`eeabe19`](https://github.com/GenoaCMS/genoacms/commit/eeabe19499974018fc510f84da7e18a7b6b79cf1), [`9b97ef1`](https://github.com/GenoaCMS/genoacms/commit/9b97ef12e59d47c8a043996a4966d91e3f271b3e)]:
  - @genoacms/contracts@0.1.0

## 0.8.0

### Minor Changes

- [#22](https://github.com/GenoaCMS/genoacms/pull/22) [`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The storage contract gains `ObjectNotFoundError`: reading or deleting a missing object rejects with `storage/not-found` on every adapter. A directory's name is `''` or ends in `/`, and other names are refused with `storage/not-a-directory`. Listings page with an opaque `next` token, and core and `genoa database` follow every page. `gzip` is removed from `UploadOptions`. The MinIO adapter now serves any S3-compatible server that honours conditional writes (tested against RustFS), and the conformance suite checks the whole storage contract.

### Patch Changes

- Updated dependencies [[`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0)]:
  - @genoacms/contracts@0.0.3

## 0.7.0

### Minor Changes

- [#11](https://github.com/GenoaCMS/genoacms/pull/11) [`5e3fbd3`](https://github.com/GenoaCMS/genoacms/commit/5e3fbd3f21e41d61ebd847097591a8fca0498e70) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Brings the AWS adapter to its Specification (RFC-0026): the missing storage methods, merging DynamoDB updates and paged collections, a Secrets Manager secrets provider, and a Lambda deploy behind the Lambda Web Adapter and a function URL. The `aws` target no longer takes `accountId`, and `role` must be an IAM role ARN.

### Patch Changes

- Updated dependencies [[`f85e6ae`](https://github.com/GenoaCMS/genoacms/commit/f85e6ae53a0f23e2cd77291b4527cd1b753138f8)]:
  - @genoacms/contracts@0.0.2
