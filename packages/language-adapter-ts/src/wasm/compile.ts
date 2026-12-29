import type { CompilationRequest, Diagnostic } from '@genoacms/internal/languageAdapter'
import type { Build } from '../compile.js'
import type { Assembly } from '../emit.js'
import { scanImports } from '../sast/scan.js'
import { assembleSource } from './assembly.js'
import type { SourceAssembly } from './assembly.js'
import { compileInProcess } from './compiler.js'
import type { CompilerDiagnostic, CompilerRequest } from './compiler.js'
import { countLoops } from './counting.js'
import type { Counted } from './counting.js'
import { librarySource, moduleSource } from './library.js'
import type { Ceilings } from './library.js'
import { refusedNames } from './names.js'
import { signatureOf } from './signature.js'

const PAGE_BYTES = 65_536
const MOST_PAGES = 65_536

// WASM.MODULE-3
const mostPages = ({ allocation }: Ceilings): number =>
  Math.min(MOST_PAGES, 1 + Math.ceil(allocation / PAGE_BYTES))

const optionsFor = (ceilings: Ceilings): string[] => [
  '-O2', '--runtime', 'incremental', '--noUnsafe', '--lib', 'lib',
  '--use', 'abort=~lib/genoa/__abort', '--maximumMemory', String(mostPages(ceilings))
]

const requestOf = ({ shape, ceilings }: CompilationRequest, component: string): CompilerRequest => ({
  files: { 'module.ts': moduleSource(shape), 'component.ts': component },
  libraries: { 'genoa.ts': librarySource(ceilings) },
  args: optionsFor(ceilings)
})

const placeIn = (body: string, offset: number): Pick<Diagnostic, 'line' | 'column'> => {
  const before = body.slice(0, offset).split('\n')
  return { line: before.length, column: before[before.length - 1].length + 1 }
}

const placement = (body: string, assembly: SourceAssembly, counted: Counted) =>
  ({ message, severity, path, start }: CompilerDiagnostic): Diagnostic => {
    const offset = path === 'component.ts' && start !== undefined ? assembly.bodyOffsetOf(start) : undefined
    return {
      type: 'language-rule',
      severity,
      rule: 'compilation-failed',
      message,
      ...(offset === undefined ? {} : placeIn(body, counted.originalOffsetOf(offset)))
    }
  }

const withoutRepeats = (diagnostics: Diagnostic[]): Diagnostic[] =>
  [...new Map(diagnostics.map(one => [JSON.stringify([one.message, one.line, one.column]), one])).values()]

const stoppedCompiler = (why: string): Diagnostic => ({
  type: 'language-rule',
  severity: 'fatal',
  rule: 'compiler-stopped',
  message: `The compiler was stopped: ${why}.`
})

// WASM.MODULE-4
const importRefusals = (code: Uint8Array): Diagnostic[] =>
  WebAssembly.Module.imports(new WebAssembly.Module(new Uint8Array(code))).map(({ module, name }) => ({
    type: 'language-rule',
    severity: 'fatal',
    rule: 'wasm-import',
    message: `A component cannot import. "${module}.${name}" would have to come from the program that runs it.`
  }))

const compiled = async (request: CompilationRequest): Promise<Build> => {
  const signature = signatureOf(request.shape).text
  const counted = countLoops(signature, request.body)
  const assembly = assembleSource(signature, counted.body)
  const outcome = await compileInProcess(requestOf(request, assembly.source))
  if ('stopped' in outcome) return { diagnostics: [stoppedCompiler(outcome.stopped)] }

  const { wasm, diagnostics } = outcome.answer
  const reported = withoutRepeats(diagnostics.map(placement(request.body, assembly, counted)))
  if (wasm === undefined) return { diagnostics: reported }

  const imports = importRefusals(wasm)
  if (imports.length > 0) return { diagnostics: [...reported, ...imports] }
  return { executableCode: wasm, diagnostics: reported }
}

const compileToWasm = async (request: CompilationRequest, assembly: Assembly): Promise<Build> => {
  const { body, shape, fetchOrigins } = request
  const imports = scanImports(body, assembly, { shape, fetchOrigins, platform: 'wasm' })
  const refused = [...imports, ...refusedNames(assembly)]
  if (refused.length > 0) return { diagnostics: refused }
  return await compiled(request)
}

export { compileToWasm }
