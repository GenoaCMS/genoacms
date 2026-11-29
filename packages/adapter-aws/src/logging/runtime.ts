import { randomUUID } from 'node:crypto'
import type { Adapter, LogRecord } from '@genoacms/contracts/logging'
import {
  CloudWatchLogsClient,
  CreateLogStreamCommand,
  DescribeLogGroupsCommand,
  PutLogEventsCommand,
  PutRetentionPolicyCommand
} from '@aws-sdk/client-cloudwatch-logs'
import { defineRuntime } from '@genoacms/contracts'
import { clientConfig } from '../shared.js'
import type { AwsLoggingOptions } from './descriptor.js'

// CWL-3
const streamNameAt = (date: Date): string => {
  const [year, month, day] = date.toISOString().slice(0, 10).split('-')
  return `${year}/${month}/${day}/${randomUUID()}`
}

export default defineRuntime<AwsLoggingOptions, Adapter>({
  create ({ region, credentials, logGroup, retentionDays }): Adapter {
    // AWS-4
    const client = new CloudWatchLogsClient(clientConfig(region, credentials))
    let stream: string | undefined
    let initializing: Promise<string> | undefined

    // CWL-4
    async function applyRetentionIfNone (days: number): Promise<void> {
      const { logGroups } = await client.send(new DescribeLogGroupsCommand({ logGroupNamePrefix: logGroup }))
      const group = logGroups?.find(candidate => candidate.logGroupName === logGroup)
      if (group?.retentionInDays !== undefined) return
      await client.send(new PutRetentionPolicyCommand({ logGroupName: logGroup, retentionInDays: days }))
    }

    // CWL-3, CWL-4
    async function initialize (): Promise<string> {
      if (retentionDays !== undefined) await applyRetentionIfNone(retentionDays)
      const name = streamNameAt(new Date())
      await client.send(new CreateLogStreamCommand({ logGroupName: logGroup, logStreamName: name }))
      stream = name
      return name
    }

    // CWL-3
    async function ready (): Promise<string> {
      if (stream !== undefined) return stream
      initializing ??= initialize().finally(() => { initializing = undefined })
      return await initializing
    }

    // CWL-2
    const eventOf = (record: LogRecord): { timestamp: number, message: string } =>
      ({ timestamp: record.at, message: JSON.stringify(record) })

    return {
      // CWL-5, LOGS-2, LOGS-3
      async write (record) {
        const logStreamName = await ready()
        const response = await client.send(new PutLogEventsCommand({ logGroupName: logGroup, logStreamName, logEvents: [eventOf(record)] }))
        if (response.rejectedLogEventsInfo !== undefined) throw new Error(`logging/rejected: ${JSON.stringify(response.rejectedLogEventsInfo)}`)
      }
    }
  }
})
