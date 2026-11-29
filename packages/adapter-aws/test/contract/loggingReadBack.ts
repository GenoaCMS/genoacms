import { CloudWatchLogsClient, FilterLogEventsCommand } from '@aws-sdk/client-cloudwatch-logs'
import type { LogRecord } from '@genoacms/contracts/logging'

/** One event of `logGroupName` whose record has `category`, parsed back, with the stream it is in. */
interface ReadEvent { record: LogRecord, logStreamName: string }

/** Reads back the one event of `logGroupName` whose record's category is `category`. */
function cloudWatchReadEvent (region: string, logGroupName: string): (category: string) => Promise<ReadEvent | undefined> {
  const client = new CloudWatchLogsClient({ region })
  return async (category) => {
    const filterPattern = `{ $.category = "${category}" }`
    const { events } = await client.send(new FilterLogEventsCommand({ logGroupName, filterPattern, limit: 1 }))
    const [event] = events ?? []
    if (event?.message === undefined) return undefined
    return { record: JSON.parse(event.message) as LogRecord, logStreamName: event.logStreamName ?? '' }
  }
}

/** Reads back the one record of `logGroupName` whose category is `category`. */
function cloudWatchReadBack (region: string, logGroupName: string): (category: string) => Promise<LogRecord | undefined> {
  const read = cloudWatchReadEvent(region, logGroupName)
  return async (category) => (await read(category))?.record
}

export { cloudWatchReadEvent, cloudWatchReadBack, type ReadEvent }
