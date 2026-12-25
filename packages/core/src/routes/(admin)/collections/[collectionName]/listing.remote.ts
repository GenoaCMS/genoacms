import { query, getRequestEvent } from '$app/server'
import { error } from '@sveltejs/kit'
import { getUserCollectionReference, getUserSearchableFields, getUserCollection } from '#lib/script/database/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { recordDenial } from '#lib/script/activity/record.server.js'
import { PAGE_LIMIT } from './listing.js'
import { readRequestedSearch } from './search.server.js'

interface NextPageRequest {
  collectionName: string
  pageToken: string
  search?: unknown
}

// COLLECTIONS.LIST-7, COLLECTIONS.LIST-9, COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2, ACTIVITY.RECORD-4
export const nextPage = query('unchecked', async ({ collectionName, pageToken, search }: NextPageRequest) => {
  const ctx = requireAuthContext(getRequestEvent().locals)
  try {
    const collectionReference = await getUserCollectionReference(ctx, collectionName)
    const searchable = await getUserSearchableFields(ctx, collectionReference)
    const { query: criteria } = readRequestedSearch(search, searchable, collectionReference.primaryKey.key)
    const { documents, next } = await getUserCollection(ctx, collectionReference, { ...criteria, limit: PAGE_LIMIT, pageToken })
    return { documents, next }
  } catch (caught) {
    if (caught instanceof PermissionDeniedError) {
      await recordDenial(ctx, caught)
      error(403, 'permission-denied')
    }
    throw caught
  }
})
