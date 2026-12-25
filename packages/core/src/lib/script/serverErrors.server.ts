import type { CaughtError } from '@sveltejs/kit/hooks'

const hasStack = (error: Error): error is Error & { stack: string } => error.stack !== undefined && error.stack !== ''

function formatNonError (value: unknown): string {
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

function logErrorChain (error: unknown): void {
  const seen = new Set<unknown>()
  let rest = error
  while (rest instanceof Error && !seen.has(rest)) {
    seen.add(rest)
    if (hasStack(rest)) console.error(rest.stack)
    rest = rest.cause
  }
  if (rest !== undefined && rest !== null && rest !== false && rest !== 0 && rest !== '' && !seen.has(rest)) {
    console.error(formatNonError(rest))
  }
}

const tagOf = (errorId: string): string => `[genoacms:error] [${errorId}]`

/** Logs an error and each of its causes under the correlation ID the user is shown (SHELL.PAGE-2). */
function logErrorWithId (error: unknown, errorId: string): void {
  console.error(tagOf(errorId))
  logErrorChain(error)
}

function logIssues (issues: unknown, errorId?: string): void {
  const prefix = errorId === undefined ? '' : `${tagOf(errorId)} `
  console.error(`${prefix}Remote function schema validation failed:`, issues)
}

function logFault (error: unknown, errorId?: string): void {
  if (errorId === undefined) logErrorChain(error)
  else logErrorWithId(error, errorId)
}

/** Logs a caught error as SvelteKit's default `handleError` does, under its correlation ID (ACTIVITY.RECORD-4, SHELL.PAGE-2). */
function logServerError (caught: CaughtError, errorId?: string): void {
  if (caught.kind === 'validation') logIssues(caught.issues, errorId)
  if (caught.kind === 'unknown') logFault(caught.error, errorId)
}

export { logServerError, logErrorWithId }
