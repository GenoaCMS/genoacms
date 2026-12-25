import type {
  DirectoryContents,
  DirectoryListingParams,
  ObjectReference,
  ObjectPayload,
  UploadOptions
} from '@genoacms/contracts/storage'
import { hasAnyPermissionOn, requirePermission } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import {
  defaultBucketId,
  getBucketReferences,
  uploadObject,
  moveObject,
  deleteObject,
  listDirectory,
  createDirectory,
  moveDirectory,
  deleteDirectory,
  processDirectoryContents,
  getSignedURL
} from './storage.server'
import { isDirectoryReference } from './browserPaths'
import { recordChange, recordSelection } from '#lib/script/activity/record.server.js'
import { eachInTurn, type SelectionOutcome } from '#lib/script/activity/selections.js'
import type { ActivityTarget } from '#lib/script/activity/entry.js'

// STORAGE.D-1, STORAGE.D-2, STORAGE.D-4, STORAGE.BUCKET-2, STORAGE.BUCKET-3, STORAGE.BUCKET-5

const INTERNAL_STATE = '.genoacms/'
const INTERNAL_STATE_NAME = '.genoacms'

/** Raised when a user operation would change the CMS's own state (STORAGE.BUCKET-5). */
class InternalReadOnlyError extends Error {
  readonly reference: ObjectReference

  constructor (reference: ObjectReference) {
    super(`storage/internal-read-only: ${reference.name}`)
    this.name = 'InternalReadOnlyError'
    this.reference = reference
  }
}

type UserPermission = 'read' | 'write' | 'delete'

const requireOn = (ctx: AuthContext, permission: UserPermission, bucket: string): void =>
  requirePermission(ctx, `storage:bucket:${permission}`, bucket)

// STORAGE.BUCKET-5
const isInternalState = ({ bucket, name }: ObjectReference): boolean =>
  bucket === defaultBucketId &&
  (name.startsWith(INTERNAL_STATE) || name === INTERNAL_STATE_NAME || (isDirectoryReference(name) && INTERNAL_STATE.startsWith(name)) || name === '')

// STORAGE.BUCKET-5
const requireWritable = (...references: ObjectReference[]): void => {
  const internal = references.find(isInternalState)
  if (internal !== undefined) throw new InternalReadOnlyError(internal)
}

const requireChange = (ctx: AuthContext, permission: UserPermission, ...references: ObjectReference[]): void => {
  for (const reference of references) requireOn(ctx, permission, reference.bucket)
  requireWritable(...references)
}

const destinationOf = (reference: ObjectReference, name: string): ObjectReference => ({ bucket: reference.bucket, name })

// STORAGE.BUCKET-1, STORAGE.D-3
const getUserBucketReferences = (ctx: AuthContext) =>
  getBucketReferences().filter(bucket => hasAnyPermissionOn(ctx, 'bucket', bucket.name))

/** Checks every reference as a write would, the permission first, before any is written (STORAGE.BROWSER-16). */
const requireUserWrites = (ctx: AuthContext, references: ObjectReference[]): void =>
  requireChange(ctx, 'write', ...references)

/** Checks every reference as a delete would, the permission first, before any is deleted (STORAGE.BROWSER-16). */
const requireUserDeletes = (ctx: AuthContext, references: ObjectReference[]): void =>
  requireChange(ctx, 'delete', ...references)

const upload = async (ctx: AuthContext, reference: ObjectReference, data: ObjectPayload, options?: UploadOptions) => {
  requireChange(ctx, 'write', reference)
  return await uploadObject(reference, data, options)
}

const moveFile = async (ctx: AuthContext, reference: ObjectReference, newPath: string) => {
  requireChange(ctx, 'write', reference, destinationOf(reference, newPath))
  return await moveObject(reference, newPath)
}

const deleteFile = async (ctx: AuthContext, reference: ObjectReference) => {
  requireChange(ctx, 'delete', reference)
  return await deleteObject(reference)
}

const listUserDirectory = async (ctx: AuthContext, reference: ObjectReference, params?: DirectoryListingParams) => {
  requireOn(ctx, 'read', reference.bucket)
  return params === undefined ? await listDirectory(reference) : await listDirectory(reference, params)
}

const SIGNED_URL_LIFETIME_MS = 3_600_000

// STORAGE.BUCKET-7
const getUserSignedURL = async (ctx: AuthContext, reference: ObjectReference): Promise<{ url: string, expiresAt: Date }> => {
  requireOn(ctx, 'read', reference.bucket)
  const expiresAt = new Date(Date.now() + SIGNED_URL_LIFETIME_MS)
  return { url: await getSignedURL(reference, expiresAt), expiresAt }
}

const moveFolder = async (ctx: AuthContext, reference: ObjectReference, newPath: string) => {
  requireChange(ctx, 'write', reference, destinationOf(reference, newPath))
  return await moveDirectory(reference, newPath)
}

const deleteFolder = async (ctx: AuthContext, reference: ObjectReference) => {
  requireChange(ctx, 'delete', reference)
  return await deleteDirectory(reference)
}

const itemsTarget = (reference: ObjectReference) => ({ bucket: reference.bucket, items: [reference.name] })

const uploadUserObject = async (ctx: AuthContext, reference: ObjectReference, data: ObjectPayload, options?: UploadOptions) =>
  await recordChange(ctx, 'storage.upload', itemsTarget(reference), itemsTarget(reference), async () => await upload(ctx, reference, data, options))

const moveTarget = (reference: ObjectReference, newPath: string) => ({ ...itemsTarget(reference), destination: newPath })

const moveUserObject = async (ctx: AuthContext, reference: ObjectReference, newPath: string) =>
  await recordChange(ctx, 'storage.move', moveTarget(reference, newPath), moveTarget(reference, newPath), async () => await moveFile(ctx, reference, newPath))

const moveUserDirectory = async (ctx: AuthContext, reference: ObjectReference, newPath: string) =>
  await recordChange(ctx, 'storage.move', moveTarget(reference, newPath), moveTarget(reference, newPath), async () => await moveFolder(ctx, reference, newPath))

const deleteUserObject = async (ctx: AuthContext, reference: ObjectReference) =>
  await recordChange(ctx, 'storage.delete', itemsTarget(reference), itemsTarget(reference), async () => await deleteFile(ctx, reference))

const deleteUserDirectory = async (ctx: AuthContext, reference: ObjectReference) =>
  await recordChange(ctx, 'storage.delete', itemsTarget(reference), itemsTarget(reference), async () => await deleteFolder(ctx, reference))

const createUserDirectory = async (ctx: AuthContext, reference: ObjectReference) => {
  const target = { bucket: reference.bucket, directory: reference.name }
  return await recordChange(ctx, 'storage.create-directory', target, target, async () => {
    requireChange(ctx, 'write', reference)
    return await createDirectory(reference)
  })
}

interface Upload { reference: ObjectReference, data: ObjectPayload }
interface Move { reference: ObjectReference, destination: string }

const moveItem = async (ctx: AuthContext, { reference, destination }: Move) =>
  isDirectoryReference(reference.name) ? await moveFolder(ctx, reference, destination) : await moveFile(ctx, reference, destination)

const deleteItem = async (ctx: AuthContext, reference: ObjectReference) =>
  isDirectoryReference(reference.name) ? await deleteFolder(ctx, reference) : await deleteFile(ctx, reference)

type ReferenceOf<T> = (item: T) => ObjectReference

const bucketsOf = <T> (items: T[], referenceOf: ReferenceOf<T>): string[] =>
  [...new Set(items.map(item => referenceOf(item).bucket))]

const inBucket = <T> ({ done, failed }: SelectionOutcome<T>, bucket: string, referenceOf: ReferenceOf<T>): SelectionOutcome<T> => ({
  done: done.filter(item => referenceOf(item).bucket === bucket),
  failed: failed.filter(({ item }) => referenceOf(item).bucket === bucket)
})

/** Records a storage selection once per bucket it reached, in the order the buckets first appear (ACTIVITY.RECORD-2, ACTIVITY.U-15). */
async function recordPerBucket<T> (
  ctx: AuthContext,
  action: string,
  items: T[],
  referenceOf: ReferenceOf<T>,
  outcome: SelectionOutcome<T>,
  extra: ActivityTarget = {}
): Promise<void> {
  for (const bucket of bucketsOf(items, referenceOf)) {
    const target = (selected: T[]): ActivityTarget => ({ bucket, items: selected.map(item => referenceOf(item).name), ...extra })
    await recordSelection(ctx, action, target, inBucket(outcome, bucket, referenceOf))
  }
}

const uploadReference = ({ reference }: Upload): ObjectReference => reference
const moveReference = ({ reference }: Move): ObjectReference => reference
const itself = (reference: ObjectReference): ObjectReference => reference

/** Uploads in turn, carrying on past a failure, and records the selection per bucket (ACTIVITY.RECORD-2, ACTIVITY.U-15). */
const uploadUserObjects = async (ctx: AuthContext, uploads: Upload[]): Promise<SelectionOutcome<Upload>> => {
  const outcome = await eachInTurn(uploads, async ({ reference, data }) => await upload(ctx, reference, data))
  await recordPerBucket(ctx, 'storage.upload', uploads, uploadReference, outcome)
  return outcome
}

/**
 * Moves into `directory` in turn, carrying on past a failure, and records the selection. A move
 * `refuse` answers with an error fails as an item (ACTIVITY.RECORD-2).
 */
const moveUserItems = async (ctx: AuthContext, directory: string, moves: Move[], refuse: (move: Move) => Error | undefined): Promise<SelectionOutcome<Move>> => {
  const outcome = await eachInTurn(moves, async move => {
    const refusal = refuse(move)
    if (refusal !== undefined) throw refusal
    await moveItem(ctx, move)
  })
  await recordPerBucket(ctx, 'storage.move', moves, moveReference, outcome, { destination: directory })
  return outcome
}

/** Deletes in turn, carrying on past a failure, and records the selection per bucket (ACTIVITY.RECORD-2, ACTIVITY.U-15). */
const deleteUserItems = async (ctx: AuthContext, references: ObjectReference[]): Promise<SelectionOutcome<ObjectReference>> => {
  const outcome = await eachInTurn(references, async reference => await deleteItem(ctx, reference))
  await recordPerBucket(ctx, 'storage.delete', references, itself, outcome)
  return outcome
}

// STORAGE.BUCKET-4
const processUserDirectoryContents = async (ctx: AuthContext, bucketId: string, contents: DirectoryContents) => {
  requireOn(ctx, 'read', bucketId)
  const processed = await processDirectoryContents(bucketId, contents)
  return contents.next === undefined ? processed : { ...processed, next: contents.next }
}

export {
  InternalReadOnlyError,
  getUserBucketReferences,
  requireUserWrites,
  requireUserDeletes,
  uploadUserObject,
  moveUserObject,
  deleteUserObject,
  listUserDirectory,
  getUserSignedURL,
  createUserDirectory,
  moveUserDirectory,
  deleteUserDirectory,
  uploadUserObjects,
  moveUserItems,
  deleteUserItems,
  processUserDirectoryContents
}
