import { httpSource, UnreachableError, type Source } from '@genoacms/sdk'
import { serveArtifact } from '@genoacms/demo-support/bucket'
import { GENOACMS_BUCKET, GENOACMS_CREDENTIALS } from '$app/env/private'
import { origin } from './env'

const bucket: Source = {
  read: async path => {
    const served = await serveArtifact(path, { bucket: GENOACMS_BUCKET ?? '', credentials: GENOACMS_CREDENTIALS ?? '' })
    if (served.status === 404) return undefined
    if (served.status !== 200) throw new UnreachableError('fetch-failed', `${path}: ${served.body}`)
    return served.body
  }
}

export const storage = origin.startsWith('/') ? bucket : httpSource(origin)
