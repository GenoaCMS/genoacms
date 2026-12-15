import { error } from '@sveltejs/kit'
import { GENOACMS_BUCKET, GENOACMS_CREDENTIALS } from '$app/env/private'
import { isPublishedDocument } from '@genoacms/demo-support/artifacts'
import { serveArtifact } from '@genoacms/demo-support/bucket'
import type { RequestHandler } from './$types'

/** A pipe, not a verifier: the browser checks every signature, and the allowlist decides what leaves. */

export const GET: RequestHandler = async ({ params, setHeaders }) => {
  const path = params.path

  // 404 rather than 403, and deliberately the same answer a missing object gets: telling an asker
  // that a path they may not read *exists* is itself something they may not read.
  if (!isPublishedDocument(path)) error(404, 'Not a published document')

  const served = await serveArtifact(path, {
    bucket: GENOACMS_BUCKET ?? '',
    credentials: GENOACMS_CREDENTIALS ?? ''
  })

  if (served.status !== 200) error(served.status, served.body)

  setHeaders({ 'content-type': 'application/json', 'cache-control': served.cacheControl })
  return new Response(served.body)
}
