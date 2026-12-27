import type { AuthContext } from '#lib/script/authorization/context.js'
import { readingOnceEach } from '#lib/script/utils.js'
import { hasPermission, requirePermission } from '#lib/script/authorization/enforce.js'
import { getComponentHeader } from '#lib/script/components/componentHeader/io.server.js'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import { CompositionEditError, subtreeOf } from '#lib/script/components/composition/edits.js'
import { absentCompositionOf } from '#lib/script/components/composition/composition.server.js'
import type { CompositionEntry } from '#lib/script/components/composition/entry/types.js'
import {
  addUserChildNode,
  createUserComposition,
  deleteUserComposition,
  generateUserReadableCompositionTree,
  getUserCompositionEntry,
  getUserCompositionEntryVersioned,
  listUserCompositionSummaries,
  moveUserNode,
  removeUserNode,
  setUserPreviewURL,
  setUserValues,
  setUserWebhookURLs
} from '#lib/script/components/composition/user.server.js'
import { translatingEach, type Translation } from './translating'

type Args = Record<string, unknown>

// AGENT.TOOL-8, AGENT.ENDPOINT-4
function asAbsentComposition (error: unknown): unknown {
  const name = absentCompositionOf(error)
  return name === undefined ? error : new CompositionEditError('compositions/no-such-composition', `compositions/no-such-composition: ${name}`)
}

// AGENT.TOOL-30, AGENT.ENDPOINT-4, AGENT.F-12
function asDamagedPolicyFault (error: unknown): unknown {
  const isDamagedPolicy = error instanceof CompositionEditError && error.code === 'security-policy/damaged'
  return isDamagedPolicy ? new Error(error.message, { cause: error }) : error
}

const translateCompositionError: Translation = error => asDamagedPolicyFault(asAbsentComposition(error))

async function viewOf (composition: CompositionEntry, version: string | undefined) {
  const readHeader = readingOnceEach(getComponentHeader)
  const reachable = subtreeOf(composition.contents, composition.contents.rootNodeUid)
  const nodes = await Promise.all(reachable.map(async uid => {
    const node = composition.contents.nodes[uid]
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
  return { name: composition.name, previewURL: composition.previewURL, root: composition.contents.rootNodeUid, nodes, version }
}

// COMPONENTS.COMPOSITION-18, AGENT.TOOL-8
const webhookURLsFor = (ctx: AuthContext, composition: CompositionEntry): { webhookURLs?: string[] } =>
  hasPermission(ctx, 'compositions:publish') ? { webhookURLs: composition.webhookURLs ?? [] } : {}

/** AGENT.TOOL-8 */
async function listCompositionsTool (ctx: AuthContext) {
  return await listUserCompositionSummaries(ctx)
}

/** AGENT.TOOL-8 */
async function getCompositionTool (ctx: AuthContext, { name }: Args) {
  const { composition, version } = await getUserCompositionEntryVersioned(ctx, name as string)
  return { ...await viewOf(composition, version), ...webhookURLsFor(ctx, composition) }
}

/** AGENT.TOOL-9 */
async function createCompositionTool (ctx: AuthContext, { name, component }: Args) {
  requirePermission(ctx, 'compositions:read')
  return { version: await createUserComposition(ctx, name as string, component as string) }
}

/** AGENT.TOOL-10 */
async function addNodeTool (ctx: AuthContext, { composition, version, parent, slot, component, position }: Args) {
  const { version: next, result } = await addUserChildNode(ctx, composition as string, version as string, {
    parent: parent as string, slot: slot as string, componentUID: component as string, position: position as number | undefined
  })
  return { node: result.node, version: next }
}

/** AGENT.TOOL-11 */
async function setValuesTool (ctx: AuthContext, { composition, version, node, values }: Args) {
  const { version: next } = await setUserValues(ctx, composition as string, version as string, node as string, values as Record<string, unknown>)
  return { version: next }
}

/** AGENT.TOOL-12 */
async function moveNodeTool (ctx: AuthContext, { composition, version, node, parent, slot, position }: Args) {
  const { version: next } = await moveUserNode(ctx, composition as string, version as string, {
    node: node as string, parent: parent as string, slot: slot as string, position: position as number | undefined
  })
  return { version: next }
}

/** AGENT.TOOL-13 */
async function removeNodeTool (ctx: AuthContext, { composition, version, node }: Args) {
  const { version: next } = await removeUserNode(ctx, composition as string, version as string, node as string)
  return { version: next }
}

/** AGENT.TOOL-14 */
async function setPreviewUrlTool (ctx: AuthContext, { composition, version, url }: Args) {
  return { version: await setUserPreviewURL(ctx, composition as string, version as string, url as string) }
}

/** AGENT.TOOL-30 */
async function setWebhookUrlsTool (ctx: AuthContext, { composition, version, urls }: Args) {
  return { version: await setUserWebhookURLs(ctx, composition as string, version as string, urls as string[]) }
}

/** AGENT.TOOL-15 */
async function buildCompositionTool (ctx: AuthContext, { composition }: Args) {
  const outcome = await generateUserReadableCompositionTree(ctx, await getUserCompositionEntry(ctx, composition as string))
  return { built: composition, webhooks: outcome.webhooks }
}

/** AGENT.TOOL-15 */
async function deleteCompositionTool (ctx: AuthContext, { composition }: Args) {
  await deleteUserComposition(ctx, composition as string)
  return { deleted: composition }
}

export const {
  listCompositions,
  getComposition,
  createComposition,
  addNode,
  setValues,
  moveNode,
  removeNode,
  setPreviewUrl,
  setWebhookUrls,
  buildComposition,
  deleteComposition
} = translatingEach(translateCompositionError, {
  listCompositions: listCompositionsTool,
  getComposition: getCompositionTool,
  createComposition: createCompositionTool,
  addNode: addNodeTool,
  setValues: setValuesTool,
  moveNode: moveNodeTool,
  removeNode: removeNodeTool,
  setPreviewUrl: setPreviewUrlTool,
  setWebhookUrls: setWebhookUrlsTool,
  buildComposition: buildCompositionTool,
  deleteComposition: deleteCompositionTool
})
