import { describe, it, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { runStorageConformance, runDatabaseConformance, runLoggingConformance } from '@genoacms/conformance'
import type { CollectionReference } from '@genoacms/contracts/database'
import storageRuntime from '../src/storage/runtime.js'
import databaseRuntime from '../src/database/runtime.js'
import loggingRuntime from '../src/logging/runtime.js'
import { enabled, region, bucket, tableName, loggingLogGroup, createRunTable, deleteRunTable, deleteRunObjects, createRunLogGroup, deleteRunLogGroup } from './contract/aws.js'
import { cloudWatchReadBack } from './contract/loggingReadBack.js'

const ONE_MINUTE = 60_000
const TABLE_TIMEOUT = 6 * ONE_MINUTE

// WU4
if (enabled) {
  const storage = await storageRuntime.create({ region }, { name: 'conformance', resources: [bucket] })
  const database = await databaseRuntime.create({ region }, { name: 'conformance', resources: [] })
  const collection = { name: tableName, primaryKey: { key: 'id', schema: { type: 'string' } }, schema: { type: 'object' } } as unknown as CollectionReference
  const prefix = `conformance-${randomUUID()}`
  const logging = await loggingRuntime.create({ region, logGroup: loggingLogGroup }, { name: 'conformance', resources: [] })

  beforeAll(async () => {
    await createRunTable()
    await createRunLogGroup()
  }, TABLE_TIMEOUT)
  afterAll(async () => {
    await deleteRunObjects()
    await deleteRunTable()
    await deleteRunLogGroup()
  }, TABLE_TIMEOUT)

  describe('S3 conformance', { timeout: ONE_MINUTE }, () => { runStorageConformance(storage, { bucket }) })
  describe('DDB-4, DDB-5, DDB-6, DDB-7, DATA-2, DATA-3, DATA-4, DATA-5, DATA-6, DATA-7, DATA-8, DATA-9, DATA-10, DATA-12, DATA-13: DynamoDB conformance', { timeout: ONE_MINUTE }, () => { runDatabaseConformance(database, { collection, prefix }) })
  describe('CloudWatch Logs conformance', () => { runLoggingConformance(logging, { readBack: cloudWatchReadBack(region, loggingLogGroup) }) })
} else {
  describe.skip('AWS conformance (set GENOACMS_TEST_AWS=1)', () => { it('runs against real AWS', () => {}) })
}
