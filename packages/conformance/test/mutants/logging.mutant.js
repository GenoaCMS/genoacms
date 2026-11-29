import { it } from 'vitest'
import { runLoggingConformance } from '../../src/index.js'
import { MUTANTS, READ_TIMEOUT_MS } from './logging.js'

const mutant = MUTANTS[process.env.GENOACMS_MUTANT]

if (mutant === undefined) {
  it.skip('is not a logging mutant', () => {})
} else {
  const { adapter, readBack } = mutant.logging()
  runLoggingConformance(adapter, { readBack, readTimeoutMs: READ_TIMEOUT_MS })
}
