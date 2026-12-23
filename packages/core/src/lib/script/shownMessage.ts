import { isHttpError } from '@sveltejs/kit'

/** What to tell the user about a failed call. An HTTP error keeps its message in `body`, and prints as JSON. */
function shownMessageOf (error: unknown): string {
  if (isHttpError(error)) return error.body.message
  return error instanceof Error ? error.message : String(error)
}

export { shownMessageOf }
