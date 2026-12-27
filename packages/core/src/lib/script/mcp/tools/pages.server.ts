import type { AuthContext } from '#lib/script/authorization/context.js'
import { readingOnceEach } from '#lib/script/utils.js'
import { hasPermission, requirePermission } from '#lib/script/authorization/enforce.js'
import { getComponentHeader } from '#lib/script/components/componentHeader/io.server.js'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import { PageEditError, subtreeOf } from '#lib/script/components/page/edits.js'
import { absentPageOf } from '#lib/script/components/page/page.server.js'
import type { PageEntry } from '#lib/script/components/page/entry/types.js'
import {
  addUserChildNode,
  createUserPage,
  deleteUserPage,
  generateUserReadablePageTree,
  getUserPageEntry,
  getUserPageEntryVersioned,
  listUserPageSummaries,
  moveUserNode,
  removeUserNode,
  setUserPreviewURL,
  setUserValues,
  setUserWebhookURLs
} from '#lib/script/components/page/user.server.js'
import { translatingEach, type Translation } from './translating'

type Args = Record<string, unknown>

// AGENT.TOOL-8, AGENT.ENDPOINT-4
function asAbsentPage (error: unknown): unknown {
  const name = absentPageOf(error)
  return name === undefined ? error : new PageEditError('pages/no-such-page', `pages/no-such-page: ${name}`)
}

// AGENT.TOOL-30, AGENT.ENDPOINT-4, AGENT.F-12
function asDamagedPolicyFault (error: unknown): unknown {
  const isDamagedPolicy = error instanceof PageEditError && error.code === 'security-policy/damaged'
  return isDamagedPolicy ? new Error(error.message, { cause: error }) : error
}

const translatePageError: Translation = error => asDamagedPolicyFault(asAbsentPage(error))

async function viewOf (page: PageEntry, version: string | undefined) {
  const readHeader = readingOnceEach(getComponentHeader)
  const reachable = subtreeOf(page.contents, page.contents.rootNodeUid)
  const nodes = await Promise.all(reachable.map(async uid => {
    const node = page.contents.nodes[uid]
    const header = await readHeader(node.entryReference) as ComponentHeader
    return {
      uid,
      component: { uid: header.uid, name: header.name },
      values: header.attributeOrder.map(key => {
        const { uid: attribute, name, type, value } = node.data[key]
        return { uid: attribute, name, type, value }
      })
    }
  }))
  return { name: page.name, previewURL: page.previewURL, root: page.contents.rootNodeUid, nodes, version }
}

// COMPONENTS.COMPOSITION-18, AGENT.TOOL-8
const webhookURLsFor = (ctx: AuthContext, page: PageEntry): { webhookURLs?: string[] } =>
  hasPermission(ctx, 'pages:publish') ? { webhookURLs: page.webhookURLs ?? [] } : {}

/** AGENT.TOOL-8 */
async function listPagesTool (ctx: AuthContext) {
  return await listUserPageSummaries(ctx)
}

/** AGENT.TOOL-8 */
async function getPageTool (ctx: AuthContext, { name }: Args) {
  const { page, version } = await getUserPageEntryVersioned(ctx, name as string)
  return { ...await viewOf(page, version), ...webhookURLsFor(ctx, page) }
}

/** AGENT.TOOL-9 */
async function createPageTool (ctx: AuthContext, { name, component }: Args) {
  requirePermission(ctx, 'pages:read')
  return { version: await createUserPage(ctx, name as string, component as string) }
}

/** AGENT.TOOL-10 */
async function addNodeTool (ctx: AuthContext, { page, version, parent, slot, component, position }: Args) {
  const { version: next, result } = await addUserChildNode(ctx, page as string, version as string, {
    parent: parent as string, slot: slot as string, componentUID: component as string, position: position as number | undefined
  })
  return { node: result.node, version: next }
}

/** AGENT.TOOL-11 */
async function setValuesTool (ctx: AuthContext, { page, version, node, values }: Args) {
  const { version: next } = await setUserValues(ctx, page as string, version as string, node as string, values as Record<string, unknown>)
  return { version: next }
}

/** AGENT.TOOL-12 */
async function moveNodeTool (ctx: AuthContext, { page, version, node, parent, slot, position }: Args) {
  const { version: next } = await moveUserNode(ctx, page as string, version as string, {
    node: node as string, parent: parent as string, slot: slot as string, position: position as number | undefined
  })
  return { version: next }
}

/** AGENT.TOOL-13 */
async function removeNodeTool (ctx: AuthContext, { page, version, node }: Args) {
  const { version: next } = await removeUserNode(ctx, page as string, version as string, node as string)
  return { version: next }
}

/** AGENT.TOOL-14 */
async function setPreviewUrlTool (ctx: AuthContext, { page, version, url }: Args) {
  return { version: await setUserPreviewURL(ctx, page as string, version as string, url as string) }
}

/** AGENT.TOOL-30 */
async function setWebhookUrlsTool (ctx: AuthContext, { page, version, urls }: Args) {
  return { version: await setUserWebhookURLs(ctx, page as string, version as string, urls as string[]) }
}

/** AGENT.TOOL-15 */
async function buildPageTool (ctx: AuthContext, { page }: Args) {
  const outcome = await generateUserReadablePageTree(ctx, await getUserPageEntry(ctx, page as string))
  return { built: page, webhooks: outcome.webhooks }
}

/** AGENT.TOOL-15 */
async function deletePageTool (ctx: AuthContext, { page }: Args) {
  await deleteUserPage(ctx, page as string)
  return { deleted: page }
}

export const {
  listPages,
  getPage,
  createPage,
  addNode,
  setValues,
  moveNode,
  removeNode,
  setPreviewUrl,
  setWebhookUrls,
  buildPage,
  deletePage
} = translatingEach(translatePageError, {
  listPages: listPagesTool,
  getPage: getPageTool,
  createPage: createPageTool,
  addNode: addNodeTool,
  setValues: setValuesTool,
  moveNode: moveNodeTool,
  removeNode: removeNodeTool,
  setPreviewUrl: setPreviewUrlTool,
  setWebhookUrls: setWebhookUrlsTool,
  buildPage: buildPageTool,
  deletePage: deletePageTool
})
