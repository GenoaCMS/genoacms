import { fork } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { brotliCompressSync, constants } from 'node:zlib'
import { build } from 'esbuild'

const PACKAGE = fileURLToPath(new URL('..', import.meta.url))
const OUTPUT = join(PACKAGE, 'dist', 'wasm')
const WORKER = join(OUTPUT, 'compiler.worker.js')
const OPTIMIZER = 'binaryen.wasm.br'
const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d]
const EMBEDDED_OPTIMIZER = /(\w+)\(`\\0asm/g
const READ_OPTIMIZER = '__genoaReadOptimizer'

const resolveFrom = (directory) => createRequire(join(directory, 'package.json'))

const directoryOf = (require, name) =>
  require.resolve(name).replace(new RegExp(`(node_modules/${name}).*$`), '$1')

const assemblyscript = dirname(resolveFrom(PACKAGE).resolve('assemblyscript/package.json'))
const binaryen = directoryOf(resolveFrom(assemblyscript), 'binaryen')
const long = directoryOf(resolveFrom(assemblyscript), 'long')

const endOfTemplate = (source, opening) => {
  for (let at = opening + 1; at < source.length; at++) {
    if (source[at] === '\\') at++
    else if (source[at] === '`') return at + 1
  }
  throw new Error('bundleCompiler: the embedded optimizer is not terminated')
}

const embeddedOptimizerIn = (source) => {
  const found = [...source.matchAll(EMBEDDED_OPTIMIZER)]
  if (found.length !== 1) throw new Error(`bundleCompiler: expected one embedded optimizer, found ${found.length}`)
  const [{ index, 1: decoder }] = found
  const opening = index + decoder.length + 1
  const end = endOfTemplate(source, opening)
  if (source[end] !== ')') throw new Error('bundleCompiler: the embedded optimizer is not decoded as expected')
  return { decoder, start: index, end: end + 1, literal: source.slice(opening, end) }
}

const decoderSource = (source, name) => {
  const declaration = source.match(new RegExp(`function ${name}\\(\\w+\\)\\{[^}]*\\}`))
  if (declaration === null) throw new Error('bundleCompiler: the decoder of the embedded optimizer is not found')
  return declaration[0]
}

const decoded = (source, { decoder, literal }) => {
  const bytes = runInNewContext(`${decoderSource(source, decoder)};${decoder}(${literal})`)
  if (!WASM_MAGIC.every((byte, at) => bytes[at] === byte)) throw new Error('bundleCompiler: the optimizer is not WebAssembly')
  return Uint8Array.from(bytes)
}

const compressed = (bytes) =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } })

const READER =
  'import { readFileSync as __genoaReadFile } from "node:fs";' +
  'import { brotliDecompressSync as __genoaDecompress } from "node:zlib";' +
  `function ${READ_OPTIMIZER} () { return __genoaDecompress(__genoaReadFile(new URL("./${OPTIMIZER}", import.meta.url))) }\n`

const extractOptimizer = () => {
  const source = readFileSync(join(binaryen, 'index.js'), 'utf8')
  const embedded = embeddedOptimizerIn(source)
  writeFileSync(join(OUTPUT, OPTIMIZER), compressed(decoded(source, embedded)))
  return READER + source.slice(0, embedded.start) + `${READ_OPTIMIZER}()` + source.slice(embedded.end)
}

const readingTheOptimizerFromItsFile = (contents) => ({
  name: 'optimizer-beside-the-bundle',
  setup (bundle) {
    bundle.onLoad({ filter: /[\\/]node_modules[\\/]binaryen[\\/]index\.js$/ }, () => ({ contents, loader: 'js' }))
  }
})

const bundleWorker = async (binaryenSource) => {
  await build({
    entryPoints: [join(PACKAGE, 'src', 'wasm', 'compiler.worker.ts')],
    outfile: WORKER,
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    legalComments: 'eof',
    logLevel: 'warning',
    plugins: [readingTheOptimizerFromItsFile(binaryenSource)]
  })
}

const MODIFICATION = `This package bundles AssemblyScript, Binaryen and long.
One thing was changed: the WebAssembly that binaryen/index.js holds as text is in ${OPTIMIZER},
compressed with Brotli, and the bundle reads it from there. The bundle is also minified.
`

const copyLicences = () => {
  const licences = join(OUTPUT, 'licenses')
  mkdirSync(licences, { recursive: true })
  copyFileSync(join(assemblyscript, 'LICENSE'), join(licences, 'assemblyscript.LICENSE'))
  copyFileSync(join(assemblyscript, 'NOTICE'), join(licences, 'assemblyscript.NOTICE'))
  copyFileSync(join(binaryen, 'LICENSE'), join(licences, 'binaryen.LICENSE'))
  copyFileSync(join(long, 'LICENSE'), join(licences, 'long.LICENSE'))
  writeFileSync(join(licences, 'MODIFICATIONS.txt'), MODIFICATION)
}

const FIRST_COMPONENT = {
  files: { 'module.ts': 'export function first (): i32 { return 1 }' },
  libraries: {},
  args: ['-O2']
}

const compilesAComponent = async () => {
  const compiler = fork(WORKER, [], { env: {}, serialization: 'advanced' })
  try {
    const answer = await new Promise((resolve, reject) => {
      compiler.once('message', resolve)
      compiler.once('error', reject)
      compiler.once('exit', (code) => reject(new Error(`bundleCompiler: the bundle ended with ${code}`)))
      compiler.send(FIRST_COMPONENT)
    })
    if (!WebAssembly.validate(answer.wasm)) throw new Error('bundleCompiler: the bundle does not compile a first component')
  } finally {
    compiler.kill('SIGKILL')
  }
}

mkdirSync(OUTPUT, { recursive: true })
await bundleWorker(extractOptimizer())
copyLicences()
await compilesAComponent()
