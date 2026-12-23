import { join } from 'path'
import { randomBytes, randomUUID } from 'node:crypto'
import { ObjectNotFoundError, isNotFound } from '@genoacms/contracts/storage'
import {
  defaultBucketId,
  getObject,
  uploadObject,
  deleteInternalObject
} from '#lib/script/storage/storage.server.js'
import { streamToString } from '#lib/script/utils.server.js'
import { sign, type DocumentType } from '#lib/script/signing/envelope.js'
import { readSignedDocument } from '#lib/script/signing/signedDocument.server.js'
import { getCurrentSigningKey } from '#lib/script/signing/keyResolution.server.js'
import { accessPolicy } from '#lib/script/securityPolicy/policy.server.js'
import {
  assessToken,
  isFamilyId,
  newFamily,
  parseSessionFamily,
  rotated,
  type SessionFamily
} from './session'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import type { Identity } from '@genoacms/contracts/authentication'

/**
 * Refresh token families in storage: one signed object each.
 *
 * Per-family rather than one document, because a single file would be read-modify-written by every
 * active user on every refresh — the busier the instance, the more its refreshes retry against one
 * another. Here a refresh touches only its own object, and revoking a family is a delete.
 *
 * **Signed like everything else.** An unsigned session store would let anyone who can write the
 * bucket insert a hash and mint themselves a session, which is a more direct route in than forging
 * a manifest.
 */

const sessionsDirectory = join('.genoacms', 'security', 'sessions')
const SESSION_DOCUMENT: DocumentType = 'genoacms.session.v1'

/** 32 bytes of randomness. The token is never stored; only its digest is. */
function generateToken (): string {
  return randomBytes(32).toString('base64url')
}

function familyPath (familyId: string): string {
  if (!isFamilyId(familyId)) throw new ObjectNotFoundError({ bucket: defaultBucketId, name: familyId }) // AUTHN-19
  return join(sessionsDirectory, `${familyId}.json`)
}

function reference (familyId: string): { bucket: string, name: string } {
  return { bucket: defaultBucketId, name: familyPath(familyId) }
}

async function writeFamily (family: SessionFamily, expected?: string): Promise<void> {
  const envelope = sign(SESSION_DOCUMENT, family as unknown as JsonValue, await getCurrentSigningKey())
  await uploadObject(
    reference(family.familyId),
    JSON.stringify(envelope),
    expected === undefined ? { ifAbsent: true } : { ifVersion: expected }
  )
}

interface LoadedFamily {
  family: SessionFamily
  version?: string
}

interface StoredText {
  text: string
  version?: string
}

// AUTHN-7
async function storedText (familyId: string): Promise<StoredText | undefined> {
  try {
    const { data, version } = await getObject(reference(familyId))
    return { text: await streamToString(data), version }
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

/**
 * Reads a family, or `undefined` when it is absent or unusable. Throws when it cannot be read (AUTHN-7).
 *
 * A record that fails verification is treated as absent rather than repaired: a session is cheap to
 * re-establish by signing in, so there is nothing to salvage and nothing worth trusting.
 */
async function loadFamily (familyId: string): Promise<LoadedFamily | undefined> {
  const stored = await storedText(familyId)
  if (stored === undefined) return undefined

  const read = await readSignedDocument(parsedJSON(stored.text), SESSION_DOCUMENT)
  if (!read.ok) return undefined

  const family = parseSessionFamily(read.payload)
  return family === undefined ? undefined : { family, version: stored.version }
}

interface IssuedSession {
  familyId: string
  token: string
  /** When the family stops being refreshable, so the cookie can be given a matching lifetime. */
  expiresAt: number
}

/** Starts a family for the identity a provider admitted. Called once per sign-in. */
async function startSession (identity: Identity, provider: string): Promise<IssuedSession> {
  const { refreshTokenDays } = await accessPolicy()
  const familyId = randomUUID()
  const token = generateToken()
  const family = newFamily(familyId, identity.subject, identity.email, provider, token, Date.now(), refreshTokenDays)
  await writeFamily(family)
  return { familyId, token, expiresAt: family.expiresAt }
}

/** Whether a family's subject may continue, and under which email (AUTHN-7). A throw keeps the family as it is. */
type Revalidate = (family: SessionFamily) => Promise<Identity | null>

type RefreshResult =
  | { outcome: 'refreshed', subject: string, email: string, provider: string, token: string, expiresAt: number }
  /** The client's own concurrent request; it should adopt the token that superseded its own. */
  | { outcome: 'concurrent', subject: string, email: string, provider: string, expiresAt: number }
  /** Expired, unknown, or reuse — in every case the client must sign in again. */
  | { outcome: 'rejected', reason: string }

/**
 * Exchanges a refresh token for its successor.
 *
 * **Reuse revokes the family**, which is the point of the mechanism: a token presented after it has
 * been superseded means a copy was kept, and the honest and the dishonest holder cannot be told
 * apart — so neither keeps the session.
 */
async function refreshSession (familyId: string, token: string, revalidate: Revalidate): Promise<RefreshResult> {
  const loaded = await loadFamily(familyId)
  if (loaded === undefined) return { outcome: 'rejected', reason: 'unknown-session' }

  const { provider } = loaded.family
  if (provider === undefined) {
    await revokeSession(familyId) // AUTHN-6: a family that recorded no provider cannot mint a token carrying one
    return { outcome: 'rejected', reason: 'provider-unknown' }
  }

  const verdict = assessToken(loaded.family, token, Date.now())

  if (verdict.outcome === 'concurrent') {
    return {
      outcome: 'concurrent',
      subject: loaded.family.subject,
      email: loaded.family.email,
      provider,
      expiresAt: loaded.family.expiresAt
    }
  }

  if (verdict.outcome === 'reused') {
    await revokeSession(familyId)
    return { outcome: 'rejected', reason: 'token-reused' }
  }

  if (verdict.outcome !== 'current') {
    // Expired or unknown. Remove the record rather than leaving it to be swept.
    await revokeSession(familyId)
    return { outcome: 'rejected', reason: verdict.outcome }
  }

  const identity = await revalidate(loaded.family)
  if (identity === null) {
    await deleteInternalObject(familyPath(familyId)) // AUTHN-7
    return { outcome: 'rejected', reason: 'identity-gone' }
  }

  const next = generateToken()
  try {
    await writeFamily(rotated(loaded.family, next, Date.now(), identity.email), loaded.version)
  } catch {
    // Another request rotated first. Its token is now current, and this client will present the
    // superseded one on its next attempt — which the grace window accepts.
    return {
      outcome: 'concurrent',
      subject: loaded.family.subject,
      email: identity.email, // AUTHN-7
      provider,
      expiresAt: loaded.family.expiresAt
    }
  }
  return {
    outcome: 'refreshed',
    subject: loaded.family.subject,
    email: identity.email,
    provider,
    token: next,
    expiresAt: loaded.family.expiresAt
  }
}

/** Ends a family: on sign-out, or on reuse. Absent is success — the outcome is the same. */
async function revokeSession (familyId: string): Promise<void> {
  try {
    await deleteInternalObject(familyPath(familyId))
  } catch {
    // Already gone, or unreachable. Neither is worth failing a sign-out over.
  }
}

export {
  sessionsDirectory,
  SESSION_DOCUMENT,
  startSession,
  refreshSession,
  revokeSession,
  loadFamily
}

export type {
  RefreshResult,
  Revalidate,
  IssuedSession
}
