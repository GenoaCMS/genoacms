import { Logging } from '@google-cloud/logging'
import type { LogRecord, LogSeverity } from '@genoacms/contracts/logging'

const LABEL_PREFIX = 'genoacms_'

interface ReadEntry {
  metadata: { timestamp?: unknown, severity?: unknown, labels?: Record<string, string> | null }
  data: unknown
}

const millisOf = (timestamp: unknown): number => {
  if (timestamp instanceof Date) return timestamp.getTime()
  const { seconds, nanos } = timestamp as { seconds: number | string, nanos?: number }
  return Number(seconds) * 1000 + Math.round((nanos ?? 0) / 1_000_000)
}

function recordOf ({ metadata, data }: ReadEntry): LogRecord {
  const { genoacms_category: category, ...prefixed } = metadata.labels ?? {}
  const labels = Object.fromEntries(Object.entries(prefixed).map(([key, value]) => [key.slice(LABEL_PREFIX.length), value]))
  return {
    at: millisOf(metadata.timestamp),
    severity: String(metadata.severity).toLowerCase() as LogSeverity,
    category,
    ...(Object.keys(labels).length === 0 ? {} : { labels }),
    payload: data as Record<string, unknown>
  }
}

/** Reads back the one entry of `logName` whose category is `category`, as a `LogRecord`. */
function cloudLoggingReadBack (projectId: string, logName: string): (category: string) => Promise<LogRecord | undefined> {
  const logging = new Logging({ projectId })
  return async (category) => {
    const filter = `logName="projects/${projectId}/logs/${encodeURIComponent(logName)}" AND labels.genoacms_category="${category}"`
    const [entries] = await logging.getEntries({ filter, pageSize: 1, autoPaginate: false })
    const [entry] = entries as unknown as ReadEntry[]
    return entry === undefined ? undefined : recordOf(entry)
  }
}

export { cloudLoggingReadBack }
