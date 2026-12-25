import { describe, it, expectTypeOf } from 'vitest'
import type { Adapter, LogRecord, LogSeverity } from '@genoacms/contracts/logging'
import type { AdapterDescriptor, LoggingAdapter, LoggingAdapters, OptionsOf } from '@genoacms/contracts'

declare const defineLogging: typeof import('@genoacms/contracts').defineLoggingAdapter<{ a: string }>

describe('the types that cross the contract', () => {
  it('CONTRACT.LOGGING-1: the logging adapter and record types', () => {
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

  it('CONTRACT.LOGGING-1: the record\'s members are read-only and typed', () => {
    expectTypeOf<LogRecord>().toEqualTypeOf<{
      readonly at: number
      readonly severity: LogSeverity
      readonly category: string
      readonly labels?: Record<string, string>
      readonly payload: Record<string, unknown>
    }>()
    // @ts-expect-error a record without at does not type-check
    const withoutAt: LogRecord = { severity: 'info', category: 'activity', payload: {} }
    // @ts-expect-error a label that is not a string does not type-check
    const numericLabel: LogRecord = { at: 1, severity: 'info', category: 'activity', labels: { a: 1 }, payload: {} }
    // @ts-expect-error a payload that is not an object does not type-check
    const textPayload: LogRecord = { at: 1, severity: 'info', category: 'activity', payload: 'x' }
    expectTypeOf([withoutAt, numericLabel, textPayload]).items.toEqualTypeOf<LogRecord>()
  })

  it('CONTRACT.ADAPTER-4, CONTRACT.ADAPTER-5: defineLoggingAdapter is typed by the logging registry', () => {
    expectTypeOf<ReturnType<typeof defineLogging>>().toEqualTypeOf<AdapterDescriptor<'logging', { a: string }>>()
    expectTypeOf<OptionsOf<LoggingAdapters & { 'x/log': { a: string } }, 'x/log'>>().toEqualTypeOf<{ a: string }>()
    expectTypeOf<OptionsOf<LoggingAdapters, 'x/unregistered'>>().toEqualTypeOf<Record<string, unknown>>()
  })
})
