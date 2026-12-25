import { describe, it, expectTypeOf } from 'vitest'
import type { Adapter as LoggingAdapter, LogRecord } from '@genoacms/contracts/logging'
import type { runLoggingConformance } from '@genoacms/conformance'

type RunLogging = typeof runLoggingConformance

describe('the package', () => {
  it('CONTRACT.CONFORMANCE-1: the suites\' signatures', () => {
    expectTypeOf<Parameters<RunLogging>>().toEqualTypeOf<[
      adapter: LoggingAdapter,
      fixture: { readBack: (category: string) => Promise<LogRecord | undefined>, readTimeoutMs?: number }
    ]>()
    expectTypeOf<ReturnType<RunLogging>>().toEqualTypeOf<void>()
    expectTypeOf<{ readTimeoutMs: number }>().not.toExtend<Parameters<RunLogging>[1]>()
  })
})
