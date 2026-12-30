import { execFile, spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const PACKAGE = fileURLToPath(new URL('..', import.meta.url))
const PACMAN = join(PACKAGE, 'build', 'pacman')
const DIGEST = join(PACKAGE, 'build', 'digest')
const PROGRAM_TIMEOUT_MS = 60_000

interface Outcome { status: number | null, signal: NodeJS.Signals | null, stdout: Buffer, stderr: string }

interface Picture { width: number, height: number, pixels: string[] }

let building: Promise<unknown> | undefined

const make = async (): Promise<unknown> => await promisify(execFile)(
  'make', ['-C', PACKAGE, ...(process.env.CI === undefined ? [] : ['SANITIZE=1'])], { maxBuffer: 16 * 1024 * 1024 }
)

const built = async (): Promise<unknown> => await (building ??= make())

async function start (file: string, args: string[], input: Buffer = Buffer.alloc(0)): Promise<Outcome> {
  await built()
  return await new Promise((resolve, reject) => {
    const child = spawn(file, args, { env: { ...process.env, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' }, timeout: PROGRAM_TIMEOUT_MS, killSignal: 'SIGKILL' })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk))
    child.stdin.on('error', () => {})
    child.on('error', reject)
    child.on('close', (status, signal) => {
      resolve({ status, signal, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr).toString('latin1') })
    })
    child.stdin.end(input)
  })
}

const pacman = async (args: string[]): Promise<Outcome> => await start(PACMAN, args)

const framed = (length: number): Buffer => {
  const prefix = Buffer.alloc(4)
  prefix.writeUInt32LE(length)
  return prefix
}

async function digestsOf (texts: ReadonlyArray<string | Buffer>): Promise<{ outcome: Outcome, lines: string[] }> {
  const input = Buffer.concat(texts.map(text => Buffer.from(text)).flatMap(bytes => [framed(bytes.length), bytes]))
  const outcome = await start(DIGEST, [], input)
  return { outcome, lines: outcome.stdout.toString('utf8').split('\n').slice(0, -1) }
}

const directories: string[] = []

async function directoryOf (documents: Record<string, string | Buffer>): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'genoacms-demo-c-'))
  directories.push(directory)
  for (const [path, content] of Object.entries(documents)) {
    await mkdir(dirname(join(directory, path)), { recursive: true })
    await writeFile(join(directory, path), content)
  }
  return directory
}

async function removeDirectories (): Promise<void> {
  await Promise.all(directories.splice(0).map(async directory => { await rm(directory, { recursive: true, force: true }) }))
}

function pictureOf (ppm: Buffer): Picture {
  const header = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(ppm.subarray(0, 32).toString('latin1'))
  if (header === null) throw new Error(`demo-c/not-a-ppm: ${ppm.subarray(0, 32).toString('latin1')}`)
  const [width, height] = [Number(header[1]), Number(header[2])]
  const data = ppm.subarray(header[0].length)
  if (data.length !== width * height * 3) throw new Error(`demo-c/ppm-length: ${data.length}`)
  const pixels = Array.from({ length: width * height }, (_, index) => `#${data.subarray(index * 3, index * 3 + 3).toString('hex')}`)
  return { width, height, pixels }
}

export { pacman, digestsOf, directoryOf, removeDirectories, pictureOf }
export type { Outcome, Picture }
