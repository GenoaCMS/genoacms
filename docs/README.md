---
type: docs-index
workflow: 6.0.0
levels: [unit, integration, e2e, contract, conformance]
sources: [packages]
audit-from: 41
two-plane-from: 64
scenario-levels: [e2e]
landing-from: 91
---

# GenoaCMS documentation

The architecture documents and RFCs of GenoaCMS, maintained under the Spec Workflow
([`WORKFLOW.md`](WORKFLOW.md)): people review specifications, agents write code, and tests connect the
two. The user-facing documentation site is a separate package, `packages/docs`.

Check the documents from the repository root with `pnpm run docs:check`
(`check-docs.mjs` and `check-diagrams.mjs` in `docs/tools/`). Both run in CI.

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
    passkeys["Passkeys"]
    authz[Authorization]
    signing[Signing keys]
    collections[Collections]
    storage[Storage browser]
    components[Components and compositions]
    webhooks[Composition webhooks]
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
  liquid[Liquid language adapter]
  wasm[WebAssembly target]
  native[Native program]
  gcp[GCP adapters]
  aws[AWS adapters]
  minio[MinIO adapter]
  sdk[SDK]
  frameworks[Framework packages]
  demos[Consumer demos]
  user --> shell
  shell --> signin & authz & signing & collections & storage & components & webhooks
  components -->|on build| webhooks
  webhooks -->|sign, allowed origins| signing
  webhooks -->|signed composition events| site
  components -->|signed drafts, in the editor's frame| site
  agent -->|bearer token| mcp
  mcp --> components & collections & storage
  collections -->|file pickers| storage
  collections -->|query: database contract| contracts
  components -->|document references| collections
  components -->|templates, for their code| liquid
  liquid -->|modules it runs| sdk
  components -->|bodies for wasm| wasm
  wasm -->|modules it runs| sdk & native
  collections & components & authz -->|verify, sign| signing
  signin -->|sign-ins under way| signing
  signin -->|"core's own provider"| passkeys
  shell & cli --> passkeys
  passkeys -->|who is known| authz
  passkeys -->|a key from the root seed| signing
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
  demos -->|show compositions with| sdk & frameworks
  sdk -->|signed trees and publications| components
  click shell "architecture/shell.md"
  click signin "architecture/contracts/authentication.md"
  click passkeys "architecture/passkeys.md"
  click authz "architecture/authorization.md"
  click signing "architecture/signing.md"
  click collections "architecture/collections.md"
  click storage "architecture/storage.md"
  click components "architecture/components/README.md"
  click liquid "architecture/language-adapter-liquid.md"
  click wasm "architecture/wasm.md"
  click sdk "architecture/sdk.md"
  click frameworks "architecture/sdk.md"
  click demos "architecture/demos.md"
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

The SDK and its framework packages are [`architecture/sdk.md`](architecture/sdk.md). The four demo
sites that use them are [`architecture/demos.md`](architecture/demos.md).

## Placement

```mermaid
flowchart LR
  browser[Browser: core's screens, the demos]
  agentHost[AI agent: MCP over HTTPS]
  receivers[Consuming sites' webhook receivers]
  laptop[Operator's machine: genoa build, deploy, rotate-root]
  npm[(npm: the published packages)]
  game[A person's terminal: the game in C, built from the repository]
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
  fn -->|signed composition events, to the policy's webhookOrigins| receivers
  hosting --> demofn
  game -->|reads published documents| hosting
  demofn -->|reads published documents| buckets
  npm -.->|installed by| laptop
  npm -.->|installed by| linked
  linked -->|reads published documents| buckets
```

The production instance is the one function above. Every package is published to npm from CI
(Testing and release). The demos read the instance's published documents through the two demo
functions and verify every signature in the browser ([`architecture/demos.md`](architecture/demos.md)). The SDK and the
framework packages own nothing: they run inside the process of the site that links them. The game in C runs on a person's machine,
and reads from any address that serves the documents, or from a directory ([`architecture/wasm.md`](architecture/wasm.md)).

## Documents

| Document | Namespace | Codes | Subject | Conforms |
| :-- | :-- | :-- | :-- | :-- |
| [`architecture/configuration.md`](architecture/configuration.md) | `CONFIG` | `FILE`, `LOADER` | config files, the loader's rules, the manifest and the Vite plugin; the record of the 2026-09 redesign | yes, since 2026-11-26: 28 statements, 27 naming tests (CONFIG.LOADER-23 in RFC-0065, CONFIG.LOADER-24 in RFC-0079, `auditing`); open finding CONFIG.F-31; the list of languages in RFC-0094, `auditing`. |
| [`architecture/host.md`](architecture/host.md) | `HOST` | `SERVICE` | the host: provider construction, routing, the config's data | yes, since 2026-11-26: 9 statements, all naming tests |
| [`architecture/secrets.md`](architecture/secrets.md) | `SECRETS` | `REFERENCE`, `DEVSTORE` | secret references, their resolution, the secrets provider, the development store | yes, since 2026-11-26: 17 statements, all naming tests |
| [`architecture/build.md`](architecture/build.md) | `BUILD` | `RUN`, `ARTIFACT`, `VENDOR`, `NODE` | the facts Vite receives, the SvelteKit target, the artifact, vendoring, the Node target | yes, since 2026-11-26: 12 statements, 11 naming tests; open findings BUILD.F-33, BUILD.F-34 |
| [`architecture/contracts/`](architecture/contracts/README.md) | `CONTRACT` | `ADAPTER`, `SIGNIN`, `STORAGE`, `CONFORMANCE`, `DATABASE`, `LOGGING`, `LANGUAGE` | the adapter model, the service contracts, and the conformance suites | partly: the index, `authentication.md`, `storage.md`, `database.md` (13 current statements, 12 naming tests; CONTRACT.DATABASE-2 to CONTRACT.DATABASE-10 not yet run at the contract level, CONTRACT.DATABASE-13 not yet against DynamoDB; RFC-0042, RFC-0077 `auditing`) and `conformance.md` conform; sign-in as steps (CONTRACT.SIGNIN-14 to CONTRACT.SIGNIN-17, and the changes to CONTRACT.SIGNIN-2, CONTRACT.SIGNIN-3, CONTRACT.SIGNIN-5, CONTRACT.SIGNIN-8 to CONTRACT.SIGNIN-11, CONTRACT.SIGNIN-13 and CONTRACT.CONFORMANCE-4) in RFC-0079 `auditing` (36 current statements, all naming a test: 19 of authentication and conformance, 1 of them partly verified (CONTRACT.SIGNIN-1, a type), the 16 of `storage.md` and CONTRACT.CONFORMANCE-2; 2 more **New**); `adapter-model.md` conforms since 2026-11-26, 6 statements, all naming tests; `logging.md`, the logging contract, 4 statements, all naming tests (RFC-0051 `auditing`) |
| [`architecture/passkeys.md`](architecture/passkeys.md) | `PASSKEYS` | `KEY` | passkeys in core: the signed document of keys, core's own provider, setup links, and managing passkeys | yes. 15 statements, all naming a test (RFC-0086 to RFC-0090 `auditing`). |
| [`architecture/identities.md`](architecture/identities.md) | `IDENTITY` | `PASSWORD`, `STORE` | self-owned identity stores: password hashing, the identity record, sign-in | yes. 12 statements, all **New** (no RFC yet). |
| [`architecture/adapter-gcp/`](architecture/adapter-gcp/README.md) | `GCP` | `SHARED`, `STORAGE`, `DATABASE`, `SECRETS`, `DEPLOYMENT`, `SVELTEKIT`, `SIGNIN`, `FIRESTORE`, `LOGGING` | everything GenoaCMS runs on Google Cloud | yes. 74 current statements, all naming a test, 6 of them partly verified (GCP.STORAGE-8, GCP.DATABASE-4 to GCP.DATABASE-7, and GCP.SHARED-1, a type); 4 of them the Cloud Logging adapter (RFC-0051 `auditing`); GCP.DEPLOYMENT-15 and the changes to GCP.DEPLOYMENT-2 to GCP.DEPLOYMENT-4 and GCP.DEPLOYMENT-13 in RFC-0063 `auditing`; GCP.STORAGE-14 in RFC-0073 `auditing`; GCP.SIGNIN-4, GCP.SIGNIN-8 and GCP.SIGNIN-11 in RFC-0080 `auditing`; 4 more are **New** (the Firestore identity store). |
| [`architecture/adapter-aws/`](architecture/adapter-aws/README.md) | `AWS` | `SHARED`, `STORAGE`, `DATABASE`, `SECRETS`, `DEPLOYMENT`, `LOGGING` | everything GenoaCMS runs on AWS | yes. 48 current statements, all naming a test, 1 of them partly verified (AWS.SHARED-1, a type); 5 of them the CloudWatch Logs adapter (RFC-0051 `auditing`); the changes to AWS.DEPLOYMENT-2, AWS.DEPLOYMENT-3, AWS.DEPLOYMENT-9 and AWS.DEPLOYMENT-11 in RFC-0063 `auditing`. |
| [`architecture/cli.md`](architecture/cli.md) | `CLI` | `COMMAND` | the `genoa` command: its commands, flags, messages and help | yes. 24 current statements, all naming a test (RFC-0074, RFC-0087 `auditing`). |
| [`architecture/adapter-minio.md`](architecture/adapter-minio.md) | `MINIO` | `STORAGE` | the S3-compatible storage adapter, `adapter-minio` | yes. 13 statements, all naming a test (RFC-0037). |
| [`architecture/storage.md`](architecture/storage.md) | `STORAGE` | `BUCKET`, `BROWSER` | storage in core: the permission-checked user layer, the storage browser and its picker mode | yes. 23 current statements, all naming a test (RFC-0038, RFC-0040, RFC-0041 `auditing`). |
| [`architecture/collections.md`](architecture/collections.md) | `COLLECTIONS` | `CATALOG`, `DOCUMENT`, `LIST`, `EDITOR`, `PICKER` | collections in core: the catalog, the document service with field masking, the listing and its selection, the document page and editor, the pickers | yes. 41 current statements, all naming a test (RFC-0041, RFC-0076, RFC-0077, RFC-0091 `auditing`). |
| [`architecture/components/`](architecture/components/README.md) | `COMPONENTS` | `CATALOG`, `CODE`, `HISTORY`, `PUBLICATION`, `COMPOSITION`, `TREE`, `PREVIEW` | components and compositions in core: the catalog of headers, dynamic components' source, the editing history, publication, composition entries, the published composition tree and the preview of a saved composition | yes. 57 current statements, all naming a test; RFC-0045 gave the screens' statements `e2e` tests; COMPONENTS.CATALOG-13, COMPONENTS.CATALOG-14, COMPONENTS.COMPOSITION-14 to COMPONENTS.COMPOSITION-17 and COMPONENTS.TREE-5 in RFC-0064 `auditing`; COMPONENTS.COMPOSITION-18 and COMPONENTS.TREE-6 in RFC-0065 `auditing`; COMPONENTS.CATALOG-15 and the changes of RFC-0066 in RFC-0066 `auditing`; COMPONENTS.PREVIEW-1 to COMPONENTS.PREVIEW-5 in RFC-0069 `auditing`. |
| [`architecture/language-adapter-liquid.md`](architecture/language-adapter-liquid.md) | `LIQUID` | `ADAPTER`, `TEMPLATE`, `VALUE`, `OUTPUT`, `FILTER` | dynamic components written as Liquid templates: the translation to a JavaScript module, the tags, values, output and filters | yes. 25 current statements, all naming a test (RFC-0093 `auditing`). |
| [`architecture/wasm.md`](architecture/wasm.md) | `WASM` | `MODULE`, `SOURCE`, `CONSUMER` | dynamic components built for WebAssembly: the module and how it is called, the body in AssemblyScript, a native program that runs a composition | yes. Every statement is current and names a test (RFC-0098, RFC-0100 `auditing`) |
| [`architecture/authorization.md`](architecture/authorization.md) | `ACCESS` | `SCREEN`, `GRANT`, `MANIFEST`, `DECLARATION`, `RESOLUTION`, `CHANGE`, `CHECK` | authorization in core: the permission model, the signed manifests, Tier-1 declarations, resolution, administration, enforcement, the roles screen | yes. ACCESS.SCREEN's 5 statements name a test at `e2e` (RFC-0045); the other 26, written from the code on 2026-11-20, are `unverified`; ACCESS.F-3 to ACCESS.F-13 open. |
| [`architecture/webhooks.md`](architecture/webhooks.md) | `WEBHOOKS` | `EVENT`, `DELIVERY`, `SETTINGS` | composition webhooks: the signed composition event, its delivery inside the build, the record of a failed delivery and resending it, the delivery settings and their screen | yes. 13 current statements, all naming a test (RFC-0065 `auditing`). |
| [`architecture/signing.md`](architecture/signing.md) | `SIGNING` | `ENVELOPE`, `REGISTRY`, `VERIFY`, `POLICY`, `SCREEN` | signing in core: the envelope, the key manifest and key files, verification by a consumer, the security policy, the key registry screen | yes. Every statement names its tests: SIGNING.SCREEN at `e2e` (RFC-0045), SIGNING.ENVELOPE, SIGNING.REGISTRY and SIGNING.VERIFY at `unit` (RFC-0048; SIGNING.VERIFY-4 in RFC-0065 `auditing`), SIGNING.POLICY at `unit` and `e2e` (RFC-0049, RFC-0065 `auditing`), SIGNING.REGISTRY-7 at `unit` (RFC-0053 `auditing`). |
| [`architecture/shell.md`](architecture/shell.md) | `SHELL` | `PAGE` | the page shell in core: the mark that a page is interactive only | yes. 1 statement, naming a test at `e2e` (RFC-0046 `auditing`). |
| [`architecture/sdk.md`](architecture/sdk.md) | `SDK` | `INIT`, `READ`, `PUBLICATION`, `RESOLVE`, `RENDER`, `FRAMEWORK`, `PREVIEW` | the consumer SDK and its framework packages: initialization, reading a composition and the publications it pins, resolving and rendering it, previewing its draft | yes. 26 current statements, all naming a test (RFC-0064, RFC-0066, RFC-0067, RFC-0068, RFC-0075, RFC-0099 `auditing`). |
| [`architecture/demos.md`](architecture/demos.md) | `DEMOS` | `ARTIFACT`, `SITE`, `CONTENT`, `DEPLOYMENT` | the four consumer demos: serving published documents from the private bucket, the sites, the compositions they show, their deployment | yes. 15 current statements, 3 of them naming tests: two partly, and DEMOS.CONTENT-3 (RFC-0100 `auditing`), whose test has not run yet; 12 `unverified` (DEMOS.F-1) |
| [`architecture/agent-access.md`](architecture/agent-access.md) | `AGENT` | `ACCOUNT`, `ENDPOINT`, `TOOL` | agents: their declaration, tokens and ceiling, the MCP endpoint, and the tools for components, compositions, documents and objects | yes. 39 current statements, all naming a test (RFC-0039; AGENT.TOOL-18 to AGENT.TOOL-29 RFC-0041 `auditing`; AGENT.TOOL-30 RFC-0065 `auditing`; AGENT.TOOL-2, AGENT.TOOL-4 and AGENT.TOOL-6 as changed by RFC-0066 `auditing`; AGENT.TOOL-14 as changed by RFC-0069 `auditing`; AGENT.ENDPOINT-4, AGENT.TOOL-8, AGENT.TOOL-18, AGENT.TOOL-24 and AGENT.TOOL-30 as changed by RFC-0078 `auditing`); AGENT.ENDPOINT-3 is **New** (no RFC yet). |
| [`architecture/activity.md`](architecture/activity.md) | `ACTIVITY` | `RECORD`, `LOG` | the activity record: what is recorded post-write in the service layer and written as signed entries through the logging contract | yes. 11 statements: 10 naming tests (ACTIVITY.LOG-4 in RFC-0051; ACTIVITY.RECORD-1 to ACTIVITY.RECORD-6 and ACTIVITY.LOG-1 to ACTIVITY.LOG-3 in RFC-0052, `auditing`; their e2e level not yet run); ACTIVITY.RECORD-7, failed sign-ins and refused tokens, is **New** (no RFC yet). |
| [`rfcs/`](rfcs/README.md) | — | — | implementation specifications, in implementation order. RFC-0001 to RFC-0024 predate the workflow (`sections: legacy`). | — |

## Coverage

What the Specifications cover, measured against the reproducibility principle
([`WORKFLOW.md`](WORKFLOW.md) §1). "None" means that rebuilding the component would need its code.

| Area | Packages | Covered by | State |
| :-- | :-- | :-- | :-- |
| Configuration, host, secrets, build, artifact | `config`, `adapter-secrets-env`, `adapter-node` | `configuration.md`, `host.md`, `secrets.md`, `build.md` | specified, written from the code (CONFIG.S-9); the config types and core's build guard `unverified` (CONFIG.FILE-3, BUILD.RUN-3) |
| Adapter model and service contracts | `contracts` | `contracts/` | adapter model specified, its types tested (RFC-0062); authentication specified, with its sign-in limits (RFC-0031 `auditing`); storage specified, all 16 statements naming tests, CONTRACT.F-44 to CONTRACT.F-50 fixed (RFC-0037); database, secrets, language and deployment contracts: none, their types are the only description |
| Conformance suites | `conformance` | `contracts/conformance.md` | covered; open findings CONTRACT.F-7 to CONTRACT.F-9: the database suite's update and listing checks cannot fail, so GCP GCP.DATABASE-5 and GCP.DATABASE-7 are effectively unverified at `contract` (GCP.F-31) |
| CLI | `cli` | `cli.md` | specified; open finding CLI.F-7 |
| GCP | `adapter-gcp`, `sveltekit-adapter-cloud-run-functions` | `adapter-gcp/` | covered; open findings: GCP.F-9 (needs paging in the contract first), GCP.F-31 (the database conformance suite, CONTRACT.F-7); GCP.F-47 fixed (RFC-0077, `auditing`); GCP.F-43 to GCP.F-45 fixed (RFC-0073, `auditing`); GCP.F-40 fixed (RFC-0063, `auditing`) |
| AWS | `adapter-aws` | `adapter-aws/` | covered; open finding AWS.F-28 (AWS.F-1 to AWS.F-26 fixed, RFC-0026; AWS.F-29, RFC-0063 `auditing`) |
| Other adapters | `adapter-postgres`, `authentication-adapter-array` | `contracts/adapter-model.md` (the adapter model only), RFC-0009, RFC-0010 | partial: behavior per service is in RFCs only. |
| Language adapters and script sandbox | `language-adapter-ts`, `internal`; `language-adapter-liquid` | `language-adapter-liquid.md`, RFC-0011 | Liquid specified and tested at `unit`, `integration` and `e2e` (RFC-0093 `auditing`); the TypeScript adapter partial, in RFC-0011 only |
| WebAssembly target, and native programs | `language-adapter-ts`, `sdk`, `demo-c` | `wasm.md`, `demos.md` DEMOS.CONTENT-3, `contracts/language.md`; `components/` COMPONENTS.CODE-7, COMPONENTS.PUBLICATION-8, COMPONENTS.COMPOSITION-25, COMPONENTS.TREE-7; `sdk.md` SDK.RESOLVE-5, SDK.RENDER-4, SDK.RENDER-5 | current: the build, the website and the native program (RFC-0096 to RFC-0100 `auditing`) |
| Core: authentication and sessions | `core` (`auth/`) | `contracts/authentication.md`: the login page, sign-in in steps and its failure limits (RFC-0079 `auditing`), session revalidation and the admin area's guard (CONTRACT.SIGNIN-12); which session the cookie may name (CONTRACT.SIGNIN-19); the session family, tokens and the rest of the cookie: none | partial |
| Core: passkeys | `core`, `config`, `cli` | `passkeys.md` (PASSKEYS.KEY); `configuration.md` CONFIG.LOADER-25; `cli.md` CLI.COMMAND-23, CLI.COMMAND-24 | specified and tested at `unit` and `e2e` (RFC-0086 to RFC-0090 `auditing`) |
| Core: authorization, roles, grants | `core` (`authorization/`) | `authorization.md` (ACCESS.SCREEN, ACCESS.GRANT, ACCESS.MANIFEST, ACCESS.DECLARATION, ACCESS.RESOLUTION, ACCESS.CHANGE, ACCESS.CHECK) | specified, mostly `unverified`: no test carries the new IDs; the security policy document: none |
| Core: signing, keys, root rotation, manifests | `core` (`signing/`, `bootstrap`) | `signing.md`: the envelope (SIGNING.ENVELOPE), the key manifest and key files (SIGNING.REGISTRY), the key registry screen (SIGNING.SCREEN); `secrets.md` (SECRETS.REFERENCE-7) | specified and tested at `unit` (RFC-0048), root rotation included (SIGNING.REGISTRY-5, SIGNING.POLICY-4); the bootstrap: none |
| Core: the page shell | `core` (`routes/+layout.svelte`, `(admin)/+layout.svelte`) | `shell.md`: the interactivity mark (SHELL.PAGE) | partial: the layouts, navigation, progress bar, toasts and alerts: none |
| Core: security policy | `core` (`securityPolicy/`) | `signing.md` (SIGNING.POLICY) | specified and tested at `unit`, the security screen at `e2e` (RFC-0049) |
| Core: collections, database UI | `core` (`database/`, `collections/` routes, `@genoacms/contracts/schemas`) | `collections.md` | specified; all 41 current statements name tests; open findings among COLLECTIONS.F-5, COLLECTIONS.F-9, COLLECTIONS.F-19, COLLECTIONS.F-20, COLLECTIONS.F-25, COLLECTIONS.F-26 |
| Core: storage browser | `core` (`storage/`, routes) | `storage.md` | specified; all 22 statements name tests; STORAGE.F-1 to STORAGE.F-6 and STORAGE.F-8 to STORAGE.F-10 fixed (RFC-0038), STORAGE.F-12 (RFC-0040), STORAGE.F-7 mitigated |
| MinIO | `adapter-minio` | `adapter-minio.md` | specified; conforms (RFC-0037), tested against RustFS, in CI too |
| Core: compositions, components, publication, editor | `core` (`components/`, routes) | `components/` | specified from the code; all 57 statements name tests; open findings COMPONENTS.F-3, COMPONENTS.F-9, COMPONENTS.F-10, COMPONENTS.F-12 to COMPONENTS.F-15, COMPONENTS.F-18 and COMPONENTS.F-21; COMPONENTS.F-1, COMPONENTS.F-2, COMPONENTS.F-4 to COMPONENTS.F-8, COMPONENTS.F-11 and COMPONENTS.F-17 fixed (RFC-0039), COMPONENTS.F-36 fixed (RFC-0069) |
| Core: composition webhooks | `core` (`webhooks/`, routes), `config`, `sdk` | `webhooks.md`; `components/` COMPONENTS.COMPOSITION-18, COMPONENTS.TREE-6; `signing.md` SIGNING.POLICY-1, SIGNING.VERIFY-4 | specified and tested at `unit` and `e2e` (RFC-0065 `auditing`) |
| Core: the activity record | `core`, `contracts` | `activity.md`, `contracts/logging.md` | specified, **New**: write-only signed forensic trail over the `logging` contract; dashboard keeps its client-side recent-items list |
| Consumer SDK | `sdk`, `svelte`, `react`, `vue` | `sdk.md` (SDK.INIT, SDK.READ, SDK.PUBLICATION, SDK.RESOLVE, SDK.RENDER, SDK.FRAMEWORK, SDK.PREVIEW); `signing.md`: verification by a consumer (SIGNING.VERIFY) | specified: SIGNING.VERIFY at `unit` (RFC-0048, RFC-0065 `auditing`); `sdk.md` at `unit` (RFC-0064, RFC-0066 to RFC-0068 `auditing`), the preview channel's `e2e` wanted |
| Consumer demos | `demo-*`, `core` (`demo/`) | `demos.md` (DEMOS.ARTIFACT, DEMOS.SITE, DEMOS.CONTENT, DEMOS.DEPLOYMENT) | specified, written from the code; what may leave the bucket is tested at `unit`, the rest `unverified` (DEMOS.F-1) |

## Testing and release

```mermaid
flowchart LR
  trigger[Push to main, or a pull request into it] --> plan[plan: reports of the same code?] & build[check-docs, check-diagrams and build]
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
| `e2e` | the running system as users meet it: the CLI, a deployed function, core's UI, in the package's `e2e/` directory. Today the SvelteKit adapter's build served by the Functions Framework, and core's screens driven in Chromium through the `playwright` library from Vitest (`packages/core/e2e/`): sign-in and the admin guard, collections, storage, components, compositions, roles, signing keys, webhooks, delivered to a receiver the test runs on `127.0.0.1`, and the MCP endpoint, each page load waiting for the page's hydration mark (`shell.md` SHELL.PAGE-1), each file in an instance of its own: its `.genoacms/` and its secrets file, both emptied before and after the file. Every browser test of core is at this level; core has no Playwright Test suite (RFC-0045). Core's `e2e` tests run against core built with `genoa.config/e2e.ts` and served by `@genoacms/adapter-node`, with its instance under `.genoacms/` in the bucket the job names in `GENOACMS_TEST_GCP_BUCKET`. The game in C (`packages/demo-c/e2e/`) is built by its tests with the C compiler of the runner, in CI with AddressSanitizer and UndefinedBehaviorSanitizer, and needs OpenSSL 3.5 and `curl` there | always, one CI job per test file (`test-level.mjs e2e --list`, `--target`), all at once. Each job creates its own bucket, `genoacms-e2e-<run>-<attempt>-<job>`, and deletes it at the end; a push to `main` deletes the ones older than a day that a job left. The CI service account may create, use and delete only buckets so named, and reaches no other bucket but `GCP_TEST_BUCKET`. Core's tests need GCP: CI authenticates on pushes and on pull requests from this repository, not on a fork's, whose core tests are skipped and fail the results check |
| `contract` | tests against the real GCP and AWS services, the adapters' opt-in conformance runs among them | on `main`, with the credentials of the repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_TEST_SERVICE_ACCOUNT`, `GCP_TEST_PROJECT`, `GCP_TEST_BUCKET`, `GCP_TEST_REGION` and `AWS_TEST_ROLE_ARN`, `AWS_TEST_REGION`, `AWS_TEST_BUCKET`, `AWS_TEST_LAMBDA_ROLE`; without them the tests are skipped. Deferred on pull requests. |
| `conformance` | `@genoacms/conformance` run against a local implementation: in memory, Postgres, MinIO | always; the MinIO adapter against RustFS, which CI starts |

Known gaps in the test runs, recorded 2026-09-28 when the project adopted workflow 3.0.0:

- *History.* Until RFC-0045, core's Playwright Test suite (`packages/core/tests/`) ran in no CI job: it built with `genoa.config/development.ts`, which imports gitignored credential files (`build.md` BUILD.F-32). RFC-0045 moved it into `e2e/`.
- Core is built in CI only for its `e2e` tests, with `genoa.config/e2e.ts`, which reads users from the environment and reaches GCS through the runner's ADC. The `e2e` jobs, of one run or of runs at once, share the Firestore database `(default)` of `GCP_TEST_PROJECT`; each test file names its data after a random run ID. Locally, the `e2e` run overwrites `packages/core/.genoacms/build/`. Its unit tests do run: under Vitest, `vite.config.ts` points `GENOA_CONFIG` at the committed `genoa.config/test.ts`, whose credentials are `env()` references no test resolves, and no unit test reaches a real service.
- **`@genoacms/sdk`** passes every test but exits non-zero on vitest's `Timeout calling "onTaskUpdate"`.
- **`@genoacms/language-adapter-ts`** passes alone, but 16 tests exceed vitest's 5 s timeout when packages run in parallel. CI runs packages one at a time.
- **Comments that explain** (WORKFLOW §6.4) were reduced to ID references only in `adapter-gcp` and `sveltekit-adapter-cloud-run-functions`, the packages a conforming document covers. The other packages, about 14,000 comment lines, keep them until their components have architecture documents to hold the reasons.
- The GCP findings still open are GCP.F-9 and GCP.F-31, in [`architecture/adapter-gcp/`](architecture/adapter-gcp/README.md).

## History

*History.* Until 2026-09-28 this file held the project's documentation conventions. They became the
Spec Workflow, a separate repository shared across projects, vendored here as `WORKFLOW.md` 1.0.0.

*History.* On 2026-09-28 the project moved from workflow 1.0.0 to 3.0.0: statements declare their test
levels, tests carry statement IDs in their titles, and a verification record gates each release.
