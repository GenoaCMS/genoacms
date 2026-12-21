import { query, getRequestEvent } from '$app/server'
import { error } from '@sveltejs/kit'
import { getUserCollectionReference, getUserCollection } from '#lib/script/database/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { recordDenial } from '#lib/script/activity/record.server.js'
import { PAGE_LIMIT } from './listing.js'

interface NextPageRequest {
  collectionName: string
  pageToken: string
}

// LST-9, DOC-1, DOC-2, ACT-4
export const nextPage = query('unchecked', async ({ collectionName, pageToken }: NextPageRequest) => {
  const ctx = requireAuthContext(getRequestEvent().locals)
  try {
    const collectionReference = await getUserCollectionReference(ctx, collectionName)
    const { documents, next } = await getUserCollection(ctx, collectionReference, { limit: PAGE_LIMIT, pageToken })
    return { documents, next }
  } catch (caught) {
    if (caught instanceof PermissionDeniedError) {
      await recordDenial(ctx, caught)
      error(403, 'permission-denied')
    }
    throw caught
  }
})
