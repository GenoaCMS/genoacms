import type { IsSerializable, PageEntry } from '#lib/script/components/page/entry/types.js'
import {
  defaultBucketId,
  deleteInternalObject,
  fullyQualifiedNameToFilename,
  getInternalObjectFlattedVersioned,
  getInternalObjectStringVersioned,
  listWholeDirectory,
  uploadInternalObjectFlatted
} from '#lib/script/storage/storage.server.js'
import { join } from 'path'
import { isNotFound, isPreconditionFailed, type ObjectNotFoundError, type UploadOptions } from '@genoacms/contracts/storage'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import { getComponentHeader } from '#lib/script/components/componentHeader/io.server.js'
import { writeConditionally, requireCurrent } from '#lib/script/components/conflict.js'
import { PageEditError, throwRefusal, precheckSubmittedContents, applyPageContentsEdit, type EditResult, type ContentsPrecheck, type ContentsEditResult } from './edits'
import { tellPageBuilt } from '#lib/script/webhooks/pageBuilt.server.js'
import type { DeliveryOutcome } from '#lib/script/webhooks/delivery.server.js'
import { isPageName } from './names'
import { pageEntryToReadableTree } from '#lib/script/components/page/tree/index.js'
import { readablePageTreePath, uploadReadablePageTree } from '#lib/script/components/page/tree/io.server.js'
import { requireNoLinkingPages } from '#lib/script/components/page/tree/dependents.server.js'
import {
  createPageEntry, deserializePageEntry, recordPageEdit, serializePageEntry,
  type ComponentHeaderReader
} from './entry'
import { readingOnceEach, settle, settledValue } from '#lib/script/utils.js'
import { contentsDigest, readBuildRecord, removeBuildRecord, writeBuildRecord } from './buildRecord.server'
import { getPublishedComponent } from '#lib/script/components/publication/io.server.js'

const pageEntriesPath = join('.genoacms', 'pages', 'entries/')
const pageReadablesPath = join('.genoacms', 'pages', 'readables/')

// COMPONENTS.COMPOSITION-11: appended as given, never through a path library.
const entryPathOf = (name: string): string => `${pageEntriesPath}${name}`

/** The page whose entry was not found, or `undefined` for any other error (AGENT.TOOL-8). */
function absentPageOf (error: unknown): string | undefined {
  if (!isNotFound(error)) return undefined
  const { reference } = error as Partial<ObjectNotFoundError>
  if (reference?.bucket !== defaultBucketId || !reference.name.startsWith(pageEntriesPath)) return undefined
  return reference.name.slice(pageEntriesPath.length)
}

const listPageEntries = async (): Promise<string[]> => {
  const entries = await listWholeDirectory({ bucket: defaultBucketId, name: pageEntriesPath })
  return entries.files.map(page => fullyQualifiedNameToFilename(page.name))
}

interface PageSummary {
  name: string
  lastModified: string
  built: boolean
}

const listPageSummaries = async (): Promise<PageSummary[]> => {
  const [entries, readables] = await Promise.all([
    listWholeDirectory({ bucket: defaultBucketId, name: pageEntriesPath }),
    listWholeDirectory({ bucket: defaultBucketId, name: pageReadablesPath })
  ])
  const built = new Set(readables.files.map(file => fullyQualifiedNameToFilename(file.name)))
  return entries.files.map(file => {
    const name = fullyQualifiedNameToFilename(file.name)
    return { name, lastModified: new Date(file.lastModified ?? 0).toISOString(), built: built.has(name) }
  })
}

const uploadPageEntry = async (page: PageEntry<boolean>, options?: UploadOptions): Promise<void> => {
  page.lastModified = new Date().toISOString()
  await uploadInternalObjectFlatted(entryPathOf(page.name), serializePageEntry(page), options)
}

/** COMPONENTS.D-14: reads each component header at most once over its lifetime, answering `known` headers without a read. */
const sharedHeaderReader = (known: ComponentHeader[] = []): ComponentHeaderReader => {
  const preloaded = new Map(known.map(header => [header.uid, header]))
  const readOnce = readingOnceEach(getComponentHeader)
  return async reference => preloaded.get(reference) ?? await readOnce(reference)
}

/** COMPONENTS.D-15: the entry as stored, its nodes not rebuilt from their component headers. */
const readStoredPageEntry = async (name: string): Promise<{ stored: PageEntry<IsSerializable>, version?: string }> => {
  const { data, version } = await getInternalObjectFlattedVersioned(entryPathOf(name))
  return { stored: data as PageEntry<IsSerializable>, version }
}

const readPageEntry = async (
  name: string,
  readHeader: ComponentHeaderReader = sharedHeaderReader()
): Promise<{ page: PageEntry, version?: string }> => {
  const { stored, version } = await readStoredPageEntry(name)
  return { page: await deserializePageEntry(stored, readHeader), version }
}

const getPageEntry = async (name: string): Promise<PageEntry> => (await readPageEntry(name)).page

/** COMPONENTS.HISTORY-2: the entry with the version a later save must carry. */
const getPageEntryVersioned = readPageEntry

/** COMPONENTS.COMPOSITION-3, COMPONENTS.COMPOSITION-13: the entry as the page editor opens it, with its version (COMPONENTS.HISTORY-2) and the headers its nodes use. */
const openPageEntry = async (
  name: string,
  readHeader: ComponentHeaderReader = sharedHeaderReader()
): Promise<{ page: PageEntry, version?: string, headers: ComponentHeader[] }> => {
  const { stored, version } = await readStoredPageEntry(name)
  const page = await deserializePageEntry(stored, readHeader)
  const headers = [...(await headersOfContents(page.contents, [], readHeader)).values()]
  return { page, version, headers }
}

const currentVersion = async (name: string): Promise<string | undefined> =>
  (await getInternalObjectStringVersioned(entryPathOf(name))).version

/** COMPONENTS.HISTORY-2: writes the entry on condition that it still has `version`, and returns the version it now has. */
const savePageEntry = async (page: PageEntry<boolean>, version: string | undefined): Promise<string | undefined> => {
  await writeConditionally(async options => { await uploadPageEntry(page, options) }, `page ${page.name}`, version)
  return await currentVersion(page.name)
}

const headersOfContents = async (
  contents: PageEntry['contents'],
  extra: string[],
  readHeader: ComponentHeaderReader
): Promise<Map<string, ComponentHeader>> => {
  const uids = new Set([...Object.values(contents.nodes).map(node => node.entryReference), ...extra])
  const headers = await Promise.all([...uids].map(readHeader))
  return new Map(headers.filter((header): header is ComponentHeader => header !== null).map(header => [header.uid, header]))
}

interface AppliedEdit<R> {
  version: string | undefined
  result: R
  page: PageEntry<boolean>
  headers: Map<string, ComponentHeader>
  readHeader: ComponentHeaderReader
}

type Authorize<R> = (result: Extract<R, { ok: true }>) => void | Promise<void>

/** COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19: the page as stored, its nodes rebuilt from the headers current now. */
const rebuiltPage = async (saved: PageEntry<boolean>, readHeader: ComponentHeaderReader) => {
  const page = await deserializePageEntry(serializePageEntry(saved), readHeader)
  return { page, headers: await headersOfContents(page.contents, [], readHeader) }
}

const completeEdit = async <R extends EditResult>(
  page: PageEntry<boolean>,
  version: string | undefined,
  extraHeaders: string[],
  edit: (contents: PageEntry['contents'], headers: Map<string, ComponentHeader>) => R,
  authorize: Authorize<R>,
  readHeader: ComponentHeaderReader
): Promise<AppliedEdit<R>> => {
  const result = edit(page.contents, await headersOfContents(page.contents, extraHeaders, readHeader))
  if (!result.ok) throwRefusal(result)
  await authorize(result as Extract<R, { ok: true }>)
  const saved = recordPageEdit(page, result.contents)
  const newVersion = await savePageEntry(saved, version)
  return { version: newVersion, result, ...await rebuiltPage(saved, readHeader), readHeader }
}

/**
 * COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-5, AGENT.TOOL-16: applies a pure edit to a page read at `version`, records one step, and writes
 * conditionally. `authorize` runs on the outcome before anything is written.
 */
const applyPageEdit = async <R extends EditResult>(
  name: string,
  version: string | undefined,
  extraHeaders: string[],
  edit: (contents: PageEntry['contents'], headers: Map<string, ComponentHeader>) => R,
  authorize: Authorize<R> = () => {},
  preloadedHeaders: ComponentHeader[] = []
): Promise<AppliedEdit<R>> => {
  const readHeader = sharedHeaderReader(preloadedHeaders)
  const { page } = await readPageEntry(name, readHeader)
  return await completeEdit(page, version, extraHeaders, edit, authorize, readHeader)
}

// COMPONENTS.D-14: a component with no header is unpublished, whatever its pointer says.
const isPublished = async (uid: string, readHeader: ComponentHeaderReader): Promise<boolean> => {
  const [header, publication] = await Promise.all([readHeader(uid), settle(getPublishedComponent(uid))])
  return header !== null && settledValue(publication) !== null
}

const publishedAmong = async (uids: string[], readHeader: ComponentHeaderReader): Promise<Set<string>> => {
  const flags = await Promise.all(uids.map(async uid => [uid, await isPublished(uid, readHeader)] as const))
  return new Set(flags.filter(([, published]) => published).map(([uid]) => uid))
}

/**
 * COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19: applies whole submitted contents to a page read at `version`.
 *
 * A stale `version` is refused first, then the submission's shape, and only then are headers read.
 */
const applyPageContents = async (
  name: string,
  version: string,
  submitted: unknown,
  authorize: Authorize<ContentsEditResult>
): Promise<AppliedEdit<ContentsEditResult>> => {
  const { stored, version: current } = await readStoredPageEntry(name)
  requireCurrent(`page ${name}`, version, current)
  const checked = precheckSubmittedContents(stored.contents.rootNodeUid, stored.contents.nodes, submitted)
  if (!checked.ok) throwRefusal(checked)
  const readHeader = sharedHeaderReader()
  const page = await deserializePageEntry(stored, readHeader)
  const published = await publishedAmong((checked as ContentsPrecheck).addedComponentUids, readHeader)
  const edit = (contents: PageEntry['contents'], headers: Map<string, ComponentHeader>) =>
    applyPageContentsEdit(contents, checked as ContentsPrecheck, headers, published)
  return await completeEdit(page, version, (checked as ContentsPrecheck).addedComponentUids, edit, authorize, readHeader)
}

/** COMPONENTS.PREVIEW-5: whether the page's saved contents are the ones last built; an unreadable record reads as not built. */
const isPageBuilt = async (page: PageEntry<boolean>): Promise<boolean> => {
  try {
    return (await readBuildRecord(page.name))?.contentsDigest === contentsDigest(page.contents)
  } catch {
    return false
  }
}

/** COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-11: creates the entry of a new page, only if no entry of that name exists. */
const createPageIfAbsent = async (name: string, componentUID: string): Promise<string | undefined> => {
  if (!isPageName(name)) throw new PageEditError('pages/invalid-name', `pages/invalid-name: ${name}`)
  const entry = await createPageEntry({ name, componentUID })
  try {
    await uploadPageEntry(entry, { ifAbsent: true })
  } catch (error) {
    if (isPreconditionFailed(error)) throw new PageEditError('pages/exists', `pages/exists: ${name}`)
    throw error
  }
  return await currentVersion(name)
}

/** COMPONENTS.COMPOSITION-18, COMPONENTS.D-15 */
const setWebhookURLs = async (name: string, version: string | undefined, urls: string[]): Promise<string | undefined> => {
  const { stored } = await readStoredPageEntry(name)
  return await savePageEntry({ ...stored, webhookURLs: urls }, version)
}

interface BuildOutcome {
  webhooks: DeliveryOutcome
  built: boolean
}

/** COMPONENTS.PREVIEW-5: whether what was built is recorded. */
const recordBuild = async (page: PageEntry<boolean>): Promise<boolean> => {
  try {
    await writeBuildRecord(page.name, page.contents)
    return true
  } catch (error) {
    console.warn(`[genoacms:pages] built ${page.name} but did not record what it built: ${(error as Error).message}`)
    return false
  }
}

/**
 * Builds a page's readable tree and publishes it, signed.
 *
 * Building pins each dynamic node to the revision current at this moment, and the signature covers
 * those pins — so a published page names both which components it has and which revision of each,
 * and neither can be changed by writing to the bucket.
 */
const generateReadablePageTree = async (
  page: PageEntry<boolean>,
  readHeader?: ComponentHeaderReader
): Promise<BuildOutcome> => {
  const readableTree = await pageEntryToReadableTree(page, readHeader)
  await removeBuildRecord(page.name)
  await uploadReadablePageTree(page.name, readableTree)
  const built = await recordBuild(page)
  // COMPONENTS.TREE-6
  return { webhooks: await tellPageBuilt(page.name, page.webhookURLs ?? [], readableTree), built }
}

/**
 * Removes a page: its entry, and the readable tree built from it.
 *
 * **Both, and the tree second.** The tree is what a visitor is served, so deleting the entry alone
 * would take the page out of the CMS while leaving it published — the one outcome an administrator
 * pressing delete cannot have meant. Doing the tree last means a failure between the two leaves a
 * published page with no entry, which is visible and repairable, rather than an entry with no page.
 *
 * A page that was never built has no tree. That is an ordinary state rather than an error, so a
 * missing tree is tolerated while a failure to delete the entry is not.
 *
 * COMPONENTS.COMPOSITION-8: refused first while another draft page outside `batch` links to this one.
 */
const deletePageEntry = async (name: string, batch: ReadonlySet<string> = new Set()) => {
  await requireNoLinkingPages(name, batch)
  await deleteInternalObject(entryPathOf(name))

  try {
    await deleteInternalObject(readablePageTreePath(name))
  } catch (error) {
    console.warn(
      `[genoacms:pages] deleted the entry for ${name} but not its readable tree: ` +
      `${(error as Error).message}. If the page was ever built, the built copy is still being served.`
    )
  }
  await removeDeletedBuildRecord(name)
}

/** COMPONENTS.COMPOSITION-8, COMPONENTS.PREVIEW-5 */
const removeDeletedBuildRecord = async (name: string): Promise<void> => {
  try {
    await removeBuildRecord(name)
  } catch (error) {
    console.warn(`[genoacms:pages] deleted ${name} but not its build record: ${(error as Error).message}`)
  }
}

export type { PageSummary, AppliedEdit, BuildOutcome }

export {
  sharedHeaderReader,
  readStoredPageEntry,
  absentPageOf,
  listPageEntries,
  listPageSummaries,
  uploadPageEntry,
  getPageEntry,
  getPageEntryVersioned,
  openPageEntry,
  savePageEntry,
  applyPageEdit,
  applyPageContents,
  isPageBuilt,
  rebuiltPage,
  currentVersion,
  setWebhookURLs,
  createPageIfAbsent,
  generateReadablePageTree,
  deletePageEntry
}
