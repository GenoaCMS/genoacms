import type { CaughtError } from '@sveltejs/kit/hooks'

const hasStack = (error: Error): error is Error & { stack: string } => error.stack !== undefined && error.stack !== ''

function logErrorChain (error: unknown): void {
  let rest = error
  while (rest instanceof Error) {
    if (hasStack(rest)) console.error(rest.stack)
    rest = rest.cause
  }
  if (rest) console.error(String(rest))
}

/** Logs a caught error as SvelteKit's default `handleError` does (ACT-4). */
function logServerError (caught: CaughtError): void {
  if (caught.kind === 'validation') console.error('Remote function schema validation failed:', caught.issues)
  if (caught.kind === 'unknown') logErrorChain(caught.error)
}

export { logServerError }
