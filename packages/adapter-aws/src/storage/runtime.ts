import type {
  Adapter,
  DirectoryContents,
  DirectoryListingParams,
  ObjectReference,
  StorageObject
} from '@genoacms/contracts/storage'
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type _Error,
  type _Object as S3Object,
  type PutObjectCommandInput,
  type ListObjectsV2CommandInput
} from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { defineRuntime } from '@genoacms/contracts'
import {
  PreconditionFailedError,
  ObjectNotFoundError,
  NotADirectoryError,
  StorageAccessDeniedError,
  isDirectoryName
} from '@genoacms/contracts/storage'
import { clientConfig, type AwsCredentials } from '../shared.js'
import type { AwsStorageOptions } from './descriptor.js'

const PLACEHOLDER = '.folderPlaceholder'
const DELETE_BATCH = 1000
const PRECONDITION_STATUSES = new Set([409, 412])
const HTTP_NOT_FOUND = 404
const HTTP_FORBIDDEN = 403
const ACCESS_DENIED = 'AccessDenied'

const httpStatus = (error: unknown): number | undefined =>
  (error as { $metadata?: { httpStatusCode?: number } } | undefined)?.$metadata?.httpStatusCode

const errorName = (error: unknown): string | undefined => (error as { name?: string } | undefined)?.name

// AWS.STORAGE-3, CONTRACT.STORAGE-16
const isMissingKey = (error: unknown): boolean => errorName(error) === 'NoSuchKey'

// AWS.STORAGE-7, CONTRACT.STORAGE-16
const isMissingOnHead = (error: unknown): boolean => httpStatus(error) === HTTP_NOT_FOUND

// AWS.STORAGE-12
const isAccessDenied = (error: unknown): boolean =>
  httpStatus(error) === HTTP_FORBIDDEN || errorName(error) === ACCESS_DENIED

// AWS.STORAGE-12, CONTRACT.STORAGE-17
async function rejectingAccessDenied<T> (reference: ObjectReference, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    if (isAccessDenied(error)) throw new StorageAccessDeniedError(reference, { cause: error })
    throw error
  }
}

// AWS.STORAGE-10, AWS.STORAGE-12
function deletionFailure (directory: ObjectReference, failure: _Error): Error {
  const { bucket, name } = directory
  if (failure.Code === ACCESS_DENIED) return new StorageAccessDeniedError({ bucket, name: failure.Key ?? name }, { cause: failure })
  return new Error(`storage/delete-failed: ${bucket}/${failure.Key}: ${failure.Code}`)
}

// AWS.STORAGE-8
function listingInput (bucket: string, name: string, params: DirectoryListingParams = {}): ListObjectsV2CommandInput {
  return {
    Bucket: bucket,
    Prefix: name,
    Delimiter: '/',
    ...(params.limit === undefined ? {} : { MaxKeys: params.limit }),
    ...(params.startAfter === undefined ? {} : { StartAfter: params.startAfter }),
    ...(params.pageToken === undefined ? {} : { ContinuationToken: params.pageToken })
  }
}

const isFile = (name: string) => (object: S3Object): boolean =>
  object.Key !== undefined && object.Key !== name && !object.Key.endsWith(PLACEHOLDER)

const toStorageObject = (object: S3Object): StorageObject => ({
  name: object.Key as string,
  size: object.Size ?? 0,
  lastModified: object.LastModified as Date
})

function batches<T> (items: T[], size: number): T[][] {
  const result: T[][] = []
  for (let start = 0; start < items.length; start += size) result.push(items.slice(start, start + size))
  return result
}

export default defineRuntime<AwsStorageOptions, Adapter>({
  create ({ region, credentials }, ctx): Adapter {
    const client = new S3Client(clientConfig(region, credentials as AwsCredentials | undefined))
    const registered = new Set(ctx.resources)

    // AWS.STORAGE-2
    const requireRegistered = (bucket: string): void => {
      if (!registered.has(bucket)) throw new Error('bucket-unregistered')
    }

    // AWS.STORAGE-2, CONTRACT.STORAGE-3
    const requireDirectory = (reference: ObjectReference, { allowRoot }: { allowRoot: boolean }): void => {
      requireRegistered(reference.bucket)
      if (!isDirectoryName(reference.name) || (!allowRoot && reference.name === '')) throw new NotADirectoryError(reference)
    }

    const keysUnder = async (bucket: string, prefix: string): Promise<string[]> => {
      const keys: string[] = []
      let ContinuationToken: string | undefined
      do {
        const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken }))
        for (const object of page.Contents ?? []) if (object.Key !== undefined) keys.push(object.Key)
        ContinuationToken = page.NextContinuationToken
      } while (ContinuationToken !== undefined)
      return keys
    }

    const copyThenDelete = async (bucket: string, name: string, destination: string): Promise<void> => {
      await client.send(new CopyObjectCommand({ Bucket: bucket, Key: destination, CopySource: `${bucket}/${encodeURIComponent(name)}` }))
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: name }))
    }

    const deleteBatch = async (directory: ObjectReference, keys: string[]): Promise<void> => {
      const response = await client.send(new DeleteObjectsCommand({
        Bucket: directory.bucket,
        Delete: { Objects: keys.map(Key => ({ Key })), Quiet: true }
      }))
      const [failure] = response.Errors ?? []
      if (failure !== undefined) throw deletionFailure(directory, failure)
    }

    const deleteEveryDepth = async (directory: ObjectReference): Promise<void> => {
      const keys = await keysUnder(directory.bucket, directory.name)
      for (const batch of batches(keys, DELETE_BATCH)) await deleteBatch(directory, batch)
    }

    const moveEveryDepth = async ({ bucket, name }: ObjectReference, destination: string): Promise<void> => {
      const keys = await keysUnder(bucket, name)
      for (const key of keys) await copyThenDelete(bucket, key, `${destination}${key.slice(name.length)}`)
    }

    // AWS.STORAGE-7, CONTRACT.STORAGE-16
    const requireObject = async (reference: ObjectReference): Promise<void> => {
      try {
        await client.send(new HeadObjectCommand({ Bucket: reference.bucket, Key: reference.name }))
      } catch (error) {
        if (isMissingOnHead(error)) throw new ObjectNotFoundError(reference)
        throw error
      }
    }

    // AWS.STORAGE-3, CONTRACT.STORAGE-16
    const readObject = async (reference: ObjectReference): ReturnType<Adapter['getObject']> => {
      try {
        const response = await client.send(new GetObjectCommand({ Bucket: reference.bucket, Key: reference.name }))
        return { data: response.Body as never, version: response.ETag }
      } catch (error) {
        if (isMissingKey(error)) throw new ObjectNotFoundError(reference)
        throw error
      }
    }

    const putConditionally = async ({ bucket, name }: ObjectReference, body: PutObjectCommandInput['Body'], ifAbsent: boolean, ifVersion?: string): Promise<void> => {
      const condition = ifAbsent ? { IfNoneMatch: '*' } : { IfMatch: ifVersion }
      try {
        await client.send(new PutObjectCommand({ Bucket: bucket, Key: name, Body: body, ...condition }))
      } catch (error) {
        const status = httpStatus(error)
        if (status === undefined || !PRECONDITION_STATUSES.has(status)) throw error
        throw new PreconditionFailedError({ bucket, name }, ifAbsent ? 'object already exists' : 'object changed since it was read')
      }
    }

    // AWS.STORAGE-3
    const getObject: Adapter['getObject'] = async ({ bucket, name }) => {
      requireRegistered(bucket)
      return await rejectingAccessDenied({ bucket, name }, async () => await readObject({ bucket, name }))
    }

    // AWS.STORAGE-4
    const getPublicURL: Adapter['getPublicURL'] = async ({ bucket, name }) => {
      requireRegistered(bucket)
      return `https://${bucket}.s3.${region}.amazonaws.com/${encodeURIComponent(name)}`
    }

    // AWS.STORAGE-5
    const getSignedURL: Adapter['getSignedURL'] = async ({ bucket, name }, expires) => {
      requireRegistered(bucket)
      const expiresIn = Math.floor((expires.getTime() - Date.now()) / 1000)
      return await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: name }), { expiresIn })
    }

    // AWS.STORAGE-6
    const uploadObject: Adapter['uploadObject'] = async (reference, data, options) => {
      requireRegistered(reference.bucket)
      const { ifAbsent, ifVersion } = options ?? {}
      const body = data as PutObjectCommandInput['Body']
      await rejectingAccessDenied(reference, async () => {
        if (ifAbsent === true || ifVersion !== undefined) {
          await putConditionally(reference, body, ifAbsent === true, ifVersion)
          return
        }
        await new Upload({ client, params: { Bucket: reference.bucket, Key: reference.name, Body: body } }).done()
      })
    }

    // AWS.STORAGE-7
    const moveObject: Adapter['moveObject'] = async ({ bucket, name }, destination) => {
      requireRegistered(bucket)
      await rejectingAccessDenied({ bucket, name }, async () => { await copyThenDelete(bucket, name, destination) })
    }

    // AWS.STORAGE-7
    const deleteObject: Adapter['deleteObject'] = async ({ bucket, name }) => {
      requireRegistered(bucket)
      await rejectingAccessDenied({ bucket, name }, async () => {
        await requireObject({ bucket, name })
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: name }))
      })
    }

    // AWS.STORAGE-8
    const listDirectory: Adapter['listDirectory'] = async (reference, params) => {
      requireDirectory(reference, { allowRoot: true })
      const { bucket, name } = reference
      const response = await rejectingAccessDenied(reference, async () =>
        await client.send(new ListObjectsV2Command(listingInput(bucket, name, params))))
      const next = response.IsTruncated === true ? response.NextContinuationToken : undefined
      const contents: DirectoryContents = {
        ...(next === undefined ? {} : { next }),
        files: (response.Contents ?? []).filter(isFile(name)).map(toStorageObject),
        directories: (response.CommonPrefixes ?? [])
          .map(prefix => prefix.Prefix)
          .filter((prefix): prefix is string => prefix !== undefined && prefix !== name)
          .map(prefix => ({ bucket, name: prefix }))
      }
      return contents
    }

    // AWS.STORAGE-9
    const createDirectory: Adapter['createDirectory'] = async (reference) => {
      requireDirectory(reference, { allowRoot: false })
      await rejectingAccessDenied(reference, async () =>
        await client.send(new PutObjectCommand({ Bucket: reference.bucket, Key: `${reference.name}${PLACEHOLDER}`, Body: '' })))
    }

    // AWS.STORAGE-10
    const deleteDirectory: Adapter['deleteDirectory'] = async (reference) => {
      requireDirectory(reference, { allowRoot: false })
      await rejectingAccessDenied(reference, async () => { await deleteEveryDepth(reference) })
    }

    // AWS.STORAGE-11
    const moveDirectory: Adapter['moveDirectory'] = async (reference, destination) => {
      requireDirectory(reference, { allowRoot: false })
      requireDirectory({ bucket: reference.bucket, name: destination }, { allowRoot: false })
      await rejectingAccessDenied(reference, async () => { await moveEveryDepth(reference, destination) })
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
})
