import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { LogRecord } from '@genoacms/contracts/logging'
import { withRequestIdentity } from '#lib/script/authorization/context.js'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { ROOT_SEED_SECRET, testRootSeed } from '#lib/script/testing/keyManifests.js'
import { POLICY_PATH, testPolicy, storeTestPolicy } from '#lib/script/testing/securityPolicies.js'
import { setLoggingAdapter, clearLoggingAdapter } from '#lib/script/testing/host.js'
import { principal, type Parsed } from '#lib/script/testing/requests.js'
import { toBase64, verify } from '#lib/script/signing/envelope.js'

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 })

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)

const administrator = withRequestIdentity(principal(['config:keys:manage', 'config:security:manage'], 'u1'), { email: 'admin@example.com', address: '203.0.113.7' })

let records: LogRecord[] = []

const keyResolution = async () => await import('#lib/script/signing/keyResolution.server.js')

/** The entry of `record`, verified against the key manifest as it stands now. */
async function verifiedEntry (record: LogRecord): Promise<{ keyId: string, entry: Parsed }> {
  const { keyId } = record.payload as { keyId: string }
  const resolved = await (await keyResolution()).resolveVerificationKey(keyId)
  if (!resolved.ok) throw new Error(resolved.reason)
  const result = verify<Parsed>(record.payload, 'genoacms.activityEntry.v1', resolved.key)
  if (!result.valid) throw new Error(result.reason)
  return { keyId, entry: result.payload }
}

beforeEach(async () => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  storeTestPolicy()
  records = []
  setLoggingAdapter({ write: async (record) => { records.push(record) } })
  await (await import('#lib/script/signing/registry.server.js')).loadOrBootstrapRegistry()
})

afterEach(() => {
  clearLoggingAdapter()
})

describe('keys and the security policy', () => {
  it('ACTIVITY.RECORD-1, ACTIVITY.RECORD-2: rotating, revoking the current key and writing the policy record succeeded entries', async () => {
    const signing = await import('#lib/script/signing/user.server.js')
    const policy = await import('#lib/script/securityPolicy/user.server.js')

    const rotated = await signing.rotateUserSubordinateKey(administrator)
    if (!rotated.ok) throw new Error(rotated.reason)
    const rotation = await verifiedEntry(records[0])
    expect(rotation.entry).toMatchObject({ action: 'key.rotate', target: {}, outcome: 'succeeded' })

    const revoked = await signing.revokeUserSubordinateKey(administrator, rotated.value.keyId)
    expect(revoked.ok).toBe(true)
    const revocation = await verifiedEntry(records[1])
    const { current } = await (await keyResolution()).getRegistry()
    expect(revocation.entry).toMatchObject({ action: 'key.revoke', target: { key: rotated.value.keyId }, outcome: 'succeeded' })
    expect(revocation.keyId).toBe(current)
    expect(revocation.keyId).not.toBe(rotated.value.keyId)

    const written = await policy.updateUserSecurityPolicy(administrator, { ...testPolicy, accessTokenMinutes: 10 }, memory.versionOf(POLICY_PATH))
    expect(written.ok).toBe(true)
    expect((await verifiedEntry(records[2])).entry).toMatchObject({ action: 'policy.update', target: {}, outcome: 'succeeded' })
    expect(records).toHaveLength(3)
  })
})
