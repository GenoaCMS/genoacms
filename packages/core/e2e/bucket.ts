import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { inject } from 'vitest'
import { parse as parseFlatted, stringify as stringifyFlatted } from 'flatted'
import { Storage } from '@google-cloud/storage'
import runtime from '@genoacms/adapter-gcp/storage/runtime'

export const enabled = process.env.GENOACMS_TEST_GCP === '1'
const projectId = process.env.GENOACMS_TEST_GCP_PROJECT ?? 'genoacms'
const bucket = process.env.GENOACMS_TEST_GCP_BUCKET ?? 'genoacms-tests'

const testBucket = () => new Storage({ projectId }).bucket(bucket)

async function releaseHolds (prefix: string): Promise<void> {
  const [files] = await testBucket().getFiles({ prefix })
  const held = files.filter(file => file.metadata.temporaryHold === true)
  await Promise.all(held.map(async file => { await file.setMetadata({ temporaryHold: false }) }))
}

/** Runs `action` while Google Cloud refuses every write to the object `name` and its deletion. */
export async function whileHeld<T> (name: string, action: () => Promise<T>): Promise<T> {
  const file = testBucket().file(name)
  await file.setMetadata({ temporaryHold: true })
  try {
    return await action()
  } finally {
    await file.setMetadata({ temporaryHold: false })
  }
}

/** The object of the pending sign-in that the token names (CONTRACT.SIGNIN-16). */
export function pendingSignInName (token: string): string {
  return `.genoacms/security/sign-in/pending-${createHash('sha256').update(token, 'utf8').digest('hex')}.json`
}

export async function objectExists (name: string): Promise<boolean> {
  const [exists] = await testBucket().file(name).exists()
  return exists
}

/** Removes everything core keeps in the test bucket and in its secrets file, so each run bootstraps an instance of its own. */
export async function removeInstance (): Promise<void> {
  const storage = await runtime.create({ projectId }, { name: 'e2e', resources: [bucket] })
  await releaseHolds('.genoacms/')
  await storage.deleteDirectory({ bucket, name: '.genoacms/' })
  writeFileSync(inject('secretsFile'), '', { mode: 0o600 })
}

/** Stores `content` as the definition file `name` where core looks for the dynamic collections of `database`. */
export async function writeCollectionDefinition (database: string, name: string, content: unknown): Promise<void> {
  const storage = await runtime.create({ projectId }, { name: 'e2e', resources: [bucket] })
  const path = `.genoacms/databases/${database}/collections/${name}`
  await storage.uploadObject({ bucket, name: path }, JSON.stringify(content), {})
}

/** Stores a fixture object at the root of the test bucket. */
export async function writeObject (name: string, data: string): Promise<void> {
  const storage = await runtime.create({ projectId }, { name: 'e2e', resources: [bucket] })
  await storage.uploadObject({ bucket, name }, data, {})
}

export async function deleteObjects (names: string[]): Promise<void> {
  const storage = await runtime.create({ projectId }, { name: 'e2e', resources: [bucket] })
  await Promise.all(names.map(async name => { await storage.deleteObject({ bucket, name }) }))
}

/** Rewrites the builds that the publication pointer of a component names (COMPONENTS.PUBLICATION-8). */
export async function setPointerBuilds (uid: string, builds: Array<{ platform: string, platformBound: boolean }>): Promise<void> {
  const file = testBucket().file(`.genoacms/components/publications/${uid}.json`)
  const [content] = await file.download()
  const pointer = parseFlatted(content.toString('utf8')) as Record<string, unknown>
  await file.save(stringifyFlatted({ ...pointer, builds }))
}
