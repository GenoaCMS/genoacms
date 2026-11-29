import { describe, it, expect, vi, afterEach } from 'vitest'
import type { LogRecord } from '@genoacms/contracts/logging'
import runtime from './runtime.js'

const writeLogEntries = vi.fn(async () => [{}])
const constructed: unknown[] = []
vi.mock('@google-cloud/logging', async (importOriginal) => ({
  ...await importOriginal<typeof import('@google-cloud/logging')>(),
  Logging: vi.fn(function (options: unknown) {
    constructed.push(options)
    return { loggingService: { writeLogEntries } }
  })
}))

const record: LogRecord = {
  at: Date.UTC(2026, 10, 28, 12, 0, 0, 123),
  severity: 'notice',
  category: 'activity',
  labels: { action: 'page.build', subject: 'u1' },
  payload: { alg: 'ML-DSA-65', payload: { at: 1, nested: { empty: {} } }, signature: 'c2ln' }
}

const context = { name: 'audit', resources: [] }
const writtenRequest = (call = 0): any => (writeLogEntries.mock.calls[call] as unknown[])[0]
const structOf = (value: Record<string, unknown>): unknown => ({ fields: expect.objectContaining(Object.fromEntries(Object.keys(value).map(key => [key, expect.anything()]))) })

afterEach(() => {
  vi.clearAllMocks()
  constructed.length = 0
})

describe('the Cloud Logging runtime', () => {
  it('CLG-2, COM-4: one client per provider, ADC without credentials', async () => {
    await runtime.create({ projectId: 'p' }, context)
    await runtime.create({ projectId: 'p', credentials: { client_email: 'e' } as any }, context)
    expect(constructed).toEqual([{ projectId: 'p' }, { projectId: 'p', credentials: { client_email: 'e' } }])
  })

  it('CLG-1: the default log name', async () => {
    await (await runtime.create({ projectId: 'p' }, context)).write(record)
    await (await runtime.create({ projectId: 'p', logName: 'audit/x' }, context)).write(record)
    expect(writtenRequest(0).logName).toBe('projects/p/logs/genoacms')
    expect(writtenRequest(1).logName).toBe('projects/p/logs/audit%2Fx')
  })

  it('CLG-3: a record becomes one log entry', async () => {
    const logging = await runtime.create({ projectId: 'p' }, context)
    await logging.write(record)
    await logging.write({ ...record, labels: undefined })

    const [entry] = writtenRequest(0).entries
    expect(writtenRequest(0).resource).toEqual({ type: 'global' })
    expect(entry.timestamp).toEqual({ seconds: Math.floor(record.at / 1000), nanos: 123_000_000 })
    expect(entry.severity).toBe('NOTICE')
    expect(entry.labels).toEqual({ genoacms_category: 'activity', genoacms_action: 'page.build', genoacms_subject: 'u1' })
    expect(entry.jsonPayload).toEqual(structOf(record.payload))
    expect(writtenRequest(1).entries[0].labels).toEqual({ genoacms_category: 'activity' })
  })

  it('CLG-3: a time before 1970 keeps its nanoseconds within a second', async () => {
    const logging = await runtime.create({ projectId: 'p' }, context)
    await logging.write({ ...record, at: -1 })

    expect(writtenRequest(0).entries[0].timestamp).toEqual({ seconds: -1, nanos: 999_000_000 })
  })

  it('CLG-3: a label cannot replace the category', async () => {
    await (await runtime.create({ projectId: 'p' }, context)).write({ ...record, labels: { category: 'other' } })
    expect(writtenRequest().entries[0].labels.genoacms_category).toBe('activity')
  })

  it('CLG-4: one write per call, awaited', async () => {
    let finish!: () => void
    writeLogEntries.mockImplementationOnce(async () => await new Promise(resolve => { finish = () => { resolve([{}]) } }))
    const logging = await runtime.create({ projectId: 'p' }, context)

    let settled = false
    const writing = logging.write(record).then(() => { settled = true })
    await new Promise(resolve => setImmediate(resolve))
    expect(settled).toBe(false)
    finish()
    await writing

    expect(writeLogEntries).toHaveBeenCalledTimes(1)
    expect(writtenRequest().entries).toHaveLength(1)
    expect(Object.keys(writtenRequest()).sort()).toEqual(['entries', 'logName', 'resource'])
  })

  it('CLG-4, LOGS-3: a failed write rejects with its error', async () => {
    const failure = new Error('PERMISSION_DENIED')
    writeLogEntries.mockRejectedValueOnce(failure)
    const logging = await runtime.create({ projectId: 'p' }, context)
    await expect(logging.write(record)).rejects.toBe(failure)
  })
})
