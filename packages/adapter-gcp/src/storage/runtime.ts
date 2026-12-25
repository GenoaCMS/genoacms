import { Readable } from 'node:stream'
import type {
  Adapter,
  DirectoryListingParams,
  ObjectPayload,
  ObjectReference,
  StorageObject
} from '@genoacms/contracts/storage'
import { defineRuntime, type AdapterContext, type Resolved } from '@genoacms/contracts'
import {
  PreconditionFailedError,
  ObjectNotFoundError,
  NotADirectoryError,
  StorageAccessDeniedError,
  isDirectoryName
} from '@genoacms/contracts/storage'
import { type Bucket, type File, type GetFilesOptions, Storage } from '@google-cloud/storage'
import type { GcpStorageOptions } from './descriptor.js'
import { createRetryingReadStream, type ReadRetryOptions } from './readStream.js'

const HTTP_PRECONDITION_FAILED = 412
const HTTP_NOT_FOUND = 404
const HTTP_FORBIDDEN = 403
const SIGNING_DENIAL = /signBlob|PERMISSION_DENIED/i
const DELETE_CONCURRENCY = 10

interface ProviderError {
  name?: unknown
  message?: unknown
  code?: unknown
  status?: unknown
  response?: { status?: unknown }
}

const hasStatus = (error: unknown, status: number): boolean => (error as { code?: number })?.code === status

// GCP.STORAGE-13
const isForbidden = ({ code, status, response }: ProviderError): boolean =>
  [code, status, response?.status].includes(HTTP_FORBIDDEN)

// GCP.STORAGE-13, GCP.F-8
const isSigningDenial = ({ name, message }: ProviderError): boolean =>
  name === 'SigningError' && typeof message === 'string' && SIGNING_DENIAL.test(message)

// GCP.STORAGE-13
function isAccessDenied (error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  return isForbidden(error) || isSigningDenial(error)
}

// GCP.STORAGE-13, CONTRACT.STORAGE-17
async function rejectingAccessDenied<T> (reference: ObjectReference, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    if (isAccessDenied(error)) throw new StorageAccessDeniedError(reference, { cause: error })
    throw error
  }
}

// GCP.STORAGE-4, GCP.STORAGE-7, CONTRACT.STORAGE-16
async function rejectingMissing<T> (reference: ObjectReference, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    if (hasStatus(error, HTTP_NOT_FOUND)) throw new ObjectNotFoundError(reference)
    throw error
  }
}

// GCP.STORAGE-4, GCP.STORAGE-13
async function readVersion (reference: ObjectReference, file: File): Promise<string | undefined> {
  try {
    const [metadata] = await file.getMetadata()
    return metadata.generation === undefined ? undefined : String(metadata.generation)
  } catch (error) {
    if (hasStatus(error, HTTP_NOT_FOUND)) throw new ObjectNotFoundError(reference)
    if (isAccessDenied(error)) throw new StorageAccessDeniedError(reference, { cause: error })
    return undefined
  }
}

// GCP.STORAGE-6, GCP.F-46
const unrepeatable = (payload: ObjectPayload): NodeJS.ReadableStream =>
  typeof payload === 'string' || Buffer.isBuffer(payload) ? Readable.from([payload]) : payload

// GCP.STORAGE-9
function listingQuery (name: string, { limit, startAfter, pageToken }: DirectoryListingParams): GetFilesOptions {
  return {
    prefix: name,
    delimiter: '/',
    autoPaginate: false,
    ...(limit === undefined ? {} : { maxResults: limit }),
    ...(startAfter === undefined ? {} : { startOffset: startAfter }),
    ...(pageToken === undefined ? {} : { pageToken })
  }
}

// GCP.STORAGE-11, GCP.F-38
function everyDepthPage (prefix: string, pageToken: string | undefined): GetFilesOptions {
  return pageToken === undefined ? { prefix, autoPaginate: false } : { prefix, autoPaginate: false, pageToken }
}

// GCP.STORAGE-11, GCP.F-29
async function deleteAtMost (concurrency: number, files: File[]): Promise<void> {
  let next = 0
  let failure: { error: unknown } | undefined
  const work = async (): Promise<void> => {
    while (failure === undefined && next < files.length) {
      const file = files[next++]
      try {
        await file.delete()
      } catch (error) {
        failure ??= { error }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, work))
  if (failure !== undefined) throw failure.error
}

// GCP.STORAGE-11, GCP.D-7, GCP.F-29
async function deleteEveryDepth (bucket: Bucket, prefix: string): Promise<void> {
  let pageToken: string | undefined
  do {
    const [files, nextQuery]: [File[], GetFilesOptions | null, unknown] = await bucket.getFiles(everyDepthPage(prefix, pageToken))
    await deleteAtMost(DELETE_CONCURRENCY, files)
    pageToken = nextQuery?.pageToken
  } while (pageToken !== undefined)
}

// GCP.STORAGE-12, GCP.D-7, GCP.F-22
async function moveEveryDepth (bucket: Bucket, prefix: string, newPrefix: string): Promise<void> {
  const [files] = await bucket.getFiles({ prefix })
  for (const file of files) await file.move(newPrefix + file.name.slice(prefix.length))
}

/**
 * One GCS provider. Each construction owns its clients and its credential, so two providers on this
 * adapter — two GCP projects — never share either.
 */
function createStorageRuntime (
  { projectId, credentials }: Resolved<GcpStorageOptions>,
  ctx: AdapterContext,
  readRetryOptions?: ReadRetryOptions
): Adapter {
  // GCP.SHARED-4, GCP.STORAGE-2
  const clientOptions = credentials === undefined ? { projectId } : { projectId, credentials }
  const storage = new Storage(clientOptions)
  const readStorage = new Storage({ ...clientOptions, retryOptions: { autoRetry: false } })
  const registered = new Set(ctx.resources)

  const getBucket = (name: string): Bucket => {
    if (!registered.has(name)) throw new Error('bucket-unregistered')
    return storage.bucket(name)
  }

  // GCP.STORAGE-3, CONTRACT.STORAGE-3
  const requireDirectoryName = (reference: ObjectReference, { allowRoot }: { allowRoot: boolean }): void => {
    if (!isDirectoryName(reference.name) || (!allowRoot && reference.name === '')) throw new NotADirectoryError(reference)
  }

  const getDirectoryBucket = (reference: ObjectReference, options: { allowRoot: boolean }): Bucket => {
    const bucketInstance = getBucket(reference.bucket)
    requireDirectoryName(reference, options)
    return bucketInstance
  }

  // GCP.STORAGE-4, GCP.STORAGE-14
  const getObject: Adapter['getObject'] = async ({ bucket, name }) => {
    const bucketInstance = getBucket(bucket)
    const file = bucketInstance.file(name)
    const version = await readVersion({ bucket, name }, file)

    return {
      data: createRetryingReadStream(() => readStorage.bucket(bucket).file(name).createReadStream(), readRetryOptions),
      version
    }
  }

  const getPublicURL: Adapter['getPublicURL'] = async ({ bucket, name }) => {
    const bucketInstance = getBucket(bucket)
    const file = bucketInstance.file(name)
    return file.publicUrl()
  }

  const getSignedURL: Adapter['getSignedURL'] = async ({ bucket, name }, expires) => {
    const bucketInstance = getBucket(bucket)
    const file = bucketInstance.file(name)
    const [url] = await rejectingAccessDenied({ bucket, name }, async () => await file.getSignedUrl({
      action: 'read',
      expires
    }))
    return url
  }

  const uploadObject: Adapter['uploadObject'] = async ({ bucket, name }, stream, options) => {
    const bucketInstance = getBucket(bucket)
    const file = bucketInstance.file(name)

    const { ifVersion, ifAbsent } = options ?? {}
    // GCP.STORAGE-6
    const generation = ifAbsent === true ? 0 : ifVersion === undefined ? undefined : Number(ifVersion)

    try {
      await rejectingAccessDenied({ bucket, name }, async () => {
        if (generation === undefined) await file.save(stream, {})
        else await file.save(unrepeatable(stream), { preconditionOpts: { ifGenerationMatch: generation } })
      })
    } catch (error) {
      if (hasStatus(error, HTTP_PRECONDITION_FAILED)) {
        throw new PreconditionFailedError({ bucket, name }, ifAbsent === true
          ? 'object already exists'
          : 'object changed since it was read')
      }
      throw error
    }
  }

  const moveObject: Adapter['moveObject'] = async ({ bucket, name }, newName) => {
    const bucketInstance = getBucket(bucket)
    const file = bucketInstance.file(name)
    await rejectingAccessDenied({ bucket, name }, async () => await file.move(newName))
  }

  const deleteObject: Adapter['deleteObject'] = async ({ bucket, name }) => {
    const bucketInstance = getBucket(bucket)
    const file = bucketInstance.file(name)
    await rejectingAccessDenied({ bucket, name }, async () =>
      await rejectingMissing({ bucket, name }, async () => await file.delete()))
  }

  // GCP.STORAGE-9, GCP.F-21
  const listDirectory: Adapter['listDirectory'] = async (reference, listingParams = {}) => {
    const bucketInstance = getDirectoryBucket(reference, { allowRoot: true })
    const { bucket, name } = reference
    if (listingParams.limit === 0) return { files: [], directories: [] }
    const [listed, nextQuery, apiResponse] =
      (await rejectingAccessDenied(reference, async () => await bucketInstance.getFiles(listingQuery(name, listingParams)))) as [File[], GetFilesOptions | null, { prefixes?: string[] } | undefined]
    const skipped = (itemName: string): boolean => itemName === name || itemName === listingParams.startAfter
    const files = listed.filter(file => !file.name.endsWith('.folderPlaceholder') && !skipped(file.name))
    const prefixes = (apiResponse?.prefixes ?? []).filter(item => !skipped(item))
    const next = nextQuery?.pageToken

    return {
      ...(next === undefined ? {} : { next }),
      files: files.map((file) => {
        return {
          name: file.name,
          // eslint-disable-next-line @typescript-eslint/strict-boolean-expressions
          size: file.metadata.size ? parseInt(file.metadata.size as string) : 0,
          lastModified: new Date(file.metadata.updated as string)
        } satisfies StorageObject
      }),
      directories: prefixes.map(i => {
        const object: ObjectReference = {
          bucket,
          name: i
        }
        return object
      })
    }
  }

  // GCP.STORAGE-10, CONTRACT.D-10
  const createDirectory: Adapter['createDirectory'] = async (reference) => {
    const bucketInstance = getDirectoryBucket(reference, { allowRoot: false })
    const file = bucketInstance.file(`${reference.name}.folderPlaceholder`)
    await rejectingAccessDenied(reference, async () => await file.save(''))
  }

  // GCP.STORAGE-11
  const deleteDirectory: Adapter['deleteDirectory'] = async (reference) => {
    const bucketInstance = getDirectoryBucket(reference, { allowRoot: false })
    await rejectingAccessDenied(reference, async () => { await deleteEveryDepth(bucketInstance, reference.name) })
  }

  // GCP.STORAGE-12
  const moveDirectory: Adapter['moveDirectory'] = async (reference, newName) => {
    const bucketInstance = getDirectoryBucket(reference, { allowRoot: false })
    requireDirectoryName({ bucket: reference.bucket, name: newName }, { allowRoot: false })
    await rejectingAccessDenied(reference, async () => { await moveEveryDepth(bucketInstance, reference.name, newName) })
  }

  return {
    getObject,
    getPublicURL,
    getSignedURL,
    uploadObject,
    moveObject,
    deleteObject,
    listDirectory,
    createDirectory,
    deleteDirectory,
    moveDirectory
  }
}

export { createStorageRuntime }
export default defineRuntime<GcpStorageOptions, Adapter>({
  create: (options, ctx) => createStorageRuntime(options, ctx)
})
