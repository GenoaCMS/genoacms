import { describe, it, expectTypeOf } from 'vitest'
import type { Adapter, LogRecord, LogSeverity } from '@genoacms/contracts/logging'
import type { LoggingAdapter } from '@genoacms/contracts'

describe('the types that cross the contract', () => {
  it('LOGS-1: the logging adapter and record types', () => {
    expectTypeOf<LogSeverity>().toEqualTypeOf<'debug' | 'info' | 'notice' | 'warning' | 'error'>()
    expectTypeOf<LoggingAdapter>().toEqualTypeOf<Adapter>()
    const adapter: Adapter = { write: async (_record: LogRecord) => {} }
    expectTypeOf(adapter.write).returns.toEqualTypeOf<Promise<void>>()
    // @ts-expect-error a record without payload does not type-check
    const withoutPayload: LogRecord = { at: 1, severity: 'info', category: 'activity' }
    // @ts-expect-error an unknown severity does not type-check
    const unknownSeverity: LogRecord = { at: 1, severity: 'fatal', category: 'activity', payload: {} }
    // @ts-expect-error a numeric category does not type-check
    const numericCategory: LogRecord = { at: 1, severity: 'info', category: 1, payload: {} }
    expectTypeOf([withoutPayload, unknownSeverity, numericCategory]).items.toEqualTypeOf<LogRecord>()
  })
})
