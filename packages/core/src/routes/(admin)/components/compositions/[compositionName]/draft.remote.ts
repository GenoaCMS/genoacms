import { command, getRequestEvent } from '$app/server'
import { error } from '@sveltejs/kit'
import { isNotFound } from '@genoacms/contracts/storage'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import {
  issueUserPreviewGrant,
  resolveUserPreviewComponentPin,
  resolveUserPreviewLinkURL,
  resolveUserPreviewStorageURL
} from '#lib/script/components/composition/user.server.js'
import { CompositionEditError } from '#lib/script/components/composition/edits.js'
import { NoSuchComponentError } from '#lib/script/components/editor/errors.js'

const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value !== ''

const contextOfRequest = () => requireAuthContext(getRequestEvent().locals)

// COMPONENTS.PREVIEW-1: a refusal of the preview is answered with its message, which the editor shows (COMPONENTS.PREVIEW-4).
async function answering<T> (run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (cause) {
    if (cause instanceof CompositionEditError) error(cause.code === 'compositions/no-such-composition' ? 404 : 400, cause.message)
    if (isNotFound(cause) || cause instanceof NoSuchComponentError) error(404, (cause as Error).message)
    throw cause
  }
}

// COMPONENTS.PREVIEW-1, SDK.PREVIEW-4, COMPONENTS.COMPOSITION-10
export const issuePreviewGrant = command('unchecked', async (input: { composition: string, publicKey: string }) => {
  if (!isNonEmptyString(input?.composition)) error(400, 'compositions/invalid-composition')
  if (typeof input.publicKey !== 'string') error(400, 'compositions/invalid-preview-key')
  return await answering(async () => await issueUserPreviewGrant(contextOfRequest(), input.composition, input.publicKey))
})

// COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10
export const resolvePreviewComponentPin = command('unchecked', async (componentUID: string) => {
  if (!isNonEmptyString(componentUID)) error(400, 'compositions/invalid-component')
  return await answering(async () => await resolveUserPreviewComponentPin(contextOfRequest(), componentUID))
})

// COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10
export const resolvePreviewLinkURL = command('unchecked', async (compositionName: string) => {
  if (!isNonEmptyString(compositionName)) error(400, 'compositions/invalid-composition')
  return await answering(async () => await resolveUserPreviewLinkURL(contextOfRequest(), compositionName))
})

// COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10
export const resolvePreviewStorageURL = command('unchecked', async (resource: { bucket: string, name: string }) => {
  if (!isNonEmptyString(resource?.bucket) || !isNonEmptyString(resource.name)) error(400, 'compositions/invalid-resource')
  return await answering(async () => await resolveUserPreviewStorageURL(contextOfRequest(), resource))
})
