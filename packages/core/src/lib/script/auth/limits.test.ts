import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'node:crypto'
import fc from 'fast-check'
import { normalizeEmail } from './email'
import {
  pairKey,
  addressKey,
  counterPath,
  parseFailures,
  recent,
  withFailure,
  isExceeded
} from './limits'

const NOW = 1_000_000_000_000
const WINDOW_MINUTES = 15
const WINDOW_MS = WINDOW_MINUTES * 60_000
const ADDRESS = '203.0.113.7'

const sha256 = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')

const whiteSpace = fc.constantFrom(' ', '\t', '\n', '\u0085', ' ', ' ', '　')

describe('the normalized email', () => {
  it('CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-10: surrounding White_Space is removed, the rest is NFC and lowercase', () => {
    expect(normalizeEmail('  \tAda.Lovelace@Example.COM　\n')).toBe('ada.lovelace@example.com')
    expect(normalizeEmail('Åsa@example.com')).toBe('åsa@example.com')
    expect(normalizeEmail('ada lovelace@example.com')).toBe('ada lovelace@example.com')
    expect(normalizeEmail(' \u0085 ')).toBe('')
  })

  it('CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-10: a zero-width no-break space is not White_Space', () => {
    expect(normalizeEmail('﻿ada@example.com')).toBe('﻿ada@example.com')
  })

  it('CONTRACT.SIGNIN-8: normalizing is idempotent, and whatever surrounds an email changes nothing', () => {
    fc.assert(fc.property(
      fc.string({ unit: 'binary' }),
      fc.string({ unit: whiteSpace }),
      fc.string({ unit: whiteSpace }),
      (email, before, after) => {
        const normalized = normalizeEmail(email)
        expect(normalizeEmail(normalized)).toBe(normalized)
        expect(normalizeEmail(before + email + after)).toBe(normalized)
      }
    ))
  })

  it('CONTRACT.SIGNIN-8: a long run of White_Space inside an email is normalized in linear time', () => {
    const email = `a${' '.repeat(200_000)}b`
    const before = performance.now()

    expect(normalizeEmail(email)).toBe(email)
    expect(performance.now() - before).toBeLessThan(2_000)
  })
})

describe('the counter keys', () => {
  it('CONTRACT.SIGNIN-10: the pair is keyed by the SHA-256 of the normalized email and the address', () => {
    expect(pairKey(' Ada@Example.com ', ADDRESS)).toBe(`pair-${sha256(`ada@example.com\n${ADDRESS}`)}`)
    expect(pairKey('ada@example.com', ADDRESS)).toBe(pairKey('ADA@EXAMPLE.COM', ADDRESS))
    expect(pairKey('ada@example.com', ADDRESS)).not.toBe(pairKey('ada@example.com', '203.0.113.8'))
    expect(pairKey('ada@example.com', ADDRESS)).not.toBe(pairKey('bob@example.com', ADDRESS))
  })

  it('CONTRACT.SIGNIN-10: the address is keyed by its SHA-256, as reported', () => {
    expect(addressKey(ADDRESS)).toBe(`address-${sha256(ADDRESS)}`)
    expect(addressKey('unknown')).toBe(`address-${sha256('unknown')}`)
    expect(addressKey('::FFFF:203.0.113.7')).not.toBe(addressKey('::ffff:203.0.113.7'))
  })

  it('CONTRACT.SIGNIN-10: a counter is an object of the sign-in directory', () => {
    expect(counterPath('pair-ab')).toBe('.genoacms/security/sign-in/pair-ab.json')
  })
})

describe('reading a counter', () => {
  it('CONTRACT.SIGNIN-10: a list of times is read as it is', () => {
    expect(parseFailures({ failures: [1, 2, 3] })).toEqual({ failures: [1, 2, 3] })
  })

  it.each([
    undefined, null, 1, 'text', [], {}, { failures: 1 }, { failures: null }, { failures: ['1'] },
    { failures: [1, null] }, { failures: [Number.NaN] }, { failures: [Number.POSITIVE_INFINITY] }
  ])('CONTRACT.SIGNIN-8: the malformed counter %j is empty', (raw) => {
    expect(parseFailures(raw)).toEqual({ failures: [] })
  })

  it('CONTRACT.SIGNIN-8: whatever a counter object holds reads as a list of finite numbers', () => {
    fc.assert(fc.property(fc.anything(), (raw) => {
      expect(parseFailures(raw).failures.every(time => Number.isFinite(time))).toBe(true)
    }))
  })
})

describe('the window', () => {
  it('CONTRACT.SIGNIN-8: is half-open, excluding its start and anything after now', () => {
    const failures = [NOW - WINDOW_MS - 1, NOW - WINDOW_MS, NOW - WINDOW_MS + 1, NOW, NOW + 1]

    expect(recent({ failures }, NOW, WINDOW_MINUTES)).toEqual([NOW - WINDOW_MS + 1, NOW])
  })

  it('CONTRACT.SIGNIN-8: a limit is reached at exactly that many recent failures', () => {
    const failures = { failures: [NOW - WINDOW_MS, NOW - 3, NOW - 2, NOW - 1] }

    expect(isExceeded(failures, NOW, WINDOW_MINUTES, 4)).toBe(false)
    expect(isExceeded(failures, NOW, WINDOW_MINUTES, 3)).toBe(true)
    expect(isExceeded(failures, NOW, WINDOW_MINUTES, 2)).toBe(true)
  })

  it('CONTRACT.SIGNIN-10: adding a failure drops those outside the window and keeps the newest up to the limit', () => {
    const failures = { failures: [NOW - WINDOW_MS, NOW - 3, NOW - 2, NOW - 1] }

    expect(withFailure(failures, NOW, WINDOW_MINUTES, 10)).toEqual({ failures: [NOW - 3, NOW - 2, NOW - 1, NOW] })
    expect(withFailure(failures, NOW, WINDOW_MINUTES, 2)).toEqual({ failures: [NOW - 1, NOW] })
    expect(withFailure(failures, NOW, WINDOW_MINUTES, 1)).toEqual({ failures: [NOW] })
    expect(failures.failures).toHaveLength(4)
  })
})

describe('the account\'s key', () => {
  const limitsServerModule: string = './limits.server'

  it('CONTRACT.SIGNIN-10: the account is keyed by its provider and the identifier', async () => {
    vi.doMock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
    vi.doMock('#lib/script/securityPolicy/policy.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testPolicyReaders)
    const { memory } = await import('#lib/script/testing/memoryStorage.js')
    const { recordFailure } = await import(/* @vite-ignore */ limitsServerModule)
    memory.clear()

    await recordFailure({ provider: 'a', identifier: ' Ada@Example.COM ', address: ADDRESS, passwordAccepted: true }, NOW)

    expect(memory.names()).toContain(`.genoacms/security/sign-in/account-${sha256('a\nada@example.com')}.json`)
  })
})
