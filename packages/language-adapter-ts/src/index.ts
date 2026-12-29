import type {
  AnalysisRequest,
  AnalysisResult,
  CompilationRequest,
  CompilationResult,
  ComponentShape,
  Diagnostic,
  LanguageAdapter,
  SignaturePreview,
  SignatureRequest
} from '@genoacms/internal/languageAdapter'
import { assembled, signatureOf as webSignatureOf, type Assembled, type Signature } from './emit.js'
import { compileToWebEsModule, type Build } from './compile.js'
import { compileToWasm } from './wasm/compile.js'
import { signatureOf as wasmSignatureOf } from './wasm/signature.js'
import { refusedNames } from './wasm/names.js'
import { closedBody } from './sast/closed.js'
import { scanBody, scanAssembled, scanImports } from './sast/scan.js'
import type { Platform, RuleContext } from './sast/nodes.js'
import { injectGuards } from './guards/inject.js'
import { DEFAULT_TARGET } from './target.js'

/**
 * Moves a diagnostic from the assembled source into the author's body. One inside the prologue is
 * dropped: it is emitted code, which the author can neither see nor change.
 */
const intoBodyCoordinates = (diagnostic: Diagnostic, prologueLines: number): Diagnostic | undefined => {
  if (diagnostic.line === undefined) return diagnostic
  if (diagnostic.line <= prologueLines) return undefined
  return { ...diagnostic, line: diagnostic.line - prologueLines }
}

const reported = (diagnostics: Diagnostic[], prologueLines: number): Diagnostic[] =>
  diagnostics
    .map(diagnostic => intoBodyCoordinates(diagnostic, prologueLines))
    .filter((diagnostic): diagnostic is Diagnostic => diagnostic !== undefined)

const isFatal = (diagnostic: Diagnostic): boolean => diagnostic.severity === 'fatal'

interface PlatformCompiler {
  name: Platform
  signatureOf: (shape: ComponentShape) => Signature
  refusalsOf: (assembly: Assembled) => Diagnostic[]
  compile: (request: CompilationRequest, assembly: Assembled, target: string) => Promise<Build>
  // CONTRACT.LANGUAGE-2
  platformBound: boolean
}

const contextOf = (
  { shape, fetchOrigins = [] }: AnalysisRequest | CompilationRequest, platform: Platform
): RuleContext => ({ shape, fetchOrigins, platform })

const compileForWeb = async (request: CompilationRequest, assembly: Assembled, target: string): Promise<Build> => {
  const refused = scanImports(request.body, assembly, contextOf(request, 'web-esmodule'))
  if (refused.length > 0) return { diagnostics: refused }

  const guarded = injectGuards(assembly.source, request.ceilings, assembly.prologueLines, request.fetchOrigins)
  const compiled = await compileToWebEsModule(guarded.source, request.platform, target)
  return { ...compiled, diagnostics: reported(compiled.diagnostics, guarded.prologueLines) }
}

const WEB: PlatformCompiler = {
  name: 'web-esmodule',
  signatureOf: webSignatureOf,
  refusalsOf: () => [],
  compile: compileForWeb,
  platformBound: true
}

const PLATFORMS: Record<string, PlatformCompiler> = {
  'web-esmodule': WEB,
  wasm: {
    name: 'wasm',
    signatureOf: wasmSignatureOf,
    refusalsOf: refusedNames,
    compile: compileToWasm,
    platformBound: false
  }
}

const platformOf = (platform: string): PlatformCompiler =>
  Object.hasOwn(PLATFORMS, platform) ? PLATFORMS[platform] : WEB

const assemblyFor = (platform: PlatformCompiler, body: string, shape: ComponentShape): Assembled =>
  assembled(body, platform.signatureOf(shape))

// COMPONENTS.CODE-9
const unfitForCompiling = (assembly: Assembled): Diagnostic[] =>
  assembly.diagnostics.some(isFatal) ? [] : closedBody(assembly)

const isUsable = (diagnostics: Diagnostic[]): boolean => !diagnostics.some(isFatal)

/** Checks what the author wrote against the language's safety rules. */
const analyze = (request: AnalysisRequest): AnalysisResult => {
  const platform = platformOf(request.platform)
  const assembly = assemblyFor(platform, request.body, request.shape)
  const unfit = [...assembly.diagnostics, ...unfitForCompiling(assembly)]
  if (!isUsable(unfit)) return { diagnostics: unfit }

  const context = contextOf(request, platform.name)
  return {
    diagnostics: [
      ...unfit,
      ...scanBody(request.body, context),
      ...reported(scanAssembled(assembly.source, context), assembly.prologueLines),
      ...platform.refusalsOf(assembly)
    ]
  }
}

/** The signature, for the editor to show above the body. */
const emitSignature = (request: SignatureRequest): SignaturePreview =>
  platformOf(request.platform).signatureOf(request.shape)

const build = async (request: CompilationRequest, target: string): Promise<Build> => {
  const platform = platformOf(request.platform)
  const assembly = assemblyFor(platform, request.body, request.shape)
  const unfit = [...assembly.diagnostics, ...unfitForCompiling(assembly)]
  if (!isUsable(unfit)) return { diagnostics: unfit }

  const built = await platform.compile(request, assembly, target)
  return { ...built, diagnostics: [...unfit, ...built.diagnostics] }
}

// CONTRACT.LANGUAGE-2
const createCompileBundle = (target: string) => async (request: CompilationRequest): Promise<CompilationResult> =>
  ({ ...await build(request, target), platformBound: platformOf(request.platform).platformBound })

/** A language adapter compiling to `target`. Each call returns an independent adapter. */
const createLanguageAdapter = (target: string = DEFAULT_TARGET): LanguageAdapter => ({
  language: 'typescript',
  analyze,
  emitSignature,
  compileBundle: createCompileBundle(target)
})

const adapter = createLanguageAdapter()
const { compileBundle } = adapter

export default adapter
export { adapter, analyze, emitSignature, compileBundle, createLanguageAdapter }
export { DEFAULT_TARGET } from './target.js'
export { SAST_BINDING } from './sast/binding.js'
