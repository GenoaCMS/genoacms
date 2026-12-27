import asc from 'assemblyscript/asc'
import { createCallCounting } from './calls.js'
import { checkParsed, ParsedOtherwise } from './parsed.js'
import { markUnsafe } from './unsafe.js'
import type { CompilerAnswer, CompilerRequest, CompilerDiagnostic } from './compiler.js'

const OUTPUT = 'module.wasm'
const ERROR = 3
const WARNING = 2

interface Reported {
  message: string
  category: number
  range: { start: number, source: { normalizedPath: string } } | null
}

const diagnosticOf = ({ message, category, range }: Reported): CompilerDiagnostic => ({
  message,
  severity: category === ERROR ? 'fatal' : 'warning',
  ...(range === null ? {} : { path: range.source.normalizedPath, start: range.start })
})

const misreadingOf = ({ message, path, start }: ParsedOtherwise): CompilerDiagnostic =>
  ({ message, severity: 'fatal', path, start })

const compile = async ({ files, libraries, args }: CompilerRequest): Promise<CompilerAnswer> => {
  let wasm: Uint8Array | undefined
  const diagnostics: CompilerDiagnostic[] = []
  const { error } = await asc.main(['module.ts', '--outFile', OUTPUT, ...args], {
    readFile: (name: string, baseDir: string) => (baseDir === 'lib' ? libraries[name] : files[name]) ?? null,
    writeFile: (name: string, contents: string | Uint8Array) => {
      if (name === OUTPUT) wasm = contents as Uint8Array
    },
    listFiles: (directory: string) => directory === 'lib' ? Object.keys(libraries) : [],
    reportDiagnostic: (reported: Reported) => {
      if (reported.category >= WARNING) diagnostics.push(diagnosticOf(reported))
    },
    transforms: [checkParsed, markUnsafe, createCallCounting()] as never
  })
  if (error instanceof ParsedOtherwise) return { diagnostics: [misreadingOf(error)] }
  if (error !== null && !diagnostics.some(diagnostic => diagnostic.severity === 'fatal')) throw error

  return { wasm: error === null ? wasm : undefined, diagnostics }
}

process.once('message', (request: CompilerRequest) => {
  compile(request).then(
    answer => { process.send?.(answer) },
    (error: unknown) => {
      console.error(error)
      process.exit(1)
    }
  )
})
