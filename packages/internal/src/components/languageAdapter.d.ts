import type { AttributeReference, ComponentHeaderAttributes } from './attributes'
import type { ExecutablePlatform } from './executable'
import type { SastRuleId } from './sast'
import type { GuardBudgets } from './guards'

/** How much a diagnostic matters. A `fatal` one stops a commit; a `warning` is reported and does not. */
type DiagnosticSeverity = 'fatal' | 'warning'

/** What was violated. Both kinds come from the adapter — the security ruleset is its work too. */
type DiagnosticType = 'language-rule' | 'security-rule'

/** Everything a diagnostic carries regardless of which kind of rule produced it. */
interface DiagnosticBase {
  severity: DiagnosticSeverity
  /** What is wrong, in the author's terms. */
  message: string
  line?: number
  column?: number
}

/**
 * A rule of the language itself: a name that cannot become a parameter, two that collide, an import
 * the assembly will not accept, a compile that failed.
 *
 * Its `rule` is an **open string**, because these identifiers belong to the adapter that emitted
 * them. A Kotlin adapter fails in ways a TypeScript one has no name for, and a shared contract
 * enumerating TypeScript's failure modes would either bloat or block it.
 */
interface LanguageRuleDiagnostic extends DiagnosticBase {
  type: 'language-rule'
  rule: string
}

/**
 * A violation of the SAST ruleset.
 *
 * Its `rule` is a **closed union**, because the ruleset is GenoaCMS's rather than any adapter's:
 * every adapter implements the same rules, reports the same identifiers, and is measured against
 * them. That is what lets a coverage report compare two adapters at all.
 */
interface SecurityRuleDiagnostic extends DiagnosticBase {
  type: 'security-rule'
  rule: SastRuleId
}

/**
 * Something the adapter has to say about a source file.
 *
 * **Where** is not optional in practice: a diagnostic an author cannot locate is a refusal without a
 * reason, and the commit it blocks is then a guess. `line` and `column` are 1-based, matching how
 * editors count and how a person reads an error.
 *
 * ## Why the two kinds are separated
 *
 * They were one field with an open string, and that made a compiler crash indistinguishable from a
 * rule that fired. **Coverage is reported as rules rejected over rules attempted**, so a run where the
 * compiler failed six times would have counted six rejections and reported a ruleset working better
 * than it was. Discriminating on `type` makes that miscount unrepresentable rather than merely
 * unlikely.
 *
 * Both kinds are produced by the language adapter — the SAST analysis lives there, since detecting a
 * violation means walking that language's AST. What differs is who owns the *identifier*.
 */
type Diagnostic = LanguageRuleDiagnostic | SecurityRuleDiagnostic

/**
 * A component's parameters, in the order a consumer calls them. The order is the contract: a
 * consumer calls a component positionally.
 */
interface ComponentShape {
  attributes: ComponentHeaderAttributes
  attributeOrder: AttributeReference[]
}

/** What the author wrote, and what it is to be wrapped in. */
interface SourceRequest {
  /** The **body** of the entry function, as the author wrote it. Not a whole module. */
  body: string
  shape: ComponentShape
}

/** What a signature is written out from. */
interface SignatureRequest {
  shape: ComponentShape
  platform: ExecutablePlatform
}

type AnalysisRequest = SourceRequest & {
  platform: ExecutablePlatform
  /** The origins this instance allows, so that a rule can decide a call whose URL is written down. */
  fetchOrigins: readonly string[]
}

interface AnalysisResult {
  /** Everything the adapter has to say, in the author's coordinates. A `fatal` entry stops a publication. */
  diagnostics: Diagnostic[]
}

interface CompilationRequest extends SourceRequest {
  platform: ExecutablePlatform
  /** What the compiled component may spend, from the instance's signed security policy. */
  ceilings: GuardBudgets
  /** The origins a component's data bridge may reach. An empty list permits nothing. */
  fetchOrigins: readonly string[]
}

/**
 * The signature a body is wrapped in, written out so an author can read it. Display only, and
 * exactly what `analyze` and `compileBundle` assemble around.
 */
interface SignaturePreview {
  /** The declaration, without the body. */
  text: string
  /** What stops this shape being emitted: a name that cannot become a parameter, or two that collide. */
  diagnostics: Diagnostic[]
}

interface CompilationResult {
  /** The build, ready to be signed and published: text, or bytes. Absent only with a fatal diagnostic. */
  executableCode?: string | Uint8Array
  /** Whether the build needs something only its own platform has. */
  platformBound: boolean
  diagnostics: Diagnostic[]
}

/**
 * What a language must provide for components to be authored in it. Every method is given one of the
 * platforms the adapter's descriptor declares, and answers for that one alone.
 */
interface LanguageAdapter {
  /** The value a component's `language` field carries to select this adapter. */
  readonly language: string

  /** Checks what the author wrote against the safety rules. Reaches neither the network nor the file system. */
  analyze: (request: AnalysisRequest) => Promise<AnalysisResult> | AnalysisResult

  /** Writes out the signature a body will be wrapped in. */
  emitSignature: (request: SignatureRequest) => Promise<SignaturePreview> | SignaturePreview

  /** Assembles the body into an entry function and builds it for one platform. */
  compileBundle: (request: CompilationRequest) => Promise<CompilationResult> | CompilationResult
}

/** How a language adapter is registered in `genoa.config`. */
type LanguageProvider<Extension extends object = object> = Extension & {
  adapterPath: string
  adapter: Promise<{ default: LanguageAdapter }>
}

export declare const PASSTHROUGH_PARAMETER: 'passthrough'

export type {
  ComponentShape,
  SignaturePreview,
  SignatureRequest,
  SourceRequest,
  LanguageProvider,
  DiagnosticSeverity,
  DiagnosticType,
  DiagnosticBase,
  LanguageRuleDiagnostic,
  SecurityRuleDiagnostic,
  Diagnostic,
  AnalysisRequest,
  AnalysisResult,
  CompilationRequest,
  CompilationResult,
  LanguageAdapter,
  ExecutablePlatform
}
