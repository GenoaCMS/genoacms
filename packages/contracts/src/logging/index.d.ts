/** CONTRACT.LOGGING-1: how much a record says about the event it holds. */
type LogSeverity = 'debug' | 'info' | 'notice' | 'warning' | 'error'

/** CONTRACT.LOGGING-1: one durable event record. */
interface LogRecord {
  /** Milliseconds since the Unix epoch. */
  readonly at: number
  readonly severity: LogSeverity
  /** A non-empty event category, such as `activity`. */
  readonly category: string
  /** Labels the provider indexes and filters on. Never has the key `category`. */
  readonly labels?: Record<string, string>
  /** An opaque JSON object, stored intact (CONTRACT.LOGGING-2). */
  readonly payload: Record<string, unknown>
}

/** CONTRACT.LOGGING-1: a logging service. Write-only: it never signs, verifies, reads back or alters a record. */
interface Adapter {
  /** CONTRACT.LOGGING-2: resolves once the provider has stored the record durably; CONTRACT.LOGGING-3: rejects with the provider's error. */
  readonly write: (record: LogRecord) => Promise<void>
}

/** CONTRACT.LOGGING-2: the largest record, as `recordBytes` measures it, that a caller may write. */
declare const MAX_RECORD_BYTES: 65536

/** CONTRACT.LOGGING-2: the UTF-8 length of `JSON.stringify(record)`. */
declare function recordBytes (record: LogRecord): number

export { MAX_RECORD_BYTES, recordBytes }
export type { LogSeverity, LogRecord, Adapter }
