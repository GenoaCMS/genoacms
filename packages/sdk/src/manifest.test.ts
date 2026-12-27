import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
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

const sourceImportedBy = (path: string): string[] =>
  importsOf(path)
    .filter(specifier => specifier.startsWith('.'))
    .map(specifier => resolve(dirname(path), specifier.replace(/\.js$/, '.ts')))

const reachableFrom = (entry: string): string[] => {
  const reached = new Set([entry])
  for (const path of reached) sourceImportedBy(path).forEach(next => reached.add(next))
  return [...reached]
}

describe('the package', () => {
  it.fails('SDK.RENDER-5: the package root loads nothing of wasm', () => {
    const folder = join(SOURCES, 'wasm') + sep
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf-8')) as { exports: Record<string, unknown> }

    const reached = reachableFrom(join(SOURCES, 'index.ts'))

    expect(reached.length).toBeGreaterThan(1)
    expect(reached.filter(path => path.startsWith(folder))).toEqual([])
    expect(sourceFiles(SOURCES).filter(path => path.startsWith(folder))).toContain(join(folder, 'index.ts'))
    expect(manifest.exports['./wasm']).toEqual({ import: './dist/wasm/index.js', types: './dist/wasm/index.d.ts' })
  })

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
