---
type: docs-index
workflow: 5.3.0
levels: [unit, integration, e2e, contract, conformance]
sources: [packages]
audit-from: 41
two-plane-from: 64
scenario-levels: [e2e]
---

# GenoaCMS documentation

The architecture documents and RFCs of GenoaCMS, maintained under the Spec Workflow
([`WORKFLOW.md`](WORKFLOW.md)): people review specifications, agents write code, and tests connect the
two. The user-facing documentation site is a separate package, `packages/docs`.

Check the documents from the repository root with `pnpm run docs:check`
(`node docs/tools/check-docs.mjs docs`). It runs in CI.

## System

```mermaid
flowchart LR
  user[User, in a browser]
  agent[AI agent]
  operator[Operator]
  site[Consuming site]
  subgraph core [GenoaCMS core]
    shell[Page shell]
    signin[Sign-in and sessions]
    passkeys["Passkeys (New)"]
    authz[Authorization]
    signing[Signing keys]
    collections[Collections]
    storage[Storage browser]
    components[Components and pages]
    webhooks[Page webhooks]
    mcp[MCP endpoint]
    activity[Activity record]
    host[Host]
  end
  cli[genoa CLI]
  config[Configuration]
  secrets[Secrets]
  build[Build and targets]
  contracts[Service contracts]
  identities[Identity stores]
  gcp[GCP adapters]
  aws[AWS adapters]
  minio[MinIO adapter]
  sdk[SDK]
  frameworks[Framework packages]
  user --> shell
  shell --> signin & authz & signing & collections & storage & components & webhooks
  components -->|on build| webhooks
  webhooks -->|sign, allowed origins| signing
  webhooks -->|signed page events| site
  components -->|signed drafts, in the editor's frame| site
  agent -->|bearer token| mcp
  mcp --> components & collections & storage
  collections -->|file pickers| storage
  collections -->|query: database contract| contracts
  components -->|document references| collections
  collections & components & authz -->|verify, sign| signing
  signin -->|sign-ins under way| signing
  signin -->|"core's own provider"| passkeys
  shell & cli --> passkeys
  passkeys -->|who is known| authz
  passkeys -->|signed by the root| signing
  authz --> signing
  signin & authz & collections & storage & components & webhooks & mcp -->|record| activity
  activity -->|sign| signing
  activity --> host
  activity -->|write: logging contract| contracts
  signin & collections & storage & components & webhooks & signing --> host
  operator --> cli
  cli --> config & build
  build -->|deployment target| gcp
  config & secrets --> host
  host --> contracts
  contracts -->|implemented by| gcp & aws & minio & identities
  site --> sdk
  site --> frameworks
  frameworks -->|renderer contract| sdk
  sdk -->|signed trees and publications| components
  click shell "architecture/shell.md"
  click signin "architecture/contracts/authentication.md"
  click passkeys "architecture/passkeys.md"
  click authz "architecture/authorization.md"
  click signing "architecture/signing.md"
  click collections "architecture/collections.md"
  click storage "architecture/storage.md"
  click components "architecture/components.md"
  click sdk "architecture/sdk.md"
  click frameworks "architecture/sdk.md"
  click webhooks "architecture/webhooks.md"
  click mcp "architecture/agent-access.md"
  click activity "architecture/activity.md"
  click host "architecture/host.md"
  click cli "architecture/cli.md"
  click config "architecture/configuration.md"
  click secrets "architecture/secrets.md"
  click build "architecture/build.md"
  click contracts "architecture/contracts/README.md"
  click identities "architecture/identities.md"
  click gcp "architecture/adapter-gcp/README.md"
  click aws "architecture/adapter-aws/README.md"
  click minio "architecture/adapter-minio.md"
```

The SDK and its framework packages are [`architecture/sdk.md`](architecture/sdk.md); the demos have no document (see Coverage).

## Placement

```mermaid
flowchart LR
  browser[Browser: core's screens, the demos]
  agentHost[AI agent: MCP over HTTPS]
  receivers[Consuming sites' webhook receivers]
  laptop[Operator's machine: genoa build, deploy, rotate-root]
  npm[(npm: the published packages)]
  subgraph consumer [A consuming site: a browser page or a server process]
    linked[SDK and framework packages, linked into the site]
  end
  subgraph project [GCP project genoacms, europe-west3]
    fn[Cloud Run function genoacms: core, built from packages/core]
    buckets[(Cloud Storage: genoacms, genoacms-public)]
    firestore[(Firestore default)]
    sm[Secret Manager]
    idp[Identity Platform]
    hosting[Firebase Hosting: four demo sites]
    demofn[Functions demoSvelte and artifacts]
  end
  browser --> fn & hosting
  agentHost --> fn
  laptop -->|deploy| fn
  fn --> buckets & firestore & sm & idp
  fn -->|signed page events, to the policy's webhookOrigins| receivers
  hosting --> demofn
  demofn -->|reads published documents| buckets
  npm -.->|installed by| laptop
  npm -.->|installed by| linked
  linked -->|reads published documents| buckets
```

The production instance is the one function above. Every package is published to npm from CI
(Testing and release). The demos read the instance's published documents through the two demo
functions and verify every signature in the browser (`packages/demo-deploy/README.md`). The SDK and the
framework packages own nothing: they run inside the process of the site that links them.

## Documents

| Document | Prefix | Codes | Subject | Conforms |
| :-- | :-- | :-- | :-- | :-- |
| [`architecture/configuration.md`](architecture/configuration.md) | `K` | `CFG`, `LDR` | config files, the loader's rules, the manifest and the Vite plugin; the record of the 2026-09 redesign | yes, since 2026-11-26: 28 statements, 27 naming tests (LDR-23 in RFC-0065, LDR-24 in RFC-0079, `auditing`); open finding KF31 |
| [`architecture/host.md`](architecture/host.md) | `D` | `HST` | the host: provider construction, routing, the config's data | yes, since 2026-11-26: 9 statements, all naming tests |
| [`architecture/secrets.md`](architecture/secrets.md) | `S` | `REF`, `DST` | secret references, their resolution, the secrets provider, the development store | yes, since 2026-11-26: 17 statements, all naming tests |
| [`architecture/build.md`](architecture/build.md) | `P` | `BLD`, `ART`, `VND`, `TGT` | the facts Vite receives, the SvelteKit target, the artifact, vendoring, the Node target | yes, since 2026-11-26: 12 statements, 11 naming tests; open findings PF33, PF34 |
| [`architecture/contracts/`](architecture/contracts/README.md) | `C` | `MOD`, `AUTHN`, `STOR`, `CONF`, `DATA`, `LOGS` | the adapter model, the service contracts, and the conformance suites | partly: the index, `authentication.md`, `storage.md`, `database.md` (13 current statements, 12 naming tests; DATA-2 to DATA-10 not yet run at the contract level, DATA-13 not yet against DynamoDB; RFC-0042, RFC-0077 `auditing`) and `conformance.md` conform; sign-in as steps (AUTHN-14 to AUTHN-17, and the changes to AUTHN-2, AUTHN-3, AUTHN-5, AUTHN-8 to AUTHN-11, AUTHN-13 and CONF-4) in RFC-0079 `auditing` (36 current statements, all naming a test: 19 of authentication and conformance, 1 of them partly verified (AUTHN-1, a type), the 16 of `storage.md` and CONF-2; 2 more **New**); `adapter-model.md` conforms since 2026-11-26, 6 statements, all naming tests; `logging.md`, the logging contract, 4 statements, all naming tests (RFC-0051 `auditing`) |
| [`architecture/passkeys.md`](architecture/passkeys.md) | `X` | `PKY` | passkeys in core: the signed document of keys, core's own provider, setup links, and managing passkeys | partly. 6 current statements, all naming a test (RFC-0086 `auditing`); 9 **New**: PKY-7 to PKY-9, PKY-14 and PKY-15 in RFC-0087, the rest without an RFC. |
| [`architecture/identities.md`](architecture/identities.md) | `I` | `PWH`, `IDS` | self-owned identity stores: password hashing, the identity record, sign-in | yes. 12 statements, all **New** (no RFC yet). |
| [`architecture/adapter-gcp/`](architecture/adapter-gcp/README.md) | `G` | `COM`, `STO`, `DB`, `SEC`, `DEP`, `ADP`, `AUTH`, `FAUTH`, `CLG` | everything GenoaCMS runs on Google Cloud | yes. 74 current statements, all naming a test, 6 of them partly verified (STO-8, DB-4 to DB-7, and COM-1, a type); 4 of them the Cloud Logging adapter (RFC-0051 `auditing`); DEP-15 and the changes to DEP-2 to DEP-4 and DEP-13 in RFC-0063 `auditing`; STO-14 in RFC-0073 `auditing`; AUTH-4, AUTH-8 and AUTH-11 in RFC-0080 `auditing`; 4 more are **New** (the Firestore identity store). |
| [`architecture/adapter-aws/`](architecture/adapter-aws/README.md) | `W` | `AWS`, `OBJ`, `DDB`, `ASM`, `LMB`, `CWL` | everything GenoaCMS runs on AWS | yes. 48 current statements, all naming a test, 1 of them partly verified (AWS-1, a type); 5 of them the CloudWatch Logs adapter (RFC-0051 `auditing`); the changes to LMB-2, LMB-3, LMB-9 and LMB-11 in RFC-0063 `auditing`. |
| [`architecture/cli.md`](architecture/cli.md) | `L` | `CLI` | the `genoa` command: its commands, flags, messages and help | yes. 22 current statements, all naming a test (RFC-0074 `auditing`). |
| [`architecture/adapter-minio.md`](architecture/adapter-minio.md) | `M` | `MIO` | the S3-compatible storage adapter, `adapter-minio` | yes. 13 statements, all naming a test (RFC-0037). |
| [`architecture/storage.md`](architecture/storage.md) | `B` | `STS`, `BRW` | storage in core: the permission-checked user layer, the storage browser and its picker mode | yes. 23 current statements, all naming a test (RFC-0038, RFC-0040, RFC-0041 `auditing`). |
| [`architecture/collections.md`](architecture/collections.md) | `O` | `COL`, `DOC`, `LST`, `EDT`, `PCK` | collections in core: the catalog, the document service with field masking, the listing and its selection, the document page and editor, the pickers | yes. 41 current statements, all naming a test (RFC-0041, RFC-0076, RFC-0077 `auditing`). |
| [`architecture/components.md`](architecture/components.md) | `N` | `CMP`, `SRC`, `HIS`, `PUB`, `PGE`, `TRE`, `DRF` | components and pages in core: the catalog of headers, dynamic components' source, the editing history, publication, page entries, the published page tree and the preview of a saved page | yes. 57 current statements, all naming a test; RFC-0045 gave the screens' statements `e2e` tests; CMP-13, CMP-14, PGE-14 to PGE-17 and TRE-5 in RFC-0064 `auditing`; PGE-18 and TRE-6 in RFC-0065 `auditing`; CMP-15 and the changes of RFC-0066 in RFC-0066 `auditing`; DRF-1 to DRF-5 in RFC-0069 `auditing`. |
| [`architecture/authorization.md`](architecture/authorization.md) | `Z` | `ROL`, `GRT`, `MAN`, `TIR`, `RES`, `ADM`, `ENF` | authorization in core: the permission model, the signed manifests, Tier-1 declarations, resolution, administration, enforcement, the roles screen | yes. ROL's 5 statements name a test at `e2e` (RFC-0045); the other 26, written from the code on 2026-11-20, are `unverified`; ZF3 to ZF13 open. |
| [`architecture/webhooks.md`](architecture/webhooks.md) | `WH` | `EVT`, `DLV`, `HKS` | page webhooks: the signed page event, its delivery inside the build, the record of a failed delivery and resending it, the delivery settings and their screen | yes. 13 current statements, all naming a test (RFC-0065 `auditing`). |
| [`architecture/signing.md`](architecture/signing.md) | `Y` | `KEY` | signing in core: the envelope, the key manifest and key files, verification by a consumer, the security policy, the key registry screen | yes. Every statement names its tests: KEY at `e2e` (RFC-0045), ENV, REG and VFY at `unit` (RFC-0048; VFY-4 in RFC-0065 `auditing`), POL at `unit` and `e2e` (RFC-0049, RFC-0065 `auditing`), REG-7 at `unit` (RFC-0053 `auditing`). |
| [`architecture/shell.md`](architecture/shell.md) | `V` | `SHL` | the page shell in core: the mark that a page is interactive only | yes. 1 statement, naming a test at `e2e` (RFC-0046 `auditing`). |
| [`architecture/sdk.md`](architecture/sdk.md) | `F` | `INI`, `TRD`, `PBL`, `RSL`, `RND`, `FWK`, `PRV` | the consumer SDK and its framework packages: initialization, reading a page and the publications it pins, resolving and rendering it, previewing its draft | yes. 23 current statements, all naming a test (RFC-0064, RFC-0066, RFC-0067, RFC-0068, RFC-0075 `auditing`). |
| [`architecture/agent-access.md`](architecture/agent-access.md) | `T` | `AGT`, `MCP`, `TOL` | agents: their declaration, tokens and ceiling, the MCP endpoint, and the tools for components, pages, documents and objects | yes. 39 current statements, all naming a test (RFC-0039; TOL-18 to TOL-29 RFC-0041 `auditing`; TOL-30 RFC-0065 `auditing`; TOL-2, TOL-4 and TOL-6 as changed by RFC-0066 `auditing`; TOL-14 as changed by RFC-0069 `auditing`; MCP-4, TOL-8, TOL-18, TOL-24 and TOL-30 as changed by RFC-0078 `auditing`); MCP-3 is **New** (no RFC yet). |
| [`architecture/activity.md`](architecture/activity.md) | `A` | `ACT`, `LOG` | the activity record: what is recorded post-write in the service layer and written as signed entries through the logging contract | yes. 11 statements: 10 naming tests (LOG-4 in RFC-0051; ACT-1 to ACT-6 and LOG-1 to LOG-3 in RFC-0052, `auditing`; their e2e level not yet run); ACT-7, failed sign-ins and refused tokens, is **New** (no RFC yet). |
| [`rfcs/`](rfcs/README.md) | — | — | implementation specifications, in implementation order. RFC-0001 to RFC-0024 predate the workflow (`sections: legacy`). | — |

## Coverage

What the Specifications cover, measured against the reproducibility principle
([`WORKFLOW.md`](WORKFLOW.md) §1). "None" means that rebuilding the component would need its code.

| Area | Packages | Covered by | State |
| :-- | :-- | :-- | :-- |
| Configuration, host, secrets, build, artifact | `config`, `adapter-secrets-env`, `adapter-node` | `configuration.md`, `host.md`, `secrets.md`, `build.md` | specified, written from the code (KS9); the config types and core's build guard `unverified` (CFG-3, BLD-3) |
| Adapter model and service contracts | `contracts` | `contracts/` | adapter model specified, its types tested (RFC-0062); authentication specified, with its sign-in limits (RFC-0031 `auditing`); storage specified, all 16 statements naming tests, CF44 to CF50 fixed (RFC-0037); database, secrets, language and deployment contracts: none, their types are the only description |
| Conformance suites | `conformance` | `contracts/conformance.md` | covered; open findings CF7 to CF9: the database suite's update and listing checks cannot fail, so GCP DB-5 and DB-7 are effectively unverified at `contract` (GF31) |
| CLI | `cli` | `cli.md` | specified; open finding LF7 |
| GCP | `adapter-gcp`, `sveltekit-adapter-cloud-run-functions` | `adapter-gcp/` | covered; open findings: GF9 (needs paging in the contract first), GF31 (the database conformance suite, CF7); GF47 fixed (RFC-0077, `auditing`); GF43 to GF45 fixed (RFC-0073, `auditing`); GF40 fixed (RFC-0063, `auditing`) |
| AWS | `adapter-aws` | `adapter-aws/` | covered; open finding WF28 (WF1 to WF26 fixed, RFC-0026; WF29, RFC-0063 `auditing`) |
| Other adapters | `adapter-postgres`, `authentication-adapter-array` | `contracts/adapter-model.md` (the adapter model only), RFC-0009, RFC-0010 | partial: behavior per service is in RFCs only. |
| Language adapter and script sandbox | `language-adapter-ts`, `internal` | RFC-0011 | partial |
| Core: authentication and sessions | `core` (`auth/`) | `contracts/authentication.md`: the login page, sign-in in steps and its failure limits (RFC-0079 `auditing`), session revalidation and the admin area's guard (AUTHN-12); which session the cookie may name (AUTHN-19); the session family, tokens and the rest of the cookie: none | partial |
| Core: passkeys | `core`, `config`, `cli` | `passkeys.md` (PKY); `configuration.md` LDR-25; `cli.md` CLI-23, CLI-24 | the document and signing in: specified and tested at `unit` (RFC-0086 `auditing`); setting up and starting again: **New** (RFC-0087); managing: **New** |
| Core: authorization, roles, grants | `core` (`authorization/`) | `authorization.md` (ROL, GRT, MAN, TIR, RES, ADM, ENF) | specified, mostly `unverified`: no test carries the new IDs; the security policy document: none |
| Core: signing, keys, root rotation, manifests | `core` (`signing/`, `bootstrap`) | `signing.md`: the envelope (ENV), the key manifest and key files (REG), the key registry screen (KEY); `secrets.md` (REF-7) | specified and tested at `unit` (RFC-0048), root rotation included (REG-5, POL-4); the bootstrap: none |
| Core: the page shell | `core` (`routes/+layout.svelte`, `(admin)/+layout.svelte`) | `shell.md`: the interactivity mark (SHL) | partial: the layouts, navigation, progress bar, toasts and alerts: none |
| Core: security policy | `core` (`securityPolicy/`) | `signing.md` (POL) | specified and tested at `unit`, the security screen at `e2e` (RFC-0049) |
| Core: collections, database UI | `core` (`database/`, `collections/` routes, `@genoacms/contracts/schemas`) | `collections.md` | specified; all 41 current statements name tests; open findings among OF5, OF9, OF19, OF20, OF25, OF26 |
| Core: storage browser | `core` (`storage/`, routes) | `storage.md` | specified; all 22 statements name tests; BF1 to BF6 and BF8 to BF10 fixed (RFC-0038), BF12 (RFC-0040), BF7 mitigated |
| MinIO | `adapter-minio` | `adapter-minio.md` | specified; conforms (RFC-0037), tested against RustFS, in CI too |
| Core: pages, components, publication, editor | `core` (`components/`, routes) | `components.md` | specified from the code; all 57 statements name tests; open findings NF3, NF9, NF10, NF12 to NF16, NF18 and NF21; NF1, NF2, NF4 to NF8, NF11 and NF17 fixed (RFC-0039), NF36 fixed (RFC-0069) |
| Core: page webhooks | `core` (`webhooks/`, routes), `config`, `sdk` | `webhooks.md`; `components.md` PGE-18, TRE-6; `signing.md` POL-1, VFY-4 | specified and tested at `unit` and `e2e` (RFC-0065 `auditing`) |
| Core: the activity record | `core`, `contracts` | `activity.md`, `contracts/logging.md` | specified, **New**: write-only signed forensic trail over the `logging` contract; dashboard keeps its client-side recent-items list |
| Consumer SDK and demos | `sdk`, `svelte`, `react`, `vue`, `demo-*` | `sdk.md` (INI, TRD, PBL, RSL, RND, FWK, PRV); `signing.md`: verification by a consumer (VFY); `demo-deploy/README.md` (deployment only) | specified: VFY at `unit` (RFC-0048, RFC-0065 `auditing`); `sdk.md` at `unit` (RFC-0064, RFC-0066 to RFC-0068 `auditing`), the preview channel's `e2e` wanted |

## Testing and release

```mermaid
flowchart LR
  trigger[Push to main, or a pull request into it] --> plan[plan: reports of the same code?] & build[check-docs and build]
  plan -->|not reused| unit[unit] & integration[integration and conformance, with Postgres and RustFS] & e2e[e2e, one job per file, each in a bucket of its own]
  trigger --> contract[contract, against GCP and AWS: on main only, never reused]
  plan -->|reused| record
  build & unit & integration & e2e & contract --> record[record.mjs: verification.json]
  record -->|passed, reaching GCP| tested[artifact tested-tree]
  record -->|releasable, on main| release[changesets: version or publish to npm]
```

A release happens only from a push to `main` whose `verification.json` is of that commit and
releasable: the build passed, every test passed, every scenario is covered at the levels it requires
(`scenario-levels`), and the version rises enough for the RFCs' `changes` (WORKFLOW §11). On a pull
request, the contract level is deferred, not run.

A run reuses the reports of an earlier run of this repository instead of running their tests again
(WORKFLOW §11.1). `scripts/ci-reuse.mjs plan` looks for the artifact `tested-<tree>` that a run whose
record passed and that reached GCP keeps for 30 days, with its reports, except the contract level's,
and `origins.json`, the run, commit and tree that wrote each. When the commit has that tree, as a
merge commit has the tree its pull request tested, the run reuses every report but the contract
level's, and runs only the build, the checkers and, on `main`, the contract tests. When the commit
differs from its first parent only by a version change, as the changesets version pull request does,
the run reuses only core's `e2e` reports, and runs every other level again: the CLI's `e2e` test packs
the packages, whose manifests carry the versions. A run without either runs every level. The
artifact is never taken from a fork's run.

A pull request's run tests a merge commit that GitHub makes for it and that `main` never holds. A run
that reuses a report therefore names the commit of its own history with the report's tree, its first
parent or itself, so that a later run can compare its commit with that one.

### Test levels

`node scripts/test-level.mjs <level>` runs one level and writes its JUnit reports to `reports/<level>/`.

| Level | Meaning here | Runs in CI |
| :-- | :-- | :-- |
| `unit` | a package's vitest tests in `src/`, through its public interface, with external SDKs mocked. Core's component tests, `*.browser.test.ts`, mount components in Chromium through Vitest browser mode | always; CI installs Chromium first |
| `integration` | tests with real collaborators: the file system, a local database or object store, the CLI run as a process (`packages/cli/src/main.test.js`) | always |
| `e2e` | the running system as users meet it: the CLI, a deployed function, core's UI, in the package's `e2e/` directory. Today the SvelteKit adapter's build served by the Functions Framework, and core's screens driven in Chromium through the `playwright` library from Vitest (`packages/core/e2e/`): sign-in and the admin guard, collections, storage, components, pages, roles, signing keys, webhooks, delivered to a receiver the test runs on `127.0.0.1`, and the MCP endpoint, each page load waiting for the page's hydration mark (`shell.md` SHL-1), each file in an instance of its own: its `.genoacms/` and its secrets file, both emptied before and after the file. Every browser test of core is at this level; core has no Playwright Test suite (RFC-0045). Core's `e2e` tests run against core built with `genoa.config/e2e.ts` and served by `@genoacms/adapter-node`, with its instance under `.genoacms/` in the bucket the job names in `GENOACMS_TEST_GCP_BUCKET` | always, one CI job per test file (`test-level.mjs e2e --list`, `--target`), all at once. Each job creates its own bucket, `genoacms-e2e-<run>-<attempt>-<job>`, and deletes it at the end; a push to `main` deletes the ones older than a day that a job left. The CI service account may create, use and delete only buckets so named, and reaches no other bucket but `GCP_TEST_BUCKET`. Core's tests need GCP: CI authenticates on pushes and on pull requests from this repository, not on a fork's, whose core tests are skipped and fail the results check |
| `contract` | tests against the real GCP and AWS services, the adapters' opt-in conformance runs among them | on `main`, with the credentials of the repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_TEST_SERVICE_ACCOUNT`, `GCP_TEST_PROJECT`, `GCP_TEST_BUCKET`, `GCP_TEST_REGION` and `AWS_TEST_ROLE_ARN`, `AWS_TEST_REGION`, `AWS_TEST_BUCKET`, `AWS_TEST_LAMBDA_ROLE`; without them the tests are skipped. Deferred on pull requests. |
| `conformance` | `@genoacms/conformance` run against a local implementation: in memory, Postgres, MinIO | always; the MinIO adapter against RustFS, which CI starts |

Known gaps in the test runs, recorded 2026-09-28 when the project adopted workflow 3.0.0:

- *History.* Until RFC-0045, core's Playwright Test suite (`packages/core/tests/`) ran in no CI job: it built with `genoa.config/development.ts`, which imports gitignored credential files (`build.md` PF32). RFC-0045 moved it into `e2e/`.
- Core is built in CI only for its `e2e` tests, with `genoa.config/e2e.ts`, which reads users from the environment and reaches GCS through the runner's ADC. The `e2e` jobs, of one run or of runs at once, share the Firestore database `(default)` of `GCP_TEST_PROJECT`; each test file names its data after a random run ID. Locally, the `e2e` run overwrites `packages/core/.genoacms/build/`. Its unit tests do run: under Vitest, `vite.config.ts` points `GENOA_CONFIG` at the committed `genoa.config/test.ts`, whose credentials are `env()` references no test resolves, and no unit test reaches a real service.
- **`@genoacms/sdk`** passes every test but exits non-zero on vitest's `Timeout calling "onTaskUpdate"`.
- **`@genoacms/language-adapter-ts`** passes alone, but 16 tests exceed vitest's 5 s timeout when packages run in parallel. CI runs packages one at a time.
- **Comments that explain** (WORKFLOW §6.4) were reduced to ID references only in `adapter-gcp` and `sveltekit-adapter-cloud-run-functions`, the packages a conforming document covers. The other packages, about 14,000 comment lines, keep them until their components have architecture documents to hold the reasons.
- The GCP findings still open are GF9 and GF31, in [`architecture/adapter-gcp/`](architecture/adapter-gcp/README.md).

## History

*History.* Until 2026-09-28 this file held the project's documentation conventions. They became the
Spec Workflow, a separate repository shared across projects, vendored here as `WORKFLOW.md` 1.0.0.

*History.* On 2026-09-28 the project moved from workflow 1.0.0 to 3.0.0: statements declare their test
levels, tests carry statement IDs in their titles, and a verification record gates each release.
