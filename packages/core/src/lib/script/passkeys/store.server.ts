import { join } from 'path'
import { isNotFound, isPreconditionFailed } from '@genoacms/contracts/storage'
import {
  getInternalObjectStringVersioned,
  uploadInternalObjectJSON
} from '#lib/script/storage/storage.server.js'
import { parsedJSON } from '#lib/script/utils.js'
import { sign, type DocumentType } from '#lib/script/signing/envelope.js'
import { readRootSignedDocument } from '#lib/script/signing/signedDocument.server.js'
import { getRootSigningKey } from '#lib/script/signing/rootKey.server.js'
import { PASSKEYS_SEQUENCE_SECRET } from '#lib/script/signing/secretNames.js'
import { MarkFormatError, readMark, recordMark } from '#lib/script/signing/sequenceMark.server.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { emptyDocument, parsePasskeyDocument, type PasskeyDocument } from './document'

// PKY-1 to PKY-3

const DOCUMENT_PATH = join('.genoacms', 'security', 'passkeys.json')
const PASSKEY_DOCUMENT: DocumentType = 'genoacms.passkeys.v1'
const ATTEMPTS = 3

/** `message` is `passkeys/damaged: <reason>` (PKY-3). */
class PasskeysDamagedError extends Error {
  constructor (reason: string) {
    super(`passkeys/damaged: ${reason}`)
    this.name = 'PasskeysDamagedError'
  }
}

interface StoredText {
  text: string
  version?: string
}

interface ReadDocument {
  document: PasskeyDocument
  version?: string
}

const unreadableMark = (value: string): string =>
  `passkeys-sequence/unreadable: ${PASSKEYS_SEQUENCE_SECRET} is '${value}'`

async function markOrDamage<T> (operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof MarkFormatError) throw new PasskeysDamagedError(error.message)
    throw error
  }
}

const seenSequence = async (): Promise<number> =>
  await markOrDamage(async () => await readMark(PASSKEYS_SEQUENCE_SECRET, unreadableMark))

const recordSequence = async (sequence: number): Promise<void> =>
  await markOrDamage(async () => await recordMark(PASSKEYS_SEQUENCE_SECRET, sequence, unreadableMark))

async function storedText (): Promise<StoredText | undefined> {
  try {
    return await getInternalObjectStringVersioned(DOCUMENT_PATH)
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw error
  }
}

async function trustedDocument (text: string): Promise<PasskeyDocument> {
  const candidate = parsedJSON(text)
  if (candidate === undefined) throw new PasskeysDamagedError('not JSON')
  const read = await readRootSignedDocument(candidate, PASSKEY_DOCUMENT)
  if (!read.ok) throw new PasskeysDamagedError(read.reason)
  const parsed = parsePasskeyDocument(read.payload)
  if (!parsed.ok) throw new PasskeysDamagedError(`payload: ${parsed.reason}`)
  return parsed.document
}

async function checkAgainstMark (sequence: number, mark: number): Promise<void> {
  if (sequence < mark) {
    throw new PasskeysDamagedError(`passkeys-rollback: sequence ${sequence} is below the highest seen (${mark})`)
  }
  if (sequence > mark) await recordSequence(sequence)
}

function absentDocument (mark: number): ReadDocument {
  if (mark > 0) throw new PasskeysDamagedError(`passkeys-absent: nothing is stored, but the mark is ${mark}`)
  return { document: emptyDocument() }
}

// PKY-2
async function readStored (): Promise<ReadDocument> {
  const mark = await seenSequence()
  const stored = await storedText()
  if (stored === undefined) return absentDocument(mark)
  const document = await trustedDocument(stored.text)
  await checkAgainstMark(document.sequence, mark)
  return { document, version: stored.version }
}

/** PKY-2, PKY-3. Rejects with PasskeysDamagedError, or with what storage or the secrets store threw. */
async function readPasskeys (): Promise<PasskeyDocument> {
  return (await readStored()).document
}

function refuseInvalid (document: PasskeyDocument): void {
  const parsed = parsePasskeyDocument(document)
  if (!parsed.ok) throw new Error(`passkeys/invalid-change: ${parsed.reason}`)
}

async function writtenUnlessOutrun (document: PasskeyDocument, version?: string): Promise<boolean> {
  const envelope = sign(PASSKEY_DOCUMENT, document as unknown as JsonValue, await getRootSigningKey())
  try {
    await uploadInternalObjectJSON(DOCUMENT_PATH, envelope, version === undefined ? { ifAbsent: true } : { ifVersion: version })
    return true
  } catch (error) {
    if (isPreconditionFailed(error)) return false
    throw error
  }
}

// PKY-2
async function recordChange (sequence: number): Promise<void> {
  try {
    await recordSequence(sequence)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.warn(`[genoacms:passkeys] the change is stored, but its sequence could not be recorded: ${message}`)
  }
}

async function attemptChange (change: (document: PasskeyDocument) => PasskeyDocument): Promise<PasskeyDocument | undefined> {
  const { document, version } = await readStored()
  const sequence = document.sequence + 1
  const changed = { ...change(document), sequence }
  refuseInvalid(changed)
  if (!await writtenUnlessOutrun(changed, version)) return undefined
  await recordChange(sequence)
  return changed
}

/** PKY-2. `change` gets the document as read and gives the changed one, or throws to refuse. The store sets `sequence`. */
async function changePasskeys (change: (document: PasskeyDocument) => PasskeyDocument): Promise<PasskeyDocument> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const changed = await attemptChange(change)
    if (changed !== undefined) return changed
  }
  throw new Error('passkeys/busy')
}

export { readPasskeys, changePasskeys, PasskeysDamagedError }
