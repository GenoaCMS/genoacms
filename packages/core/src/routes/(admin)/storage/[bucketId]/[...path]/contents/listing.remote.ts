import { query, getRequestEvent } from '$app/server'
import { error } from '@sveltejs/kit'
import { listUserDirectory, processUserDirectoryContents } from '#lib/script/storage/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { recordDenial } from '#lib/script/activity/record.server.js'

interface NextPageRequest {
  bucket: string
  directory: string
  pageToken: string
}

// STORAGE.BROWSER-15, STORAGE.BUCKET-4, STORAGE.BROWSER-16, ACTIVITY.RECORD-4
export const nextPage = query('unchecked', async ({ bucket, directory, pageToken }: NextPageRequest) => {
  const ctx = requireAuthContext(getRequestEvent().locals)
  try {
    const page = await listUserDirectory(ctx, { bucket, name: directory }, { pageToken })
    return await processUserDirectoryContents(ctx, bucket, page)
  } catch (caught) {
    if (caught instanceof PermissionDeniedError) {
      await recordDenial(ctx, caught)
      error(403, 'permission-denied')
    }
    throw caught
  }
})
