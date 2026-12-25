import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SOURCES = fileURLToPath(new URL('.', import.meta.url))
const MANIFEST = fileURLToPath(new URL('../package.json', import.meta.url))
const FRAMEWORK = /^(svelte|react|react-dom|vue|@sveltejs\/[^/]+|@vue\/[^/]+|@genoacms\/(svelte|react|vue))(\/.*)?$/
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.[cm]?[jt]sx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : []
  })

const importsOf = (path: string): string[] =>
  [...readFileSync(path, 'utf-8').matchAll(SPECIFIER)].map(match => match[1])

describe('the package', () => {
  it('SDK.RENDER-3: the SDK depends on no framework and imports none', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf-8')) as Record<string, Record<string, string> | undefined>
    const dependencies = ['dependencies', 'peerDependencies', 'optionalDependencies']
      .flatMap(field => Object.keys(manifest[field] ?? {}))
    const files = sourceFiles(SOURCES)

    expect(files.length).toBeGreaterThan(0)
    expect(dependencies.filter(name => FRAMEWORK.test(name))).toEqual([])
    expect(files.flatMap(importsOf).filter(specifier => FRAMEWORK.test(specifier))).toEqual([])
  })
})
