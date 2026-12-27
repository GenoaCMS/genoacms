import { requirePermission, hasPermission, PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { recordChange, recordSelection } from '#lib/script/activity/record.server.js'
import { untilFirstFailure, type SelectionOutcome } from '#lib/script/activity/selections.js'
import type { PageEntry } from '#lib/script/components/page/entry/types.js'
import {
  listPageEntries,
  listPageSummaries,
  getPageEntry,
  getPageEntryVersioned,
  readStoredPageEntry,
  openPageEntry,
  savePageEntry,
  applyPageEdit,
  applyPageContents,
  isPageBuilt,
  rebuiltPage,
  sharedHeaderReader,
  createPageIfAbsent,
  generateReadablePageTree,
  deletePageEntry,
  setWebhookURLs,
  type PageSummary
} from './page.server'
import { ofExistingPage } from './absentPage'
import { signPreviewGrant, type PreviewGrantContext } from './preview/grant.server'
import { getStorageResourceURL, publishedReference, readsOfOneBuild } from './tree/index'
import { getComponentHeader } from '#lib/script/components/componentHeader/io.server.js'
import { getPublishedComponent } from '#lib/script/components/publication/io.server.js'
import { addNode, moveNode, removeNode, setValues, applyNodeEdit, sentValues, PageEditError, type ContentsEditResult } from './edits'
import { requireReadableNewReferences } from './references.server'
import type { ComponentHeaderReader } from './entry'
import { undoPageEntryState, redoPageEntryState } from './entry'
import { webhookURLsRefusal } from './webhookURLs'
import { INVALID_PREVIEW_URL, isAcceptedPreviewURL } from './preview/origin'
import { governingPolicy } from '#lib/script/securityPolicy/policy.server.js'
import { settle, settledValue } from '#lib/script/utils.js'

/**
 * Page operations performed **by a user**.
 *
 * `page.server` is the primary service and stays unprivileged: `tree/index.ts` calls `getPageEntry`
 * to resolve a link to another page while building a readable tree, which is rendering rather than a
 * user opening a page.
 *
 * **The permission is chosen by what an operation alters, not by which screen it came from.** The
 * storage primitive underneath is one upsert, so a single `savePage` wrapper would have to pick one
 * permission for every kind of edit — collapsing the content/structure distinction that the whole
 * pair of permissions exists to express. Each wrapper therefore names an intent, and the call site
 * declares which one it is performing.
 *
 * Content permissions are instance-scoped, so no resource is passed.
 */

const listUserPages = async (ctx: AuthContext) => {
  requirePermission(ctx, 'pages:read')
  return await listPageEntries()
}

const getUserPageEntry = async (ctx: AuthContext, name: string): Promise<PageEntry> => {
  requirePermission(ctx, 'pages:read')
  return await getPageEntry(name)
}

const listUserPageSummaries = async (ctx: AuthContext): Promise<PageSummary[]> => {
  requirePermission(ctx, 'pages:read')
  return await listPageSummaries()
}

/** COMPONENTS.HISTORY-2: the entry with the version a later save must carry. */
const getUserPageEntryVersioned = async (ctx: AuthContext, name: string) => {
  requirePermission(ctx, 'pages:read')
  return await getPageEntryVersioned(name)
}

/** COMPONENTS.COMPOSITION-3, COMPONENTS.HISTORY-2: the entry as the page editor opens it, with the version a later save must carry. */
const openUserPageEntry = async (ctx: AuthContext, name: string, readHeader?: ComponentHeaderReader) => {
  requirePermission(ctx, 'pages:read')
  const opened = await openPageEntry(name, readHeader)
  return { ...opened, built: await isPageBuilt(opened.page) } // COMPONENTS.COMPOSITION-13, COMPONENTS.PREVIEW-5
}

/** COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: a grant for the editor's ephemeral preview key, which records no activity. */
const issueUserPreviewGrant = async (ctx: AuthContext, name: string, publicKey: string): Promise<PreviewGrantContext> => {
  requirePermission(ctx, 'pages:read')
  const readHeader = sharedHeaderReader()
  const { page } = await ofExistingPage(name, async () => await openPageEntry(name, readHeader))
  return await signPreviewGrant(page, publicKey, readHeader)
}

/** COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: the pin a draft names for a component added since the grant. */
const resolveUserPreviewComponentPin = async (ctx: AuthContext, componentUID: string) => {
  requirePermission(ctx, 'pages:read')
  return await publishedReference(componentUID, readsOfOneBuild())
}

/** COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: the preview URL of a page a link now names. */
const resolveUserPreviewLinkURL = async (ctx: AuthContext, pageName: string): Promise<string> => {
  requirePermission(ctx, 'pages:read')
  return (await ofExistingPage(pageName, async () => await getPageEntry(pageName))).previewURL
}

/** COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: the public URL of a file a storage resource now names. */
const resolveUserPreviewStorageURL = async (ctx: AuthContext, resource: { bucket: string, name: string }): Promise<string> => {
  requirePermission(ctx, 'pages:read')
  return await getStorageResourceURL(resource)
}

/** Editing values on a page: attributes, storage resources, the preview URL. Conditional on `version` (COMPONENTS.HISTORY-2). */
const saveUserPageContent = async (ctx: AuthContext, page: PageEntry<boolean>, version: string) => {
  requirePermission(ctx, 'pages:content_edit')
  return await savePageEntry(page, version)
}

/** Changing a page's shape: creating it, adding or rearranging nodes. Conditional on `version` (COMPONENTS.HISTORY-2). */
const saveUserPageStructure = async (ctx: AuthContext, page: PageEntry<boolean>, version: string) => {
  requirePermission(ctx, 'pages:structure_edit')
  return await savePageEntry(page, version)
}

/** COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-11: a new page, of a published component, under a free name. */
const createUserPage = async (ctx: AuthContext, name: string, componentUID: string): Promise<string | undefined> =>
  await recordChange(ctx, 'page.create', { page: name }, { page: name }, async () => {
    requirePermission(ctx, 'pages:structure_edit')
    return await createPageIfAbsent(name, componentUID)
  })

const editTarget = (page: string, node: string | undefined): Record<string, string> =>
  node === undefined ? { page } : { page, node }

/** COMPONENTS.COMPOSITION-4: a node edit sent by a screen; its values need content_edit, its slots structure_edit. */
const editUserNode = async (ctx: AuthContext, name: string, version: string, sent: unknown) => {
  const target = editTarget(name, sentValues(sent)?.uid)
  return await recordChange(ctx, 'page.edit', target, target, async () => {
    requirePermission(ctx, 'pages:read')
    return await applyPageEdit(name, version, [], (contents, headers) => applyNodeEdit(contents, sent, headers), async result => {
      if (result.content) requirePermission(ctx, 'pages:content_edit')
      if (result.structure) requirePermission(ctx, 'pages:structure_edit')
      await requireReadableNewReferences(ctx, result.addedReferences) // COMPONENTS.COMPOSITION-14
    })
  })
}

const authorizeContents = (ctx: AuthContext) => async (result: ContentsEditResult & { ok: true }) => {
  if (result.content) requirePermission(ctx, 'pages:content_edit')
  if (result.structure) requirePermission(ctx, 'pages:structure_edit')
  if (!result.content && !result.structure && !hasPermission(ctx, 'pages:content_edit')) requirePermission(ctx, 'pages:structure_edit')
  await requireReadableNewReferences(ctx, result.addedReferences) // COMPONENTS.COMPOSITION-14
}

const changedNodesTarget = (name: string, result: ContentsEditResult): Record<string, string | string[]> => {
  const nodes = result.changedNodeUids
  return nodes.length === 0 ? { page: name } : { page: name, nodes }
}

/** COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19, ACTIVITY.RECORD-1: whole submitted contents, validated as a diff against the stored page. */
const saveUserPageContents = async (ctx: AuthContext, name: string, version: string, submitted: unknown) =>
  await recordChange(ctx, 'page.edit', applied => changedNodesTarget(name, applied.result), { page: name }, async () => {
    requirePermission(ctx, 'pages:read')
    const applied = await applyPageContents(name, version, submitted, authorizeContents(ctx))
    return { ...applied, built: await isPageBuilt(applied.page) }
  })

/**
 * COMPONENTS.COMPOSITION-4, COMPONENTS.PREVIEW-5: saves whole contents, then builds. Demands `pages:publish` before anything is
 * written; a build that fails after the write still answers with what was saved.
 */
const buildUserPageContents = async (ctx: AuthContext, name: string, version: string, submitted: unknown) => {
  requirePermission(ctx, 'pages:content_edit')
  requirePermission(ctx, 'pages:publish')
  const saved = await saveUserPageContents(ctx, name, version, submitted)
  try {
    return { saved, build: await generateUserReadablePageTree(ctx, saved.page, saved.readHeader) }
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
  await recordChange(ctx, 'page.edit', applied => editTarget(name, applied.result.node), editTarget(name, order.parent), async () => await addChildNode(ctx, name, version, order))

const addChildNode = async (ctx: AuthContext, name: string, version: string, order: ChildNodeOrder) => {
  requirePermission(ctx, 'pages:read')
  requirePermission(ctx, 'pages:structure_edit')
  const [header, publication] = await Promise.all([
    getComponentHeader(order.componentUID),
    settle(getPublishedComponent(order.componentUID))
  ])
  // COMPONENTS.D-14
  if (header === null) throw new PageEditError('pages/unpublished-component', `pages/unpublished-component: ${order.componentUID}`)
  const published = settledValue(publication) !== null
  return await applyPageEdit(name, version, [header.uid], (contents, headers) =>
    addNode(contents, order.parent, order.slot, header, published, headers, order.position), undefined, [header])
}

/** AGENT.TOOL-12 */
const moveUserNode = async (
  ctx: AuthContext, name: string, version: string,
  order: { node: string, parent: string, slot: string, position?: number }
) => await recordChange(ctx, 'page.edit', editTarget(name, order.node), editTarget(name, order.node), async () => {
  requirePermission(ctx, 'pages:read')
  requirePermission(ctx, 'pages:structure_edit')
  return await applyPageEdit(name, version, [], (contents, headers) =>
    moveNode(contents, order.node, order.parent, order.slot, headers, order.position))
})

/** AGENT.TOOL-13 */
const removeUserNode = async (ctx: AuthContext, name: string, version: string, node: string) =>
  await recordChange(ctx, 'page.edit', editTarget(name, node), editTarget(name, node), async () => {
    requirePermission(ctx, 'pages:read')
    requirePermission(ctx, 'pages:structure_edit')
    return await applyPageEdit(name, version, [], contents => removeNode(contents, node))
  })

/** AGENT.TOOL-11 */
const setUserValues = async (ctx: AuthContext, name: string, version: string, node: string, values: Record<string, unknown>) =>
  await recordChange(ctx, 'page.edit', editTarget(name, node), editTarget(name, node), async () => {
    requirePermission(ctx, 'pages:read')
    requirePermission(ctx, 'pages:content_edit')
    return await applyPageEdit(name, version, [], (contents, headers) => setValues(contents, node, values, headers),
      async result => { await requireReadableNewReferences(ctx, result.addedReferences) }) // COMPONENTS.COMPOSITION-14
  })

/** COMPONENTS.COMPOSITION-6, AGENT.TOOL-14, COMPONENTS.D-15: the preview URL, which records no step. */
const setUserPreviewURL = async (ctx: AuthContext, name: string, version: string, url: string) =>
  await recordChange(ctx, 'page.preview-url', { page: name }, { page: name }, async () => {
    requirePermission(ctx, 'pages:read')
    requirePermission(ctx, 'pages:content_edit')
    if (!isAcceptedPreviewURL(url)) throw new PageEditError('pages/invalid-preview-url', INVALID_PREVIEW_URL)
    const { stored } = await readStoredPageEntry(name)
    return await savePageEntry({ ...stored, previewURL: url }, version)
  })

// COMPONENTS.COMPOSITION-18
async function requireListableURLs (urls: string[]): Promise<void> {
  const policy = await governingPolicy()
  if (!policy.ok) throw new PageEditError('security-policy/damaged', `security-policy/damaged: ${policy.reason}`)
  const refusal = webhookURLsRefusal(urls, policy.policy.webhookOrigins)
  if (refusal !== undefined) throw new PageEditError(refusal.code, refusal.message)
}

/** COMPONENTS.COMPOSITION-18, COMPONENTS.COMPOSITION-10 */
const setUserWebhookURLs = async (ctx: AuthContext, name: string, version: string, urls: string[]): Promise<string | undefined> =>
  await recordChange(ctx, 'page.webhook-urls', { page: name }, { page: name }, async () => {
    requirePermission(ctx, 'pages:read')
    requirePermission(ctx, 'pages:publish')
    await requireListableURLs(urls)
    return await setWebhookURLs(name, version, urls)
  })

/**
 * Undo and redo.
 *
 * Demands **both** editing permissions, because a page's history contains changes of either kind and
 * the entry being reverted does not record which. Demanding only one would let a structure editor
 * revert a content change they could not have made.
 */
const revertUserPageEntry = async (ctx: AuthContext, page: PageEntry<boolean>, version: string) => {
  requirePermission(ctx, 'pages:content_edit')
  requirePermission(ctx, 'pages:structure_edit')
  return await savePageEntry(page, version)
}

/** COMPONENTS.COMPOSITION-7, COMPONENTS.COMPOSITION-19: steps the page's history, and writes the entry also when there was nothing to step. */
const stepUserPage = async (ctx: AuthContext, name: string, version: string, direction: 'undo' | 'redo') =>
  await recordChange(ctx, `page.${direction}`, { page: name }, { page: name }, async () => {
    requirePermission(ctx, 'pages:read')
    const readHeader = sharedHeaderReader()
    const { page } = await getPageEntryVersioned(name, readHeader)
    const stepped = direction === 'undo' ? undoPageEntryState(page) : redoPageEntryState(page)
    const saved = await revertUserPageEntry(ctx, stepped, version)
    const rebuilt = await rebuiltPage(stepped, readHeader)
    return { version: saved, ...rebuilt, built: await isPageBuilt(rebuilt.page) }
  })

/**
 * Generates the readable tree, which is what makes an edit visible.
 *
 * Demands the edit that produced it **and** `pages:publish`: publishing someone else's saved draft
 * is still publishing, and the tree is the artifact a visitor sees.
 */
const generateUserReadablePageTree = async (
  ctx: AuthContext,
  page: PageEntry<boolean>,
  readHeader?: ComponentHeaderReader
) =>
  await recordChange(ctx, 'page.build', { page: page.name }, { page: page.name }, async () => {
    requirePermission(ctx, 'pages:content_edit')
    requirePermission(ctx, 'pages:publish')
    return await generateReadablePageTree(page, readHeader)
  })

/**
 * Deleting a page.
 *
 * `pages:delete` and nothing else. It is deliberately **not** additionally gated on the edit
 * permissions: deletion is a distinct authority in the taxonomy, and demanding an edit permission
 * alongside it would make the narrow role — someone who may remove a page but not rewrite one —
 * inexpressible.
 *
 * Nor is it gated on `pages:publish`, though deleting removes the built tree and so unpublishes the
 * page. Publishing puts something in front of visitors; this takes the whole page away, which is
 * what `pages:delete` names. Requiring both would mean nobody could delete a page they were not also
 * trusted to publish, which is the wrong way round.
 */
const deletePage = async (ctx: AuthContext, name: string, batch: ReadonlySet<string> = new Set()) => {
  requirePermission(ctx, 'pages:delete')
  return await deletePageEntry(name, batch)
}

const deleteUserPage = async (ctx: AuthContext, name: string) =>
  await recordChange(ctx, 'page.delete', { pages: [name] }, { pages: [name] }, async () => await deletePage(ctx, name))

/** Deletes the pages in turn, stopping at the first failure, and records the selection (ACTIVITY.RECORD-2). */
const deleteUserPages = async (ctx: AuthContext, names: string[]): Promise<SelectionOutcome<string>> => {
  const batch = new Set(names)
  const outcome = await untilFirstFailure(names, async name => await deletePage(ctx, name, batch))
  await recordSelection(ctx, 'page.delete', pages => ({ pages }), outcome)
  return outcome
}

export {
  listUserPages,
  listUserPageSummaries,
  getUserPageEntry,
  getUserPageEntryVersioned,
  openUserPageEntry,
  issueUserPreviewGrant,
  resolveUserPreviewComponentPin,
  resolveUserPreviewLinkURL,
  resolveUserPreviewStorageURL,
  createUserPage,
  editUserNode,
  saveUserPageContents,
  buildUserPageContents,
  addUserChildNode,
  moveUserNode,
  removeUserNode,
  setUserValues,
  setUserPreviewURL,
  setUserWebhookURLs,
  stepUserPage,
  saveUserPageContent,
  saveUserPageStructure,
  revertUserPageEntry,
  generateUserReadablePageTree,
  deleteUserPage,
  deleteUserPages
}
