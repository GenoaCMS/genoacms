import type {
  CompilationRequest, CompilationResult, Diagnostic, LanguageAdapter, SignaturePreview, SignatureRequest
} from '@genoacms/internal/languageAdapter'
import { readAndCheck } from './analyze.js'
import { compilationFailed, unsupportedPlatform } from './diagnostics.js'
import { signatureOf } from './signature.js'
import { writeModule } from './write/index.js'

const isFatal = (diagnostic: Diagnostic): boolean => diagnostic.severity === 'fatal'

type Build = Omit<CompilationResult, 'platformBound'>

const emitSignature = ({ shape }: SignatureRequest): SignaturePreview => signatureOf(shape)

const build = async (request: CompilationRequest): Promise<Build> => {
  if (request.platform !== 'web-esmodule') return { diagnostics: [unsupportedPlatform(request.platform)] }

  const { template, diagnostics } = readAndCheck(request)
  if (diagnostics.some(isFatal)) return { diagnostics }

  try {
    return { executableCode: await writeModule(template, request.shape, request.ceilings), diagnostics }
  } catch (error) {
    return { diagnostics: [...diagnostics, compilationFailed(String(error))] }
  }
}

// LIQUID.ADAPTER-2, LIQUID.ADAPTER-4, CONTRACT.LANGUAGE-2
const compileBundle = async (request: CompilationRequest): Promise<CompilationResult> =>
  ({ ...await build(request), platformBound: true })

/** Analyzes and compiles components written as Liquid templates. */
export function createLanguageAdapter (): LanguageAdapter {
  return {
    language: 'liquid',
    analyze: request => ({ diagnostics: readAndCheck(request).diagnostics }),
    emitSignature,
    compileBundle
  }
}
