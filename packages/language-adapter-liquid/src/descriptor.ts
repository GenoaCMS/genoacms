import { defineLanguageAdapter } from '@genoacms/contracts'

export type LiquidLanguageOptions = Record<never, never>

declare module '@genoacms/contracts' {
  interface LanguageAdapters { '@genoacms/language-adapter-liquid': LiquidLanguageOptions }
}

const optionKeys = (options: unknown): string[] =>
  typeof options === 'object' && options !== null ? Object.keys(options) : []

// LIQUID.ADAPTER-1
const descriptor = {
  language: 'liquid',
  platforms: ['web-esmodule'],
  runtime: '@genoacms/language-adapter-liquid/runtime',
  validate: (options: unknown): string[] => optionKeys(options).map(key => `unknown option '${key}'`)
}

/** Free of the parser and the compiler: importing this loads neither. */
export default defineLanguageAdapter<LiquidLanguageOptions>(descriptor)
