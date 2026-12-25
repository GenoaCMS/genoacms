import { memory } from './memoryStorage'
import { memorySecrets } from './memorySecrets'
import { rootSigned } from './keyManifests'
import type { JsonValue } from '#lib/script/signing/canonical.js'

const POLICY_PATH = '.genoacms/security/policy.json'
const POLICY_DOCUMENT_TYPE = 'genoacms.securityPolicy.v2'
const POLICY_MARK = 'GENOACMS_SECURITY_POLICY_SEQUENCE'

/** A policy within every SIGNING.POLICY-1 bound, without its sequence. */
const testPolicy = {
  subordinateKeyRotationDays: 30,
  accessTokenMinutes: 15,
  grantCacheSeconds: 30,
  refreshTokenDays: 14,
  maxFuel: 1_000_000,
  maxDepth: 100,
  maxAllocation: 10_000_000,
  signInFailuresPerPair: 5,
  signInFailuresPerAddress: 50,
  signInWindowMinutes: 15,
  fetchOrigins: [] as string[]
}

/** Stores `testPolicy`, changed by `over`, at sequence 1 and its mark, as a written policy leaves them (SIGNING.POLICY-2). */
const storeTestPolicy = (over: Partial<typeof testPolicy & { webhookOrigins: string[] }> = {}): void => {
  const payload = { ...testPolicy, ...over, sequence: 1 }
  memory.set(POLICY_PATH, JSON.stringify(rootSigned(POLICY_DOCUMENT_TYPE, payload as unknown as JsonValue)))
  memorySecrets.set(POLICY_MARK, '1')
}

export { POLICY_PATH, POLICY_DOCUMENT_TYPE, POLICY_MARK, testPolicy, storeTestPolicy }
