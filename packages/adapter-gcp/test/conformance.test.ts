import { describe, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { runStorageConformance, runDatabaseConformance, runLoggingConformance } from '@genoacms/conformance'
import storageRuntime from '../src/storage/runtime.js'
import databaseRuntime from '../src/database/runtime.js'
import loggingRuntime from '../src/logging/runtime.js'
import { loggingLog } from './contract/gcp.js'
import { cloudLoggingReadBack } from './contract/loggingReadBack.js'

// GCP.U-2, GCP.D-6
if (process.env.GENOACMS_TEST_GCP === '1') {
  const bucket = process.env.GENOACMS_TEST_GCP_BUCKET as string
  const projectId = process.env.GENOACMS_TEST_GCP_PROJECT as string
  const storage = await storageRuntime.create({ projectId }, { name: 'conformance', resources: [bucket] })
  describe('Cloud Storage conformance', () => { runStorageConformance(storage, { bucket }) })
  const database = await databaseRuntime.create({ projectId }, { name: 'conformance', resources: ['test'] })
  describe('GCP.DATABASE-3, GCP.DATABASE-4, GCP.DATABASE-5, GCP.DATABASE-6, GCP.DATABASE-7, CONTRACT.DATABASE-2, CONTRACT.DATABASE-3, CONTRACT.DATABASE-4, CONTRACT.DATABASE-5, CONTRACT.DATABASE-6, CONTRACT.DATABASE-7, CONTRACT.DATABASE-8, CONTRACT.DATABASE-9, CONTRACT.DATABASE-10, CONTRACT.DATABASE-12, CONTRACT.DATABASE-13: Firestore conformance', () => { runDatabaseConformance(database, {
    collection: { name: 'genoacms-conformance', primaryKey: { key: 'id', schema: { type: 'string' } as any }, schema: { type: 'object' } as any },
    prefix: `conformance-${randomUUID()}`
  }) })
  const logging = await loggingRuntime.create({ projectId, logName: loggingLog }, { name: 'conformance', resources: [] })
  describe('Cloud Logging conformance', () => { runLoggingConformance(logging, { readBack: cloudLoggingReadBack(projectId, loggingLog) }) })
} else {
  describe.skip('GCP conformance (set GENOACMS_TEST_GCP=1)', () => { it('runs against real GCP', () => {}) })
}
