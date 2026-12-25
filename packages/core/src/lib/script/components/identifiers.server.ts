import { ObjectNotFoundError } from '@genoacms/contracts/storage'
import { defaultBucketId } from '#lib/script/storage/storage.server.js'

const IDENTIFIER = /^[A-Za-z0-9_-]+$/

/** The identifier as one segment of a path. Any other names no object, so it is not found (COMPONENTS.CATALOG-16). */
const identifierSegment = (identifier: string): string => {
  if (typeof identifier !== 'string' || !IDENTIFIER.test(identifier)) {
    throw new ObjectNotFoundError({ bucket: defaultBucketId, name: String(identifier) })
  }
  return identifier
}

export { identifierSegment }
