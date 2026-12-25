import { describe, it, expect } from 'vitest'
import { randomUUID, randomBytes } from 'node:crypto'
import { MAX_RECORD_BYTES, recordBytes } from '@genoacms/contracts/logging'

const DEFAULT_READ_TIMEOUT_MS = 60_000
const POLL_INTERVAL_MS = 1_000
const ML_DSA_65_SIGNATURE_BYTES = 3309

const sleep = async (ms) => await new Promise(resolve => { setTimeout(resolve, ms) })

/** A record shaped as core's activity entries are: a signed envelope in `payload` (CONTRACT.LOGGING-2). */
function recordOf (payload = {}) {
  const at = Date.now()
  return {
    at,
    severity: 'notice',
    category: `conformance.${randomUUID()}`,
    labels: { action: 'conformance.test', subject: 'agent:conformance' },
    payload: {
      alg: 'ML-DSA-65',
      keyId: 'conformance',
      type: 'genoacms.activityEntry.v1',
      payload: { at, ...payload },
      signature: randomBytes(ML_DSA_65_SIGNATURE_BYTES).toString('base64')
    }
  }
}

function recordOfExactly (bytes) {
  const record = recordOf({ padding: '' })
  const padding = 'x'.repeat(bytes - recordBytes(record))
  return { ...record, payload: { ...record.payload, payload: { ...record.payload.payload, padding } } }
}

/**
 * @param {import('@genoacms/contracts/logging').Adapter} adapter
 * @param {{ readBack: (category: string) => Promise<import('@genoacms/contracts/logging').LogRecord | undefined>, readTimeoutMs?: number }} fixture
 */
function runLoggingConformance (adapter, fixture) {
  const readTimeoutMs = fixture.readTimeoutMs ?? DEFAULT_READ_TIMEOUT_MS
  const pollIntervalMs = Math.min(POLL_INTERVAL_MS, readTimeoutMs)

  async function readBack (category) {
    const deadline = Date.now() + readTimeoutMs
    for (;;) {
      const stored = await fixture.readBack(category)
      if (stored !== undefined || Date.now() >= deadline) return stored
      await sleep(pollIntervalMs)
    }
  }

  async function writtenAndReadBack (record) {
    await adapter.write(record)
    return await readBack(record.category)
  }

  describe('logging conformance', { timeout: readTimeoutMs + 30_000 }, () => {
    it('CONTRACT.LOGGING-2: a written record reads back member for member', async () => {
      const record = recordOf()
      expect(await writtenAndReadBack(record)).toEqual(record)
    })

    it('CONTRACT.LOGGING-2: write resolves only once the record is stored', async () => {
      const record = recordOf()
      await adapter.write(record)
      expect(await readBack(record.category)).toBeDefined()
    })

    it('CONTRACT.LOGGING-2: a record of 64 KiB is stored whole', async () => {
      const record = recordOfExactly(MAX_RECORD_BYTES)
      expect(recordBytes(record)).toBe(MAX_RECORD_BYTES)
      expect(await writtenAndReadBack(record)).toEqual(record)
    })

    it('CONTRACT.LOGGING-2: the payload is kept intact', async () => {
      const record = recordOf({
        nested: { deeper: { list: [1, 'two', { three: 3 }] } },
        empty: {},
        integer: 1_732_752_000_000,
        text: 'a "quoted" \\ back\nslash'
      })
      expect((await writtenAndReadBack(record))?.payload).toEqual(record.payload)
    })
  })
}

export { runLoggingConformance }
