import { describe, it, expect } from 'vitest'
import { MAX_RECORD_BYTES, recordBytes } from '@genoacms/contracts/logging'
import { createAuthContext, withRequestIdentity } from '#lib/script/authorization/context.js'
import { getAlgorithm, SUBORDINATE_ALGORITHM } from '#lib/script/signing/algorithms.js'
import { sign } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { signingKey } from '#lib/script/testing/signingKeys.js'
import {
  ACTIVITY_ENTRY_TYPE,
  boundTarget,
  buildActor,
  entryOf,
  errorCodeOf,
  toLogRecord,
  truncateUtf8,
  type Actor,
  type EntryMeta
} from './entry'

const person: Actor = { kind: 'person', subject: 'u1', email: 'u1@example.com', address: '203.0.113.7' }
const meta: EntryMeta = { at: 1_000, actor: person, action: 'storage.delete', outcome: 'succeeded', alg: SUBORDINATE_ALGORITHM, keyId: signingKey.keyId }
const utf8Bytes = (value: string): number => Buffer.byteLength(value, 'utf8')
const hasLoneSurrogate = (value: string): boolean => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value)

describe('the actor', () => {
  it('ACT-6: buildActor builds person and agent actors with fallback address', () => {
    const cached = createAuthContext('u1', [])
    const attached = withRequestIdentity(cached, { email: 'u1@example.com', address: '203.0.113.7' })

    expect(buildActor(attached)).toEqual(person)
    expect(buildActor(withRequestIdentity(createAuthContext('agent:editor', []), { address: '198.51.100.1' })))
      .toEqual({ kind: 'agent', subject: 'agent:editor', address: '198.51.100.1' })
    expect(buildActor(createAuthContext('agent:editor', []))).toEqual({ kind: 'agent', subject: 'agent:editor', address: 'unknown' })
    expect(buildActor(cached).address).toBe('unknown')
    expect(cached).toEqual(createAuthContext('u1', []))
    expect(attached).not.toBe(cached)
  })
})

describe('the error code', () => {
  it('LOG-1: errorCodeOf extracts coded prefixes and falls back to error', () => {
    expect(errorCodeOf(new Error('conflict/modified-since: details'))).toBe('conflict/modified-since')
    expect(errorCodeOf(new Error("permission-denied: 'u1' lacks pages:read"))).toBe('permission-denied')
    expect(errorCodeOf(new Error('Something broke'))).toBe('error')
    expect(errorCodeOf(new Error('UPPER/case: x'))).toBe('error')
    expect(errorCodeOf(new Error('collection/not-found'))).toBe('collection/not-found')
    expect(errorCodeOf('administration/locked-by-configuration')).toBe('administration/locked-by-configuration')
  })
})

describe('bounding the target', () => {
  it('LOG-1: boundTarget truncates strings at 512 UTF-8 bytes on whole code points', () => {
    const long = 'é😀'.repeat(200)

    const bounded = boundTarget({ directory: long, items: [long] }, meta)

    for (const value of [bounded.directory as string, (bounded.items as string[])[0]]) {
      expect(value.endsWith('…')).toBe(true)
      expect(hasLoneSurrogate(value)).toBe(false)
      expect(utf8Bytes(value)).toBeLessThanOrEqual(512)
      expect(utf8Bytes(value)).toBeGreaterThan(506)
    }
    expect(truncateUtf8('short')).toBe('short')
    expect(truncateUtf8('a'.repeat(512))).toBe('a'.repeat(512))
  })

  it('LOG-1: boundTarget caps arrays at 50 elements with <name>Total', () => {
    const names = Array.from({ length: 75 }, (_, index) => `item-${index}`)

    const bounded = boundTarget({ bucket: 'media', items: names }, meta)

    expect(bounded.items).toEqual(names.slice(0, 50))
    expect(bounded.itemsTotal).toBe(75)
    expect(bounded.bucket).toBe('media')
  })

  it('LOG-1: boundTarget trims longest array until serialized LogRecord with reserved signature fits in 64 KiB', () => {
    const names = Array.from({ length: 50 }, () => '"\u0001'.repeat(170))
    const target = { bucket: 'media', items: names }
    const unbounded = entryOf(meta, target)
    const reserved = 'A'.repeat(Math.ceil(getAlgorithm(SUBORDINATE_ALGORITHM).lengths.signature / 3) * 4)
    expect(reserved).toHaveLength(4412)
    expect(recordBytes(toLogRecord(unbounded, { alg: meta.alg, keyId: meta.keyId, type: ACTIVITY_ENTRY_TYPE, payload: unbounded as unknown as JsonValue, signature: reserved }))).toBeGreaterThan(MAX_RECORD_BYTES)

    const bounded = boundTarget(target, meta)
    const entry = entryOf(meta, bounded)
    const record = toLogRecord(entry, sign(ACTIVITY_ENTRY_TYPE, entry as unknown as JsonValue, signingKey))

    expect((bounded.items as string[]).length).toBeLessThan(50)
    expect(bounded.itemsTotal).toBe(50)
    expect(recordBytes(record)).toBeLessThanOrEqual(MAX_RECORD_BYTES)
  })
})

describe('the record', () => {
  it('LOG-2: toLogRecord maps entry and signed envelope to LogRecord', () => {
    const personEntry = entryOf(meta, { bucket: 'media', items: ['a'] })
    const anonymous = entryOf({ ...meta, actor: { kind: 'anonymous', address: 'unknown' }, action: 'session.sign-in', outcome: 'failed', error: 'invalid-credentials' }, {})
    const personEnvelope = sign(ACTIVITY_ENTRY_TYPE, personEntry as unknown as JsonValue, signingKey)
    const anonymousEnvelope = sign(ACTIVITY_ENTRY_TYPE, anonymous as unknown as JsonValue, signingKey)

    expect(toLogRecord(personEntry, personEnvelope)).toEqual({
      at: 1_000, severity: 'notice', category: 'activity', labels: { action: 'storage.delete', subject: 'u1' }, payload: personEnvelope
    })
    expect(toLogRecord(anonymous, anonymousEnvelope)).toEqual({
      at: 1_000, severity: 'notice', category: 'activity', labels: { action: 'session.sign-in' }, payload: anonymousEnvelope
    })
  })
})
