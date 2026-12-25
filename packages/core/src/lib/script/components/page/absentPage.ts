import { isNotFound } from '@genoacms/contracts/storage'
import { NoSuchComponentError } from '#lib/script/components/editor/errors.js'
import { PageEditError } from './edits'

const isAbsentPage = (cause: unknown): boolean => isNotFound(cause) || cause instanceof NoSuchComponentError

/** COMPONENTS.PREVIEW-1: what `read` answers, or the refusal of a page that does not exist. */
async function ofExistingPage<T> (name: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (cause) {
    if (isAbsentPage(cause)) throw new PageEditError('pages/no-such-page', `No page named "${name}"`)
    throw cause
  }
}

export { isAbsentPage, ofExistingPage }
