import { command, query, getRequestEvent } from '$app/server'
import { error } from '@sveltejs/kit'
import { isNotFound } from '@genoacms/contracts/storage'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import {
  buildUserCompositionContents,
  getUserCompositionEntryVersioned,
  saveUserCompositionContents,
  setUserPreviewURL,
  setUserWebhookURLs,
  stepUserComposition
} from '#lib/script/components/composition/user.server.js'
import { compositionSnapshot, type CompositionSnapshot } from '#lib/script/components/composition/snapshot.server.js'
import { readReferencedDocuments, type ReferencedDocument } from '#lib/script/components/composition/references.server.js'
import { CompositionEditError } from '#lib/script/components/composition/edits.js'
import { isConflict, UnversionedError } from '#lib/script/components/conflict.js'
import { NoSuchComponentError } from '#lib/script/components/editor/errors.js'
import type { DeliveryOutcome } from '#lib/script/webhooks/delivery.server.js'

type Refused = { ok: false, status: 400 | 404 | 409, reason: string, saved?: CompositionSnapshot }
type Answer<Extra = Record<string, never>> = ({ ok: true } & CompositionSnapshot & Extra) | Refused

const ABSENT_CODES: ReadonlySet<string> = new Set(['compositions/no-such-node', 'compositions/no-such-composition'])

const isAbsent = (cause: unknown): boolean => isNotFound(cause) || cause instanceof NoSuchComponentError

// COMPONENTS.HISTORY-2, COMPONENTS.COMPOSITION-4: a conflict and a refusal of the edit are answers; anything else is a fault.
function refusalOf (cause: unknown): Refused {
  if (isConflict(cause) || cause instanceof UnversionedError) return { ok: false, status: 409, reason: cause.message }
  if (cause instanceof CompositionEditError) return { ok: false, status: ABSENT_CODES.has(cause.code) ? 404 : 400, reason: cause.message }
  if (isAbsent(cause)) return { ok: false, status: 404, reason: (cause as Error).message }
  throw cause
}

async function answering<T> (run: () => Promise<T>): Promise<T | Refused> {
  try {
    return await run()
  } catch (cause) {
    return refusalOf(cause)
  }
}

const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value !== ''

const contextOfRequest = (): AuthContext => requireAuthContext(getRequestEvent().locals)

interface CompositionInput { composition: string, version: string | undefined }

function compositionInputOf (input: unknown): CompositionInput {
  const { composition, version } = (input ?? {}) as { composition?: unknown, version?: unknown }
  if (!isNonEmptyString(composition)) error(400, 'compositions/invalid-composition')
  return { composition, version: typeof version === 'string' ? version : undefined }
}

const NO_DIFF = { ok: false, status: 400, reason: 'no-diff' } satisfies Refused
const NO_VERSION = { ok: false, status: 400, reason: 'no-version' } satisfies Refused

const hasContents = (input: unknown): boolean =>
  typeof input === 'object' && input !== null && (input as { contents?: unknown }).contents !== undefined

type Submission = (ctx: AuthContext, composition: string, version: string, contents: unknown) => Promise<Answer<{ webhooks?: DeliveryOutcome }>>

const submission = (run: Submission) => async (input: unknown) => {
  const { composition, version } = compositionInputOf(input)
  if (version === undefined || !hasContents(input)) return NO_DIFF
  const contents = (input as { contents: unknown }).contents
  return await answering(async () => await run(contextOfRequest(), composition, version, contents))
}

// COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19
export const saveComposition = command('unchecked', submission(async (ctx, composition, version, contents) => {
  const saved = await saveUserCompositionContents(ctx, composition, version, contents)
  return { ok: true, ...compositionSnapshot(ctx, saved, saved.built) }
}))

// COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, COMPONENTS.PREVIEW-5, COMPONENTS.TREE-6
export const buildComposition = command('unchecked', submission(async (ctx, composition, version, contents) => {
  const { saved, build, buildError } = await buildUserCompositionContents(ctx, composition, version, contents)
  if (build !== undefined) return { ok: true, ...compositionSnapshot(ctx, saved, build.built), webhooks: build.webhooks }
  const reason = buildError instanceof Error ? buildError.message : String(buildError)
  return { ok: false, status: 400, reason, saved: compositionSnapshot(ctx, saved, false) }
}))

const stepping = (direction: 'undo' | 'redo') => async (input: unknown) => {
  const { composition, version } = compositionInputOf(input)
  if (version === undefined) return NO_VERSION
  return await answering(async () => {
    const ctx = contextOfRequest()
    const stepped = await stepUserComposition(ctx, composition, version, direction)
    return { ok: true as const, ...compositionSnapshot(ctx, stepped, stepped.built) }
  })
}

// COMPONENTS.COMPOSITION-7, COMPONENTS.COMPOSITION-19
export const undoComposition = command('unchecked', stepping('undo'))
export const redoComposition = command('unchecked', stepping('redo'))

// COMPONENTS.COMPOSITION-6, COMPONENTS.COMPOSITION-19
export const setPreviewURL = command('unchecked', async (input: unknown) => {
  const { composition, version } = compositionInputOf(input)
  const { value } = input as { value?: unknown }
  if (version === undefined || typeof value !== 'string') return NO_DIFF
  return await answering(async () => {
    const saved = await setUserPreviewURL(contextOfRequest(), composition, version, value)
    return { ok: true as const, version: saved ?? '', previewURL: value }
  })
})

// COMPONENTS.COMPOSITION-18, COMPONENTS.COMPOSITION-19
export const setWebhookURLs = command('unchecked', async (input: unknown) => {
  const { composition, version } = compositionInputOf(input)
  const { urls } = input as { urls?: unknown }
  if (version === undefined || urls === undefined) return NO_DIFF
  if (!Array.isArray(urls) || !urls.every(url => typeof url === 'string')) return { ok: false, status: 400, reason: 'compositions/invalid-webhook-urls' } satisfies Refused
  return await answering(async () => {
    const saved = await setUserWebhookURLs(contextOfRequest(), composition, version, urls as string[])
    return { ok: true as const, version: saved ?? '', webhookURLs: urls as string[] }
  })
})

interface NodeInput extends CompositionInput { nodeUid: string }

// COMPONENTS.COMPOSITION-15, COMPONENTS.COMPOSITION-19: the stored node's references, read with `compositions:read` alone; `version` only keys the query.
export const nodeReferencedDocuments = query('unchecked', async (input: NodeInput): Promise<ReferencedDocument[]> => {
  const { composition } = compositionInputOf(input)
  if (!isNonEmptyString(input.nodeUid)) error(400, 'compositions/invalid-node')
  const stored = await getUserCompositionEntryVersioned(contextOfRequest(), composition).catch((cause: unknown) => {
    if (isAbsent(cause)) error(404, `No composition named "${composition}"`)
    throw cause
  })
  const node = Object.hasOwn(stored.composition.contents.nodes, input.nodeUid) ? stored.composition.contents.nodes[input.nodeUid] : undefined
  if (node === undefined) error(404, 'compositions/no-such-node')
  return await readReferencedDocuments(node)
})
