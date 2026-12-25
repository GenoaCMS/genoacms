import { defineLoggingAdapter, type Secret } from '@genoacms/contracts'
import { unknownOptions, requireString, type AwsCredentials } from '../shared.js'

export interface AwsLoggingOptions {
  region: string
  /** Omitted: the SDK's default credential provider chain. */
  credentials?: Secret<AwsCredentials>
  /** The operator's log group; the runtime never creates it. */
  logGroup: string
  /** Applied only to a log group without retention (AWS.LOGGING-4). */
  retentionDays?: number
}

declare module '@genoacms/contracts' {
  interface LoggingAdapters { '@genoacms/adapter-aws/logging': AwsLoggingOptions }
}

const LOG_GROUP_PATTERN = /^[A-Za-z0-9.\-_/#]{1,512}$/
const RETENTION_PERIODS = [1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653]

const optionOf = (options: unknown, key: keyof AwsLoggingOptions): unknown =>
  (options as Partial<AwsLoggingOptions> | undefined)?.[key]

// AWS.LOGGING-1
function invalidLogGroup (options: unknown): string[] {
  const logGroup = optionOf(options, 'logGroup')
  if (typeof logGroup !== 'string' || logGroup === '' || LOG_GROUP_PATTERN.test(logGroup)) return []
  return ["logGroup must be 1 to 512 characters of letters, digits, '.', '-', '_', '/' and '#'"]
}

// AWS.LOGGING-1
function invalidRetention (options: unknown): string[] {
  const retentionDays = optionOf(options, 'retentionDays')
  if (retentionDays === undefined || RETENTION_PERIODS.includes(retentionDays as number)) return []
  return [`retentionDays must be one of the periods CloudWatch Logs accepts: ${RETENTION_PERIODS.join(', ')}`]
}

export default defineLoggingAdapter<AwsLoggingOptions>({
  runtime: '@genoacms/adapter-aws/logging/runtime',
  secretOptions: { credentials: 'json' },
  validate: options => [
    ...unknownOptions(options, ['region', 'credentials', 'logGroup', 'retentionDays']),
    ...requireString(options, 'region'),
    ...requireString(options, 'logGroup'),
    ...invalidLogGroup(options),
    ...invalidRetention(options)
  ]
})
