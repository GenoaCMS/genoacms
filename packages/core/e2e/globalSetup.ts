import type { TestProject } from 'vitest/node'
import { randomBytes } from 'node:crypto'
import { renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { buildCore, freshInstance, CORE } from './build'
import { enabled } from './bucket'

declare module 'vitest' {
  export interface ProvidedContext {
    secretsFile: string
    origin: string
    logName: string
    failingLoggingEntry: string
  }
}

const BUILD = join(CORE, '.genoacms', 'build')
const FAILING_LOGGING_BUILD = join(CORE, '.genoacms', 'build-failing-logging')
const UNWRITABLE_LOGGING_PROJECT = 'genoacms-unwritable-e2e-000000'

// ACTIVITY.J-1c
async function buildFailingLogging (instance: Awaited<ReturnType<typeof freshInstance>>): Promise<string> {
  rmSync(FAILING_LOGGING_BUILD, { recursive: true, force: true })
  await buildCore(instance, { GENOACMS_E2E_LOGGING_PROJECT: UNWRITABLE_LOGGING_PROJECT })
  renameSync(BUILD, FAILING_LOGGING_BUILD)
  return join(FAILING_LOGGING_BUILD, 'index.js')
}

/** Builds core once for every end-to-end file, which run one after another against its instance. */
export default async function setup (project: TestProject): Promise<(() => void) | undefined> {
  if (!enabled) return
  const instance = await freshInstance()
  const logName = `genoacms-e2e-${randomBytes(4).toString('hex')}`
  project.provide('failingLoggingEntry', await buildFailingLogging(instance))
  await buildCore(instance, { GENOACMS_E2E_LOG_NAME: logName })
  project.provide('secretsFile', instance.secretsFile)
  project.provide('origin', instance.origin)
  project.provide('logName', logName)
  return () => { rmSync(FAILING_LOGGING_BUILD, { recursive: true, force: true }) }
}
