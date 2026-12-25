import { randomUUID } from 'node:crypto'
import {
  createUserDirectory,
  listUserDirectory,
  processUserDirectoryContents,
  moveUserObject,
  moveUserDirectory,
  uploadUserObjects,
  moveUserItems,
  deleteUserItems,
  requireUserWrites,
  requireUserDeletes,
  InternalReadOnlyError
} from '#lib/script/storage/user.server.js'
import {
  directoryOfRoute,
  routeOfDirectory,
  isAcceptedName,
  parseContents,
  parentOf,
  lastLevelOf,
  isDirectoryReference
} from '#lib/script/storage/browserPaths.js'
import { bulkResultOf } from '#lib/script/storage/bulkResult.js'
import type { SelectionOutcome } from '#lib/script/activity/selections.js'
import { recordDenial } from '#lib/script/activity/record.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { logErrorWithId } from '#lib/script/serverErrors.server.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { isString } from '#lib/script/utils.js'
import { readableStreamToReadable } from '#lib/script/utils.server.js'
import { error, fail } from '@sveltejs/kit'
import type { Actions } from './$types'
import { host } from '#lib/script/host.server.js'
import { isStorageAccessDenied, type ObjectReference } from '@genoacms/contracts/storage'

const delimiter = host.pathDelimiter

const directoryOf = (path: string | undefined): string => directoryOfRoute(path ?? '', delimiter)

// STORAGE.BROWSER-2
const backLinkOf = (bucket: string, directory: string): string =>
  directory === '' ? '/storage' : routeOfDirectory(bucket, parentOf(directory), delimiter)

// STORAGE.BROWSER-16
const refusalByStorage = (caught: unknown) => {
  logErrorWithId(caught, randomUUID())
  return fail(403, { reason: 'storage-access-denied' })
}

// STORAGE.BROWSER-16, ACTIVITY.RECORD-4
const refusalOf = async (ctx: AuthContext, caught: unknown) => {
  if (caught instanceof PermissionDeniedError) {
    await recordDenial(ctx, caught)
    return fail(403, { reason: 'permission-denied' })
  }
  if (caught instanceof InternalReadOnlyError) return fail(403, { reason: 'internal-read-only' })
  if (isStorageAccessDenied(caught)) return refusalByStorage(caught)
  throw caught
}

const refusingWith403 = async <T>(ctx: AuthContext, act: () => Promise<T>) => {
  try {
    return await act()
  } catch (caught) {
    return await refusalOf(ctx, caught)
  }
}

// STORAGE.BROWSER-14
const reported = <T>(outcome: SelectionOutcome<T>, nameOf: (item: T) => string) => {
  const result = bulkResultOf(outcome, nameOf)
  return result.failed.length === 0 ? undefined : fail(500, result)
}

const referenceName = ({ reference }: { reference: ObjectReference }): string => reference.name

const moveOne = async (ctx: AuthContext, reference: ObjectReference, destination: string) =>
  isDirectoryReference(reference.name)
    ? await moveUserDirectory(ctx, reference, destination)
    : await moveUserObject(ctx, reference, destination)

const isBelowItself = (reference: ObjectReference, directory: string): boolean =>
  isDirectoryReference(reference.name) && directory.startsWith(reference.name)

export const load = async ({ params, locals }) => {
  const ctx = requireAuthContext(locals)
  const { bucketId, path } = params
  const directory = directoryOf(path)
  try {
    const page = await listUserDirectory(ctx, { bucket: bucketId, name: directory })
    return {
      bucketId,
      delimiter,
      navigationPath: path,
      path: directory,
      parentPath: backLinkOf(bucketId, directory),
      contents: await processUserDirectoryContents(ctx, bucketId, page)
    }
  } catch (caught) {
    if (caught instanceof PermissionDeniedError) {
      await recordDenial(ctx, caught) // ACTIVITY.RECORD-4
      error(403, 'permission-denied')
    }
    throw caught
  }
}

export const actions = {
  // STORAGE.BROWSER-7, STORAGE.BROWSER-13
  createDirectory: async ({ params, request, locals }) => {
    const ctx = requireAuthContext(locals)
    const name = (await request.formData()).get('directoryName')
    if (!isString(name)) return fail(400, { reason: 'missing-directory-name' })
    if (!isAcceptedName(name, delimiter)) return fail(400, { reason: 'invalid-name' })
    const reference = { bucket: params.bucketId, name: `${directoryOf(params.path)}${name}/` }
    return await refusingWith403(ctx, async () => { await createUserDirectory(ctx, reference) })
  },
  // STORAGE.BROWSER-6, STORAGE.BROWSER-13, STORAGE.BROWSER-14
  uploadObject: async ({ params, request, locals }) => {
    const ctx = requireAuthContext(locals)
    const files = (await request.formData()).getAll('files').filter((file): file is File => file instanceof File)
    if (files.length === 0) return
    if (!files.every(file => isAcceptedName(file.name, delimiter))) return fail(400, { reason: 'invalid-name' })
    const directory = directoryOf(params.path)
    const uploads = files.map(file => ({ reference: { bucket: params.bucketId, name: `${directory}${file.name}` }, data: readableStreamToReadable(file.stream()) }))
    return await refusingWith403(ctx, async () => {
      requireUserWrites(ctx, uploads.map(upload => upload.reference))
      return reported(await uploadUserObjects(ctx, uploads), referenceName)
    })
  },
  // STORAGE.BROWSER-9, STORAGE.BROWSER-11, STORAGE.BROWSER-14
  move: async ({ params, request, locals }) => {
    const ctx = requireAuthContext(locals)
    const value = (await request.formData()).get('contents')
    if (value === null) return fail(400, { reason: 'missing-file-name' })
    const contents = parseContents(value)
    if (contents === undefined) return fail(400, { reason: 'invalid-contents' })
    const directory = directoryOf(params.path)
    const moves = contents
      .filter(reference => reference.bucket === params.bucketId && parentOf(reference.name) !== directory)
      .map(reference => ({ reference, destination: `${directory}${lastLevelOf(reference.name)}` }))
    return await refusingWith403(ctx, async () => {
      // STORAGE.BROWSER-9, ACTIVITY.RECORD-4
      requireUserWrites(ctx, moves.flatMap(({ reference, destination }) => [reference, { bucket: reference.bucket, name: destination }]))
      return reported(await moveUserItems(ctx, directory, moves, ({ reference }) =>
        isBelowItself(reference, directory) ? new Error(`storage/below-itself: ${reference.name}`) : undefined), referenceName)
    })
  },
  // STORAGE.BROWSER-8, STORAGE.BROWSER-13
  rename: async ({ params, request, locals }) => {
    const ctx = requireAuthContext(locals)
    const data = await request.formData()
    const name = data.get('name')
    const newName = data.get('newName')
    if (!isString(name)) return fail(400, { reason: 'missing-name' })
    if (!isString(newName)) return fail(400, { reason: 'missing-new-name' })
    const isDirectory = isDirectoryReference(name)
    const level = isDirectory ? name.slice(0, -1) : name
    if (!isAcceptedName(level, delimiter) || !isAcceptedName(newName, delimiter)) return fail(400, { reason: 'invalid-name' })
    const directory = directoryOf(params.path)
    const reference = { bucket: params.bucketId, name: `${directory}${name}` }
    const destination = `${directory}${newName}${isDirectory ? '/' : ''}`
    return await refusingWith403(ctx, async () => { await moveOne(ctx, reference, destination) })
  },
  // STORAGE.BROWSER-10, STORAGE.BROWSER-11, STORAGE.BROWSER-14
  delete: async ({ request, locals }) => {
    const ctx = requireAuthContext(locals)
    const value = (await request.formData()).get('contents')
    if (value === null) return fail(400, { reason: 'missing-contents' })
    const contents = parseContents(value)
    if (contents === undefined) return fail(400, { reason: 'invalid-contents' })
    return await refusingWith403(ctx, async () => {
      requireUserDeletes(ctx, contents)
      return reported(await deleteUserItems(ctx, contents), ({ name }) => name)
    })
  }
} satisfies Actions
