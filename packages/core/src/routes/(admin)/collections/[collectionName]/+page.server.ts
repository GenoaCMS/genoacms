import { randomUUID } from 'node:crypto'
import {
  getUserCollectionReference,
  getUserSearchableFields,
  getUserCollection,
  deleteUserDocuments
} from '#lib/script/database/user.server.js'
import { logErrorWithId } from '#lib/script/serverErrors.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { isString } from '#lib/script/utils.js'
import { withPermissionActions } from '#lib/script/authorization/http.server.js'
import { fail } from '@sveltejs/kit'
// From the route's own generated types rather than from `@sveltejs/kit`: the generic `Actions`
// widens the params to every route's, which then disagrees with this route's `RequestEvent`.
import type { Actions, RequestEvent } from './$types'
import { PAGE_LIMIT } from './listing.js'
import { searchValuesOf } from './search.js'
import { readRequestedSearch, type ListingSearch } from './search.server.js'

type CollectionRef = Parameters<typeof getUserCollection>[1]

interface FirstPage {
  documents: Awaited<ReturnType<typeof getUserCollection>>['documents']
  next?: string
  missingIndex?: { errorId: string }
}

const isUnsupportedQuery = (error: unknown): boolean =>
  error instanceof Error && error.name === 'UnsupportedQueryError'

// COLLECTIONS.LIST-7, SHELL.PAGE-2
function missingIndexPage (error: unknown): FirstPage {
  const errorId = randomUUID()
  logErrorWithId(error, errorId)
  return { documents: [], missingIndex: { errorId } }
}

// COLLECTIONS.LIST-1, COLLECTIONS.LIST-7
async function firstPage (ctx: AuthContext, reference: CollectionRef, { values, query }: ListingSearch): Promise<FirstPage> {
  try {
    const { documents, next } = await getUserCollection(ctx, reference, { ...query, limit: PAGE_LIMIT })
    return { documents, next }
  } catch (caught) {
    if (values.length > 0 && isUnsupportedQuery(caught)) return missingIndexPage(caught)
    throw caught
  }
}

export async function load ({ params, locals, url }) {
  const ctx = requireAuthContext(locals)
  const collectionName = params.collectionName
  const collectionReference = await getUserCollectionReference(ctx, collectionName)
  const searchable = await getUserSearchableFields(ctx, collectionReference)
  const search = readRequestedSearch(searchValuesOf(url.searchParams), searchable, collectionReference.primaryKey.key)
  return {
    collectionReference,
    searchable,
    search: search.values,
    ...await firstPage(ctx, collectionReference, search)
  }
}

/**
 * Deletes every selected document.
 *
 * The ids come from the listing's selection as one JSON field, mirroring the storage browser's bulk
 * deletion. **Nothing is trusted about them beyond their being ids**: each is turned into a
 * reference on the collection named in the route, so a submitted id cannot address a document
 * elsewhere, and each deletion runs the same `db:collection:delete` check a single deletion runs.
 *
 * Unlike deleting from a document's own page, this does not redirect — the listing is already the
 * screen the user is on, and the client refreshes it.
 */
async function deleteDocuments ({ params, request, locals }: RequestEvent) {
  const ctx = requireAuthContext(locals)
  const data = await request.formData()
  const documentsString = data.get('documents')
  if (!isString(documentsString)) return fail(400, { reason: 'missing-documents' })

  // The selection carries numeric ids too, for collections keyed by a number. A document is
  // addressed by a string either way, which is what the reference asks for.
  const ids = (JSON.parse(documentsString) as Array<string | number>).map(String)
  // Reading the collection needs read; removing each document needs delete. Both are checked.
  const collection = await getUserCollectionReference(ctx, params.collectionName)

  const { failed } = await deleteUserDocuments(ctx, collection, ids)
  if (failed.length > 0) throw failed[0].error
}

export const actions = withPermissionActions({
  delete: deleteDocuments
} satisfies Actions)
