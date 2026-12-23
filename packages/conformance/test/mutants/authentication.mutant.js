import { runAuthenticationConformance } from '../../src/index.js'
import { MUTANTS, CONFORMING, fixture } from './authentication.js'

const entry = MUTANTS[process.env.GENOACMS_MUTANT] ?? CONFORMING[process.env.GENOACMS_MUTANT]
runAuthenticationConformance(entry.adapter(), entry.fixture ?? fixture, entry.options)
