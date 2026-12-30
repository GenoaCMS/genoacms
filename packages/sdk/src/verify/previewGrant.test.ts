import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { Verifier } from './index.js'
import type { JsonValue } from './canonical.js'
import * as keys from '../../test/keyManifests.js'
import {
  GRANT_DOCUMENT, GRANT_TTL_MS, NOW, SIGNED_AT, root, current, currentId, ephemeral, otherEphemeral, ephemeralId,
  grantPayload, signedGrant, delegatedDraft, signed, heroTree, bucket
} from '../../test/drafts.js'

/** SDK.PREVIEW-4: a preview grant delegates signing to the browser's ephemeral key, against real signatures. */

const SIGNING_MS = 60_000
const MAXIMUM_TTL_MS = 900_000
const TREE = heroTree('Drafted')

const verifierOf = (served: Record<string, unknown> = bucket()) =>
  new Verifier({ rootPublicKey: root.publicKey, source: keys.recordingSource(served).source }) as any

const readGrant = async (candidate: unknown, now = NOW, served?: Record<string, unknown>) =>
  await verifierOf(served).previewGrant(candidate, now)

const malformed = (what: string) => ({ valid: false, reason: `preview-grant-malformed: ${what}` })

const nonCanonicalPublicKey = (): string => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const encoded = keys.toBase64(ephemeral.publicKey)
  const last = encoded.replace(/=+$/, '').slice(-1)
  const padding = encoded.slice(encoded.replace(/=+$/, '').length)
  return `${encoded.replace(/=+$/, '').slice(0, -1)}${alphabet[alphabet.indexOf(last) + 1]}${padding}`
}

const without = (member: string): Record<string, unknown> => {
  const payload: Record<string, unknown> = grantPayload()
  delete payload[member]
  return payload
}

const MALFORMED: ReadonlyArray<[unknown, string]> = [
  ['a grant', 'payload'],
  [null, 'payload'],
  [[grantPayload()], 'payload'],
  [without('composition'), 'payload'],
  [without('expiresAt'), 'payload'],
  [{ ...grantPayload(), extra: 1 }, 'payload'],
  [grantPayload({ composition: '' }), 'composition'],
  [grantPayload({ composition: 5 }), 'composition'],
  [grantPayload({ alg: 'SLH-DSA-SHA2-128s' }), 'alg'],
  [grantPayload({ publicKey: keys.toBase64(new Uint8Array(10)) }), 'publicKey'],
  [grantPayload({ publicKey: nonCanonicalPublicKey() }), 'publicKey'],
  [grantPayload({ publicKey: 5 }), 'publicKey'],
  [grantPayload({ keyId: '0123456789abcdef' }), 'keyId'],
  [grantPayload({ keyId: ephemeralId.toUpperCase() }), 'keyId'],
  [grantPayload({ issuedAt: -1 }), 'lifetime'],
  [grantPayload({ issuedAt: 1.5 }), 'lifetime'],
  [grantPayload({ expiresAt: SIGNED_AT }), 'lifetime'],
  [grantPayload({ expiresAt: SIGNED_AT - 1 }), 'lifetime'],
  [grantPayload({ expiresAt: 2 ** 53 }), 'lifetime']
]

describe('reading a preview grant', () => {
  it('SDK.PREVIEW-4, SIGNING.ENVELOPE-1: verifier.previewGrant validates ML-DSA-65 grant, canonical base64, keyId, and 900s TTL ceiling', async () => {
    expect(GRANT_DOCUMENT).toBe('genoacms.previewGrant.v1')
    expect(await readGrant(signedGrant())).toMatchObject({
      valid: true,
      value: { composition: 'home', alg: 'ML-DSA-65', keyId: ephemeralId, issuedAt: SIGNED_AT, expiresAt: SIGNED_AT + GRANT_TTL_MS }
    })

    for (const [payload, what] of MALFORMED) {
      expect(await readGrant(signed(GRANT_DOCUMENT, payload)), JSON.stringify(payload)).toEqual(malformed(what))
    }

    expect(await readGrant(signedGrant({ expiresAt: SIGNED_AT + MAXIMUM_TTL_MS }))).toMatchObject({ valid: true })
    expect(await readGrant(signedGrant({ expiresAt: SIGNED_AT + MAXIMUM_TTL_MS + 1 }))).toEqual({ valid: false, reason: 'preview-grant-ttl-exceeded' })
    expect(await readGrant(signedGrant(), SIGNED_AT + GRANT_TTL_MS - 1)).toMatchObject({ valid: true })
    expect(await readGrant(signedGrant(), SIGNED_AT + GRANT_TTL_MS)).toEqual({ valid: false, reason: 'preview-grant-expired' })
    expect(await readGrant(signed('genoacms.compositionDraft.v1', grantPayload()))).toMatchObject({ valid: false })
  }, SIGNING_MS)

  it('SDK.PREVIEW-4, SDK.PREVIEW-1: verifier.compositionDraft requires grant and refuses expired, wrong-composition, or mismatched-key drafts', async () => {
    const verifier = verifierOf()
    const draft = delegatedDraft(TREE)

    expect(await verifier.compositionDraft(draft, signedGrant(), NOW)).toMatchObject({ valid: true, value: { name: 'home' } })

    expect(await verifier.compositionDraft(delegatedDraft(TREE, { name: 'about' }), signedGrant(), NOW))
      .toEqual({ valid: false, reason: "preview-grant-wrong-composition: 'about'" })
    expect(await verifier.compositionDraft(delegatedDraft(TREE, {}, otherEphemeral), signedGrant(), NOW))
      .toEqual({ valid: false, reason: 'preview-grant-key-mismatch' })
    expect(await verifier.compositionDraft(draft, signedGrant(), SIGNED_AT + GRANT_TTL_MS))
      .toEqual({ valid: false, reason: 'preview-grant-expired' })
    expect(await verifier.compositionDraft(draft, undefined, NOW)).toMatchObject({ valid: false })
    expect(await verifier.compositionDraft(draft, null, NOW)).toMatchObject({ valid: false })
    expect(await verifier.compositionDraft(signed('genoacms.compositionDraft.v1', { draft: true, name: 'home', signedAt: SIGNED_AT, root: TREE as unknown as JsonValue }), signedGrant(), NOW))
      .toMatchObject({ valid: false })
  }, SIGNING_MS)
})

describe('caching verified grants', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('SDK.PREVIEW-4: grant cache keys on full envelope digest and invalidates when issuer key is revoked', async () => {
    const served = bucket()
    const { source } = keys.recordingSource(served)
    const verifier = new Verifier({ rootPublicKey: root.publicKey, source }) as any
    const grant = signedGrant()
    const draft = delegatedDraft(TREE)

    expect(await verifier.compositionDraft(draft, grant, NOW)).toMatchObject({ valid: true })

    const tampered = { ...grant, signature: `${grant.signature.slice(0, -4)}AAAA` }
    expect(await verifier.compositionDraft(draft, tampered, NOW)).toEqual({ valid: false, reason: 'envelope-signature-invalid' })
    expect(await verifier.compositionDraft(draft, grant, NOW)).toMatchObject({ valid: true })

    const next = keys.subordinateKeypair(3)
    served[keys.MANIFEST_PATH] = keys.signedManifest(root, {
      sequence: 4,
      current: keys.keyIdOf(next.publicKey),
      keys: [keys.entryOf(current, { createdAt: 1, revokedAt: 2 }), keys.entryOf(next, { createdAt: 3 })]
    } as JsonValue)
    await vi.advanceTimersByTimeAsync(60_000)

    expect(await verifier.compositionDraft(draft, grant, NOW)).toEqual({ valid: false, reason: `key-unresolvable: ${currentId} is unknown or revoked` })
  }, SIGNING_MS)

  it('SDK.PREVIEW-4: a cached grant is not reused once it expires', async () => {
    const verifier = verifierOf()
    const grant = signedGrant()

    expect(await verifier.previewGrant(grant, NOW)).toMatchObject({ valid: true })

    expect(await verifier.previewGrant(grant, SIGNED_AT + GRANT_TTL_MS)).toEqual({ valid: false, reason: 'preview-grant-expired' })
  }, SIGNING_MS)
})
