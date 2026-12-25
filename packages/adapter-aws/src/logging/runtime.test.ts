import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mockClient } from 'aws-sdk-client-mock'
import {
  CloudWatchLogsClient,
  CreateLogStreamCommand,
  DescribeLogGroupsCommand,
  PutLogEventsCommand,
  PutRetentionPolicyCommand
} from '@aws-sdk/client-cloudwatch-logs'
import type { LogRecord } from '@genoacms/contracts/logging'
import runtime from './runtime.js'
import type { AwsLoggingOptions } from './descriptor.js'

const cloudWatch = mockClient(CloudWatchLogsClient)
const LOG_GROUP = '/genoacms'
const STREAM_NAME = /^2026\/11\/28\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const record = (at: number): LogRecord => ({
  at,
  severity: 'notice',
  category: 'activity',
  labels: { action: 'page.update' },
  payload: { alg: 'ML-DSA-65', signature: 'AAAA' }
})

const inputs = (command: new (...args: any[]) => unknown): any[] => cloudWatch.commandCalls(command as never).map(call => call.args[0].input)
const streamsWritten = (): string[] => inputs(PutLogEventsCommand).map(input => input.logStreamName)

async function provider (options: Partial<AwsLoggingOptions> = {}) {
  return await runtime.create({ region: 'eu-central-1', logGroup: LOG_GROUP, ...options }, { name: 'logging', resources: [] })
}

beforeEach(() => {
  cloudWatch.reset()
  cloudWatch.on(CreateLogStreamCommand).resolves({})
  cloudWatch.on(PutLogEventsCommand).resolves({})
  cloudWatch.on(PutRetentionPolicyCommand).resolves({})
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.UTC(2026, 10, 28, 23, 59, 59))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the CloudWatch Logs runtime', () => {
  it('AWS.LOGGING-2: a record becomes one log event', async () => {
    const written = record(Date.UTC(2026, 10, 28, 12))
    await (await provider()).write(written)

    const [put] = inputs(PutLogEventsCommand)
    expect(put.logGroupName).toBe(LOG_GROUP)
    expect(put.logEvents).toHaveLength(1)
    expect(put.logEvents[0].timestamp).toBe(written.at)
    expect(JSON.parse(put.logEvents[0].message)).toEqual(written)
  })

  it('AWS.LOGGING-3: one stream per instance, deduplicated across concurrent first writes', async () => {
    const logging = await provider()
    await Promise.all([logging.write(record(1)), logging.write(record(2))])

    const created = inputs(CreateLogStreamCommand)
    expect(created).toHaveLength(1)
    expect(created[0].logGroupName).toBe(LOG_GROUP)
    expect(created[0].logStreamName).toMatch(STREAM_NAME)
    expect(streamsWritten()).toEqual([created[0].logStreamName, created[0].logStreamName])

    await (await provider()).write(record(3))
    const [first, second] = inputs(CreateLogStreamCommand).map(input => input.logStreamName)
    expect(second).not.toBe(first)
  })

  it('AWS.LOGGING-3: a failed stream creation is retried with a new name', async () => {
    const failure = new Error('throttled')
    cloudWatch.on(CreateLogStreamCommand).rejectsOnce(failure).resolves({})
    const logging = await provider()

    await expect(logging.write(record(1))).rejects.toBe(failure)
    await logging.write(record(2))

    const [failed, retried] = inputs(CreateLogStreamCommand).map(input => input.logStreamName)
    expect(retried).not.toBe(failed)
    expect(streamsWritten()).toEqual([retried])
  })

  it('AWS.LOGGING-4, CONTRACT.LOGGING-4: retention is set only on a group without one', async () => {
    cloudWatch.on(DescribeLogGroupsCommand).resolves({ logGroups: [{ logGroupName: LOG_GROUP }] })
    const withoutRetention = await provider({ retentionDays: 30 })
    await withoutRetention.write(record(1))
    await withoutRetention.write(record(2))
    expect(inputs(DescribeLogGroupsCommand)).toHaveLength(1)
    expect(inputs(PutRetentionPolicyCommand)).toEqual([{ logGroupName: LOG_GROUP, retentionInDays: 30 }])

    cloudWatch.resetHistory()
    cloudWatch.on(DescribeLogGroupsCommand).resolves({ logGroups: [{ logGroupName: LOG_GROUP, retentionInDays: 7 }] })
    await (await provider({ retentionDays: 30 })).write(record(3))
    expect(inputs(PutRetentionPolicyCommand)).toEqual([])

    cloudWatch.resetHistory()
    await (await provider()).write(record(4))
    expect(inputs(DescribeLogGroupsCommand)).toEqual([])
    expect(inputs(PutRetentionPolicyCommand)).toEqual([])
  })

  it('AWS.LOGGING-4: the group is matched by its exact name', async () => {
    cloudWatch.on(DescribeLogGroupsCommand).resolves({
      logGroups: [{ logGroupName: '/a/b' }, { logGroupName: '/a', retentionInDays: 7 }]
    })
    await (await provider({ logGroup: '/a', retentionDays: 30 })).write(record(1))

    expect(inputs(DescribeLogGroupsCommand)).toEqual([{ logGroupNamePrefix: '/a' }])
    expect(inputs(PutRetentionPolicyCommand)).toEqual([])
  })

  it('AWS.LOGGING-4: a failed retention step rejects and is retried', async () => {
    const failure = new Error('describe failed')
    cloudWatch.on(DescribeLogGroupsCommand).rejectsOnce(failure).resolves({ logGroups: [{ logGroupName: LOG_GROUP }] })
    const logging = await provider({ retentionDays: 30 })

    await expect(logging.write(record(1))).rejects.toBe(failure)
    expect(inputs(PutLogEventsCommand)).toEqual([])
    await logging.write(record(2))

    expect(inputs(DescribeLogGroupsCommand)).toHaveLength(2)
    expect(inputs(PutRetentionPolicyCommand)).toHaveLength(1)
    expect(inputs(PutLogEventsCommand)).toHaveLength(1)
  })

  it('AWS.LOGGING-4: retention is set before the stream is created', async () => {
    cloudWatch.on(DescribeLogGroupsCommand).resolves({ logGroups: [{ logGroupName: LOG_GROUP }] })
    await (await provider({ retentionDays: 30 })).write(record(1))

    expect(cloudWatch.calls().map(call => (call.args[0] as object).constructor.name))
      .toEqual(['DescribeLogGroupsCommand', 'PutRetentionPolicyCommand', 'CreateLogStreamCommand', 'PutLogEventsCommand'])
  })

  it('AWS.LOGGING-4: a failed PutRetentionPolicy rejects the write and is retried', async () => {
    const failure = new Error('retention denied')
    cloudWatch.on(DescribeLogGroupsCommand).resolves({ logGroups: [{ logGroupName: LOG_GROUP }] })
    cloudWatch.on(PutRetentionPolicyCommand).rejectsOnce(failure).resolves({})
    const logging = await provider({ retentionDays: 30 })

    await expect(logging.write(record(1))).rejects.toBe(failure)
    expect(inputs(CreateLogStreamCommand)).toEqual([])
    await logging.write(record(2))

    expect(inputs(PutRetentionPolicyCommand)).toHaveLength(2)
    expect(inputs(CreateLogStreamCommand)).toHaveLength(1)
    expect(inputs(PutLogEventsCommand)).toHaveLength(1)
  })

  it('AWS.LOGGING-2: a record without labels has none in its message', async () => {
    const { labels, ...unlabelled } = record(1)
    await (await provider()).write(unlabelled)

    expect(Object.keys(JSON.parse(inputs(PutLogEventsCommand)[0].logEvents[0].message))).not.toContain('labels')
  })

  it('AWS.LOGGING-1: the client takes the region and credentials', async () => {
    const credentials = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' }
    await (await provider({ region: 'us-west-2', credentials })).write(record(1))

    const client = cloudWatch.call(0).thisValue as CloudWatchLogsClient
    expect(await client.config.region()).toBe('us-west-2')
    expect(await client.config.credentials()).toMatchObject(credentials)
  })

  it('AWS.LOGGING-5: discarded events fail the write', async () => {
    cloudWatch.on(PutLogEventsCommand).resolves({ rejectedLogEventsInfo: { tooOldLogEventEndIndex: 0 } })
    await expect((await provider()).write(record(1))).rejects.toThrow('logging/rejected: {"tooOldLogEventEndIndex":0}')
  })

  it('AWS.LOGGING-5, CONTRACT.LOGGING-3: a failed call rejects with its error', async () => {
    const failure = new Error('denied')
    cloudWatch.on(PutLogEventsCommand).rejects(failure)
    await expect((await provider()).write(record(1))).rejects.toBe(failure)
  })
})
