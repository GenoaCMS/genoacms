import { fail, redirect } from '@sveltejs/kit'
import type { Actions } from './$types'
import {
  addUserChildNode,
  editUserNode,
  generateUserReadablePageTree,
  setUserPreviewURL,
  setUserWebhookURLs,
  stepUserPage
} from '#lib/script/components/page/user.server.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { withPermissionActions } from '#lib/script/authorization/http.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { PageEditError } from '#lib/script/components/page/edits.js'
import { isConflict } from '#lib/script/components/conflict.js'
import { isString } from '#lib/script/utils.js'
import type { AppliedEdit } from '#lib/script/components/page/page.server.js'
import { readReferencedDocuments } from '#lib/script/components/page/references.server.js'
import { getCollectionReferences } from '#lib/script/database/database.server.js'
import { hasPermission } from '#lib/script/authorization/enforce.js'
import type { ComponentNode } from '#lib/script/components/page/entry/types.js'
import type { DocumentReferenceMetaSchema } from '#lib/script/components/componentHeader/component/types.js'

// PGE-16
const pickableCollections = (ctx: AuthContext, node: ComponentNode): Record<string, string[]> => {
  const readable = getCollectionReferences().filter(name => hasPermission(ctx, 'db:collection:read', name))
  const attributes = Object.values(node.data).filter(data => data.type === 'documentReference')
  return Object.fromEntries(attributes.map(({ uid, schema }) => {
    const accepted = (schema as DocumentReferenceMetaSchema).items.properties.collection.enum
    return [uid, accepted === undefined ? readable : readable.filter(name => accepted.includes(name))]
  }))
}

export const load = async ({ params, parent, locals }) => {
  const { page } = await parent()
  const { nodeUid } = params
  const node = page.contents.nodes[nodeUid]
  if (!node) return redirect(307, page.contents.rootNodeUid)

  return {
    node,
    pickable: pickableCollections(requireAuthContext(locals), node),
    referencedDocuments: readReferencedDocuments(node) // PGE-15, PGE-13
  }
}

const NOT_FOUND = 'pages/no-such-node'

/** HIS-2, PGE-4, PGE-5: a conflict and a refusal of the edit are answers; anything else is a fault. */
function answerFor (error: unknown) {
  if (isConflict(error)) return fail(409, { reason: error.message })
  if (error instanceof PageEditError) return fail(error.code === NOT_FOUND ? 404 : 400, { reason: error.message })
  throw error
}

const versionOf = (data: FormData): string | undefined => {
  const version = data.get('version')
  return isString(version) ? version : undefined
}

/** TRE-1: a build refused for a slot under its minimum is an answer, not a fault. */
const buildTree = async (ctx: AuthContext, saved: AppliedEdit<unknown>) => {
  try {
    return await generateUserReadablePageTree(ctx, saved.page, saved.readHeader)
  } catch (error) {
    return answerFor(error)
  }
}

const updatePage = async (ctx: AuthContext, pageName: string, data: FormData, generateTree: boolean) => {
  const componentNodeText = data.get('componentNode')
  const version = versionOf(data)
  if (!isString(componentNodeText) || version === undefined) return fail(400, { reason: 'no-diff' })

  let saved
  try {
    saved = await editUserNode(ctx, pageName, version, JSON.parse(componentNodeText))
  } catch (error) {
    if (error instanceof PageEditError && error.code === NOT_FOUND) return fail(404, { reason: NOT_FOUND })
    return answerFor(error)
  }
  if (generateTree) return await buildTree(ctx, saved)
}

const stringListOf = (text: string): string[] | undefined => {
  try {
    const parsed: unknown = JSON.parse(text)
    return Array.isArray(parsed) && parsed.every(isString) ? parsed : undefined
  } catch {
    return undefined
  }
}

const stepThroughHistory = (direction: 'undo' | 'redo') => async ({ request, params, locals }: Parameters<NonNullable<Actions['undo']>>[0]) => {
  const version = versionOf(await request.formData())
  if (version === undefined) return fail(400, { reason: 'no-version' })
  try {
    await stepUserPage(requireAuthContext(locals), params.pageName, version, direction)
  } catch (error) {
    return answerFor(error)
  }
}

export const actions = withPermissionActions({
  undo: stepThroughHistory('undo'),
  redo: stepThroughHistory('redo'),
  changePreviewURL: async ({ request, params, locals }) => {
    const data = await request.formData()
    const value = data.get('value')
    const version = versionOf(data)
    if (!isString(value) || version === undefined) return fail(400, { reason: 'no-diff' })

    try {
      await setUserPreviewURL(requireAuthContext(locals), params.pageName, version, value)
    } catch (error) {
      return answerFor(error)
    }
  },
  changeWebhookURLs: async ({ request, params, locals }) => {
    const data = await request.formData()
    const text = data.get('urls')
    const version = versionOf(data)
    if (!isString(text) || version === undefined) return fail(400, { reason: 'no-diff' })
    const urls = stringListOf(text)
    if (urls === undefined) return fail(400, { reason: 'pages/invalid-webhook-urls' })

    try {
      await setUserWebhookURLs(requireAuthContext(locals), params.pageName, version, urls)
    } catch (error) {
      return answerFor(error)
    }
  },
  update: async ({ request, params, locals }) => {
    return await updatePage(requireAuthContext(locals), params.pageName, await request.formData(), false)
  },
  updateAndGenerateTree: async ({ request, params, locals }) => {
    return await updatePage(requireAuthContext(locals), params.pageName, await request.formData(), true)
  },
  addChildNode: async ({ request, params, locals }) => {
    const ctx = requireAuthContext(locals)
    const { pageName, nodeUid } = params
    const data = await request.formData()
    const componentUID = data.get('componentUID')
    const attributeUID = data.get('attributeUID')
    const version = versionOf(data)
    if (!isString(componentUID)) return fail(400, { reason: 'no-component' })
    if (!isString(attributeUID)) return fail(400, { reason: 'no-target-attribute' })
    if (version === undefined) return fail(400, { reason: 'no-version' })

    try {
      await addUserChildNode(ctx, pageName, version, { parent: nodeUid, slot: attributeUID, componentUID })
    } catch (error) {
      return answerFor(error)
    }
  }
} satisfies Actions)
