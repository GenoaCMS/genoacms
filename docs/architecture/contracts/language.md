---
type: architecture
title: The language contract
codes: [LANGUAGE]
verified: a26a8985
---

# The language contract

## Overview

A language adapter turns the body an author wrote into something a consumer runs. Core asks it three things for one
**platform** at a time, such as `web-esmodule` or `wasm`: whether the body is safe, what stands around it, and the build.

```mermaid
flowchart LR
  core["Publishing and the code editor"] -->|"body, attributes, platform"| adapter[Language adapter]
  adapter -->|diagnostics, signature, build| core
  core -->|signed build| consumer[Consumer]
  click core "../components/publication.md"
  click consumer "../sdk.md"
  click adapter "../language-adapter-liquid.md"
```

The TypeScript adapter builds for both ([`wasm.md`](../wasm.md)). The type stays in `@genoacms/internal`, and `@genoacms/contracts` exports it
([`adapter-model.md`](adapter-model.md)).

### Open findings

None.

## Specification

#### CONTRACT.LANGUAGE-1 · The language adapter

```ts
interface LanguageAdapter {
  readonly language: string
  emitSignature: (request: { shape: ComponentShape, platform: string }) => SignaturePreview | Promise<SignaturePreview>
  analyze: (request: SourceRequest & { platform: string, fetchOrigins: readonly string[] }) => AnalysisResult | Promise<AnalysisResult>
  compileBundle: (request: CompilationRequest) => CompilationResult | Promise<CompilationResult>
}

interface ComponentShape { attributes: Record<string, Attribute>, attributeOrder: string[] }   // COMPONENTS.CATALOG-2
interface SourceRequest { body: string, shape: ComponentShape }
interface SignaturePreview { text: string, diagnostics: Diagnostic[] }
interface AnalysisResult { diagnostics: Diagnostic[] }

interface CompilationRequest extends SourceRequest {
  platform: string
  ceilings: { fuel: number, depth: number, allocation: number }
  fetchOrigins: readonly string[]
}

interface CompilationResult {
  executableCode?: string | Uint8Array         // absent only with a fatal diagnostic
  platformBound: boolean                       // LANGUAGE-2
  diagnostics: Diagnostic[]
}

interface Diagnostic {
  type: 'language-rule' | 'security-rule'
  rule: string                                 // the adapter's own, or one of GenoaCMS's security rules
  severity: 'fatal' | 'warning'
  message: string
  line?: number                                // from 1, in the body
  column?: number
}
```

The platforms are declared by the adapter's descriptor, as its language is ([`adapter-model.md`](adapter-model.md) CONTRACT.ADAPTER-1), so
that core knows them without constructing the adapter. Each method is given one of them, and answers for that one alone. An attribute, a name or a construct the platform cannot
have is a fatal diagnostic, not an exception. `analyze` reaches neither the network nor the file system.

- Test: `packages/language-adapter-ts/src/index.test.ts`, `packages/language-adapter-liquid/src/module.test.ts`
- Level: unit (wanted conformance: there is no suite for language adapters yet)

#### CONTRACT.LANGUAGE-2 · Whether a build is bound to its platform

`platformBound` says whether the build needs something only its own platform has. Core reads nothing else about a platform: it has
no list of them, and knows none by name.

| Build | `platformBound` | Because |
| :-- | :-- | :-- |
| `web-esmodule`, TypeScript or Liquid | `true` | it makes DOM nodes, and needs JavaScript |
| `wasm` | `false` | it imports nothing (`wasm.md` WASM.MODULE-4), so any program can run it |

- Test: `packages/language-adapter-ts/src/index.test.ts`, `packages/language-adapter-ts/src/wasm/source.test.ts`, `packages/language-adapter-liquid/src/module.test.ts`
- Level: unit (wanted conformance: there is no suite for language adapters yet)

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-27 | The adapter says whether a build is bound to its platform | LANGUAGE-2 | [why](language.background.md#d-27) |
| D-28 | Everything an adapter answers is for one platform | LANGUAGE-1 | [why](language.background.md#d-28) |
| D-29 | The descriptor declares the platforms | LANGUAGE-1 | [why](language.background.md#d-29) |
