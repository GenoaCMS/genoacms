import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { PreconditionFailedError } from '@genoacms/contracts/storage'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { ROOT_SEED_SECRET, testRootSeed } from '#lib/script/testing/keyManifests.js'
import { storeTestPolicy } from '#lib/script/testing/securityPolicies.js'
import { toBase64 } from '#lib/script/signing/envelope.js'

vi.setConfig({ testTimeout: 60_000 })

type Operation = 'read' | 'write' | 'delete'

const storage = vi.hoisted(() => ({
  fault: (_operation: string, _name: string): Error | undefined => undefined,
  attempts: [] as string[]
}))

vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  type Reference = Parameters<typeof memoryProviders.getObject>[0]
  const attempt = (operation: string, { name }: Reference): void => {
    storage.attempts.push(`${operation} ${name}`)
    const error = storage.fault(operation, name)
    if (error !== undefined) throw error
  }
  return {
    ...memoryProviders,
    getObject: async (reference: Reference) => {
      attempt('read', reference)
      return await memoryProviders.getObject(reference)
    },
    uploadObject: async (reference: Reference, data: unknown, options: unknown) => {
      attempt('write', reference)
      await memoryProviders.uploadObject(reference, data as never, options as never)
    },
    deleteObject: async (reference: Reference) => {
      attempt('delete', reference)
      await memoryProviders.deleteObject(reference)
    }
  }
})
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)

const limits = async () => await import('./limits.server')

const EMAIL = 'ada@example.com'
const PASSWORD = 'correct horse battery staple'
const ADDRESS = '203.0.113.7'
const ELSEWHERE = '203.0.113.8'
const NOW = 1_700_000_000_000
const WINDOW_MS = 15 * 60_000

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')
const PAIR = `.genoacms/security/sign-in/pair-${sha256(`${EMAIL}\n${ADDRESS}`)}.json`
const BY_ADDRESS = `.genoacms/security/sign-in/address-${sha256(ADDRESS)}.json`

const isCounter = (name: string): boolean => name.startsWith('.genoacms/security/sign-in/')
const counters = (): string[] => memory.names().filter(isCounter).sort()
const failOn = (operation: Operation, matches: (name: string) => boolean, error: () => Error): void => {
  storage.fault = (attempted, name) => attempted === operation && matches(name) ? error() : undefined
}
const attemptsOn = (operation: Operation, name: string): number =>
  storage.attempts.filter(attempt => attempt === `${operation} ${name}`).length

const warnings = (): string[] => vi.mocked(console.warn).mock.calls.map(line => line.join(' '))

const expectNoSecretsLogged = (): void => {
  for (const line of warnings()) {
    expect(line.toLowerCase()).not.toContain(EMAIL)
    expect(line).not.toContain(PASSWORD)
  }
}

const passwordAttempt = (email: string, address: string): Attempt => ({ provider: 'a', identifier: email, address, passwordAccepted: false })

async function fail (times: number, email = EMAIL, address = ADDRESS): Promise<void> {
  const { recordFailure } = await limits()
  for (let failure = 0; failure < times; failure++) await recordFailure(passwordAttempt(email, address), NOW)
}

beforeEach(() => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  storage.fault = () => undefined
  storage.attempts.length = 0
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('checking the limits', () => {
  it('CONTRACT.SIGNIN-8: the pair is refused at signInFailuresPerPair failures, however the email is written', async () => {
    storeTestPolicy()
    const { checkLimits } = await limits()

    await fail(4)
    expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW)).toBe('allowed')
    await fail(1, '  ADA@Example.com ')

    expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW)).toBe('too-many-attempts')
    expect(await checkLimits(passwordAttempt('\tAda@EXAMPLE.COM\n', ADDRESS), NOW)).toBe('too-many-attempts')
    expect(await checkLimits(passwordAttempt(EMAIL, ELSEWHERE), NOW)).toBe('allowed')
    expect(await checkLimits(passwordAttempt('bob@example.com', ADDRESS), NOW)).toBe('allowed')
  })

  it('CONTRACT.SIGNIN-8: the address is refused at signInFailuresPerAddress failures across emails', async () => {
    storeTestPolicy({ signInFailuresPerAddress: 3 })
    const { checkLimits } = await limits()

    await fail(1, 'one@example.com')
    await fail(1, 'two@example.com')
    expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW)).toBe('allowed')
    await fail(1, 'three@example.com')

    expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW)).toBe('too-many-attempts')
    expect(await checkLimits(passwordAttempt(EMAIL, ELSEWHERE), NOW)).toBe('allowed')
  })

  it('CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-11: the window and the limits are the stored policy\'s', async () => {
    storeTestPolicy({ signInFailuresPerPair: 2, signInWindowMinutes: 1 })
    const { checkLimits } = await limits()
    await fail(2)

    expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW)).toBe('too-many-attempts')
    expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW + 59_999)).toBe('too-many-attempts')
    expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW + 60_000)).toBe('allowed')
  })

  it.each([['pair', PAIR], ['address', BY_ADDRESS]])(
    'CONTRACT.SIGNIN-8: it rejects when the %s counter cannot be read', async (_key, path) => {
      storeTestPolicy()
      failOn('read', name => name === path, () => new Error('storage/unavailable'))
      const { checkLimits } = await limits()

      await expect(checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW)).rejects.toThrow('storage/unavailable')
    })

  it.each(['not json {', '{"failures":"many"}', '[1,2,3]', 'null', ''])(
    'CONTRACT.SIGNIN-8: the malformed counter %j reads as empty and is overwritten by the next failure', async (text) => {
      storeTestPolicy({ signInFailuresPerPair: 1, signInFailuresPerAddress: 1 })
      memory.set(PAIR, text)
      memory.set(BY_ADDRESS, text)
      const { checkLimits } = await limits()

      expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW)).toBe('allowed')
      await fail(1)

      expect(memory.json(PAIR)).toEqual({ failures: [NOW] })
      expect(memory.json(BY_ADDRESS)).toEqual({ failures: [NOW] })
      expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS), NOW)).toBe('too-many-attempts')
      expect(warnings()).toEqual([])
    })
})

describe('the counter objects', () => {
  it('CONTRACT.SIGNIN-9, CONTRACT.SIGNIN-10: a failure is written to the pair\'s and the address\'s object, oldest first', async () => {
    storeTestPolicy()
    const { recordFailure } = await limits()

    await recordFailure(passwordAttempt(` ${EMAIL.toUpperCase()} `, ADDRESS), NOW - 1)
    await recordFailure(passwordAttempt(EMAIL, ADDRESS), NOW)

    expect(counters()).toEqual([BY_ADDRESS, PAIR])
    expect(memory.text(PAIR)).toBe(`{"failures":[${NOW - 1},${NOW}]}`)
    expect(memory.text(BY_ADDRESS)).toBe(`{"failures":[${NOW - 1},${NOW}]}`)
  })

  it('CONTRACT.SIGNIN-10: a write keeps only the window\'s failures, and at most the key\'s limit', async () => {
    storeTestPolicy({ signInFailuresPerPair: 2, signInFailuresPerAddress: 3 })
    memory.set(PAIR, JSON.stringify({ failures: [NOW - WINDOW_MS, NOW - 3, NOW - 2, NOW - 1] }))
    memory.set(BY_ADDRESS, JSON.stringify({ failures: [NOW - WINDOW_MS, NOW - 3, NOW - 2, NOW - 1] }))

    await fail(1)

    expect(memory.json(PAIR)).toEqual({ failures: [NOW - 1, NOW] })
    expect(memory.json(BY_ADDRESS)).toEqual({ failures: [NOW - 2, NOW - 1, NOW] })
  })

  it('CONTRACT.SIGNIN-10: a write that lost its precondition reads the object again and keeps the other failure', async () => {
    storeTestPolicy()
    let raced = false
    storage.fault = (operation, name) => {
      if (operation === 'write' && name === PAIR && !raced) {
        raced = true
        memory.set(PAIR, JSON.stringify({ failures: [NOW - 1] }))
      }
      return undefined
    }

    await fail(1)

    expect(memory.json(PAIR)).toEqual({ failures: [NOW - 1, NOW] })
    expect(attemptsOn('write', PAIR)).toBe(2)
    expect(warnings()).toEqual([])
  })

  it('CONTRACT.SIGNIN-10: a write that lost its precondition on an existing counter reads it again and keeps the concurrent failure', async () => {
    storeTestPolicy()
    memory.set(PAIR, JSON.stringify({ failures: [NOW - 2] }))
    let raced = false
    storage.fault = (operation, name) => {
      if (operation === 'write' && name === PAIR && !raced) {
        raced = true
        memory.set(PAIR, JSON.stringify({ failures: [NOW - 2, NOW - 1] }))
      }
      return undefined
    }

    await fail(1)

    expect(memory.json(PAIR)).toEqual({ failures: [NOW - 2, NOW - 1, NOW] })
    expect(attemptsOn('write', PAIR)).toBe(2)
    expect(warnings()).toEqual([])
  })

  it('CONTRACT.SIGNIN-10: three failures recorded at once are all kept', async () => {
    storeTestPolicy()
    const { checkLimits, recordFailure } = await limits()
    await checkLimits(passwordAttempt(EMAIL, ADDRESS))

    await Promise.all([1, 2, 3].map(async () => { await recordFailure(passwordAttempt(EMAIL, ADDRESS)) }))

    expect(memory.json(PAIR).failures).toHaveLength(3)
    expect(memory.json(BY_ADDRESS).failures).toHaveLength(3)
    expect(warnings()).toEqual([])
  })

  it('CONTRACT.SIGNIN-9, CONTRACT.SIGNIN-10: of four failures recorded at once, each is either written or logged as not recorded', async () => {
    storeTestPolicy()
    const { checkLimits, recordFailure } = await limits()
    await checkLimits(passwordAttempt(EMAIL, ADDRESS))

    await Promise.all([1, 2, 3, 4].map(async () => { await recordFailure(passwordAttempt(EMAIL, ADDRESS)) }))

    for (const [kind, path] of [['pair', PAIR], ['address', BY_ADDRESS]] as const) {
      const written = memory.json(path).failures as number[]
      const unrecorded = warnings().filter(line => line.includes(`${kind} sign-in counter`))
      expect(written.length).toBeGreaterThanOrEqual(3)
      expect(written.length + unrecorded.length).toBe(4)
      expect(written).toEqual([...written].sort((a, b) => a - b))
    }
    expectNoSecretsLogged()
  })

  it('CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-10: a parallel burst on one process records up to the limit without starving its own retries', async () => {
    storeTestPolicy({ signInFailuresPerPair: 5, signInFailuresPerAddress: 50 })
    const { checkLimits, recordFailure } = await limits()
    await checkLimits(passwordAttempt(EMAIL, ADDRESS))

    await Promise.all(Array.from({ length: 10 }, async () => { await recordFailure(passwordAttempt(EMAIL, ADDRESS)) }))

    expect(memory.json(PAIR).failures).toHaveLength(5)
    expect(memory.json(BY_ADDRESS).failures).toHaveLength(10)
    expect(await checkLimits(passwordAttempt(EMAIL, ADDRESS))).toBe('too-many-attempts')
    expect(warnings()).toEqual([])
  })

  it('CONTRACT.SIGNIN-9, CONTRACT.SIGNIN-10: after three lost writes the failure is logged and the sign-in goes on', async () => {
    storeTestPolicy()
    failOn('write', isCounter, () => new PreconditionFailedError({ bucket: memory.bucket, name: PAIR }, 'version mismatch'))
    const { recordFailure } = await limits()

    await expect(recordFailure(passwordAttempt(EMAIL, ADDRESS), NOW)).resolves.toBeUndefined()

    expect(attemptsOn('write', PAIR)).toBe(3)
    expect(attemptsOn('write', BY_ADDRESS)).toBe(3)
    expect(counters()).toEqual([])
    expect(warnings()).toHaveLength(2)
    for (const line of warnings()) {
      expect(line).toContain('[genoacms:auth] could not record a failed sign-in: ')
      expect(line).not.toContain(PAIR)
      expect(line).not.toContain(BY_ADDRESS)
    }
    expectNoSecretsLogged()
  })

  it.each(['read', 'write'] as const)(
    'CONTRACT.SIGNIN-9: a failing %s is logged once, is not retried, and leaves the other counter recorded', async (operation) => {
      storeTestPolicy()
      failOn(operation, name => name === PAIR, () => new Error('storage/unavailable'))
      const { recordFailure } = await limits()

      await expect(recordFailure(passwordAttempt(EMAIL, ADDRESS), NOW)).resolves.toBeUndefined()

      expect(attemptsOn(operation, PAIR)).toBe(1)
      expect(memory.json(BY_ADDRESS)).toEqual({ failures: [NOW] })
      expect(warnings()).toEqual(['[genoacms:auth] could not record a failed sign-in: storage/unavailable'])
    })
})

describe('clearing the pair', () => {
  it('CONTRACT.SIGNIN-9: removes the pair\'s failures and leaves the address\'s', async () => {
    storeTestPolicy()
    await fail(2)
    const { clearFailures } = await limits()

    await clearFailures(passwordAttempt(' ADA@example.com ', ADDRESS))

    expect(counters()).toEqual([BY_ADDRESS])
    expect(memory.json(BY_ADDRESS)).toEqual({ failures: [NOW, NOW] })
  })

  it('CONTRACT.SIGNIN-9: nothing to clear is silent', async () => {
    const { clearFailures } = await limits()

    await expect(clearFailures(passwordAttempt(EMAIL, ADDRESS))).resolves.toBeUndefined()

    expect(warnings()).toEqual([])
  })

  it('CONTRACT.SIGNIN-9: a failing delete is logged without the email and does not reject', async () => {
    failOn('delete', name => name === PAIR, () => new Error('storage/unavailable'))
    const { clearFailures } = await limits()

    await expect(clearFailures(passwordAttempt(EMAIL, ADDRESS))).resolves.toBeUndefined()

    expect(warnings()).toEqual(['[genoacms:auth] could not clear sign-in failures: storage/unavailable'])
  })
})

interface Attempt { provider: string, identifier: string | null, address: string, passwordAccepted: boolean }

const accountLimitsModule: string = './limits.server'
const attemptLimits = async () => await import(/* @vite-ignore */ accountLimitsModule)

const BY_ACCOUNT = `.genoacms/security/sign-in/account-${sha256(`a\n${EMAIL}`)}.json`

const attemptFrom = (changes: Partial<Attempt> = {}): Attempt =>
  ({ provider: 'a', identifier: EMAIL, address: ADDRESS, passwordAccepted: true, ...changes })

async function failAccountFromFiveAddresses (): Promise<void> {
  const { recordFailure } = await attemptLimits()
  for (let host = 1; host <= 5; host++) await recordFailure(attemptFrom({ address: `198.51.100.${host}` }), NOW)
}

async function verdictFrom (changes: Partial<Attempt>): Promise<unknown> {
  const { checkLimits } = await attemptLimits()
  return await checkLimits(attemptFrom({ address: '198.51.100.6', ...changes }), NOW)
}

describe('the account counter', () => {
  beforeEach(() => { storeTestPolicy() })

  it('CONTRACT.SIGNIN-8: the account is refused at its limit, from any address', async () => {
    await failAccountFromFiveAddresses()

    expect(await verdictFrom({})).toBe('too-many-attempts')
  })

  it('CONTRACT.SIGNIN-8: the account\'s failures do not refuse a password', async () => {
    await failAccountFromFiveAddresses()

    expect(await verdictFrom({ passwordAccepted: false })).toBe('allowed')
  })

  it('CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-11: the account\'s window and limit are the stored policy\'s', async () => {
    storeTestPolicy({ signInFailuresPerPair: 2, signInWindowMinutes: 1 })
    const { checkLimits, recordFailure } = await attemptLimits()
    const elsewhere = attemptFrom({ address: '198.51.100.6' })

    await recordFailure(attemptFrom({ address: '198.51.100.1' }), NOW)
    expect(await checkLimits(elsewhere, NOW)).toBe('allowed')
    await recordFailure(attemptFrom({ address: '198.51.100.2' }), NOW)

    expect(await checkLimits(elsewhere, NOW + 59_999)).toBe('too-many-attempts')
    expect(await checkLimits(elsewhere, NOW + 60_000)).toBe('allowed')
  })

  it('CONTRACT.SIGNIN-8: it rejects when the account counter cannot be read', async () => {
    failOn('read', name => name === BY_ACCOUNT, () => new Error('storage/unavailable'))
    const { checkLimits } = await attemptLimits()

    await expect(checkLimits(attemptFrom(), NOW)).rejects.toThrow('storage/unavailable')
  })

  it('CONTRACT.SIGNIN-8: another provider\'s account with the same email is another account', async () => {
    await failAccountFromFiveAddresses()

    expect(await verdictFrom({ provider: 'b' })).toBe('allowed')
  })

  it('CONTRACT.SIGNIN-8, CONTRACT.SIGNIN-9: a sign-in without an identifier has the address counter only', async () => {
    const { recordFailure } = await attemptLimits()

    for (const passwordAccepted of [false, true]) {
      memory.clear()
      storeTestPolicy()

      await recordFailure(attemptFrom({ identifier: null, passwordAccepted }), NOW)

      expect(counters()).toEqual([BY_ADDRESS])
    }
  })

  it('CONTRACT.SIGNIN-9: a failure before an accepted password leaves the account\'s counter alone', async () => {
    const { recordFailure } = await attemptLimits()

    await recordFailure(attemptFrom({ passwordAccepted: false }), NOW)

    expect(counters()).toEqual([BY_ADDRESS, PAIR])
  })

  it('CONTRACT.SIGNIN-9, CONTRACT.SIGNIN-10: a completed sign-in clears the pair and the account', async () => {
    const { recordFailure, clearFailures } = await attemptLimits()

    for (const passwordAccepted of [false, true]) {
      await recordFailure(attemptFrom(), NOW)
      expect(counters()).toEqual([BY_ACCOUNT, BY_ADDRESS, PAIR])

      await clearFailures(attemptFrom({ passwordAccepted }))

      expect(counters()).toEqual([BY_ADDRESS])
    }
    expect(warnings()).toEqual([])
  })
})
