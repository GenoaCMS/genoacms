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

// AWS.U-4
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
  describe('AWS.DATABASE-4, AWS.DATABASE-5, AWS.DATABASE-6, AWS.DATABASE-7, CONTRACT.DATABASE-2, CONTRACT.DATABASE-3, CONTRACT.DATABASE-4, CONTRACT.DATABASE-5, CONTRACT.DATABASE-6, CONTRACT.DATABASE-7, CONTRACT.DATABASE-8, CONTRACT.DATABASE-9, CONTRACT.DATABASE-10, CONTRACT.DATABASE-12, CONTRACT.DATABASE-13: DynamoDB conformance', { timeout: ONE_MINUTE }, () => { runDatabaseConformance(database, { collection, prefix }) })
  describe('CloudWatch Logs conformance', () => { runLoggingConformance(logging, { readBack: cloudWatchReadBack(region, loggingLogGroup) }) })
} else {
  describe.skip('AWS conformance (set GENOACMS_TEST_AWS=1)', () => { it('runs against real AWS', () => {}) })
}
