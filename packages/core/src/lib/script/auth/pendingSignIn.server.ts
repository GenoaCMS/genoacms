import { randomBytes } from 'node:crypto'
import { isNotFound } from '@genoacms/contracts/storage'
import { host } from '#lib/script/host.server.js'
import {
  getInternalObjectStringVersioned,
  uploadInternalObjectJSON,
  deleteInternalObject
} from '#lib/script/storage/storage.server.js'
import { sign, type DocumentType } from '#lib/script/signing/envelope.js'
import { readSignedDocument } from '#lib/script/signing/signedDocument.server.js'
import { getCurrentSigningKey } from '#lib/script/signing/keyResolution.server.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { parsePending, pendingHash, pendingPath, type PendingSignIn } from './pendingSignIn'
import { messageOf } from './authLog'

// AUTHN-16, CD23

const PENDING_DOCUMENT: DocumentType = 'genoacms.pendingSignIn.v1'
const TOKEN_BYTES = 32

const pathOf = (token: string): string => pendingPath(pendingHash(token))

/** Signs and writes it, and returns its token. Rejects when signing or storage fails. */
async function keepPending (pending: PendingSignIn): Promise<string> {
  const token = randomBytes(TOKEN_BYTES).toString('base64url')
  const envelope = sign(PENDING_DOCUMENT, pending as unknown as JsonValue, await getCurrentSigningKey())
  await uploadInternalObjectJSON(pathOf(token), envelope, { ifAbsent: true })
  return token
}

async function storedText (path: string): Promise<string | undefined> {
  try {
    return (await getInternalObjectStringVersioned(path)).text
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw error
  }
}

function parsedJSON (text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

async function trustedPayload (text: string): Promise<unknown> {
  const read = await readSignedDocument(parsedJSON(text), PENDING_DOCUMENT)
  return read.ok ? read.payload : undefined
}

/** `undefined` for `sign-in-expired`. Rejects when storage or the key registry cannot be read. */
async function readPending (token: string): Promise<PendingSignIn | undefined> {
  const text = await storedText(pathOf(token))
  if (text === undefined) return undefined
  const pending = parsePending(await trustedPayload(text), Date.now())
  return pending !== undefined && host.authenticationProviderKeys.includes(pending.provider) ? pending : undefined
}

/** Never rejects. A missing object is no failure, any other one is logged without the token. */
async function dropPending (token: string): Promise<void> {
  try {
    await deleteInternalObject(pathOf(token))
  } catch (error) {
    if (!isNotFound(error)) console.warn(`[genoacms:auth] could not delete a pending sign-in: ${messageOf(error)}`)
  }
}

export { keepPending, readPending, dropPending }
