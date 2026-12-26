import type {
  CompilationRequest, CompilationResult, Diagnostic, LanguageAdapter
} from '@genoacms/internal/languageAdapter'
import { readAndCheck } from './analyze.js'
import { compilationFailed, notImplemented, placedIn, unsupportedPlatform } from './diagnostics.js'
import { signatureOf } from './signature.js'
import { UnwrittenFilter, writeModule } from './write/index.js'

const isFatal = (diagnostic: Diagnostic): boolean => diagnostic.severity === 'fatal'

const failureOf = (body: string, error: unknown): Diagnostic[] => {
  if (!(error instanceof UnwrittenFilter)) return [compilationFailed(String(error))]
  return placedIn(body, [{ offset: error.filter.offset, diagnostic: notImplemented(error.message) }])
}

// LIQUID.ADAPTER-2, LIQUID.ADAPTER-4
const compileBundle = async (request: CompilationRequest): Promise<CompilationResult> => {
  if (request.platform !== 'web-esmodule') return { diagnostics: [unsupportedPlatform(request.platform)] }

  const { template, diagnostics } = readAndCheck(request)
  if (diagnostics.some(isFatal)) return { diagnostics }

  try {
    return { executableCode: await writeModule(template, request.shape, request.ceilings), diagnostics }
  } catch (error) {
    return { diagnostics: [...diagnostics, ...failureOf(request.body, error)] }
  }
}

/** Analyzes and compiles components written as Liquid templates. */
export function createLanguageAdapter (): LanguageAdapter {
  return {
    language: 'liquid',
    platforms: ['web-esmodule'],
    analyze: request => ({ diagnostics: readAndCheck(request).diagnostics }),
    emitSignature: signatureOf,
    compileBundle
  }
}
