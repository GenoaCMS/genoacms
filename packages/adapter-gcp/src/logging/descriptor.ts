import { defineLoggingAdapter, type Secret } from '@genoacms/contracts'
import { unknownOptions, requireString, type ServiceAccount } from '../shared/serviceAccount.js'

export interface GcpLoggingOptions {
  projectId: string
  /** Omit for Application Default Credentials (recommended). */
  credentials?: Secret<ServiceAccount>
  /** The log entries are written to. Default `genoacms`. */
  logName?: string
}

declare module '@genoacms/contracts' {
  interface LoggingAdapters { '@genoacms/adapter-gcp/logging': GcpLoggingOptions }
}

const LOG_NAME_PATTERN = /^[A-Za-z0-9_\-./]{1,512}$/

// GCP.LOGGING-1
function invalidLogName (options: unknown): string[] {
  const logName = (options as Partial<GcpLoggingOptions> | undefined)?.logName
  if (logName === undefined || (typeof logName === 'string' && LOG_NAME_PATTERN.test(logName))) return []
  return ["logName must be 1 to 512 characters of letters, digits, '_', '-', '.' and '/'"]
}

export default defineLoggingAdapter<GcpLoggingOptions>({
  runtime: '@genoacms/adapter-gcp/logging/runtime',
  secretOptions: { credentials: 'json' },
  validate: options => [
    ...unknownOptions(options, ['projectId', 'credentials', 'logName']),
    ...requireString(options, 'projectId'),
    ...invalidLogName(options)
  ]
})
