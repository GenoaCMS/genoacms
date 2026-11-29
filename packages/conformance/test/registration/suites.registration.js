import { describe } from 'vitest'
import { runStorageConformance, runDatabaseConformance, runAuthenticationConformance, runLoggingConformance } from '../../src/index.js'
import { memoryStorage, memoryDatabase, memoryLogging } from '../memory.js'
import { fixture, correct } from '../mutants/authentication.js'

const logged = () => {
  const { adapter, readBack } = memoryLogging()
  runLoggingConformance(adapter, { readBack, readTimeoutMs: 1 })
}

const databaseFixture = () => ({
  collection: { name: 'test', primaryKey: { key: 'id', schema: { type: 'string' } }, schema: { type: 'object' } },
  prefix: 'registration'
})

runStorageConformance(memoryStorage(['b']), { bucket: 'b' })
runDatabaseConformance(memoryDatabase(), databaseFixture())
runAuthenticationConformance(correct(), fixture, { runs: 1 })
logged()

describe('inside a describe', () => {
  runStorageConformance(memoryStorage(['b']), { bucket: 'b' })
  runDatabaseConformance(memoryDatabase(), databaseFixture())
  runAuthenticationConformance(correct(), fixture, { runs: 1 })
  logged()
})
