import type { IsSerializable, CompositionEntry } from '#lib/script/components/composition/entry/types.js'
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
import { CompositionEditError, throwRefusal, precheckSubmittedContents, applyCompositionContentsEdit, type EditResult, type ContentsPrecheck, type ContentsEditResult } from './edits'
import { tellCompositionBuilt } from '#lib/script/webhooks/compositionBuilt.server.js'
import type { DeliveryOutcome } from '#lib/script/webhooks/delivery.server.js'
import { isCompositionName } from './names'
import { placedAnew, placementsOf } from './fit'
import { misfitAmong } from './fit.server'
import { compositionEntryToReadableTree } from '#lib/script/components/composition/tree/index.js'
import { readableCompositionTreePath, uploadReadableCompositionTree } from '#lib/script/components/composition/tree/io.server.js'
import { requireNoLinkingCompositions } from '#lib/script/components/composition/tree/dependents.server.js'
import {
  createCompositionEntry, deserializeCompositionEntry, recordCompositionEdit, serializeCompositionEntry,
  type ComponentHeaderReader
} from './entry'
import { readingOnceEach, settle, settledValue } from '#lib/script/utils.js'
import { contentsDigest, readBuildRecord, removeBuildRecord, writeBuildRecord } from './buildRecord.server'
import { getPublishedComponent } from '#lib/script/components/publication/io.server.js'

const compositionEntriesPath = join('.genoacms', 'compositions', 'entries/')
const compositionReadablesPath = join('.genoacms', 'compositions', 'readables/')

// COMPONENTS.COMPOSITION-11: appended as given, never through a path library.
const entryPathOf = (name: string): string => `${compositionEntriesPath}${name}`

/** The composition whose entry was not found, or `undefined` for any other error (AGENT.TOOL-8). */
function absentCompositionOf (error: unknown): string | undefined {
  if (!isNotFound(error)) return undefined
  const { reference } = error as Partial<ObjectNotFoundError>
  if (reference?.bucket !== defaultBucketId || !reference.name.startsWith(compositionEntriesPath)) return undefined
  return reference.name.slice(compositionEntriesPath.length)
}

const listCompositionEntries = async (): Promise<string[]> => {
  const entries = await listWholeDirectory({ bucket: defaultBucketId, name: compositionEntriesPath })
  return entries.files.map(composition => fullyQualifiedNameToFilename(composition.name))
}

interface CompositionSummary {
  name: string
  lastModified: string
  built: boolean
}

const listCompositionSummaries = async (): Promise<CompositionSummary[]> => {
  const [entries, readables] = await Promise.all([
    listWholeDirectory({ bucket: defaultBucketId, name: compositionEntriesPath }),
    listWholeDirectory({ bucket: defaultBucketId, name: compositionReadablesPath })
  ])
  const built = new Set(readables.files.map(file => fullyQualifiedNameToFilename(file.name)))
  return entries.files.map(file => {
    const name = fullyQualifiedNameToFilename(file.name)
    return { name, lastModified: new Date(file.lastModified ?? 0).toISOString(), built: built.has(name) }
  })
}

const uploadCompositionEntry = async (composition: CompositionEntry<boolean>, options?: UploadOptions): Promise<void> => {
  composition.lastModified = new Date().toISOString()
  await uploadInternalObjectFlatted(entryPathOf(composition.name), serializeCompositionEntry(composition), options)
}

/** COMPONENTS.D-14: reads each component header at most once over its lifetime, answering `known` headers without a read. */
const sharedHeaderReader = (known: ComponentHeader[] = []): ComponentHeaderReader => {
  const preloaded = new Map(known.map(header => [header.uid, header]))
  const readOnce = readingOnceEach(getComponentHeader)
  return async reference => preloaded.get(reference) ?? await readOnce(reference)
}

/** COMPONENTS.D-15: the entry as stored, its nodes not rebuilt from their component headers. */
const readStoredCompositionEntry = async (name: string): Promise<{ stored: CompositionEntry<IsSerializable>, version?: string }> => {
  const { data, version } = await getInternalObjectFlattedVersioned(entryPathOf(name))
  return { stored: data as CompositionEntry<IsSerializable>, version }
}

const readCompositionEntry = async (
  name: string,
  readHeader: ComponentHeaderReader = sharedHeaderReader()
): Promise<{ composition: CompositionEntry, version?: string }> => {
  const { stored, version } = await readStoredCompositionEntry(name)
  return { composition: await deserializeCompositionEntry(stored, readHeader), version }
}

const getCompositionEntry = async (name: string): Promise<CompositionEntry> => (await readCompositionEntry(name)).composition

/** COMPONENTS.HISTORY-2: the entry with the version a later save must carry. */
const getCompositionEntryVersioned = readCompositionEntry

/** COMPONENTS.COMPOSITION-3, COMPONENTS.COMPOSITION-13: the entry as the composition editor opens it, with its version (COMPONENTS.HISTORY-2) and the headers its nodes use. */
const openCompositionEntry = async (
  name: string,
  readHeader: ComponentHeaderReader = sharedHeaderReader()
): Promise<{ composition: CompositionEntry, version?: string, headers: ComponentHeader[] }> => {
  const { stored, version } = await readStoredCompositionEntry(name)
  const composition = await deserializeCompositionEntry(stored, readHeader)
  const headers = [...(await headersOfContents(composition.contents, [], readHeader)).values()]
  return { composition, version, headers }
}

const currentVersion = async (name: string): Promise<string | undefined> =>
  (await getInternalObjectStringVersioned(entryPathOf(name))).version

/** COMPONENTS.HISTORY-2: writes the entry on condition that it still has `version`, and returns the version it now has. */
const saveCompositionEntry = async (composition: CompositionEntry<boolean>, version: string | undefined): Promise<string | undefined> => {
  await writeConditionally(async options => { await uploadCompositionEntry(composition, options) }, `composition ${composition.name}`, version)
  return await currentVersion(composition.name)
}

const headersOfContents = async (
  contents: CompositionEntry['contents'],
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
  composition: CompositionEntry<boolean>
  headers: Map<string, ComponentHeader>
  readHeader: ComponentHeaderReader
}

type Authorize<R> = (result: Extract<R, { ok: true }>) => void | Promise<void>

/** COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19: the composition as stored, its nodes rebuilt from the headers current now. */
const rebuiltComposition = async (saved: CompositionEntry<boolean>, readHeader: ComponentHeaderReader) => {
  const composition = await deserializeCompositionEntry(serializeCompositionEntry(saved), readHeader)
  return { composition, headers: await headersOfContents(composition.contents, [], readHeader) }
}

// COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-25
const requirePlacedToFit = async (
  before: CompositionEntry['contents'],
  after: CompositionEntry['contents'],
  headers: Map<string, ComponentHeader>
): Promise<void> => {
  const misfit = await misfitAmong(placementsOf(after, headers, placedAnew(before, after)), getPublishedComponent)
  if (misfit !== undefined) throwRefusal(misfit)
}

const completeEdit = async <R extends EditResult>(
  composition: CompositionEntry<boolean>,
  version: string | undefined,
  extraHeaders: string[],
  edit: (contents: CompositionEntry['contents'], headers: Map<string, ComponentHeader>) => R,
  authorize: Authorize<R>,
  readHeader: ComponentHeaderReader
): Promise<AppliedEdit<R>> => {
  const headers = await headersOfContents(composition.contents, extraHeaders, readHeader)
  const result = edit(composition.contents, headers)
  if (!result.ok) throwRefusal(result)
  const accepted = result as Extract<R, { ok: true }>
  await authorize(accepted)
  await requirePlacedToFit(composition.contents, accepted.contents, headers)
  const saved = recordCompositionEdit(composition, result.contents)
  const newVersion = await saveCompositionEntry(saved, version)
  return { version: newVersion, result, ...await rebuiltComposition(saved, readHeader), readHeader }
}

/**
 * COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-5, AGENT.TOOL-16: applies a pure edit to a composition read at `version`, records one step, and writes
 * conditionally. `authorize` runs on the outcome before anything is written.
 */
const applyCompositionEdit = async <R extends EditResult>(
  name: string,
  version: string | undefined,
  extraHeaders: string[],
  edit: (contents: CompositionEntry['contents'], headers: Map<string, ComponentHeader>) => R,
  authorize: Authorize<R> = () => {},
  preloadedHeaders: ComponentHeader[] = []
): Promise<AppliedEdit<R>> => {
  const readHeader = sharedHeaderReader(preloadedHeaders)
  const { composition } = await readCompositionEntry(name, readHeader)
  return await completeEdit(composition, version, extraHeaders, edit, authorize, readHeader)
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
 * COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19: applies whole submitted contents to a composition read at `version`.
 *
 * A stale `version` is refused first, then the submission's shape, and only then are headers read.
 */
const applyCompositionContents = async (
  name: string,
  version: string,
  submitted: unknown,
  authorize: Authorize<ContentsEditResult>
): Promise<AppliedEdit<ContentsEditResult>> => {
  const { stored, version: current } = await readStoredCompositionEntry(name)
  requireCurrent(`composition ${name}`, version, current)
  const checked = precheckSubmittedContents(stored.contents.rootNodeUid, stored.contents.nodes, submitted)
  if (!checked.ok) throwRefusal(checked)
  const readHeader = sharedHeaderReader()
  const composition = await deserializeCompositionEntry(stored, readHeader)
  const published = await publishedAmong((checked as ContentsPrecheck).addedComponentUids, readHeader)
  const edit = (contents: CompositionEntry['contents'], headers: Map<string, ComponentHeader>) =>
    applyCompositionContentsEdit(contents, checked as ContentsPrecheck, headers, published)
  return await completeEdit(composition, version, (checked as ContentsPrecheck).addedComponentUids, edit, authorize, readHeader)
}

/** COMPONENTS.PREVIEW-5: whether the composition's saved contents are the ones last built; an unreadable record reads as not built. */
const isCompositionBuilt = async (composition: CompositionEntry<boolean>): Promise<boolean> => {
  try {
    return (await readBuildRecord(composition.name))?.contentsDigest === contentsDigest(composition.contents)
  } catch {
    return false
  }
}

/** COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-11: creates the entry of a new composition, only if no entry of that name exists. */
const createCompositionIfAbsent = async (name: string, componentUID: string): Promise<string | undefined> => {
  if (!isCompositionName(name)) throw new CompositionEditError('compositions/invalid-name', `compositions/invalid-name: ${name}`)
  const entry = await createCompositionEntry({ name, componentUID })
  try {
    await uploadCompositionEntry(entry, { ifAbsent: true })
  } catch (error) {
    if (isPreconditionFailed(error)) throw new CompositionEditError('compositions/exists', `compositions/exists: ${name}`)
    throw error
  }
  return await currentVersion(name)
}

/** COMPONENTS.COMPOSITION-18, COMPONENTS.D-15 */
const setWebhookURLs = async (name: string, version: string | undefined, urls: string[]): Promise<string | undefined> => {
  const { stored } = await readStoredCompositionEntry(name)
  return await saveCompositionEntry({ ...stored, webhookURLs: urls }, version)
}

interface BuildOutcome {
  webhooks: DeliveryOutcome
  built: boolean
}

/** COMPONENTS.PREVIEW-5: whether what was built is recorded. */
const recordBuild = async (composition: CompositionEntry<boolean>): Promise<boolean> => {
  try {
    await writeBuildRecord(composition.name, composition.contents)
    return true
  } catch (error) {
    console.warn(`[genoacms:compositions] built ${composition.name} but did not record what it built: ${(error as Error).message}`)
    return false
  }
}

/**
 * Builds a composition's readable tree and publishes it, signed.
 *
 * Building pins each dynamic node to the revision current at this moment, and the signature covers
 * those pins — so a published composition names both which components it has and which revision of each,
 * and neither can be changed by writing to the bucket.
 */
const generateReadableCompositionTree = async (
  composition: CompositionEntry<boolean>,
  readHeader?: ComponentHeaderReader
): Promise<BuildOutcome> => {
  const readableTree = await compositionEntryToReadableTree(composition, readHeader)
  await removeBuildRecord(composition.name)
  await uploadReadableCompositionTree(composition.name, readableTree)
  const built = await recordBuild(composition)
  // COMPONENTS.TREE-6
  return { webhooks: await tellCompositionBuilt(composition.name, composition.webhookURLs ?? [], readableTree), built }
}

/**
 * Removes a composition: its entry, and the readable tree built from it.
 *
 * **Both, and the tree second.** The tree is what a visitor is served, so deleting the entry alone
 * would take the composition out of the CMS while leaving it published — the one outcome an administrator
 * pressing delete cannot have meant. Doing the tree last means a failure between the two leaves a
 * published composition with no entry, which is visible and repairable, rather than an entry with no composition.
 *
 * A composition that was never built has no tree. That is an ordinary state rather than an error, so a
 * missing tree is tolerated while a failure to delete the entry is not.
 *
 * COMPONENTS.COMPOSITION-8: refused first while another draft composition outside `batch` links to this one.
 */
const deleteCompositionEntry = async (name: string, batch: ReadonlySet<string> = new Set()) => {
  await requireNoLinkingCompositions(name, batch)
  await deleteInternalObject(entryPathOf(name))

  try {
    await deleteInternalObject(readableCompositionTreePath(name))
  } catch (error) {
    console.warn(
      `[genoacms:compositions] deleted the entry for ${name} but not its readable tree: ` +
      `${(error as Error).message}. If the composition was ever built, the built copy is still being served.`
    )
  }
  await removeDeletedBuildRecord(name)
}

/** COMPONENTS.COMPOSITION-8, COMPONENTS.PREVIEW-5 */
const removeDeletedBuildRecord = async (name: string): Promise<void> => {
  try {
    await removeBuildRecord(name)
  } catch (error) {
    console.warn(`[genoacms:compositions] deleted ${name} but not its build record: ${(error as Error).message}`)
  }
}

export type { CompositionSummary, AppliedEdit, BuildOutcome }

export {
  sharedHeaderReader,
  readStoredCompositionEntry,
  absentCompositionOf,
  listCompositionEntries,
  listCompositionSummaries,
  uploadCompositionEntry,
  getCompositionEntry,
  getCompositionEntryVersioned,
  openCompositionEntry,
  saveCompositionEntry,
  applyCompositionEdit,
  applyCompositionContents,
  isCompositionBuilt,
  rebuiltComposition,
  currentVersion,
  setWebhookURLs,
  createCompositionIfAbsent,
  generateReadableCompositionTree,
  deleteCompositionEntry
}
