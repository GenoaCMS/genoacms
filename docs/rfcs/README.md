---
type: rfc-index
---

# RFCs: configuration architecture

Implementation specifications derived from [`docs/architecture/configuration.md`](../architecture/configuration.md)
(Tier 1), and from the GCP adapter architecture in [`docs/architecture/adapter-gcp/`](../architecture/adapter-gcp/README.md)
(RFC-0021 onwards, for GCP). The architecture documents are authoritative. If an RFC contradicts one, the RFC is wrong.

An RFC specifies a change. Once implemented it is history: the architecture documents carry the current
state, including every behavior-relevant detail an RFC introduced ([`WORKFLOW.md`](../WORKFLOW.md) §8).

Branch: `refactor/configuration-architecture`. The branch merges to `main` only after RFC-0017.

## Order

Every RFC's front matter states its status: `draft`, `auditing` with its `commits` until its falsification audit finds nothing open, or `implemented`, after which it is
frozen ([`WORKFLOW.md`](../WORKFLOW.md) §8.2). RFC-0031 is `auditing`. RFC-0001 to RFC-0024
predate the workflow and carry `sections: legacy`; new RFCs follow [`templates/rfc.md`](../templates/rfc.md).

Each RFC depends only on RFCs above it. Implement strictly in this order, and commit each RFC on its
own before starting the next.

| RFC | Title | Package(s) touched |
| :-- | :-- | :-- |
| [0001](0001-contracts-package.md) | `@genoacms/contracts` package | new `packages/contracts` |
| [0002](0002-conformance-package.md) | `@genoacms/conformance` package | new `packages/conformance` |
| [0003](0003-config-authoring-and-loader.md) | Config authoring API, loader, manifest | new `packages/config` |
| [0004](0004-config-host.md) | Host: resolution, bootstrap, construction | `packages/config` |
| [0005](0005-config-build-integration.md) | Vite plugin, SvelteKit adapter resolution, runtime `package.json` | `packages/config` |
| [0006](0006-adapter-secrets-env.md) | Port `adapter-secrets-env` | `packages/adapter-secrets-env` |
| [0007](0007-adapter-gcp.md) | Port `adapter-gcp` | `packages/adapter-gcp` |
| [0008](0008-adapter-minio.md) | Port `adapter-minio` | `packages/adapter-minio` |
| [0009](0009-adapter-postgres.md) | Port `adapter-postgres` | `packages/adapter-postgres` |
| [0010](0010-adapter-authentication-array.md) | Port `authentication-adapter-array` | `packages/authentication-adapter-array` |
| [0011](0011-adapter-language-ts.md) | Port `language-adapter-ts` | `packages/language-adapter-ts`, `packages/sdk` (test only) |
| [0012](0012-adapter-node.md) | Port `adapter-node` | `packages/adapter-node` |
| [0013](0013-adapter-aws.md) | Port `adapter-aws` | `packages/adapter-aws` |
| [0014](0014-cutover-core.md) | Cutover: flip adapter exports, integrate core | all adapters, `packages/core`, root `.gitignore` |
| [0018](0018-config-directory.md) | One config directory (U12). Written after 0014, implemented before 0015. | `packages/config`, `packages/core` |
| [0019](0019-no-provider-io-while-building.md) | No provider I/O while SvelteKit analyses the build (D8). Found verifying 0015, implemented before it. | `packages/core` |
| [0015](0015-cli.md) | CLI | `packages/cli` |
| [0020](0020-vendor-local-packages.md) | Vendor local packages into the artifact (D9, F19). Found preparing the first production deploy, implemented before 0016. | `packages/config`, `packages/cli` |
| [0021](0021-gcp-deploy-settings-and-completion.md) | GCP deploy waits for the platform; function settings are options (`adapter-gcp/deployment.md` GD1, GD3) | `packages/adapter-gcp` |
| [0022](0022-gcp-secret-version-cleanup.md) | Destroy superseded Secret Manager versions (`adapter-gcp/secrets.md` GD4) | `packages/adapter-gcp` |
| [0023](0023-cloud-run-origin-and-client-address.md) | Cloud Run functions honor `ORIGIN` and `XFF_DEPTH` (`adapter-gcp/deployment.md` GD5) | `packages/sveltekit-adapter-cloud-run-functions`, `packages/adapter-gcp` |
| [0024](0024-gcp-runtime-unit-tests.md) | Unit tests for every current GCP runtime statement (`adapter-gcp/README.md` GD6) | `packages/adapter-gcp` (tests only) |
| [0025](0025-gcp-contract-and-e2e-tests.md) | Contract and end-to-end tests for the GCP statements (`adapter-gcp/` GF15 to GF19) | `packages/adapter-gcp`, `packages/sveltekit-adapter-cloud-run-functions` (tests only), `scripts/`, CI |
| [0026](0026-aws-adapter-to-specification.md) | Bring the AWS adapter to its Specification (`adapter-aws/` WF1 to WF19) | `packages/adapter-aws`, `scripts/`, CI |
| [0027](0027-gcp-open-findings.md) | Fix the open GCP findings (`adapter-gcp/` GF10, GF20 to GF26) | `packages/adapter-gcp`, `packages/sveltekit-adapter-cloud-run-functions` |
| [0028](0028-cli-help-and-specification.md) | CLI help, guidance and its Specification (`cli.md` LF2 to LF6, LF8 to LF13) | `packages/cli`, `scripts/` |
| [0029](0029-aws-secret-delete-eventual.md) | A second delete of a secret just deleted may resolve `true` (`adapter-aws/` WF27) | `packages/adapter-aws` |
| [0030](0030-authentication-contract.md) | The authentication contract, sign-in across providers, session revalidation (`contracts/authentication.md` CU3, CU4, CD2, CD3) | `packages/contracts`, `packages/authentication-adapter-array`, `packages/conformance`, `packages/config`, `packages/core`, `scripts/` |
| [0031](0031-sign-in-limits.md) | Core limits failed sign-ins (`contracts/authentication.md` CD7, CF1). Deferred by the author, 2026-10-02, and taken up again for Wave 2. | `packages/config`, `packages/core` |
| [0032](0032-gcp-identity-platform-adapter.md) | The Identity Platform authentication adapter (`adapter-gcp/authentication-identity-platform.md` GD2, GU10, GU11). Implemented after 0030, before 0031. | `packages/adapter-gcp`, CI |
| [0033](0033-audit-findings.md) | Close the most important findings of the 2026-10-08 audits (`adapter-gcp/` GF34 to GF37, `contracts/` CF31 to CF33, CF37, CF42, CF43, `cli.md` LF14, LF15) | `packages/sveltekit-adapter-cloud-run-functions`, `packages/authentication-adapter-array`, `packages/conformance`, `packages/cli`, `packages/contracts`, CI; tests only in `packages/adapter-gcp`, `packages/core` |
| [0034](0034-genoa-command.md) | The installed command is `genoa` (`cli.md` LF16) | `packages/cli` |
| [0035](0035-dynamic-collections-and-markdown-preview.md) | Signed dynamic collections by database, and a markdown preview that renders on load (`collections.md` OF15, OF16, OF17, OF22, part of OF9 and OF23; `cli.md` CLI-10) | `packages/core`, `packages/config`, `packages/cli` |
| [0036](0036-listing-for-recognising-documents.md) | A collection listing for recognising documents (`collections.md` OU5, OD14, LST-1, LST-3, LST-7, LST-8) | `packages/core` |
| [0037](0037-storage-contract-conformance.md) | The storage contract, its suite, and adapters that conform (`contracts/storage.md` CU5 to CU10, CF44 to CF50; `adapter-minio.md`; `collections.md` OF23, OF24, OF29; `cli.md` CLI-10) | `packages/contracts`, `packages/conformance`, `packages/adapter-gcp`, `packages/adapter-aws`, `packages/adapter-minio`, `packages/core`, `packages/cli` |
| [0038](0038-storage-browser-to-specification.md) | The storage browser to its Specification, with the CMS's state read-only (`storage.md` BU1 to BU5, BF1 to BF10) | `packages/core` |
| [0039](0039-agent-access.md) | Agent access through MCP, with checked and conditional component and page edits (`agent-access.md`; `components.md` NU2 to NU6, NF1, NF2, NF4 to NF8, NF11, NF17) | `packages/config`, `packages/core` |
| [0040](0040-objects-read-as-text-decoded-whole.md) | Objects read as text are decoded whole, as UTF-8 (`storage.md` BF12) | `packages/core` |
| [0041](0041-agent-collections-and-storage.md) | Agent tools for documents and objects, with documents validated by the service (`agent-access.md` TU12 to TU15; `collections.md` OU6; `storage.md` BU7) | `packages/core`, `packages/docs` |
| [0042](0042-database-contract.md) | The database contract, with paged and filtered collection queries (`contracts/database.md` CU11 to CU16, CF51 to CF57; `conformance.md` CF7) | `packages/contracts`, `packages/conformance`, `packages/adapter-gcp`, `packages/adapter-aws`, `packages/adapter-postgres`, `packages/core` |
| [0043](0043-sveltekit-3.md) | SvelteKit 3, with the origin fixed at build time and the Cloud Run adapter 2.0.0 (`build.md` U15 to U19, D10, D11, F21 to F27) | `packages/core`, `packages/config`, `packages/contracts`, `packages/sveltekit-adapter-cloud-run-functions`, `packages/adapter-gcp`, `packages/adapter-aws`, `packages/adapter-node`, `packages/demo-svelte`, every package on Vitest |
| [0044](0044-ui-schema-in-the-contract.md) | `uiSchema` declared in the contract's `CollectionReference` (`contracts/database.md` DATA-1; `collections.md` OU9, OF6) | `packages/contracts`, `packages/core`, `packages/docs` |
| [0045](0045-browser-tests-at-e2e.md) | Every browser test of core at the `e2e` level, with the roles and key registry screens specified (`authorization.md` ZU1; `signing.md` YU1; `build.md` F32). Auditing. | `packages/core`, `packages/demo-support` |
| [0046](0046-hydration-mark.md) | The page marks when it is interactive, and the `e2e` tests wait for the mark (`shell.md` VU1, VD1, VF1). Auditing. | `packages/core` |
| [0047](0047-account-roles-need-both-permissions.md) | The roles of accounts and agents change only with both `config:users:manage` and `config:roles:manage` (`authorization.md` ZU13, ZF5; `agent-access.md` AGT-3). Implemented. | `packages/core` |
| [0048](0048-keys-on-demand.md) | A key manifest with one file per key, bound by its full digest; the registered algorithm; a consumer's rollback mark (`signing.md` YU2, YF2, YF5, YF6). Auditing. | `packages/core`, `packages/sdk`, `packages/demo-support`, `packages/demo-svelte`, `packages/demo-deploy`, `packages/docs` |
| [0049](0049-security-policy-fails-closed.md) | The security policy has a sequence and a mark, and a damaged one fails closed with strict sign-in (`signing.md` YU3, YF3, YF4, YF8). Auditing. | `packages/core`, `packages/docs` |
| [0050](0050-secrets-prefix.md) | Several instances share one secrets store, each under its own prefix: `secrets.prefix`, stored as `<prefix>__<key>` (`secrets.md` SU12, SD8; issue #28). Auditing. | `packages/config`, `packages/core`, `packages/sdk`, `packages/docs` |
| [0051](0051-logging-contract.md) | The logging contract, the `logging` stanza, `loggingProvider`, `host.logging()`, and the Cloud Logging and CloudWatch Logs adapters (`contracts/logging.md` CU19, CU20, CD18, CD19; `activity.md` AU2, AU13; `adapter-gcp/logging.md` GD12 to GD14; `adapter-aws/logging.md` WD9 to WD11). Auditing. | `packages/contracts`, `packages/config`, `packages/conformance`, `packages/adapter-gcp`, `packages/adapter-aws`, `packages/docs` |
| [0052](0052-activity-recording.md) | Core records activity through the logging contract: signed entries, service-layer post-write recording, authenticated sessions and permission denials (`activity.md` AU1, AU3 to AU8, AU10 to AU12, AU14, AD1 to AD4, AD6, AD7; `components.md` NF13, NF22; `agent-access.md` TF1). Auditing. | `packages/core` |
| [0053](0053-signing-key-cache.md) | Signing keeps its key, and its copies of the manifest and the policy for 60 s, so a signed write costs no round trip and a revocation elsewhere reaches every instance (`signing.md` YU4, YD13, YF10; `activity.md` AD5). Auditing. | `packages/core` |
| [0054](0054-page-and-admin-load-performance.md) | Deduplicate per-request reads, parallelize independent storage waves, stream the slot-picker catalog and strip client page history (`components.md` ND14, ND15, PUB-7, PGE-6, PGE-10, PGE-13; `authorization.md` ZD14). Implemented. | `packages/core` |
| [0055](0055-listing-sticky-and-directory-trail.md) | Retroactive record for sticky collection listing columns (`collections.md` LST-1) and expandable directory trail (`storage.md` BRW-3). Auditing. | `packages/core` |
| [0056](0056-storage-outage-error-boundary-and-key-cache.md) | Distinguish storage outages from `ObjectNotFoundError`, fall back `accessPolicy()` to `STRICTEST_ACCESS`, map `PermissionDeniedError` to 403, unify `KeyResolver` onto the 60 s manifest cache with coalesced min-interval refresh, allow re-publishing after key revocation, and repair malformed policy marks above verified sequence (`authorization.md` ZU17, ZD15; `signing.md` YU6, YD14; `components.md` NU7). Auditing. | `packages/core` |
| [0057](0057-authorization-identity-scoping-and-hardening.md) | Scope human principals by `<provider>:<subject>` (keeping `genoacms.users.v1`), validate provider keys and declared roles at config load, check agents on role deletion, remove `SuperAdmin` guard and `config:adapters:manage`, apply cached live grant-cache TTL and local invalidation, unlock IAM accounts for `config:users:manage`, and lock agents under `lockRoles` (`authorization.md` ZU18, ZU19, ZD16, ZD17). Auditing. | `packages/core`, `packages/internal`, `packages/config`, `packages/cli`, `packages/docs` |
| [0058](0058-collection-editor-absent-keys-and-references.md) | Preserve absent keys in the collection document editor (with explicit create/add-item seeding), emit `undefined` on cleared numbers/enums, surface validation issues, scope `DocumentSelection` per collection, gate `Ctrl+S` on write, hide decorative icons from accessible names, render `integer`/nullable controls, drop dead `storageResource` format, and move reference targets to `x-reference` (`collections.md` OU10, OU11, OD16, OD17). Auditing. | `packages/contracts`, `packages/core`, `packages/docs` |
| [0059](0059-component-and-page-integrity-polish.md) | Remove `richText`, fix `link`/`storageResource` default meta-schemas, validate header consistency, enforce slot `minItems` at page build, check permission before header read on delete, check current draft pages and internal links on delete, and allow decimals in number attribute inputs (`components.md` NU8, ND16 to ND18; issue #1). Auditing. | `packages/core`, `packages/internal`, `packages/language-adapter-ts`, `packages/docs` |
| [0060](0060-storage-access-denied-and-error-page.md) | Add `StorageAccessDeniedError` (`STOR-17`) to `@genoacms/contracts/storage`, raise it on provider permission denials in GCP, AWS and MinIO storage adapters, map it to HTTP 403 with correlation ID in core, and add root `+error.svelte` (`storage.md` BU6, BD9, BF11; `shell.md` VU2, VD2, SHL-2). Auditing. | `packages/contracts`, `packages/adapter-gcp`, `packages/adapter-aws`, `packages/adapter-minio`, `packages/core` |
| [0061](0061-secrets-config-and-cli-hygiene.md) | Close all open secrets (`SF1`–`SF5`), config loader (`KF29`–`KF31`) and CLI `database` (`LF17`–`LF18`) findings (`secrets.md` SU13, SD9; `configuration.md` KU13; `cli.md` LU5). Auditing. | `packages/config`, `packages/adapter-secrets-env`, `packages/cli`, `packages/core` |
| [0062](0062-contracts-conformance-and-auth-hygiene.md) | Move adapter-model type tests to Vitest `.test-d.ts` (`CF67`), tighten `isRejection` (`CF34`), validate array-adapter entries strictly (`CF36`), strengthen the authentication conformance suite (`CF28`, `CF35`, `CF38`, `CF39`, `CF41`, `CF43`), and close core/GCP auth test gaps (`CF27`, `GF34`; `contracts/authentication.md` CU22). Auditing. | `packages/contracts`, `packages/conformance`, `packages/authentication-adapter-array`, `packages/core`, `packages/adapter-gcp` |
| [0063](0063-node-24-cloud-deploy-runtimes.md) | Raise GCP Cloud Run functions default runtime to `nodejs24` (`GF40`, `GU14`), enable GCP public unauthenticated access (`roles/run.invoker` for `allUsers`) by default with opt-out (`GU15`, `GD15`, `DEP-15`), and raise AWS Lambda default runtime to `nodejs24.x` with an optional `runtime` setting (`WF29`, `WU8`, `WD12`). Auditing. | `packages/adapter-gcp`, `packages/adapter-aws` |
| [0064](0064-document-reference-attributes.md) | Document reference attributes (`components.md` NU13–NU17, CMP-13, CMP-14, PGE-14 to PGE-17, TRE-5; issue #45), and the SDK's initialization `hoistGenoa` (`sdk.md` FU2, FU3, INI-1, TRD-3, RSL-3); `sdk.md`'s tests carry its IDs. Auditing. | `packages/internal`, `packages/core`, `packages/language-adapter-ts`, `packages/sdk`, `packages/docs` |
| [0065](0065-page-webhooks.md) | Page webhooks (issue #31): a page lists webhook URLs, set with `pages:publish` (`set_webhook_urls` for agents), limited to the policy's new `webhookOrigins`; building sends each a signed `genoacms.pageWebhook.v1` event inside the request, within bounded attempts and time; a delivery that did not reach every URL is recorded and resent from `/configuration/webhooks` (`config:webhooks:manage`), which also edits the delivery settings, declarable in `genoa.config` (`webhooks.md`; `components.md` NU18; `signing.md` YU7). Auditing. | `packages/core`, `packages/config`, `packages/internal`, `packages/sdk`, `packages/docs` |
| [0066](0066-named-props.md) | Named props (`components.md` NU19, ND29, CMP-2, CMP-3, CMP-5, CMP-8, CMP-15, PUB-4; `agent-access.md` TOL-2, TOL-4, TOL-6; `sdk.md` FU5, FD8, PBL-2, RSL-1, RSL-2, RND-1): every attribute of both component kinds carries a qualifying prop name in `attribute.name`, enforced on save and publish (with `Label:` and `Prop name:` in the registrar and required `name` in `update_component`); the SDK validates prebuilt prop names, resolves prebuilt nodes to named records, and calls prebuilt components with one props object while dynamic components stay positional. Auditing. | `packages/internal`, `packages/core`, `packages/sdk`, `packages/demo-svelte`, `packages/demo-react`, `packages/demo-vue`, `packages/demo-vanilla`, `packages/docs` |
| [0067](0067-hoisted-sdk-and-framework-packages.md) | Hoisted SDK and framework packages (`sdk.md` FU4, FU6, FU8, FD7, FD9, FD11, FD12, INI-1, INI-2, TRD-1, TRD-4, RSL-1 to RSL-4, RND-1 to RND-3, FWK-1, FWK-2; issue #48): `hoistGenoa` is the single configuration point, `genoa.page` answers a plain-data page, a long-lived verifier re-reads the key manifest, a public renderer contract with `@genoacms/svelte`, `@genoacms/react` and `@genoacms/vue`, and the demos drop their wrappers. Auditing. | `packages/sdk`, new `packages/svelte`, `packages/react`, `packages/vue`, `packages/demo-support`, `packages/demo-svelte`, `packages/demo-react`, `packages/demo-vue`, `packages/demo-vanilla`, `packages/demo-deploy`, `packages/docs` |
| [0068](0068-preview-channel.md) | Preview channel (`sdk.md` FU7, FU9, FD10, FD13 to FD15, INI-1, FWK-2, PRV-1 to PRV-3; issue #30, receiving side): after `genoa.preview({ origin })` the SDK accepts signed page drafts (`genoacms.pageDraft.v1`) posted by the page editor, verifies them and shows them in place of the published page, held in memory only. Core's sending side is not included. Auditing. | `packages/sdk`, `packages/svelte`, `packages/react`, `packages/vue`, `packages/docs` |
| [0069](0069-page-preview.md) | Page preview (`components.md` NU21, ND31 to ND36, CMP-1, PGE-6, PGE-8, PGE-10, PGE-11, TRE-1, DRF-1 to DRF-5, NF36; `agent-access.md` TOL-14; issue #30, sending side): the page editor signs a draft of the saved page with the instance key, stores no draft, and posts it to the consuming site in its frame through the preview channel of RFC-0068. Every build records a digest of the contents it built. A preview URL must be empty, `http:` or `https:` when saved and when framed. Auditing. | `packages/core`, `packages/docs` |
| [0070](0070-page-editor-commands-and-safety.md) | Page editor unified working draft, remote commands, and editing safety (`components.md` NU22, ND37, ND38, ND39, HIS-2, PGE-3, PGE-4, PGE-5, PGE-6, PGE-7, PGE-10, PGE-13, PGE-14, PGE-15, PGE-16, PGE-17, PGE-18, PGE-19, PGE-20, DRF-5, NF37): 0 ms client-side working copy with local+server undo/redo, atomic whole-page remote commands keeping `alertPending`, shallow node switching with lazy referenced-document queries, exit guard, shortcuts, Build badge, and link picker page list fix. Auditing. | `packages/core` |
| [0071](0071-page-editor-tree-and-node-operations.md) | Page editor node operations, tree outline, list sorting, and node summaries (`components.md` NU23, ND40, ND41, ND42, PGE-5, PGE-10, PGE-12, PGE-14, PGE-16, PGE-17, PGE-19, PGE-21, PGE-22, PGE-23; issues #57, #58): 0 ms local move, duplicate, cross-page copy/paste, remove, and insert-at-position validated whole on Save; isolated drag + Move Up/Down sorting and per-item removal across all four list attributes with order-preserving pickers; collapsible searchable tree outline, breadcrumbs, and automatic node summaries. Auditing. | `packages/core` |
| [0072](0072-live-delegated-preview-and-node-selection.md) | Live delegated preview and interactive node selection (`signing.md` YU9, YD16, ENV-1; `sdk.md` FU10, FD25, FD26, FD27, FD28, INI-1, TRD-2, RSL-1, RND-1, FWK-1, FWK-2, PRV-1, PRV-2, PRV-3, PRV-4, PRV-5; `components.md` NU24, ND43, ND44, ND45, PGE-10, PGE-19, DRF-1, DRF-2, DRF-3, DRF-4, DRF-5): breaking replacement of server-signed drafts with 10-minute delegated `ML-DSA-65` preview grants (`genoacms.previewGrant.v1`), zero-network live browser-signed preview with cached publications/documents, context-based `useGenoaNode`/`useGenoaNodeUid` + `genoa.selectNode` (zero wrapper `<div>`s), and responsive viewport presets. Auditing. | `packages/core`, `packages/sdk`, `packages/svelte`, `packages/react`, `packages/vue`, `packages/docs` |
| [0073](0073-gcs-object-read-retries.md) | GCS object reads survive transient failures (`adapter-gcp/storage.md` GU16, GD16, GF43, GF44, STO-2, STO-4, STO-14; issue #50): upgrade `@google-cloud/storage` to `^8.4.0`, disable built-in retries on a dedicated read client, and retry transient media read failures before the first byte inside the adapter. Auditing. | `packages/adapter-gcp`, `packages/demo-support`, `packages/demo-svelte` |
| [0074](0074-init-pnpm-and-yarn.md) | `genoa init` with pnpm and Yarn (`cli.md` LU6, LD5, LF20, LF21, LF22, CLI-12, CLI-22; issue #56): use per-manager init and add commands and refuse `esbuild` and `protobufjs` build scripts in `pnpm-workspace.yaml` on pnpm 11+. Auditing. | `packages/cli`, `packages/docs` |
| [0075](0075-preview-selection-observation.md) | Observing the selected preview node (`sdk.md` FU11, FD29, INI-1, PRV-5, PRV-6; issue #61): expose `genoa.selectedNode(page)` and `genoa.onselection(page, listener)` fed by the existing `highlight` preview message. Auditing. | `packages/sdk` |
| [0076](0076-collection-listing-paging.md) | Collection listing pagination (`collections.md` OU12, OD18, OF8, OJ1e, LST-1, LST-3, LST-5, LST-7, LST-9; issue #42): read 50 documents per page and append further pages through a permission-checked `Show more` remote query. Auditing. | `packages/core` |
| [0077](0077-searching-a-collection.md) | Searching a collection by its searchable fields (`contracts/database.md` CU23, CD20, DATA-13; `collections.md` OU13, OU14, OU15, OD19, OF36, OF37, OJ1b, OJ1f, COL-4, DOC-9, LST-7; `adapter-gcp/` GF47; `agent-access.md` TU20, TF7, TOL-19): a search the database runs over fields the developer marks, with the matching strength declared by each adapter. Auditing. | `packages/contracts`, `packages/conformance`, `packages/adapter-gcp`, `packages/adapter-aws`, `packages/adapter-postgres`, `packages/core`, `packages/docs` |
| [0078](0078-declared-refusals-for-agents.md) | Agents get declared refusals, and a reference for every other failure (`agent-access.md` TU20, TU21, TD9, TD10, TF8, TF9, TF10, TF12, TJ3b, MCP-4, TOL-8, TOL-18, TOL-24, TOL-30): what a store or a service says stays in the server log, and the agent gets the likely cause. Auditing. | `packages/core`, `packages/docs` |
| [0016](0016-remove-cloudabstraction.md) | Delete `@genoacms/cloudabstraction` | `packages/cloudAbstraction`, `packages/internal` |
| [0017](0017-documentation-site.md) | Documentation site, with example configs checked in CI. Amended 2026-10-04, 2026-10-05 and 2026-10-06 (sveltepress update). | `packages/docs`, `packages/core` (example configs), CI |

### Why the adapters do not change their `exports` before RFC-0014

An adapter's new descriptor must be published at the same specifier the old module uses
(`@genoacms/adapter-gcp/storage`, for example). Flipping that export while core still imports the
old module would break core between commits. So:

- RFCs 0006 to 0013 **add** the new modules and their tests next to the old ones, reachable by relative path only. Each package's `package.json` `exports` stays untouched.
- RFC-0014 flips every `exports` map, deletes the old modules and switches core in one commit.

This is not a compatibility layer. Old and new code never call each other, and the old code is
deleted in RFC-0014.

## Rules for every implementing agent

1. **Scope.** Touch only the files an RFC lists under *Files*. If a change seems to need another file, stop and report instead of editing it.
2. **Discovery rule.** If reality contradicts an RFC (an API that does not exist, a test that cannot pass as specified, a path that is wrong), stop. Report the contradiction and do not write a workaround. The architecture document and the RFC are corrected first.
3. **Secrets.** Never read, print, copy, move or delete these files: `.env`, `.env.*` (except `*.example`), `.genoacms/secrets.env`, `serviceAccount.json`, `credentials.json`, `authCredentials.js`. An RFC step that needs one of them to change is a **stop point** for the author. Never paste a credential value into a test, fixture or log.
4. **Package manager.** `pnpm` only. Run commands from the repository root unless a step says otherwise.
5. **Style.** Match the package's existing lint configuration and idiom. JavaScript packages use JSDoc and hand-written `.d.ts`; TypeScript packages compile with `tsc`. Doc comments explain *why*, as in the surrounding code.
6. **Functions.** One abstraction level per function; small single-purpose units.
7. **Verification.** Every command in the RFC's *Verification* section must pass before committing, and so must `pnpm run docs:check`. A pre-existing failure is recorded as a baseline *before* starting and must not get worse.
8. **Commits.** Conventional commits, one per RFC, using the subject given in the RFC. No AI attribution. Documentation changes to `docs/` are committed separately from code.
9. **Secrets in tests.** Tests that need real cloud credentials are opt-in behind an environment variable named in the RFC, and they skip cleanly without it. CI has credentials only on pushes to `main`, through Workload Identity Federation, never as a key (RFC-0025).

## Shared vocabulary

| Term | Meaning |
| :-- | :-- |
| descriptor | SDK-free module a config entry names. Default export from `define*Adapter` / `defineDeploymentTarget`. |
| runtime | Module exporting `{ create(options, ctx) }`. Its bare specifier is `descriptor.runtime`. |
| manifest | JSON produced by `loadConfig`. The *runtime manifest* is the subset embedded in the server bundle. |
| host | The per-process object that constructs providers (`@genoacms/config/host`). |
| project root | Absolute directory holding `genoa.config.ts` or the `genoa.config/` directory. In the monorepo: `packages/core`. |
