import { host } from '#lib/script/host.server.js'
import { callingService } from '#lib/script/failingService.server.js'
import type { DirectoryListingParams, ObjectReference, ObjectPayload, UploadOptions } from '@genoacms/contracts/storage'

type BucketAdapter = Awaited<ReturnType<typeof host.storageForBucket>>

// AGENT.ENDPOINT-4, AGENT.D-10
async function onBucket<T> (reference: ObjectReference, call: (provider: BucketAdapter) => Promise<T>): Promise<T> {
  const provider = await callingService('configuration', async () => await host.storageForBucket(reference.bucket))
  return await callingService('storage service', async () => await call(provider))
}

async function getObject (reference: ObjectReference) {
  return await onBucket(reference, async provider => await provider.getObject(reference))
}

async function uploadObject (reference: ObjectReference, data: ObjectPayload, options?: UploadOptions) {
  return await onBucket(reference, async provider => await provider.uploadObject(reference, data, options ?? {}))
}

async function moveObject (reference: ObjectReference, newPath: string) {
  return await onBucket(reference, async provider => await provider.moveObject(reference, newPath))
}

async function deleteObject (reference: ObjectReference) {
  return await onBucket(reference, async provider => await provider.deleteObject(reference))
}

async function getSignedURL (reference: ObjectReference, expires: Date) {
  return await onBucket(reference, async provider => await provider.getSignedURL(reference, expires))
}

async function getPublicURL (reference: ObjectReference) {
  return await onBucket(reference, async provider => await provider.getPublicURL(reference))
}

async function listDirectory (reference: ObjectReference, params?: DirectoryListingParams) {
  return await onBucket(reference, async provider => await provider.listDirectory(reference, params))
}

async function createDirectory (reference: ObjectReference) {
  return await onBucket(reference, async provider => await provider.createDirectory(reference))
}

async function moveDirectory (reference: ObjectReference, newPath: string) {
  return await onBucket(reference, async provider => await provider.moveDirectory(reference, newPath))
}

async function deleteDirectory (reference: ObjectReference) {
  return await onBucket(reference, async provider => await provider.deleteDirectory(reference))
}

export {
  deleteObject,
  getObject,
  moveObject,
  uploadObject,
  getPublicURL,
  getSignedURL,
  listDirectory,
  createDirectory,
  moveDirectory,
  deleteDirectory
}
