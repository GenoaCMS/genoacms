import { command, query, getRequestEvent } from '$app/server'
import { error } from '@sveltejs/kit'
import { isNotFound } from '@genoacms/contracts/storage'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import {
  buildUserPageContents,
  getUserPageEntryVersioned,
  saveUserPageContents,
  setUserPreviewURL,
  setUserWebhookURLs,
  stepUserPage
} from '#lib/script/components/page/user.server.js'
import { pageSnapshot, type PageSnapshot } from '#lib/script/components/page/snapshot.server.js'
import { readReferencedDocuments, type ReferencedDocument } from '#lib/script/components/page/references.server.js'
import { PageEditError } from '#lib/script/components/page/edits.js'
import { isConflict, UnversionedError } from '#lib/script/components/conflict.js'
import { NoSuchComponentError } from '#lib/script/components/editor/errors.js'
import type { DeliveryOutcome } from '#lib/script/webhooks/delivery.server.js'

type Refused = { ok: false, status: 400 | 404 | 409, reason: string, saved?: PageSnapshot }
type Answer<Extra = Record<string, never>> = ({ ok: true } & PageSnapshot & Extra) | Refused

const ABSENT_CODES: ReadonlySet<string> = new Set(['pages/no-such-node', 'pages/no-such-page'])

const isAbsent = (cause: unknown): boolean => isNotFound(cause) || cause instanceof NoSuchComponentError

// COMPONENTS.HISTORY-2, COMPONENTS.COMPOSITION-4: a conflict and a refusal of the edit are answers; anything else is a fault.
function refusalOf (cause: unknown): Refused {
  if (isConflict(cause) || cause instanceof UnversionedError) return { ok: false, status: 409, reason: cause.message }
  if (cause instanceof PageEditError) return { ok: false, status: ABSENT_CODES.has(cause.code) ? 404 : 400, reason: cause.message }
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

interface PageInput { page: string, version: string | undefined }

function pageInputOf (input: unknown): PageInput {
  const { page, version } = (input ?? {}) as { page?: unknown, version?: unknown }
  if (!isNonEmptyString(page)) error(400, 'pages/invalid-page')
  return { page, version: typeof version === 'string' ? version : undefined }
}

const NO_DIFF = { ok: false, status: 400, reason: 'no-diff' } satisfies Refused
const NO_VERSION = { ok: false, status: 400, reason: 'no-version' } satisfies Refused

const hasContents = (input: unknown): boolean =>
  typeof input === 'object' && input !== null && (input as { contents?: unknown }).contents !== undefined

type Submission = (ctx: AuthContext, page: string, version: string, contents: unknown) => Promise<Answer<{ webhooks?: DeliveryOutcome }>>

const submission = (run: Submission) => async (input: unknown) => {
  const { page, version } = pageInputOf(input)
  if (version === undefined || !hasContents(input)) return NO_DIFF
  const contents = (input as { contents: unknown }).contents
  return await answering(async () => await run(contextOfRequest(), page, version, contents))
}

// COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19
export const savePage = command('unchecked', submission(async (ctx, page, version, contents) => {
  const saved = await saveUserPageContents(ctx, page, version, contents)
  return { ok: true, ...pageSnapshot(ctx, saved, saved.built) }
}))

// COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, COMPONENTS.PREVIEW-5, COMPONENTS.TREE-6
export const buildPage = command('unchecked', submission(async (ctx, page, version, contents) => {
  const { saved, build, buildError } = await buildUserPageContents(ctx, page, version, contents)
  if (build !== undefined) return { ok: true, ...pageSnapshot(ctx, saved, build.built), webhooks: build.webhooks }
  const reason = buildError instanceof Error ? buildError.message : String(buildError)
  return { ok: false, status: 400, reason, saved: pageSnapshot(ctx, saved, false) }
}))

const stepping = (direction: 'undo' | 'redo') => async (input: unknown) => {
  const { page, version } = pageInputOf(input)
  if (version === undefined) return NO_VERSION
  return await answering(async () => {
    const ctx = contextOfRequest()
    const stepped = await stepUserPage(ctx, page, version, direction)
    return { ok: true as const, ...pageSnapshot(ctx, stepped, stepped.built) }
  })
}

// COMPONENTS.COMPOSITION-7, COMPONENTS.COMPOSITION-19
export const undoPage = command('unchecked', stepping('undo'))
export const redoPage = command('unchecked', stepping('redo'))

// COMPONENTS.COMPOSITION-6, COMPONENTS.COMPOSITION-19
export const setPreviewURL = command('unchecked', async (input: unknown) => {
  const { page, version } = pageInputOf(input)
  const { value } = input as { value?: unknown }
  if (version === undefined || typeof value !== 'string') return NO_DIFF
  return await answering(async () => {
    const saved = await setUserPreviewURL(contextOfRequest(), page, version, value)
    return { ok: true as const, version: saved ?? '', previewURL: value }
  })
})

// COMPONENTS.COMPOSITION-18, COMPONENTS.COMPOSITION-19
export const setWebhookURLs = command('unchecked', async (input: unknown) => {
  const { page, version } = pageInputOf(input)
  const { urls } = input as { urls?: unknown }
  if (version === undefined || urls === undefined) return NO_DIFF
  if (!Array.isArray(urls) || !urls.every(url => typeof url === 'string')) return { ok: false, status: 400, reason: 'pages/invalid-webhook-urls' } satisfies Refused
  return await answering(async () => {
    const saved = await setUserWebhookURLs(contextOfRequest(), page, version, urls as string[])
    return { ok: true as const, version: saved ?? '', webhookURLs: urls as string[] }
  })
})

interface NodeInput extends PageInput { nodeUid: string }

// COMPONENTS.COMPOSITION-15, COMPONENTS.COMPOSITION-19: the stored node's references, read with `pages:read` alone; `version` only keys the query.
export const nodeReferencedDocuments = query('unchecked', async (input: NodeInput): Promise<ReferencedDocument[]> => {
  const { page } = pageInputOf(input)
  if (!isNonEmptyString(input.nodeUid)) error(400, 'pages/invalid-node')
  const stored = await getUserPageEntryVersioned(contextOfRequest(), page).catch((cause: unknown) => {
    if (isAbsent(cause)) error(404, `No page named "${page}"`)
    throw cause
  })
  const node = Object.hasOwn(stored.page.contents.nodes, input.nodeUid) ? stored.page.contents.nodes[input.nodeUid] : undefined
  if (node === undefined) error(404, 'pages/no-such-node')
  return await readReferencedDocuments(node)
})
