import type { Adapter as StorageAdapter } from '@genoacms/contracts/storage'
import type { Adapter as AuthenticationAdapter } from '@genoacms/contracts/authentication'
import type { Adapter as DatabaseAdapter, CollectionReference } from '@genoacms/contracts/database'
import type { Adapter as LoggingAdapter, LogRecord } from '@genoacms/contracts/logging'

declare function runStorageConformance (adapter: StorageAdapter, fixture: { bucket: string }): void
declare function runDatabaseConformance (
  adapter: DatabaseAdapter,
  fixture: {
    collection: CollectionReference,
    /** A name unique to the run: every document the suite creates carries it in the field `run`. */
    prefix: string
  }
): void

/** One submission of a sign-in. `values` is a function where the right value changes, as a code from an app does. */
interface AuthenticationFixtureStep {
  option: string
  values: Record<string, string> | (() => Promise<Record<string, string>>)
}
/** An identity and the steps that sign it in, in order. */
interface AuthenticationFixtureIdentity {
  subject: string
  email: string
  steps: [AuthenticationFixtureStep, ...AuthenticationFixtureStep[]]
}
declare function runAuthenticationConformance (
  adapter: AuthenticationAdapter,
  fixture: {
    identity: AuthenticationFixtureIdentity
    disabled?: AuthenticationFixtureIdentity
    severalSteps?: AuthenticationFixtureIdentity
  },
  /** How many generated cases each property runs; default 50. */
  options?: { runs?: number }
): void

declare function runLoggingConformance (
  adapter: LoggingAdapter,
  fixture: {
    /** Resolves the stored record whose `category` is `category`, or `undefined` when none is stored yet. */
    readBack: (category: string) => Promise<LogRecord | undefined>
    /** How long to keep asking `readBack`; default 60_000 ms. */
    readTimeoutMs?: number
  }
): void

export { runStorageConformance, runDatabaseConformance, runAuthenticationConformance, runLoggingConformance }
export type { AuthenticationFixtureStep, AuthenticationFixtureIdentity }
