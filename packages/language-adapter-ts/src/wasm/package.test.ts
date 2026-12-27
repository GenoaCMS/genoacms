import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 })

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SIZE_LIMIT = 5 * 1024 * 1024

let consumer: string
let installed: string

const manifestOf = (directory: string): { dependencies?: Record<string, string> } =>
  JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }

const link = (name: string): void => {
  const at = join(consumer, 'node_modules', name)
  mkdirSync(dirname(at), { recursive: true })
  symlinkSync(join(PACKAGE, 'node_modules', name), at, 'dir')
}

const unpack = (): void => {
  const archive = execFileSync('npm', ['pack', '--silent', '--ignore-scripts', '--pack-destination', consumer], { cwd: PACKAGE, encoding: 'utf8' }).trim().split('\n').pop() as string
  mkdirSync(installed, { recursive: true })
  execFileSync('tar', ['-xzf', join(consumer, archive), '-C', installed, '--strip-components=1'])
}

const filesUnder = (directory: string): string[] =>
  readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .map(name => join(directory, name))
    .filter(path => statSync(path).isFile())

const licenceFiles = (): Array<{ of: string, file: string }> => {
  const assemblyscript = dirname(createRequire(join(PACKAGE, 'package.json')).resolve('assemblyscript/package.json'))
  const require = createRequire(join(assemblyscript, 'package.json'))
  const directoryOf = (name: string): string => dirname(require.resolve(name)).replace(new RegExp(`(node_modules/${name}).*$`), '$1')
  return [
    { of: 'assemblyscript', file: join(assemblyscript, 'LICENSE') },
    { of: 'the NOTICE of assemblyscript', file: join(assemblyscript, 'NOTICE') },
    { of: 'binaryen', file: join(directoryOf('binaryen'), 'LICENSE') },
    { of: 'long', file: join(directoryOf('long'), 'LICENSE') }
  ]
}

const BUILD = `
import runtime from '@genoacms/language-adapter-ts/runtime'
import { createRequire } from 'node:module'
const adapter = await runtime.create({}, { name: 'typescript', resources: [] })
const built = await adapter.compileBundle({
  body: 'return passthrough',
  shape: { attributes: {}, attributeOrder: [] },
  platform: 'wasm',
  ceilings: { fuel: 1000, depth: 8, allocation: 1000000 },
  fetchOrigins: []
})
const require = createRequire(process.argv[1])
const found = ['assemblyscript', 'binaryen'].filter(name => { try { require.resolve(name + '/package.json'); return true } catch { return false } })
const module = built.executableCode instanceof Uint8Array && WebAssembly.validate(built.executableCode)
console.log(JSON.stringify({ module, found, diagnostics: built.diagnostics }))
process.exit(0)
`

describe('the packed package', () => {
  beforeAll(() => {
    consumer = mkdtempSync(join(tmpdir(), 'genoa-packed-'))
    installed = join(consumer, 'node_modules', '@genoacms', 'language-adapter-ts')
    unpack()
    for (const name of Object.keys(manifestOf(installed).dependencies ?? {})) link(name)
  })

  afterAll(() => { rmSync(consumer, { recursive: true, force: true }) })

  it('WASM.SOURCE-1: the packed package builds without AssemblyScript installed', () => {
    writeFileSync(join(consumer, 'build.mjs'), BUILD)

    const output = execFileSync(process.execPath, [join(consumer, 'build.mjs')], { cwd: consumer, encoding: 'utf8', env: { ...process.env, NODE_PATH: '' } })

    expect(JSON.parse(output)).toEqual({ module: true, found: [], diagnostics: [] })
  })

  it('WASM.SOURCE-1: the compiler stays small', () => {
    const bundle = join(installed, 'dist', 'wasm')
    expect(existsSync(join(bundle, 'compiler.worker.js'))).toBe(true)
    const files = filesUnder(bundle)

    expect(files.reduce((total, path) => total + statSync(path).size, 0)).toBeLessThan(SIZE_LIMIT)

    const carried = filesUnder(join(bundle, 'licenses')).map(path => readFileSync(path, 'utf8')).join('\n')
    for (const { of, file } of licenceFiles()) {
      expect(carried.includes(readFileSync(file, 'utf8').trim()), of).toBe(true)
    }
  })
})
