import { defineRuntime } from '@genoacms/contracts'
import type { LanguageAdapter } from '@genoacms/internal/languageAdapter'
import { createLanguageAdapter } from './index.js'
import type { LiquidLanguageOptions } from './descriptor.js'

/** The host's entry point. */
export default defineRuntime<LiquidLanguageOptions, LanguageAdapter>({ create: () => createLanguageAdapter() })
