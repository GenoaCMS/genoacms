import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { LogRecord } from '@genoacms/contracts/logging'
import runtime from '../../src/logging/runtime.js'
import { enabled, projectId, loggingLog } from './gcp.js'
import { cloudLoggingReadBack } from './loggingReadBack.js'

const INGESTION_MS = 60_000

async function eventually (read: () => Promise<LogRecord | undefined>): Promise<LogRecord | undefined> {
  const deadline = Date.now() + INGESTION_MS
  for (;;) {
    const found = await read()
    if (found !== undefined || Date.now() >= deadline) return found
    await new Promise(resolve => setTimeout(resolve, 2_000))
  }
}

describe.runIf(enabled)('Cloud Logging, against GCP', { timeout: INGESTION_MS + 30_000 }, () => {
  it('GCP.LOGGING-3, GCP.LOGGING-4: a record is written to Cloud Logging and reads back', async () => {
    const logging = await runtime.create({ projectId, logName: loggingLog }, { name: 'contract', resources: [] })
    const record: LogRecord = {
      at: Date.now(),
      severity: 'notice',
      category: `contract.${randomUUID()}`,
      labels: { action: 'page.build', subject: 'u1' },
      payload: { alg: 'ML-DSA-65', payload: { at: 1, nested: { empty: {} } }, signature: 'c2ln' }
    }

    await logging.write(record)
    const stored = await eventually(async () => await cloudLoggingReadBack(projectId, loggingLog)(record.category))

    expect(stored).toEqual(record)
  })
})
