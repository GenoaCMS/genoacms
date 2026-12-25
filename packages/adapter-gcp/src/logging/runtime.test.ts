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

const valueOf = (value: any): unknown => {
  if ('structValue' in value) return objectOf(value.structValue)
  if ('listValue' in value) return (value.listValue.values ?? []).map(valueOf)
  if ('nullValue' in value) return null
  return value.stringValue ?? value.numberValue ?? value.boolValue
}
const objectOf = (struct: any): Record<string, unknown> =>
  Object.fromEntries(Object.entries(struct.fields ?? {}).map(([key, value]) => [key, valueOf(value)]))

afterEach(() => {
  vi.clearAllMocks()
  constructed.length = 0
})

describe('the Cloud Logging runtime', () => {
  it('GCP.LOGGING-2, GCP.SHARED-4: one client per provider, ADC without credentials', async () => {
    await runtime.create({ projectId: 'p' }, context)
    await runtime.create({ projectId: 'p', credentials: { client_email: 'e' } as any }, context)
    expect(constructed).toStrictEqual([{ projectId: 'p' }, { projectId: 'p', credentials: { client_email: 'e' } }])
  })

  it('GCP.LOGGING-1: the default log name', async () => {
    await (await runtime.create({ projectId: 'p' }, context)).write(record)
    await (await runtime.create({ projectId: 'p', logName: 'audit/x' }, context)).write(record)
    expect(writtenRequest(0).logName).toBe('projects/p/logs/genoacms')
    expect(writtenRequest(1).logName).toBe('projects/p/logs/audit%2Fx')
  })

  it('GCP.LOGGING-3: a record becomes one log entry', async () => {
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

  it('GCP.LOGGING-3: a time before 1970 keeps its nanoseconds within a second', async () => {
    const logging = await runtime.create({ projectId: 'p' }, context)
    await logging.write({ ...record, at: -1 })

    expect(writtenRequest(0).entries[0].timestamp).toEqual({ seconds: -1, nanos: 999_000_000 })
  })

  it('GCP.LOGGING-3: each severity is written in uppercase', async () => {
    const logging = await runtime.create({ projectId: 'p' }, context)
    for (const severity of ['debug', 'info', 'notice', 'warning', 'error'] as const) await logging.write({ ...record, severity })

    expect(writeLogEntries.mock.calls.map((_call, call) => writtenRequest(call).entries[0].severity))
      .toEqual(['DEBUG', 'INFO', 'NOTICE', 'WARNING', 'ERROR'])
  })

  it('GCP.LOGGING-3: the payload is the entry\'s data, no more and no less', async () => {
    const payload = { nested: { deep: { text: 'a' } }, list: [1, 'b', { c: true }], nothing: null, empty: {} }
    await (await runtime.create({ projectId: 'p' }, context)).write({ ...record, payload })

    expect(objectOf(writtenRequest().entries[0].jsonPayload)).toStrictEqual(payload)
  })

  it('GCP.LOGGING-3: a label cannot replace the category', async () => {
    await (await runtime.create({ projectId: 'p' }, context)).write({ ...record, labels: { category: 'other' } })
    expect(writtenRequest().entries[0].labels.genoacms_category).toBe('activity')
  })

  it('GCP.LOGGING-4: one write per call, awaited', async () => {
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

  it('GCP.LOGGING-4, CONTRACT.LOGGING-3: a failed write rejects with its error', async () => {
    const failure = new Error('PERMISSION_DENIED')
    writeLogEntries.mockRejectedValueOnce(failure)
    const logging = await runtime.create({ projectId: 'p' }, context)
    await expect(logging.write(record)).rejects.toBe(failure)
  })
})
