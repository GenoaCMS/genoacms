import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const PACKAGE = fileURLToPath(new URL('..', import.meta.url))

export default function setup (): void {
  execFileSync('pnpm', ['exec', 'tsc'], { cwd: PACKAGE, stdio: 'inherit' })
  execFileSync(process.execPath, ['scripts/bundleCompiler.mjs'], { cwd: PACKAGE, stdio: 'inherit' })
}
