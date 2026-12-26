import type { Diagnostic, LanguageAdapter } from '@genoacms/internal/languageAdapter'

const refusal: Diagnostic = {
  type: 'language-rule',
  rule: 'not-implemented',
  severity: 'fatal',
  message: 'The Liquid adapter compiles nothing yet.'
}

/** Analyzes and compiles components written as Liquid templates. */
export function createLanguageAdapter (): LanguageAdapter {
  return {
    language: 'liquid',
    platforms: ['web-esmodule'],
    analyze: () => ({ diagnostics: [refusal] }),
    emitSignature: () => ({ text: '', diagnostics: [refusal] }),
    compileBundle: () => ({ diagnostics: [refusal] })
  }
}
