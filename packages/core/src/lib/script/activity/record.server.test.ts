import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Adapter as LoggingAdapter, LogRecord } from '@genoacms/contracts/logging'
import { verify } from '#lib/script/signing/envelope.js'
import { testKeyResolution } from '#lib/script/testing/signingKeys.js'
import { setLoggingAdapter, clearLoggingAdapter, captureConsole } from '#lib/script/testing/host.js'
import type { Actor } from './entry'

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => ({
  ...(await import('#lib/script/testing/signingKeys.js')).testKeyResolution,
  getCurrentSigningKey: vi.fn((await import('#lib/script/testing/signingKeys.js')).testKeyResolution.getCurrentSigningKey)
}))

const { recordActivity, ACTIVITY_TIMEOUT_MS } = await import('./record.server')
const keyResolution = await import('#lib/script/signing/keyResolution.server.js')

const EMAIL = 'u1@example.com'
const TOKEN = 'bearer-token-0123456789abcdef'
const person: Actor = { kind: 'person', subject: 'u1', email: EMAIL, address: '203.0.113.7' }

const recording = (): { adapter: LoggingAdapter, records: LogRecord[] } => {
  const records: LogRecord[] = []
  return { adapter: { write: async (record) => { records.push(record) } }, records }
}

const verified = async (record: LogRecord) => {
  const resolved = await testKeyResolution.resolveVerificationKey((record.payload as { keyId: string }).keyId)
  if (!resolved.ok) throw new Error(resolved.reason)
  return verify(record.payload, 'genoacms.activityEntry.v1', resolved.key)
}

beforeEach(() => {
  vi.mocked(keyResolution.getCurrentSigningKey).mockClear()
})

afterEach(() => {
  clearLoggingAdapter()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('recording an entry', () => {
  it('ACTIVITY.RECORD-1, ACTIVITY.LOG-3: without a logging provider nothing is signed or written', async () => {
    await recordActivity(person, 'composition.build', { composition: 'home' }, 'succeeded')

    expect(keyResolution.getCurrentSigningKey).not.toHaveBeenCalled()
  })

  it('ACTIVITY.LOG-1, ACTIVITY.LOG-2, ACTIVITY.LOG-3: recordActivity signs with the current subordinate key and awaits write', async () => {
    const { records } = recording()
    let release!: () => void
    setLoggingAdapter({ write: async (record) => { await new Promise<void>(resolve => { release = resolve }); records.push(record) } })

    let settled = false
    const recorded = recordActivity(person, 'composition.build', { composition: 'home' }, 'succeeded').then(() => { settled = true })
    await vi.waitFor(() => { expect(release).toBeDefined() })
    expect(settled).toBe(false)
    release()
    await recorded

    expect(records).toHaveLength(1)
    const result = await verified(records[0])
    expect(result).toMatchObject({ valid: true, payload: { actor: person, action: 'composition.build', target: { composition: 'home' }, outcome: 'succeeded' } })
    expect(records[0].labels).toEqual({ action: 'composition.build', subject: 'u1' })
  })

  it('ACTIVITY.RECORD-5, ACTIVITY.LOG-3: a failing write logs to stderr without throwing or leaking email/token', async () => {
    const lines = captureConsole()
    setLoggingAdapter({ write: async () => { throw new Error('logging/rejected: quota exceeded') } })

    await expect(recordActivity(person, 'session.sign-in', { provider: 'array' }, 'succeeded')).resolves.toBeUndefined()

    expect(lines).toEqual(['[genoacms:activity] unrecorded: session.sign-in: logging/rejected: quota exceeded'])
    expect(lines.join('\n')).not.toContain(EMAIL)
    expect(lines.join('\n')).not.toContain(TOKEN)
  })

  it('ACTIVITY.RECORD-5, ACTIVITY.LOG-3: a write exceeding 3,000 ms times out cleanly without unhandled rejection', async () => {
    const lines = captureConsole()
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    vi.useFakeTimers()
    try {
      for (const write of [
        async () => await new Promise<void>(() => {}),
        async () => await new Promise<void>((_resolve, reject) => { setTimeout(() => { reject(new Error('late')) }, 4_000) })
      ]) {
        setLoggingAdapter({ write })
        const recorded = recordActivity(person, 'composition.build', { composition: 'home' }, 'succeeded')
        await vi.advanceTimersByTimeAsync(ACTIVITY_TIMEOUT_MS)
        await expect(recorded).resolves.toBeUndefined()
        await vi.advanceTimersByTimeAsync(2_000)
      }
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
      await new Promise(resolve => setImmediate(resolve))
      process.off('unhandledRejection', unhandled)
    }

    expect(lines).toEqual([
      '[genoacms:activity] unrecorded: composition.build: activity/timeout',
      '[genoacms:activity] unrecorded: composition.build: activity/timeout'
    ])
    expect(unhandled).not.toHaveBeenCalled()
  })

  it('ACTIVITY.LOG-3: a write is given 3000 ms', async () => {
    const lines = captureConsole()
    vi.useFakeTimers()
    for (const ms of [2_999, 3_000]) {
      setLoggingAdapter({ write: async () => { await new Promise<void>(resolve => { setTimeout(resolve, ms) }) } })
      const recorded = recordActivity(person, 'composition.build', { composition: 'home' }, 'succeeded')
      await vi.advanceTimersByTimeAsync(3_000)
      await recorded
    }

    expect(lines).toEqual(['[genoacms:activity] unrecorded: composition.build: activity/timeout'])
  })

  it('ACTIVITY.LOG-3: a fast write leaves no timer', async () => {
    vi.useFakeTimers()
    setLoggingAdapter(recording().adapter)

    await recordActivity(person, 'composition.build', { composition: 'home' }, 'succeeded')

    expect(vi.getTimerCount()).toBe(0)
  })

  it('ACTIVITY.RECORD-5, ACTIVITY.LOG-3: signing that does not answer is cut at the timeout', async () => {
    const lines = captureConsole()
    vi.useFakeTimers()
    setLoggingAdapter(recording().adapter)
    vi.mocked(keyResolution.getCurrentSigningKey).mockImplementationOnce(async () => await new Promise(() => {}))

    const recorded = recordActivity(person, 'composition.build', { composition: 'home' }, 'succeeded')
    await vi.advanceTimersByTimeAsync(3_000)

    await expect(recorded).resolves.toBeUndefined()
    expect(lines).toEqual(['[genoacms:activity] unrecorded: composition.build: activity/timeout'])
  })

  it('ACTIVITY.RECORD-5: signing that rejects is logged, not thrown', async () => {
    const lines = captureConsole()
    setLoggingAdapter(recording().adapter)
    vi.mocked(keyResolution.getCurrentSigningKey).mockRejectedValueOnce(new Error('signing/current-key-unavailable: k'))

    await expect(recordActivity(person, 'composition.build', { composition: 'home' }, 'succeeded')).resolves.toBeUndefined()

    expect(lines).toEqual(['[genoacms:activity] unrecorded: composition.build: signing/current-key-unavailable: k'])
  })
})
