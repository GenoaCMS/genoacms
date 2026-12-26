import { languageProvider } from '@genoacms/config'
import type {} from '@genoacms/language-adapter-ts'
import type {} from '@genoacms/language-adapter-liquid'

// What compiled components are lowered to. Defaults to es2020, which every browser with ES
// module support understands. Raise it for smaller, more modern output at the cost of the
// browsers below it. Applies to revisions compiled from here on; published ones are never
// rebuilt, so they keep verifying against the target they were compiled for.
export const typescript = languageProvider('@genoacms/language-adapter-ts', { target: 'es2020' })

/**
 * What components may be authored in. Each adapter parses, analyzes and compiles one language,
 * and declares which one. A component records its language, so an instance can hold several at
 * once. This is a list, with at most one adapter for each language.
 */
export const languages = {
  providers: [
    typescript,
    languageProvider('@genoacms/language-adapter-liquid', {})
  ]
}
