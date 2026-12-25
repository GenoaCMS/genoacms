import { KeyResolver, type KeyResolution } from './keyResolver'
import { readKeyFile } from './keyFile.server'
import {
  loadOrBootstrapRegistry,
  rotateSubordinateKey as rotateAndPublish,
  revokeSubordinateKey as revokeAndPublish
} from './registry.server'
import { loadSubordinateKey, toSigningKey } from './subordinateKey.server'
import { currentKey, isRevoked, type KeyManifest } from './registry'
import { governingPolicy, type GoverningPolicy } from '#lib/script/securityPolicy/policy.server.js'
import { isRotationDue } from '#lib/script/securityPolicy/policy.js'
import type { SigningKey } from './envelope'

/**
 * The chain of trust as the rest of GenoaCMS uses it: a `keyId` in, a verification key out, and a
 * signing key for whatever is current.
 *
 * Everything below this is wired here once — the registry loader, its cache, and the seeds. Callers
 * name a key; they do not fetch, verify or parse anything.
 */

/**
 * The public key that verifies signatures made under `keyId`, or `undefined` when the registry does
 * not list it.
 *
 * `undefined` means the signature cannot be verified — it must never be read as "verified". A caller
 * that treated an unresolvable key as acceptable would accept every forgery.
 */
async function resolveVerificationKey (keyId: string): Promise<KeyResolution> {
  return await resolver.resolve(keyId)
}

/** SIGNING.REGISTRY-7: how long signing keeps its copies of the manifest and the policy. */
const SIGNING_STATE_MAX_AGE_MS = 60_000

const resolver = new KeyResolver(
  async () => (await loadOrBootstrapRegistry()).registry,
  readKeyFile,
  { manifestMaxAgeMs: SIGNING_STATE_MAX_AGE_MS }
)

type PolicyCopy = GoverningPolicy | 'unreadable'

interface SigningState {
  readAt: number | undefined
  governing: PolicyCopy | undefined
  generation: number
  refreshing: { generation: number, done: Promise<void> } | undefined
  readonly derived: Map<string, Promise<SigningKey>>
}

const state: SigningState = {
  readAt: undefined,
  governing: undefined,
  generation: 0,
  refreshing: undefined,
  derived: new Map()
}

/** SIGNING.REGISTRY-7: the next signing reads the manifest and the policy again. */
function markSigningStateStale (): void {
  state.generation++
  state.readAt = undefined
}

/**
 * The key to sign new artifacts with.
 *
 * The registry names which key is current; the secret store holds its seed. A current key whose seed
 * has gone missing is a broken instance rather than a reason to quietly pick another — signing with
 * a key the registry does not present as current would produce artifacts a conforming consumer is
 * right to distrust.
 */
async function getCurrentSigningKey (): Promise<SigningKey> {
  while (isStale()) await refresh()
  return await derivedKey(currentKey(await registryAfterDueRotation()).keyId)
}

const isStale = (): boolean =>
  state.readAt === undefined || Date.now() - state.readAt >= SIGNING_STATE_MAX_AGE_MS

async function refresh (): Promise<void> {
  if (state.refreshing?.generation !== state.generation) {
    const generation = state.generation
    const done = readCopies(generation).finally(() => {
      if (state.refreshing?.done === done) state.refreshing = undefined
    })
    state.refreshing = { generation, done }
  }
  await state.refreshing.done
}

// SIGNING.REGISTRY-7
async function readCopies (started: number): Promise<void> {
  resolver.invalidate()
  const registry = await registryUnlessSuperseded(started)
  if (registry === undefined || state.generation !== started) return
  const governing = await readGoverningPolicy()
  if (state.generation !== started) return
  forgetRevoked(registry)
  state.governing = governing
  state.readAt = Date.now()
}

// SIGNING.REGISTRY-7
async function registryUnlessSuperseded (started: number): Promise<KeyManifest | undefined> {
  try {
    return await resolver.getRegistry()
  } catch (error) {
    if (state.generation === started) throw error
    return undefined
  }
}

async function readGoverningPolicy (): Promise<PolicyCopy> {
  try {
    return await governingPolicy()
  } catch {
    return 'unreadable'
  }
}

function forgetRevoked (registry: KeyManifest): void {
  for (const entry of registry.keys.filter(isRevoked)) state.derived.delete(entry.keyId)
}

// SIGNING.REGISTRY-7, SIGNING.POLICY-3
async function registryAfterDueRotation (): Promise<KeyManifest> {
  const registry = await resolver.getRegistry()
  const entry = currentKey(registry)
  if (!isDueByStoredPolicy(entry.createdAt)) return registry
  try {
    return await rotateSubordinateKey()
  } catch (error) {
    console.warn(
      `[genoacms:signing] key ${entry.keyId} is past its rotation interval but rotating failed; ` +
      `continuing with it. Cause: ${(error as Error).message}`
    )
    return registry
  }
}

function isDueByStoredPolicy (createdAt: number): boolean {
  const governing = state.governing
  if (governing === undefined || governing === 'unreadable' || !governing.ok) return false
  return isRotationDue(governing.policy, createdAt, Date.now())
}

// SIGNING.REGISTRY-7
async function derivedKey (keyId: string): Promise<SigningKey> {
  const known = state.derived.get(keyId)
  if (known !== undefined) return await known
  const deriving = signingKeyOf(keyId)
  state.derived.set(keyId, deriving)
  deriving.catch(() => { if (state.derived.get(keyId) === deriving) state.derived.delete(keyId) })
  return await deriving
}

async function signingKeyOf (keyId: string): Promise<SigningKey> {
  const key = await loadSubordinateKey(keyId)
  if (key === undefined) {
    throw new Error(
      `signing/current-key-unavailable: the registry names ${keyId} as current but its seed ` +
      'is not in the secret store'
    )
  }
  return toSigningKey(key)
}

async function getRegistry (): Promise<KeyManifest> {
  return await resolver.getRegistry()
}

// SIGNING.REGISTRY-7, SIGNING.F-12
function forgetSigningState (): void {
  resolver.invalidate()
  markSigningStateStale()
}

/** Rotates, then drops the cache so this instance sees its own new key without waiting. */
async function rotateSubordinateKey (): Promise<KeyManifest> {
  try {
    return await rotateAndPublish()
  } finally {
    forgetSigningState()
  }
}

/**
 * Revokes, then drops the cache.
 *
 * Invalidating matters more here than for a rotation. A stale rotation costs nothing — the outgoing
 * key still verifies — whereas a stale revocation means this instance goes on accepting signatures
 * made by a key it has just published as untrusted, for as long as the cache lives. The revocation
 * has to bite in the process that performed it, not merely in the document it wrote.
 */
async function revokeSubordinateKey (keyId: string): Promise<KeyManifest> {
  try {
    return await revokeAndPublish(keyId)
  } finally {
    state.derived.delete(keyId)
    forgetSigningState()
  }
}

export {
  SIGNING_STATE_MAX_AGE_MS,
  markSigningStateStale,
  resolveVerificationKey,
  getCurrentSigningKey,
  getRegistry,
  rotateSubordinateKey,
  revokeSubordinateKey
}
