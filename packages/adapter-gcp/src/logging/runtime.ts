import type { Adapter, LogRecord } from '@genoacms/contracts/logging'
import { defineRuntime } from '@genoacms/contracts'
import { Entry, Logging, formatLogName } from '@google-cloud/logging'
import type { GcpLoggingOptions } from './descriptor.js'

const DEFAULT_LOG_NAME = 'genoacms'
const GLOBAL_RESOURCE = { type: 'global' }

interface EntryWriter {
  writeLogEntries: (request: { logName: string, resource: typeof GLOBAL_RESOURCE, entries: unknown[] }) => Promise<unknown>
}

// GCP.LOGGING-3
function labelsOf (record: LogRecord): Record<string, string> {
  const prefixed = Object.entries(record.labels ?? {}).map(([key, value]) => [`genoacms_${key}`, value])
  return { ...Object.fromEntries(prefixed), genoacms_category: record.category }
}

// GCP.LOGGING-3
function timestampOf (at: number): { seconds: number, nanos: number } {
  const seconds = Math.floor(at / 1000)
  return { seconds, nanos: (at - seconds * 1000) * 1_000_000 }
}

// GCP.LOGGING-3
const entryOf = (record: LogRecord): unknown => new Entry({
  timestamp: timestampOf(record.at),
  severity: record.severity.toUpperCase(),
  labels: labelsOf(record)
}, record.payload).toJSON()

export default defineRuntime<GcpLoggingOptions, Adapter>({
  create ({ projectId, credentials, logName }): Adapter {
    // GCP.LOGGING-2, GCP.SHARED-4
    const logging = new Logging({ projectId, ...(credentials === undefined ? {} : { credentials }) })
    const writer = logging.loggingService as unknown as EntryWriter
    const request = { logName: formatLogName(projectId, logName ?? DEFAULT_LOG_NAME), resource: GLOBAL_RESOURCE }

    return {
      // GCP.LOGGING-4, CONTRACT.LOGGING-2, CONTRACT.LOGGING-3
      async write (record) {
        await writer.writeLogEntries({ ...request, entries: [entryOf(record)] })
      }
    }
  }
})
