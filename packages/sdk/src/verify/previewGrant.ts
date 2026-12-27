import type { JsonValue } from './canonical.js'
import { fromBase64 } from './envelope.js'
import { deriveKeyId } from './registry.js'
import type { Read } from './compositionTree.js'

const PREVIEW_GRANT_DOCUMENT = 'genoacms.previewGrant.v1'

/** SDK.PREVIEW-4: the longest a grant may live, however it was signed. */
const MAX_PREVIEW_GRANT_TTL_MS = 900_000

const PREVIEW_PUBLIC_KEY_BYTES = 1952
const DELEGATED_ALGORITHM = 'ML-DSA-65'

/** A grant the CMS signed, delegating the signing of one composition's drafts to a browser's key (SDK.PREVIEW-4). */
interface PreviewGrant {
  composition: string
  alg: 'ML-DSA-65'
  keyId: string
  publicKey: string
  issuedAt: number
  expiresAt: number
}

/** A grant whose envelope verified, with the key it delegates to decoded and its issuer named. */
interface VerifiedPreviewGrant extends PreviewGrant {
  issuerKeyId: string
  publicKeyBytes: Uint8Array
}

const MEMBERS: ReadonlyArray<keyof PreviewGrant> = ['composition', 'alg', 'keyId', 'publicKey', 'issuedAt', 'expiresAt']

const malformed = (what: string): Read<never> => ({ ok: false, reason: `preview-grant-malformed: ${what}` })

const hasExactMembers = (payload: JsonValue): payload is Record<string, JsonValue> =>
  typeof payload === 'object' && payload !== null && !Array.isArray(payload) &&
  Object.keys(payload).length === MEMBERS.length && MEMBERS.every(name => Object.hasOwn(payload, name))

const isTime = (value: JsonValue): value is number => Number.isSafeInteger(value) && (value as number) >= 0

const decodedKey = (value: JsonValue): Uint8Array | undefined => {
  const bytes = typeof value === 'string' ? fromBase64(value) : undefined
  return bytes?.length === PREVIEW_PUBLIC_KEY_BYTES ? bytes : undefined
}

const hasLifetime = ({ issuedAt, expiresAt }: Record<string, JsonValue>): boolean =>
  isTime(issuedAt) && isTime(expiresAt) && expiresAt > issuedAt

/** Reads a verified payload as a preview grant, or says which member breaks its shape. */
const readPreviewGrant = (payload: JsonValue): Read<Omit<VerifiedPreviewGrant, 'issuerKeyId'>> => {
  if (!hasExactMembers(payload)) return malformed('payload')
  if (typeof payload.composition !== 'string' || payload.composition === '') return malformed('composition')
  if (payload.alg !== DELEGATED_ALGORITHM) return malformed('alg')
  const publicKeyBytes = decodedKey(payload.publicKey)
  if (publicKeyBytes === undefined) return malformed('publicKey')
  if (payload.keyId !== deriveKeyId(publicKeyBytes)) return malformed('keyId')
  if (!hasLifetime(payload)) return malformed('lifetime')
  return {
    ok: true,
    value: {
      composition: payload.composition,
      alg: DELEGATED_ALGORITHM,
      keyId: payload.keyId,
      publicKey: payload.publicKey as string,
      issuedAt: payload.issuedAt as number,
      expiresAt: payload.expiresAt as number,
      publicKeyBytes
    }
  }
}

export { PREVIEW_GRANT_DOCUMENT, MAX_PREVIEW_GRANT_TTL_MS, readPreviewGrant }
export type { PreviewGrant, VerifiedPreviewGrant }
