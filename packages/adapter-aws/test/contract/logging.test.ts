import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { CloudWatchLogsClient, DescribeLogGroupsCommand } from '@aws-sdk/client-cloudwatch-logs'
import type { LogRecord } from '@genoacms/contracts/logging'
import runtime from '../../src/logging/runtime.js'
import { enabled, region, loggingLogGroup, createRunLogGroup, deleteRunLogGroup } from './aws.js'
import { cloudWatchReadEvent } from './loggingReadBack.js'

const ONE_MINUTE = 60_000
const INGESTION_MS = ONE_MINUTE
const STREAM_NAME = /^\d{4}\/\d{2}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const retainedGroup = `${loggingLogGroup}-retained`

async function eventually<T> (read: () => Promise<T | undefined>): Promise<T | undefined> {
  const deadline = Date.now() + INGESTION_MS
  for (;;) {
    const found = await read()
    if (found !== undefined || Date.now() >= deadline) return found
    await new Promise(resolve => setTimeout(resolve, 2_000))
  }
}

const record = (): LogRecord => ({
  at: Date.now(),
  severity: 'notice',
  category: `contract.${randomUUID()}`,
  labels: { action: 'page.build', subject: 'u1' },
  payload: { alg: 'ML-DSA-65', payload: { at: 1, nested: { empty: {} } }, signature: 'c2ln' }
})

async function retentionOf (logGroupName: string): Promise<number | undefined> {
  const { logGroups } = await new CloudWatchLogsClient({ region }).send(new DescribeLogGroupsCommand({ logGroupNamePrefix: logGroupName }))
  return logGroups?.find(group => group.logGroupName === logGroupName)?.retentionInDays
}

describe.runIf(enabled)('CloudWatch Logs, against AWS', { timeout: INGESTION_MS + 30_000 }, () => {
  beforeAll(async () => {
    await createRunLogGroup()
    await createRunLogGroup(retainedGroup, 3)
  }, ONE_MINUTE)

  afterAll(async () => {
    await deleteRunLogGroup()
    await deleteRunLogGroup(retainedGroup)
  }, ONE_MINUTE)

  it('AWS.LOGGING-2, AWS.LOGGING-3, AWS.LOGGING-5: a record is written to CloudWatch Logs and reads back', async () => {
    const logging = await runtime.create({ region, logGroup: loggingLogGroup }, { name: 'contract', resources: [] })
    const written = record()

    await logging.write(written)
    const stored = await eventually(async () => await cloudWatchReadEvent(region, loggingLogGroup)(written.category))

    expect(stored?.record).toEqual(written)
    expect(stored?.logStreamName).toMatch(STREAM_NAME)
  })

  it('AWS.LOGGING-4, CONTRACT.LOGGING-4: retention is set on a group without one, and kept on a group with one', async () => {
    const withoutRetention = await runtime.create({ region, logGroup: loggingLogGroup, retentionDays: 1 }, { name: 'contract', resources: [] })
    const withRetention = await runtime.create({ region, logGroup: retainedGroup, retentionDays: 1 }, { name: 'contract', resources: [] })

    await withoutRetention.write(record())
    await withRetention.write(record())

    expect(await retentionOf(loggingLogGroup)).toBe(1)
    expect(await retentionOf(retainedGroup)).toBe(3)
  })
})
