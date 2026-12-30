import { join } from 'path'
import { bytesToHex } from '@noble/hashes/utils.js'
import { isNotFound } from '@genoacms/contracts/storage'
import { digest, type JsonValue } from '#lib/script/signing/canonical.js'
import {
  deleteInternalObject,
  getInternalObjectJSON,
  uploadInternalObjectJSON
} from '#lib/script/storage/storage.server.js'
import type { AttributeData, ComponentNode, CompositionContents } from './entry/types'

const compositionBuildsPath = join('.genoacms', 'compositions', 'builds/')

// COMPONENTS.COMPOSITION-11: appended as given, never through a path library.
const compositionBuildRecordPath = (name: string): string => `${compositionBuildsPath}${name}`

/** COMPONENTS.PREVIEW-5 */
interface CompositionBuildRecord {
  contentsDigest: string
}

const DIGEST_PATTERN = /^[0-9a-f]{64}$/

const attributeForm = (attribute: AttributeData<never, boolean>): JsonValue => ({
  uid: attribute.uid,
  name: attribute.name,
  type: attribute.type,
  value: attribute.value as JsonValue
})

const dataForm = (data: ComponentNode<boolean>['data']): JsonValue =>
  Object.fromEntries(Object.entries(data).map(([uid, attribute]) => [uid, attributeForm(attribute as AttributeData<never, boolean>)]))

const nodeForm = (node: ComponentNode<boolean>): JsonValue => ({
  uid: node.uid,
  entryReference: node.entryReference,
  data: dataForm(node.data)
})

const contentsForm = (contents: CompositionContents<boolean>): JsonValue => ({
  rootNodeUid: contents.rootNodeUid,
  nodes: Object.fromEntries(Object.entries(contents.nodes).map(([uid, node]) => [uid, nodeForm(node)]))
})

/** COMPONENTS.PREVIEW-5 */
const contentsDigest = (contents: CompositionContents<boolean>): string => bytesToHex(digest(contentsForm(contents)))

/** COMPONENTS.PREVIEW-5, COMPONENTS.TREE-1 */
const removeBuildRecord = async (name: string): Promise<void> => {
  try {
    await deleteInternalObject(compositionBuildRecordPath(name))
  } catch (error) {
    if (!isNotFound(error)) throw error
  }
}

/** COMPONENTS.PREVIEW-5 */
const writeBuildRecord = async (name: string, contents: CompositionContents<boolean>): Promise<void> => {
  const record: CompositionBuildRecord = { contentsDigest: contentsDigest(contents) }
  await uploadInternalObjectJSON(compositionBuildRecordPath(name), record)
}

const isUsableRecord = (candidate: unknown): candidate is CompositionBuildRecord =>
  typeof candidate === 'object' && candidate !== null &&
  typeof (candidate as CompositionBuildRecord).contentsDigest === 'string' &&
  DIGEST_PATTERN.test((candidate as CompositionBuildRecord).contentsDigest)

/** COMPONENTS.PREVIEW-5: an absent record, or one COMPONENTS.PREVIEW-3 cannot use, is no record. */
const readBuildRecord = async (name: string): Promise<CompositionBuildRecord | null> => {
  let candidate: unknown
  try {
    candidate = await getInternalObjectJSON(compositionBuildRecordPath(name))
  } catch (error) {
    if (isNotFound(error) || error instanceof SyntaxError) return null
    throw error
  }
  return isUsableRecord(candidate) ? { contentsDigest: candidate.contentsDigest } : null
}

export type { CompositionBuildRecord }

export {
  compositionBuildRecordPath,
  contentsDigest,
  removeBuildRecord,
  writeBuildRecord,
  readBuildRecord
}
