import { join } from 'path'
import { isNotFound, isPreconditionFailed } from '@genoacms/contracts/storage'
import {
  getInternalObjectStringVersioned,
  uploadInternalObjectJSON
} from '#lib/script/storage/storage.server.js'
import { messageOf, parsedJSON } from '#lib/script/utils.js'
import { sign, verify, type DocumentType, type SigningKey } from '#lib/script/signing/envelope.js'
import { PASSKEYS_SEQUENCE_SECRET } from '#lib/script/signing/secretNames.js'
import { MarkFormatError, overwriteMark, readMark, recordMark } from '#lib/script/signing/sequenceMark.server.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { emptyDocument, parsePasskeyDocument, type PasskeyDocument } from './document'
import { getPasskeyKey } from './key.server'

// PASSKEYS.KEY-1 to PASSKEYS.KEY-3, PASSKEYS.KEY-14, PASSKEYS.KEY-15

const DOCUMENT_PATH = join('.genoacms', 'security', 'passkeys.json')
const PASSKEY_DOCUMENT: DocumentType = 'genoacms.passkeys.v1'
const ATTEMPTS = 3
const ENDS_AHEAD_MS = 10_000

/** `message` is `passkeys/damaged: <reason>` (PASSKEYS.KEY-3). */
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

// PASSKEYS.KEY-1
async function signedPayload (candidate: unknown): Promise<JsonValue> {
  const verified = verify(candidate, PASSKEY_DOCUMENT, await getPasskeyKey())
  if (!verified.valid) throw new PasskeysDamagedError(`signature: ${verified.reason}`)
  return verified.payload
}

async function trustedDocument (text: string): Promise<PasskeyDocument> {
  const candidate = parsedJSON(text)
  if (candidate === undefined) throw new PasskeysDamagedError('not JSON')
  const parsed = parsePasskeyDocument(await signedPayload(candidate))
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

// PASSKEYS.KEY-2
async function readStored (): Promise<ReadDocument> {
  const mark = await seenSequence()
  const stored = await storedText()
  if (stored === undefined) return absentDocument(mark)
  const document = await trustedDocument(stored.text)
  await checkAgainstMark(document.sequence, mark)
  return { document, version: stored.version }
}

/** PASSKEYS.KEY-2, PASSKEYS.KEY-3. Rejects with PasskeysDamagedError, or with what storage or the secrets store threw. */
async function readPasskeys (): Promise<PasskeyDocument> {
  return (await readStored()).document
}

function refuseInvalid (document: PasskeyDocument): void {
  const parsed = parsePasskeyDocument(document)
  if (!parsed.ok) throw new Error(`passkeys/invalid-change: ${parsed.reason}`)
}

async function upload (document: PasskeyDocument, key: SigningKey, condition: { ifAbsent?: true, ifVersion?: string }): Promise<void> {
  const envelope = sign(PASSKEY_DOCUMENT, document as unknown as JsonValue, key)
  await uploadInternalObjectJSON(DOCUMENT_PATH, envelope, condition)
}

async function writtenUnlessOutrun (document: PasskeyDocument, version?: string): Promise<boolean> {
  const key = await getPasskeyKey()
  try {
    await upload(document, key, version === undefined ? { ifAbsent: true } : { ifVersion: version })
    return true
  } catch (error) {
    if (isPreconditionFailed(error)) return false
    throw error
  }
}

// PASSKEYS.KEY-2
async function recordChange (sequence: number): Promise<void> {
  try {
    await recordSequence(sequence)
  } catch (error) {
    console.warn(`[genoacms:passkeys] the change is stored, but its sequence could not be recorded: ${messageOf(error)}`)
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

/** PASSKEYS.KEY-2. `change` gets the document as read and gives the changed one, or throws to refuse. The store sets `sequence`. */
async function changePasskeys (change: (document: PasskeyDocument) => PasskeyDocument): Promise<PasskeyDocument> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const changed = await attemptChange(change)
    if (changed !== undefined) return changed
  }
  throw new Error('passkeys/busy')
}

// PASSKEYS.KEY-14
async function markOrZero (): Promise<number> {
  try {
    return await seenSequence()
  } catch (error) {
    if (error instanceof PasskeysDamagedError) return 0
    throw error
  }
}

// PASSKEYS.KEY-14
async function trustedSequence (stored: StoredText | undefined): Promise<number> {
  if (stored === undefined) return 0
  try {
    return (await trustedDocument(stored.text)).sequence
  } catch (error) {
    if (error instanceof PasskeysDamagedError) return 0
    throw error
  }
}

const documentOfNobody = (sequence: number): PasskeyDocument =>
  ({ sequence, endedAt: Date.now() + ENDS_AHEAD_MS, people: {} })

// PASSKEYS.KEY-14
async function markReset (sequence: number): Promise<void> {
  try {
    await recordSequence(sequence)
  } catch (error) {
    if (!(error instanceof PasskeysDamagedError)) throw error
    await overwriteMark(PASSKEYS_SEQUENCE_SECRET, sequence)
  }
}

async function attemptReset (): Promise<boolean> {
  const mark = await markOrZero()
  const stored = await storedText()
  const sequence = Math.max(mark, await trustedSequence(stored)) + 1
  if (!await writtenUnlessOutrun(documentOfNobody(sequence), stored?.version)) return false
  await markReset(sequence)
  return true
}

/** PASSKEYS.KEY-14. Replaces whatever is stored by a document with nobody. Rejects when the mark cannot be written. */
async function resetPasskeys (): Promise<void> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (await attemptReset()) return
  }
  throw new Error('passkeys/busy')
}

/** PASSKEYS.KEY-15. As `resetPasskeys`, signed by `key` and whatever is stored. */
async function resetPasskeysUnder (key: SigningKey): Promise<void> {
  const sequence = await markOrZero() + 1
  await upload(documentOfNobody(sequence), key, {})
  await markReset(sequence)
}

export { ENDS_AHEAD_MS, readPasskeys, changePasskeys, resetPasskeys, resetPasskeysUnder, PasskeysDamagedError }
