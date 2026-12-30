import { fork } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'

interface CompilerRequest {
  files: Record<string, string>
  libraries: Record<string, string>
  args: string[]
}

interface CompilerDiagnostic {
  message: string
  severity: 'fatal' | 'warning'
  path?: string
  start?: number
}

interface CompilerAnswer {
  wasm?: Uint8Array
  diagnostics: CompilerDiagnostic[]
}

type Outcome = { answer: CompilerAnswer } | { stopped: 'it took over 20 seconds' | 'it could not finish this body' }

const WORKER = fileURLToPath(new URL('../../dist/wasm/compiler.worker.js', import.meta.url))
const TIME_LIMIT = 20_000
const LOGGED_CHARACTERS = 2000
const EXEC_ARGV = ['--max-old-space-size=96', '--optimize-for-size', '--no-wasm-tier-up']

// WASM.SOURCE-3
const startCompiler = (): ChildProcess => fork(WORKER, [], {
  env: {},
  execArgv: EXEC_ARGV,
  serialization: 'advanced',
  stdio: ['ignore', 'ignore', 'pipe', 'ipc']
})

const keptErrorOutput = (compiler: ChildProcess): (() => string) => {
  let output = ''
  compiler.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    output = (output + chunk).slice(-LOGGED_CHARACTERS)
  })
  return () => output
}

const unfinished = (cause: unknown): Outcome => {
  console.error('[genoacms:language-adapter-ts] the compiler could not finish a body:', cause)
  return { stopped: 'it could not finish this body' }
}

const outcomeOf = async (compiler: ChildProcess, request: CompilerRequest): Promise<Outcome> =>
  await new Promise(resolve => {
    const errorOutput = keptErrorOutput(compiler)
    const endWithCms = (): void => { compiler.kill('SIGKILL') }
    const settle = (outcome: () => Outcome): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      process.off('exit', endWithCms)
      compiler.kill('SIGKILL')
      resolve(outcome())
    }
    let settled = false
    const timer = setTimeout(() => { settle(() => ({ stopped: 'it took over 20 seconds' })) }, TIME_LIMIT)

    process.once('exit', endWithCms)
    compiler.once('message', answer => { settle(() => ({ answer: answer as CompilerAnswer })) })
    compiler.once('close', () => { settle(() => unfinished(errorOutput())) })
    compiler.on('error', error => { settle(() => unfinished(error)) })
    compiler.send(request, error => {
      if (error !== null) settle(() => unfinished(error))
    })
  })

const run = async (request: CompilerRequest): Promise<Outcome> => {
  try {
    return await outcomeOf(startCompiler(), request)
  } catch (error) {
    return unfinished(error)
  }
}

let previous: Promise<unknown> = Promise.resolve()

const compileInProcess = async (request: CompilerRequest): Promise<Outcome> => {
  const next = previous.then(async () => await run(request))
  previous = next
  return await next
}

export { compileInProcess }
export type { CompilerAnswer, CompilerDiagnostic, CompilerRequest, Outcome }
