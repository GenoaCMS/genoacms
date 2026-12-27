import { describe, it, expect } from 'vitest'
import { MAX_RECORD_BYTES, recordBytes } from '@genoacms/contracts/logging'
import { clientAddressOf, createAuthContext, withRequestIdentity } from '#lib/script/authorization/context.js'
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

const person: Actor = { kind: 'person', subject: 'array:u1', email: 'u1@example.com', address: '203.0.113.7' }
const meta: EntryMeta = { at: 1_000, actor: person, action: 'storage.delete', outcome: 'succeeded', alg: SUBORDINATE_ALGORITHM, keyId: signingKey.keyId }
const utf8Bytes = (value: string): number => Buffer.byteLength(value, 'utf8')
const hasLoneSurrogate = (value: string): boolean => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value)

describe('the actor', () => {
  it('ACTIVITY.RECORD-6: buildActor builds person (provider-scoped principal key) and agent actors with fallback address', () => {
    const cached = createAuthContext('array:u1', [])
    const attached = withRequestIdentity(cached, { email: 'u1@example.com', address: '203.0.113.7' })

    expect(buildActor(attached)).toEqual(person)
    expect(buildActor(withRequestIdentity(createAuthContext('agent:editor', []), { address: '198.51.100.1' })))
      .toEqual({ kind: 'agent', subject: 'agent:editor', address: '198.51.100.1' })
    expect(buildActor(createAuthContext('agent:editor', []))).toEqual({ kind: 'agent', subject: 'agent:editor', address: 'unknown' })
    expect(buildActor(cached).address).toBe('unknown')
    expect(cached).toEqual(createAuthContext('array:u1', []))
    expect(attached).not.toBe(cached)
  })

  it('ACTIVITY.RECORD-6: the client address', () => {
    expect(clientAddressOf({ getClientAddress: () => '203.0.113.7' })).toBe('203.0.113.7')
    expect(clientAddressOf({ getClientAddress: () => { throw new Error('no address') } })).toBe('unknown')
    expect(clientAddressOf({})).toBe('unknown')
    expect(Object.keys(withRequestIdentity(createAuthContext('array:u1', []), { email: undefined, address: '203.0.113.7' }))).not.toContain('email')
  })
})

describe('the error code', () => {
  it('ACTIVITY.LOG-1: errorCodeOf extracts coded prefixes and falls back to error', () => {
    expect(errorCodeOf(new Error('conflict/modified-since: details'))).toBe('conflict/modified-since')
    expect(errorCodeOf(new Error("permission-denied: 'u1' lacks compositions:read"))).toBe('permission-denied')
    expect(errorCodeOf(new Error('Something broke'))).toBe('error')
    expect(errorCodeOf(new Error('UPPER/case: x'))).toBe('error')
    expect(errorCodeOf(new Error('collection/not-found'))).toBe('collection/not-found')
    expect(errorCodeOf('administration/locked-by-configuration')).toBe('administration/locked-by-configuration')
  })

  it('ACTIVITY.LOG-1: error codes at the edge of the pattern', () => {
    for (const code of ['a/b', 'a-b/c', 'a']) expect(errorCodeOf(new Error(`${code}: x`))).toBe(code)
    for (const code of ['foo/', 'a//b', '/a', 'A/b', '1a']) expect(errorCodeOf(new Error(`${code}: x`))).toBe('error')
  })
})

describe('bounding the target', () => {
  it('ACTIVITY.LOG-1: boundTarget truncates strings at 512 UTF-8 bytes on whole code points', () => {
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

  it('ACTIVITY.LOG-1: a string of 512 bytes is kept, one of 513 is cut to 509 and …', () => {
    expect(truncateUtf8('a'.repeat(512))).toBe('a'.repeat(512))
    expect(truncateUtf8('a'.repeat(513))).toBe(`${'a'.repeat(509)}…`)
  })

  it('ACTIVITY.LOG-1: an array of 50 elements is kept without a total, one of 51 keeps 50 and its total', () => {
    const names = (length: number): string[] => Array.from({ length }, (_, index) => `item-${index}`)

    expect(boundTarget({ items: names(50) }, meta)).toEqual({ items: names(50) })
    expect(boundTarget({ items: names(51) }, meta)).toEqual({ items: names(50), itemsTotal: 51 })
  })

  it('ACTIVITY.LOG-1: an entry too large loses the last element of its longest array', () => {
    const big = (prefix: string, length: number): string[] => Array.from({ length }, (_, index) => `${prefix}${index}-${'"\u0001'.repeat(165)}`)
    const longer = big('l', 50)
    const shorter = big('s', 20)

    const bounded = boundTarget({ longer, shorter }, meta)

    const kept = bounded.longer as string[]
    expect(kept.length).toBeLessThan(50)
    expect(kept).toEqual(longer.slice(0, kept.length))
    expect(bounded.shorter).toEqual(shorter)
  })

  it('ACTIVITY.LOG-1: boundTarget caps arrays at 50 elements with <name>Total', () => {
    const names = Array.from({ length: 75 }, (_, index) => `item-${index}`)

    const bounded = boundTarget({ bucket: 'media', items: names }, meta)

    expect(bounded.items).toEqual(names.slice(0, 50))
    expect(bounded.itemsTotal).toBe(75)
    expect(bounded.bucket).toBe('media')
  })

  it('ACTIVITY.LOG-1: boundTarget trims longest array until serialized LogRecord with reserved signature fits in 64 KiB', () => {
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
  it('ACTIVITY.LOG-2: toLogRecord maps entry and signed envelope to LogRecord', () => {
    const personEntry = entryOf(meta, { bucket: 'media', items: ['a'] })
    const anonymous = entryOf({ ...meta, actor: { kind: 'anonymous', address: 'unknown' }, action: 'session.sign-in', outcome: 'failed', error: 'invalid-credentials' }, {})
    const personEnvelope = sign(ACTIVITY_ENTRY_TYPE, personEntry as unknown as JsonValue, signingKey)
    const anonymousEnvelope = sign(ACTIVITY_ENTRY_TYPE, anonymous as unknown as JsonValue, signingKey)

    expect(toLogRecord(personEntry, personEnvelope)).toEqual({
      at: 1_000, severity: 'notice', category: 'activity', labels: { action: 'storage.delete', subject: 'array:u1' }, payload: personEnvelope
    })
    expect(toLogRecord(anonymous, anonymousEnvelope)).toEqual({
      at: 1_000, severity: 'notice', category: 'activity', labels: { action: 'session.sign-in' }, payload: anonymousEnvelope
    })
  })
})
