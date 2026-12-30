import { isNotFound } from '@genoacms/contracts/storage'
import { NoSuchComponentError } from '#lib/script/components/editor/errors.js'
import { CompositionEditError } from './edits'

const isAbsentComposition = (cause: unknown): boolean => isNotFound(cause) || cause instanceof NoSuchComponentError

/** COMPONENTS.PREVIEW-1: what `read` answers, or the refusal of a composition that does not exist. */
async function ofExistingComposition<T> (name: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (cause) {
    if (isAbsentComposition(cause)) throw new CompositionEditError('compositions/no-such-composition', `No composition named "${name}"`)
    throw cause
  }
}

export { isAbsentComposition, ofExistingComposition }
