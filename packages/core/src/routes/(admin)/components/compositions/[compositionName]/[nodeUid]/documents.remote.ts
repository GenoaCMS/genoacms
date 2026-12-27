import { query, getRequestEvent } from '$app/server'
import { error } from '@sveltejs/kit'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { getUserCollectionReference, getUserDocument } from '#lib/script/database/user.server.js'
import { referencedDocument, requireCollectionRead } from '#lib/script/components/composition/references.server.js'
import type { DocumentReferenceValue } from '#lib/script/components/componentHeader/attribute/types.js'
import type { AuthContext } from '#lib/script/authorization/context.js'

const asUser = (ctx: AuthContext) => ({
  collection: async (name: string) => await getUserCollectionReference(ctx, name),
  document: async (reference: Parameters<typeof getUserDocument>[1]) => await getUserDocument(ctx, reference)
})

const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value !== ''

const isReference = (value: unknown): value is DocumentReferenceValue =>
  typeof value === 'object' && value !== null &&
  isNonEmptyString((value as DocumentReferenceValue).collection) && isNonEmptyString((value as DocumentReferenceValue).id)

// COMPONENTS.COMPOSITION-17, COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2
export const pickedDocument = query('unchecked', async (reference: DocumentReferenceValue) => {
  if (!isReference(reference)) error(400, 'compositions/invalid-reference')
  const ctx = requireAuthContext(getRequestEvent().locals)
  requireCollectionRead(ctx, reference.collection)
  return await referencedDocument(asUser(ctx), reference)
})
