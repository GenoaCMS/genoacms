import type { DocumentType, SignedEnvelope } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { sign } from '#lib/script/signing/envelope.js'
import { getCurrentSigningKey } from '#lib/script/signing/keyResolution.server.js'
import type { PageEntry } from './entry/types'
import type { ComponentHeaderReader } from './entry'
import type { ReadablePageNode } from './tree/types'
import { pageEntryToReadableTree } from './tree/index'
import { contentsDigest, readBuildRecord } from './buildRecord.server'

const PAGE_DRAFT_DOCUMENT: DocumentType = 'genoacms.pageDraft.v1'

interface PageDraftPayload {
  draft: true
  name: string
  signedAt: number
  root: ReadablePageNode
}

type SignedPageDraft = Omit<SignedEnvelope, 'payload'> & { payload: PageDraftPayload }

interface SavedPageDraft {
  envelope: SignedPageDraft
  signedAt: number
  built: boolean
}

/**
 * DRF-1, DRF-3: the tree building would write now, signed as a page draft with the current key.
 * Writes nothing.
 */
const signPageDraft = async (
  page: PageEntry,
  readHeader?: ComponentHeaderReader,
  now: () => number = Date.now
): Promise<SavedPageDraft> => {
  const [root, record] = await Promise.all([pageEntryToReadableTree(page, readHeader), readBuildRecord(page.name)])
  const signedAt = now()
  const payload: PageDraftPayload = { draft: true, name: page.name, signedAt, root }
  const envelope = sign(PAGE_DRAFT_DOCUMENT, payload as unknown as JsonValue, await getCurrentSigningKey())
  return {
    envelope: { ...envelope, payload },
    signedAt,
    built: record?.contentsDigest === contentsDigest(page.contents)
  }
}

export type { PageDraftPayload, SignedPageDraft, SavedPageDraft }

export { PAGE_DRAFT_DOCUMENT, signPageDraft }
