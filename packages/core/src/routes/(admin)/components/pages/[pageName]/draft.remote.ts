import { command, getRequestEvent } from '$app/server'
import { error } from '@sveltejs/kit'
import { isNotFound } from '@genoacms/contracts/storage'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { signUserPageDraft } from '#lib/script/components/page/user.server.js'
import type { SavedPageDraft } from '#lib/script/components/page/draft.server.js'
import { PageEditError } from '#lib/script/components/page/edits.js'

type DraftAnswer = { ok: true, draft: SavedPageDraft } | { ok: false, reason: string }

const isAnswerable = (cause: unknown): cause is Error => cause instanceof PageEditError || isNotFound(cause)

// DRF-1, PGE-10
export const savedPageDraft = command('unchecked', async (page: string): Promise<DraftAnswer> => {
  if (typeof page !== 'string' || page === '') error(400, 'pages/invalid-page')
  const ctx = requireAuthContext(getRequestEvent().locals)
  try {
    return { ok: true, draft: await signUserPageDraft(ctx, page) }
  } catch (cause) {
    if (isAnswerable(cause)) return { ok: false, reason: cause.message }
    throw cause
  }
})
