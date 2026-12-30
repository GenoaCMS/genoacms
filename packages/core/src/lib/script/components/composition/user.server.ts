import { requirePermission, hasPermission, PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { recordChange, recordSelection } from '#lib/script/activity/record.server.js'
import { untilFirstFailure, type SelectionOutcome } from '#lib/script/activity/selections.js'
import type { CompositionEntry } from '#lib/script/components/composition/entry/types.js'
import {
  listCompositionEntries,
  listCompositionSummaries,
  getCompositionEntry,
  getCompositionEntryVersioned,
  readStoredCompositionEntry,
  openCompositionEntry,
  saveCompositionEntry,
  applyCompositionEdit,
  applyCompositionContents,
  isCompositionBuilt,
  rebuiltComposition,
  sharedHeaderReader,
  createCompositionIfAbsent,
  generateReadableCompositionTree,
  deleteCompositionEntry,
  setWebhookURLs,
  type CompositionSummary
} from './composition.server'
import { ofExistingComposition } from './absentComposition'
import { signPreviewGrant, type PreviewGrantContext } from './preview/grant.server'
import { getStorageResourceURL, previewPublication, readsOfOneBuild } from './tree/index'
import { getComponentHeader } from '#lib/script/components/componentHeader/io.server.js'
import { getPublishedComponent } from '#lib/script/components/publication/io.server.js'
import { addNode, moveNode, removeNode, setValues, applyNodeEdit, sentValues, CompositionEditError, type ContentsEditResult } from './edits'
import { requireReadableNewReferences } from './references.server'
import type { ComponentHeaderReader } from './entry'
import { undoCompositionEntryState, redoCompositionEntryState } from './entry'
import { webhookURLsRefusal } from './webhookURLs'
import { INVALID_PREVIEW_URL, isAcceptedPreviewURL } from './preview/origin'
import { governingPolicy } from '#lib/script/securityPolicy/policy.server.js'
import { settle, settledValue } from '#lib/script/utils.js'

/**
 * Composition operations performed **by a user**.
 *
 * `composition.server` is the primary service and stays unprivileged: `tree/index.ts` calls `getCompositionEntry`
 * to resolve a link to another composition while building a readable tree, which is rendering rather than a
 * user opening a composition.
 *
 * **The permission is chosen by what an operation alters, not by which screen it came from.** The
 * storage primitive underneath is one upsert, so a single `saveComposition` wrapper would have to pick one
 * permission for every kind of edit — collapsing the content/structure distinction that the whole
 * pair of permissions exists to express. Each wrapper therefore names an intent, and the call site
 * declares which one it is performing.
 *
 * Content permissions are instance-scoped, so no resource is passed.
 */

const listUserCompositions = async (ctx: AuthContext) => {
  requirePermission(ctx, 'compositions:read')
  return await listCompositionEntries()
}

const getUserCompositionEntry = async (ctx: AuthContext, name: string): Promise<CompositionEntry> => {
  requirePermission(ctx, 'compositions:read')
  return await getCompositionEntry(name)
}

const listUserCompositionSummaries = async (ctx: AuthContext): Promise<CompositionSummary[]> => {
  requirePermission(ctx, 'compositions:read')
  return await listCompositionSummaries()
}

/** COMPONENTS.HISTORY-2: the entry with the version a later save must carry. */
const getUserCompositionEntryVersioned = async (ctx: AuthContext, name: string) => {
  requirePermission(ctx, 'compositions:read')
  return await getCompositionEntryVersioned(name)
}

/** COMPONENTS.COMPOSITION-3, COMPONENTS.HISTORY-2: the entry as the composition editor opens it, with the version a later save must carry. */
const openUserCompositionEntry = async (ctx: AuthContext, name: string, readHeader?: ComponentHeaderReader) => {
  requirePermission(ctx, 'compositions:read')
  const opened = await openCompositionEntry(name, readHeader)
  return { ...opened, built: await isCompositionBuilt(opened.composition) } // COMPONENTS.COMPOSITION-13, COMPONENTS.PREVIEW-5
}

/** COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: a grant for the editor's ephemeral preview key, which records no activity. */
const issueUserPreviewGrant = async (ctx: AuthContext, name: string, publicKey: string): Promise<PreviewGrantContext> => {
  requirePermission(ctx, 'compositions:read')
  const readHeader = sharedHeaderReader()
  const { composition } = await ofExistingComposition(name, async () => await openCompositionEntry(name, readHeader))
  return await signPreviewGrant(composition, publicKey, readHeader)
}

/** COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: the pin a draft names for a component added since the grant. */
const resolveUserPreviewComponentPin = async (ctx: AuthContext, componentUID: string) => {
  requirePermission(ctx, 'compositions:read')
  return await previewPublication(componentUID, readsOfOneBuild())
}

/** COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: the preview URL of a composition a link now names. */
const resolveUserPreviewLinkURL = async (ctx: AuthContext, compositionName: string): Promise<string> => {
  requirePermission(ctx, 'compositions:read')
  return (await ofExistingComposition(compositionName, async () => await getCompositionEntry(compositionName))).previewURL
}

/** COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: the public URL of a file a storage resource now names. */
const resolveUserPreviewStorageURL = async (ctx: AuthContext, resource: { bucket: string, name: string }): Promise<string> => {
  requirePermission(ctx, 'compositions:read')
  return await getStorageResourceURL(resource)
}

/** Editing values on a composition: attributes, storage resources, the preview URL. Conditional on `version` (COMPONENTS.HISTORY-2). */
const saveUserCompositionContent = async (ctx: AuthContext, composition: CompositionEntry<boolean>, version: string) => {
  requirePermission(ctx, 'compositions:content_edit')
  return await saveCompositionEntry(composition, version)
}

/** Changing a composition's shape: creating it, adding or rearranging nodes. Conditional on `version` (COMPONENTS.HISTORY-2). */
const saveUserCompositionStructure = async (ctx: AuthContext, composition: CompositionEntry<boolean>, version: string) => {
  requirePermission(ctx, 'compositions:structure_edit')
  return await saveCompositionEntry(composition, version)
}

/** COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-11: a new composition, of a published component, under a free name. */
const createUserComposition = async (ctx: AuthContext, name: string, componentUID: string): Promise<string | undefined> =>
  await recordChange(ctx, 'composition.create', { composition: name }, { composition: name }, async () => {
    requirePermission(ctx, 'compositions:structure_edit')
    return await createCompositionIfAbsent(name, componentUID)
  })

const editTarget = (composition: string, node: string | undefined): Record<string, string> =>
  node === undefined ? { composition } : { composition, node }

/** COMPONENTS.COMPOSITION-4: a node edit sent by a screen; its values need content_edit, its slots structure_edit. */
const editUserNode = async (ctx: AuthContext, name: string, version: string, sent: unknown) => {
  const target = editTarget(name, sentValues(sent)?.uid)
  return await recordChange(ctx, 'composition.edit', target, target, async () => {
    requirePermission(ctx, 'compositions:read')
    return await applyCompositionEdit(name, version, [], (contents, headers) => applyNodeEdit(contents, sent, headers), async result => {
      if (result.content) requirePermission(ctx, 'compositions:content_edit')
      if (result.structure) requirePermission(ctx, 'compositions:structure_edit')
      await requireReadableNewReferences(ctx, result.addedReferences) // COMPONENTS.COMPOSITION-14
    })
  })
}

const authorizeContents = (ctx: AuthContext) => async (result: ContentsEditResult & { ok: true }) => {
  if (result.content) requirePermission(ctx, 'compositions:content_edit')
  if (result.structure) requirePermission(ctx, 'compositions:structure_edit')
  if (!result.content && !result.structure && !hasPermission(ctx, 'compositions:content_edit')) requirePermission(ctx, 'compositions:structure_edit')
  await requireReadableNewReferences(ctx, result.addedReferences) // COMPONENTS.COMPOSITION-14
}

const changedNodesTarget = (name: string, result: ContentsEditResult): Record<string, string | string[]> => {
  const nodes = result.changedNodeUids
  return nodes.length === 0 ? { composition: name } : { composition: name, nodes }
}

/** COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, ACTIVITY.RECORD-1: whole submitted contents, validated as a diff against the stored composition. */
const saveUserCompositionContents = async (ctx: AuthContext, name: string, version: string, submitted: unknown) =>
  await recordChange(ctx, 'composition.edit', applied => changedNodesTarget(name, applied.result), { composition: name }, async () => {
    requirePermission(ctx, 'compositions:read')
    const applied = await applyCompositionContents(name, version, submitted, authorizeContents(ctx))
    return { ...applied, built: await isCompositionBuilt(applied.composition) }
  })

/**
 * COMPONENTS.COMPOSITION-4, COMPONENTS.PREVIEW-5: saves whole contents, then builds. Demands `compositions:publish` before anything is
 * written; a build that fails after the write still answers with what was saved.
 */
const buildUserCompositionContents = async (ctx: AuthContext, name: string, version: string, submitted: unknown) => {
  requirePermission(ctx, 'compositions:content_edit')
  requirePermission(ctx, 'compositions:publish')
  const saved = await saveUserCompositionContents(ctx, name, version, submitted)
  try {
    return { saved, build: await generateUserReadableCompositionTree(ctx, saved.composition, saved.readHeader) }
  } catch (buildError) {
    if (buildError instanceof PermissionDeniedError) throw buildError
    return { saved, buildError }
  }
}

interface ChildNodeOrder {
  parent: string
  slot: string
  componentUID: string
  position?: number
}

/** COMPONENTS.COMPOSITION-5, AGENT.TOOL-10: a node of a stored, published component, inserted into a slot. */
const addUserChildNode = async (ctx: AuthContext, name: string, version: string, order: ChildNodeOrder) =>
  await recordChange(ctx, 'composition.edit', applied => editTarget(name, applied.result.node), editTarget(name, order.parent), async () => await addChildNode(ctx, name, version, order))

const addChildNode = async (ctx: AuthContext, name: string, version: string, order: ChildNodeOrder) => {
  requirePermission(ctx, 'compositions:read')
  requirePermission(ctx, 'compositions:structure_edit')
  const [header, publication] = await Promise.all([
    getComponentHeader(order.componentUID),
    settle(getPublishedComponent(order.componentUID))
  ])
  // COMPONENTS.D-14
  if (header === null) throw new CompositionEditError('compositions/unpublished-component', `compositions/unpublished-component: ${order.componentUID}`)
  const published = settledValue(publication) !== null
  return await applyCompositionEdit(name, version, [header.uid], (contents, headers) =>
    addNode(contents, order.parent, order.slot, header, published, headers, order.position), undefined, [header])
}

/** AGENT.TOOL-12 */
const moveUserNode = async (
  ctx: AuthContext, name: string, version: string,
  order: { node: string, parent: string, slot: string, position?: number }
) => await recordChange(ctx, 'composition.edit', editTarget(name, order.node), editTarget(name, order.node), async () => {
  requirePermission(ctx, 'compositions:read')
  requirePermission(ctx, 'compositions:structure_edit')
  return await applyCompositionEdit(name, version, [], (contents, headers) =>
    moveNode(contents, order.node, order.parent, order.slot, headers, order.position))
})

/** AGENT.TOOL-13 */
const removeUserNode = async (ctx: AuthContext, name: string, version: string, node: string) =>
  await recordChange(ctx, 'composition.edit', editTarget(name, node), editTarget(name, node), async () => {
    requirePermission(ctx, 'compositions:read')
    requirePermission(ctx, 'compositions:structure_edit')
    return await applyCompositionEdit(name, version, [], contents => removeNode(contents, node))
  })

/** AGENT.TOOL-11 */
const setUserValues = async (ctx: AuthContext, name: string, version: string, node: string, values: Record<string, unknown>) =>
  await recordChange(ctx, 'composition.edit', editTarget(name, node), editTarget(name, node), async () => {
    requirePermission(ctx, 'compositions:read')
    requirePermission(ctx, 'compositions:content_edit')
    return await applyCompositionEdit(name, version, [], (contents, headers) => setValues(contents, node, values, headers),
      async result => { await requireReadableNewReferences(ctx, result.addedReferences) }) // COMPONENTS.COMPOSITION-14
  })

/** COMPONENTS.COMPOSITION-6, AGENT.TOOL-14, COMPONENTS.D-15: the preview URL, which records no step. */
const setUserPreviewURL = async (ctx: AuthContext, name: string, version: string, url: string) =>
  await recordChange(ctx, 'composition.preview-url', { composition: name }, { composition: name }, async () => {
    requirePermission(ctx, 'compositions:read')
    requirePermission(ctx, 'compositions:content_edit')
    if (!isAcceptedPreviewURL(url)) throw new CompositionEditError('compositions/invalid-preview-url', INVALID_PREVIEW_URL)
    const { stored } = await readStoredCompositionEntry(name)
    return await saveCompositionEntry({ ...stored, previewURL: url }, version)
  })

// COMPONENTS.COMPOSITION-18
async function requireListableURLs (urls: string[]): Promise<void> {
  const policy = await governingPolicy()
  if (!policy.ok) throw new CompositionEditError('security-policy/damaged', `security-policy/damaged: ${policy.reason}`)
  const refusal = webhookURLsRefusal(urls, policy.policy.webhookOrigins)
  if (refusal !== undefined) throw new CompositionEditError(refusal.code, refusal.message)
}

/** COMPONENTS.COMPOSITION-18, COMPONENTS.COMPOSITION-10 */
const setUserWebhookURLs = async (ctx: AuthContext, name: string, version: string, urls: string[]): Promise<string | undefined> =>
  await recordChange(ctx, 'composition.webhook-urls', { composition: name }, { composition: name }, async () => {
    requirePermission(ctx, 'compositions:read')
    requirePermission(ctx, 'compositions:publish')
    await requireListableURLs(urls)
    return await setWebhookURLs(name, version, urls)
  })

/**
 * Undo and redo.
 *
 * Demands **both** editing permissions, because a composition's history contains changes of either kind and
 * the entry being reverted does not record which. Demanding only one would let a structure editor
 * revert a content change they could not have made.
 */
const revertUserCompositionEntry = async (ctx: AuthContext, composition: CompositionEntry<boolean>, version: string) => {
  requirePermission(ctx, 'compositions:content_edit')
  requirePermission(ctx, 'compositions:structure_edit')
  return await saveCompositionEntry(composition, version)
}

/** COMPONENTS.COMPOSITION-7, COMPONENTS.COMPOSITION-19: steps the composition's history, and writes the entry also when there was nothing to step. */
const stepUserComposition = async (ctx: AuthContext, name: string, version: string, direction: 'undo' | 'redo') =>
  await recordChange(ctx, `composition.${direction}`, { composition: name }, { composition: name }, async () => {
    requirePermission(ctx, 'compositions:read')
    const readHeader = sharedHeaderReader()
    const { composition } = await getCompositionEntryVersioned(name, readHeader)
    const stepped = direction === 'undo' ? undoCompositionEntryState(composition) : redoCompositionEntryState(composition)
    const saved = await revertUserCompositionEntry(ctx, stepped, version)
    const rebuilt = await rebuiltComposition(stepped, readHeader)
    return { version: saved, ...rebuilt, built: await isCompositionBuilt(rebuilt.composition) }
  })

/**
 * Generates the readable tree, which is what makes an edit visible.
 *
 * Demands the edit that produced it **and** `compositions:publish`: publishing someone else's saved draft
 * is still publishing, and the tree is the artifact a visitor sees.
 */
const generateUserReadableCompositionTree = async (
  ctx: AuthContext,
  composition: CompositionEntry<boolean>,
  readHeader?: ComponentHeaderReader
) =>
  await recordChange(ctx, 'composition.build', { composition: composition.name }, { composition: composition.name }, async () => {
    requirePermission(ctx, 'compositions:content_edit')
    requirePermission(ctx, 'compositions:publish')
    return await generateReadableCompositionTree(composition, readHeader)
  })

/**
 * Deleting a composition.
 *
 * `compositions:delete` and nothing else. It is deliberately **not** additionally gated on the edit
 * permissions: deletion is a distinct authority in the taxonomy, and demanding an edit permission
 * alongside it would make the narrow role — someone who may remove a composition but not rewrite one —
 * inexpressible.
 *
 * Nor is it gated on `compositions:publish`, though deleting removes the built tree and so unpublishes the
 * composition. Publishing puts something in front of visitors; this takes the whole composition away, which is
 * what `compositions:delete` names. Requiring both would mean nobody could delete a composition they were not also
 * trusted to publish, which is the wrong way round.
 */
const deleteComposition = async (ctx: AuthContext, name: string, batch: ReadonlySet<string> = new Set()) => {
  requirePermission(ctx, 'compositions:delete')
  return await deleteCompositionEntry(name, batch)
}

const deleteUserComposition = async (ctx: AuthContext, name: string) =>
  await recordChange(ctx, 'composition.delete', { compositions: [name] }, { compositions: [name] }, async () => await deleteComposition(ctx, name))

/** Deletes the compositions in turn, stopping at the first failure, and records the selection (ACTIVITY.RECORD-2). */
const deleteUserCompositions = async (ctx: AuthContext, names: string[]): Promise<SelectionOutcome<string>> => {
  const batch = new Set(names)
  const outcome = await untilFirstFailure(names, async name => await deleteComposition(ctx, name, batch))
  await recordSelection(ctx, 'composition.delete', compositions => ({ compositions }), outcome)
  return outcome
}

export {
  listUserCompositions,
  listUserCompositionSummaries,
  getUserCompositionEntry,
  getUserCompositionEntryVersioned,
  openUserCompositionEntry,
  issueUserPreviewGrant,
  resolveUserPreviewComponentPin,
  resolveUserPreviewLinkURL,
  resolveUserPreviewStorageURL,
  createUserComposition,
  editUserNode,
  saveUserCompositionContents,
  buildUserCompositionContents,
  addUserChildNode,
  moveUserNode,
  removeUserNode,
  setUserValues,
  setUserPreviewURL,
  setUserWebhookURLs,
  stepUserComposition,
  saveUserCompositionContent,
  saveUserCompositionStructure,
  revertUserCompositionEntry,
  generateUserReadableCompositionTree,
  deleteUserComposition,
  deleteUserCompositions
}
