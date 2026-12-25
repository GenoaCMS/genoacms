import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { inject } from 'vitest'
import { CORE, withoutVitest } from './build'

export interface Ran { code: number | null, stdout: string, stderr: string }

const CLI_SOURCES = join(CORE, '..', 'cli', 'src')
const CONFIG = join('genoa.config', 'e2e.ts')

const instanceEnvironment = (): NodeJS.ProcessEnv => ({
  ...withoutVitest(process.env),
  GENOACMS_E2E_SECRETS: inject('secretsFile'),
  GENOACMS_E2E_ORIGIN: inject('origin')
})

/** A Node process of its own on the instance, without a terminal. */
async function node (args: string[]): Promise<Ran> {
  const child = spawn(process.execPath, args, { cwd: CORE, env: instanceEnvironment(), stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString() })
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString() })
  return await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', code => { resolve({ code, stdout, stderr }) })
  })
}

export async function genoa (...args: string[]): Promise<Ran> {
  return await node([join(CLI_SOURCES, 'index.js'), ...args, '--config', CONFIG])
}

/** `genoa passkey-reset` asks a question, which needs a terminal, so this runs what it runs once confirmed (CLI.COMMAND-24). */
export async function resetPasskeys (): Promise<Ran> {
  const vite = pathToFileURL(join(CLI_SOURCES, 'vite.js')).href
  const environment = { GENOA_PROJECT: CORE, GENOA_MODE: 'development', GENOA_CONFIG: join(CORE, CONFIG) }
  const script = `
    import { runCoreScript } from ${JSON.stringify(vite)}
    await runCoreScript(${JSON.stringify(CORE)}, 'scripts/passkeys.ts', ${JSON.stringify(environment)}, async core => { await core.resetPasskeys() })
    process.exit(0)
  `
  return await node(['--input-type=module', '--eval', script])
}
