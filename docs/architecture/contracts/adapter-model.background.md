---
type: background
---

# The adapter model: background

Why [`adapter-model.md`](adapter-model.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-16

**Adapters are two modules: a descriptor and a runtime.** The *descriptor* is SDK-free. It
declares the service kind, which options are secrets, whether the adapter is development-only, an
option validator, and the bare specifier of its runtime module (ADAPTER-1). The *runtime* exports a
factory `create(resolvedOptions, ctx)`. The config names the descriptor.
*Why:* the loader and the build can validate every provider, and choose a SvelteKit adapter, without
loading a single SDK: CONFIG.D-1 applied to adapters. The external proposal ran validators inside the
adapter module, which brought CONFIG.F-7 back.
*Cost:* an adapter ships two entry points per service, plus a registry augmentation.

### D-17

**Adapter runtimes are loaded by bare specifier at runtime, not bundled.** The host's loader is
a dynamic `import()` whose argument the bundler cannot analyze, so adapter packages stay external in
every SvelteKit adapter's output (CONFIG.F-23), and the build lists them in the artifact's `package.json`
(BUILD.ARTIFACT-2).
*Why:* bundling cloud SDKs is fragile (gRPC clients load proto files by path) and outside our
control for third-party SvelteKit adapters.
*Cost:* the deployment must install dependencies, which every target already does for core's own
externals. Resolution relies on Node's walk-up from the installed core: CONFIG.S-5 showed it holds under
npm, pnpm's default hoisting and `hoist: false` for packages the project depends on directly, not
for transitive ones, which is why the SvelteKit adapter is loaded through the descriptor (ADAPTER-2).
Yarn PnP is untested, and a SvelteKit adapter that traces dependencies (such as Vercel's nft) may
treat a non-analyzable `import()` differently.

### D-26

**One JSON rule, stated once.** `secret()` and `env()` always yield strings. When the descriptor
declares an option as `'json'`, the host parses the string before calling `create` (SECRETS.REFERENCE-3).
`inline()` passes its value through unchanged. There is no content sniffing, so a string secret that
begins with `{` is never misread.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-18 | Package names: `@genoacms/contracts` and `@genoacms/config`. `@genoacms/cloudabstraction` is deleted. | RFC-0001, RFC-0016 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-67 | *History.* **No release proves the adapter model's types** (ADAPTER-1 to ADAPTER-4, ADAPTER-6). They are checked by `tsc` over `test/types/`, which writes no JUnit report, so `check-results.mjs` cannot see them, and they stay `unverified`. `packages/contracts` already runs `.test-d.ts` type tests under Vitest, which do report. Found converting this document, 2026-11-26. | fixed, RFC-0062 (`4dcc3bbc`) |

## Verification

- **S-9, Specification from the types, at `f18f6205`, 2026-11-26.** Written from `packages/contracts/src/adapter.d.ts`, `references.d.ts`, `registry.d.ts` and `index.js`, and checked against `test/types/contracts.test.ts`. No falsification audit of these statements has run.

## History

*History.* The descriptor and runtime split, the references and the registries came with the
2026-09 redesign (RFC-0001), which replaced `@genoacms/cloudabstraction`'s `Extension` generic
(CONFIG.F-8). This text was split out of `configuration.md` on 2026-10-02 and restructured under the Spec
Workflow on 2026-11-26 (S-9). Its IDs clashed with the contracts register: U4 is U-18, D2 D-16 and
D4 D-17.
