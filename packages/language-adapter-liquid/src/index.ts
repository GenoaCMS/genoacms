import type {
  CompilationRequest, CompilationResult, Diagnostic, LanguageAdapter
} from '@genoacms/internal/languageAdapter'
import { readAndCheck } from './analyze.js'
import { compilationFailed, unsupportedPlatform } from './diagnostics.js'
import { signatureOf } from './signature.js'
import { writeModule } from './write/index.js'

const isFatal = (diagnostic: Diagnostic): boolean => diagnostic.severity === 'fatal'

// LIQUID.ADAPTER-2, LIQUID.ADAPTER-4
const compileBundle = async (request: CompilationRequest): Promise<CompilationResult> => {
  if (request.platform !== 'web-esmodule') return { diagnostics: [unsupportedPlatform(request.platform)] }

  const { template, diagnostics } = readAndCheck(request)
  if (diagnostics.some(isFatal)) return { diagnostics }

  try {
    return { executableCode: await writeModule(template, request.shape, request.ceilings), diagnostics }
  } catch (error) {
    return { diagnostics: [...diagnostics, compilationFailed(String(error))] }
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
