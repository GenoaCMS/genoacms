import type {
  AnalysisRequest,
  AnalysisResult,
  CompilationRequest,
  CompilationResult,
  Diagnostic,
  LanguageAdapter,
  SignaturePreview,
  SignatureRequest
} from '@genoacms/internal/languageAdapter'
import { assemble, signatureOf } from './emit.js'
import { compileToWebEsModule, type Build } from './compile.js'
import { scanBody, scanAssembled } from './sast/scan.js'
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

/** Checks what the author wrote against the language's safety rules. */
const analyze = (request: AnalysisRequest): AnalysisResult => {
  const { source, prologueLines, diagnostics } = assemble(request.body, request.shape)
  if (diagnostics.some(isFatal)) return { diagnostics }

  return {
    diagnostics: [
      ...diagnostics,
      ...scanBody(request.body, request.shape, request.fetchOrigins),
      ...reported(scanAssembled(source, request.shape, request.fetchOrigins), prologueLines)
    ]
  }
}

/** The signature, for the editor to show above the body. */
const emitSignature = ({ shape }: SignatureRequest): SignaturePreview => signatureOf(shape)

const build = async (request: CompilationRequest, target: string): Promise<Build> => {
  const { source, prologueLines, diagnostics } = assemble(request.body, request.shape)
  if (diagnostics.some(isFatal)) return { diagnostics }

  const refused = scanBody(request.body, request.shape)
  if (refused.length > 0) return { diagnostics: [...diagnostics, ...refused] }

  const guarded = injectGuards(source, request.ceilings, prologueLines, request.fetchOrigins)
  const compiled = await compileToWebEsModule(guarded.source, request.platform, target)
  return {
    ...compiled,
    diagnostics: [...diagnostics, ...reported(compiled.diagnostics, guarded.prologueLines)]
  }
}

// CONTRACT.LANGUAGE-2
const createCompileBundle = (target: string) => async (request: CompilationRequest): Promise<CompilationResult> =>
  ({ ...await build(request, target), platformBound: true })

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
