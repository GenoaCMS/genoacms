import type { CompilationRequest, CompilationResult, LanguageAdapter } from '@genoacms/internal/languageAdapter'
import { diagnosticsOf } from './analyze.js'
import { notImplemented } from './diagnostics.js'
import { signatureOf } from './signature.js'

const compileBundle = (request: CompilationRequest): CompilationResult => {
  const diagnostics = diagnosticsOf(request)
  if (diagnostics.some(diagnostic => diagnostic.severity === 'fatal')) return { diagnostics }
  return { diagnostics: [...diagnostics, notImplemented] }
}

/** Analyzes and compiles components written as Liquid templates. */
export function createLanguageAdapter (): LanguageAdapter {
  return {
    language: 'liquid',
    platforms: ['web-esmodule'],
    analyze: request => ({ diagnostics: diagnosticsOf(request) }),
    emitSignature: signatureOf,
    compileBundle
  }
}
