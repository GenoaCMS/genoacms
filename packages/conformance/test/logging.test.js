import { describe, it, expect } from 'vitest'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runLoggingConformance } from '../src/index.js'
import { MUTANTS, READ_TIMEOUT_MS, correct } from './mutants/logging.js'

const { adapter, readBack } = correct()
runLoggingConformance(adapter, { readBack, readTimeoutMs: READ_TIMEOUT_MS })

async function childVitest (mutant, report) {
  const args = ['exec', 'vitest', 'run', '--config', 'test/mutants/vitest.config.js', 'test/mutants/logging.mutant.js', '--reporter=json', `--outputFile=${report}`]
  await new Promise(resolve => { execFile('pnpm', args, { env: { ...process.env, GENOACMS_MUTANT: mutant } }, () => { resolve() }) })
}

/** Runs the suite against one adapter in a child Vitest; returns the titles of the failed tests. */
async function failedAgainst (mutant) {
  const directory = await mkdtemp(join(tmpdir(), 'genoacms-mutant-'))
  const report = join(directory, 'report.json')
  try {
    await childVitest(mutant, report)
    const { testResults } = JSON.parse(await readFile(report, 'utf8'))
    return testResults.flatMap(file => file.assertionResults).filter(test => test.status === 'failed').map(test => test.title).sort()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

describe('the logging suite', () => {
  it('CONTRACT.CONFORMANCE-6: each logging assertion fails against its mutant', async () => {
    const outcomes = await Promise.all(Object.entries(MUTANTS).map(async ([mutant, { tests }]) =>
      ({ mutant, failed: await failedAgainst(mutant), expected: [...tests].sort() })))
    expect(outcomes.map(({ mutant, failed }) => ({ mutant, failed })))
      .toEqual(outcomes.map(({ mutant, expected }) => ({ mutant, failed: expected })))
  }, 300_000)
})
