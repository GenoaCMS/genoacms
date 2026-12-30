import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ObjectReference } from '@genoacms/contracts/storage'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { clearDeclarations, captureConsole } from '#lib/script/testing/host.js'
import { signingKey as testSigningKey } from '#lib/script/testing/signingKeys.js'
import { getAlgorithm, SUBORDINATE_ALGORITHM } from '#lib/script/signing/algorithms.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import { sign, verify, peekUnverifiedHeader } from '#lib/script/signing/envelope.js'
import { parseKeyManifest, digestOf, findKey, isRevoked, withRotatedKey, withRevokedKey, type KeyManifest } from '#lib/script/signing/registry.js'
import { parseKeyFile, toKeyFile } from '#lib/script/signing/keyFile.js'
import { parseRolesManifest, serializeRolesManifest } from './manifests'
import { serializeAgentsManifest } from '#lib/script/agents/manifest.js'
import type { Role } from './roles'
import type { JsonValue } from '#lib/script/signing/canonical.js'

/** Paths whose storage is unavailable: reading and writing them both fail. */
const unavailable = vi.hoisted(() => new Set<string>())
/** Paths that cannot be read though writing them would succeed, and every path written. */
const readOutages = vi.hoisted(() => new Set<string>())
const uploads = vi.hoisted(() => [] as string[])

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  const failIfUnavailable = (reference: ObjectReference): void => {
    if (unavailable.has(reference.name)) throw new Error(`storage/unavailable: ${reference.name}`)
  }
  return {
    ...memoryProviders,
    getObject: async (reference: ObjectReference) => {
      failIfUnavailable(reference)
      if (readOutages.has(reference.name)) throw new Error(`storage/outage: ${reference.name}`)
      return await memoryProviders.getObject(reference)
    },
    uploadObject: async (...upload: Parameters<typeof memoryProviders.uploadObject>) => {
      failIfUnavailable(upload[0])
      uploads.push(upload[0].name)
      await memoryProviders.uploadObject(...upload)
    }
  }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const { loadAuthorizationSource, resolvePrincipal } = await import('./resolution.server')

/**
 * The whole read path composed, minus storage: a manifest signed by a subordinate key, that key
 * resolved through a registry, the signature verified, and the payload parsed. Each piece is tested
 * on its own elsewhere; this asserts they fit.
 */

const algorithm = getAlgorithm(SUBORDINATE_ALGORITHM)

const makeKey = (fill: number) => {
  const keypair = algorithm.generateKeypair(new Uint8Array(algorithm.lengths.seed).fill(fill))
  return { keypair, keyId: deriveKeyId(keypair.publicKey) }
}

const signer = makeKey(1)
const successor = makeKey(2)

const entryOf = (key: typeof signer, createdAt: number) =>
  ({ keyId: key.keyId, alg: 'ML-DSA-65' as const, digest: digestOf(key.keypair.publicKey), createdAt })

const keyFiles = new Map([signer, successor].map(key => [key.keyId, toKeyFile(key.keyId, 'ML-DSA-65', key.keypair.publicKey)]))

const registryWith = (...keys: Array<typeof signer>): KeyManifest => {
  const parsed = parseKeyManifest({ sequence: 1, current: keys[0].keyId, keys: keys.map(key => entryOf(key, 1_000)) })
  if (!parsed.ok) throw new Error(parsed.reason)
  return parsed.manifest
}

const roles: Role[] = [
  { name: 'Editor', grants: [{ permission: 'compositions:content_edit', resource: '*' }] }
]

const signedRoles = (key: typeof signer) =>
  sign('genoacms.roles.v1', serializeRolesManifest(roles) as unknown as JsonValue, {
    alg: SUBORDINATE_ALGORITHM,
    keyId: key.keyId,
    secretKey: key.keypair.secretKey
  })

/** What resolution.server does, with storage and the registry supplied directly. */
const readManifest = (candidate: unknown, registry: KeyManifest) => {
  const header = peekUnverifiedHeader(candidate)
  if (header === undefined) return { ok: false as const, reason: 'not an envelope' }
  const entry = findKey(registry, header.keyId)
  if (entry === undefined || isRevoked(entry)) return { ok: false as const, reason: 'key unknown or revoked' }
  const resolution = parseKeyFile(entry, keyFiles.get(entry.keyId))
  if (!resolution.ok) return { ok: false as const, reason: resolution.reason }
  const verified = verify(candidate, 'genoacms.roles.v1', resolution.key)
  if (!verified.valid) return { ok: false as const, reason: verified.reason }
  return parseRolesManifest(verified.payload)
}

describe('stored authorization that is rejected', () => {
  const ROLES_PATH = '.genoacms/security/roles.json'
  const USERS_PATH = '.genoacms/security/users.json'
  const NOT_AN_ENVELOPE = JSON.stringify({ roles: {} })

  beforeEach(() => {
    memory.clear()
    clearDeclarations()
    unavailable.clear()
    memory.set(ROLES_PATH, NOT_AN_ENVELOPE)
  })

  it('ACCESS.MANIFEST-1, ACCESS.MANIFEST-3: a stored role with a permission of pages sets the roles aside', async () => {
    const stored = JSON.stringify(sign('genoacms.roles.v1', {
      roles: {
        'Stored page reader': [{ permission: 'pages:read', resource: '*' }],
        'Stored component reader': [{ permission: 'components:read', resource: '*' }]
      }
    }, testSigningKey))
    memory.set(ROLES_PATH, stored)
    uploads.length = 0
    captureConsole()

    const { source } = await loadAuthorizationSource()

    if (!source.available) throw new Error('expected available source')
    const names = source.roles.map(role => role.name)
    expect(names).not.toContain('Stored page reader')
    expect(names).not.toContain('Stored component reader')
    const quarantined = uploads.filter(path => path.includes('rejected/roles-'))
    expect(quarantined).toHaveLength(1)
    expect(memory.text(quarantined[0])).toBe(stored)
  })

  it('ACCESS.DECLARATION-3: users.json is neither read nor replaced when roles.json is rejected', async () => {
    memory.set(USERS_PATH, NOT_AN_ENVELOPE)

    const { source, warnings } = await loadAuthorizationSource()

    expect(source).toMatchObject({ available: true, declarationsOnly: true })
    expect(warnings[0]).toMatch(/^stored-authorization-unavailable: .*\. Only Tier-1 declarations are in effect\.$/)
    expect(memory.reads(USERS_PATH)).toBe(0)
    expect(memory.text(USERS_PATH)).toBe(NOT_AN_ENVELOPE)
  })

  it('ACCESS.DECLARATION-3: declarations alone when users.json cannot be read', async () => {
    unavailable.add(USERS_PATH)

    const { source } = await loadAuthorizationSource()

    expect(source).toMatchObject({ available: true, declarationsOnly: true })
  })

  it('ACCESS.DECLARATION-3, ACCESS.F-18, ACCESS.F-19: declarations alone when roles.json is valid and users.json is rejected', async () => {
    const AGENTS_PATH = '.genoacms/security/agents.json'
    const validRoles = JSON.stringify(sign('genoacms.roles.v1', serializeRolesManifest(roles) as unknown as JsonValue, testSigningKey))
    const validAgents = JSON.stringify(sign('genoacms.agents.v1', serializeAgentsManifest([{
      subject: 'agent:ci',
      label: 'CI',
      tokenHash: '0'.repeat(64),
      roles: ['Editor'],
      createdAt: 1_000,
      createdBy: 'admin'
    }]) as unknown as JsonValue, testSigningKey))
    memory.set(ROLES_PATH, validRoles)
    memory.set(USERS_PATH, NOT_AN_ENVELOPE)
    memory.set(AGENTS_PATH, validAgents)

    const { source, warnings } = await loadAuthorizationSource()

    expect(source).toMatchObject({ available: true, declarationsOnly: true })
    if (!source.available) throw new Error('expected available source')
    expect(source.roles.map(role => role.name)).not.toContain('Editor')
    expect(source.users.map(user => user.subject)).not.toContain('agent:ci')
    expect(warnings[0]).toMatch(/^stored-authorization-unavailable: .*\. Only Tier-1 declarations are in effect\.$/)
  })

  it('ACCESS.DECLARATION-3, ACCESS.F-18: declarations alone when roles.json is valid, users.json is rejected and agents.json cannot be read', async () => {
    const AGENTS_PATH = '.genoacms/security/agents.json'
    const validRoles = JSON.stringify(sign('genoacms.roles.v1', serializeRolesManifest(roles) as unknown as JsonValue, testSigningKey))
    memory.set(ROLES_PATH, validRoles)
    memory.set(USERS_PATH, NOT_AN_ENVELOPE)
    unavailable.add(AGENTS_PATH)

    const { source } = await loadAuthorizationSource()

    expect(source).toMatchObject({ available: true, declarationsOnly: true })
    if (!source.available) throw new Error('expected available source')
    expect(source.roles.map(role => role.name)).not.toContain('Editor')
  })
})

describe('a storage outage reading the manifests', () => {
  const ROLES_PATH = '.genoacms/security/roles.json'
  const USERS_PATH = '.genoacms/security/users.json'
  const DECLARED_ADMINISTRATOR = 'array:cc0Xb1senAPCfF7oKfErZjXSeT03'
  const STORED_USER = 'array:stored-user'

  beforeEach(() => {
    memory.clear()
    clearDeclarations()
    unavailable.clear()
    readOutages.clear()
    uploads.length = 0
    memory.set(USERS_PATH, JSON.stringify(sign('genoacms.users.v1', { users: { [STORED_USER]: { email: 'stored@example.com', roles: ['Editor'] } } }, testSigningKey)))
    readOutages.add(ROLES_PATH)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  it('ACCESS.MANIFEST-2, ACCESS.MANIFEST-3, ACCESS.DECLARATION-3: a storage outage reading roles.json does not create an empty manifest and falls back to Tier-1 declarations in resolvePrincipal while propagating from loadAuthorizationSource', async () => {
    const administrator = await resolvePrincipal(DECLARED_ADMINISTRATOR)
    const stored = await resolvePrincipal(STORED_USER)

    expect(uploads).toEqual([])
    expect(memory.has(ROLES_PATH)).toBe(false)
    expect(administrator).toMatchObject({ known: true, outage: true })
    expect(administrator.context.grants).toContainEqual({ permission: '*', resource: '*' })
    expect(administrator.warnings[0]).toMatch(/^stored-authorization-unavailable: storage\/outage: .*\. Only Tier-1 declarations are in effect\.$/)
    expect(stored).toMatchObject({ known: false, outage: true })
    expect(memory.reads(USERS_PATH)).toBe(0)
    await expect(loadAuthorizationSource()).rejects.toThrow('storage/outage')
  })

  it('ACCESS.MANIFEST-2: a manifest that is absent is created signed and resolves without outage', async () => {
    readOutages.clear()
    memory.clear()

    const administrator = await resolvePrincipal(DECLARED_ADMINISTRATOR)

    expect(administrator.outage).toBeUndefined()
    expect(uploads).toContain(ROLES_PATH)
    expect(memory.json(ROLES_PATH)).toMatchObject({ type: 'genoacms.roles.v1' })
  })

  it('ACCESS.DECLARATION-3: a fault in the declarations is not an outage and still propagates', async () => {
    const { declared } = await import('#lib/script/testing/host.js')
    declared.roles.Broken = [{ permission: 'not-a-permission', resource: '*' }]

    await expect(resolvePrincipal(DECLARED_ADMINISTRATOR)).rejects.toThrow(/security\/invalid-declarations/)
  })
})

describe('a manifest refused to an administrator', () => {
  const ROLES_PATH = '.genoacms/security/roles.json'
  const USERS_PATH = '.genoacms/security/users.json'
  const signedUsers = (users: JsonValue): string => JSON.stringify(sign('genoacms.users.v1', { users }, testSigningKey))
  let lines: string[]

  const load = async () => {
    const { loadAdministrationState } = await import('./administration.server')
    return await loadAdministrationState()
  }

  beforeEach(() => {
    memory.clear()
    clearDeclarations()
    unavailable.clear()
    readOutages.clear()
    memory.set(ROLES_PATH, JSON.stringify(sign('genoacms.roles.v1', serializeRolesManifest(roles) as unknown as JsonValue, testSigningKey)))
    memory.set(USERS_PATH, signedUsers({}))
    lines = captureConsole()
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('ACCESS.CHANGE-1: a manifest that cannot be read is refused, and its cause logged', async () => {
    const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
    const real = memoryProviders.getObject
    vi.spyOn(memoryProviders, 'getObject').mockImplementation(async reference => {
      if (reference.name === ROLES_PATH) throw new Error('storage unreachable')
      return await real(reference)
    })

    expect(await load()).toEqual({ ok: false, reason: `manifest/unreadable: ${ROLES_PATH}` })
    expect(lines).toEqual([`[genoacms:authorization] manifest/unreadable: ${ROLES_PATH}: storage unreachable`])
  })

  it.each([
    { name: 'no JSON', text: 'not json', reason: `manifest/not-json: ${USERS_PATH}` },
    { name: 'not signed', text: JSON.stringify({ users: {} }), reason: `manifest/unverified: ${USERS_PATH}: ` },
    { name: 'an invalid payload', text: signedUsers({ u1: { email: 'u1@example.com', roles: [] } }), reason: `manifest/invalid: ${USERS_PATH}: ` }
  ])('ACCESS.CHANGE-1: a damaged manifest is refused, and the reason logged: $name', async ({ text, reason }) => {
    memory.set(USERS_PATH, text)

    const result = await load()

    if (result.ok) throw new Error('expected a refusal')
    expect(result.reason.startsWith(reason), result.reason).toBe(true)
    expect(lines).toEqual([`[genoacms:authorization] ${result.reason}`])
    expect(memory.text(USERS_PATH)).toBe(text)
  })
})

describe('a users.json manifest with bare subjects', () => {
  const ROLES_PATH = '.genoacms/security/roles.json'
  const USERS_PATH = '.genoacms/security/users.json'
  const DECLARED_ADMINISTRATOR = 'array:cc0Xb1senAPCfF7oKfErZjXSeT03'
  const invalidReason = 'users-manifest-invalid-principal-key: u1'
  let earlierText: string

  beforeEach(() => {
    memory.clear()
    clearDeclarations()
    unavailable.clear()
    readOutages.clear()
    uploads.length = 0
    earlierText = JSON.stringify(sign('genoacms.users.v1', { users: { u1: { email: 'u1@example.com', roles: [] } } }, testSigningKey))
    memory.set(ROLES_PATH, JSON.stringify(sign('genoacms.roles.v1', serializeRolesManifest(roles) as unknown as JsonValue, testSigningKey)))
    memory.set(USERS_PATH, earlierText)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  it('ACCESS.MANIFEST-1, ACCESS.MANIFEST-3, ACCESS.DECLARATION-3, ACCESS.CHANGE-1: a users.json manifest with bare subjects is rejected as invalid, quarantined on resolution, and refused in administration', async () => {
    const { loadAdministrationState } = await import('./administration.server')
    expect(await loadAdministrationState()).toEqual({ ok: false, reason: `manifest/invalid: ${USERS_PATH}: ${invalidReason}` })
    expect(memory.text(USERS_PATH)).toBe(earlierText)

    const administrator = await resolvePrincipal(DECLARED_ADMINISTRATOR)

    expect(administrator.known).toBe(true)
    expect(administrator.context.fromDeclarationsOnly).toBe(true)
    expect(administrator.warnings[0]).toContain(invalidReason)
    expect(uploads.some(path => path.includes('rejected/users-'))).toBe(true)
    expect(memory.json(USERS_PATH)).toMatchObject({ type: 'genoacms.users.v1', payload: { users: {} } })
  })
})

describe('a signed manifest end to end', () => {
  it('verifies and parses back to the roles that were written', () => {
    const stored = JSON.parse(JSON.stringify(signedRoles(signer)))
    const result = readManifest(stored, registryWith(signer))
    expect(result).toEqual({ ok: true, value: roles })
  })

  it('still verifies after the signing key is superseded by a rotation', () => {
    // Rotation must not invalidate manifests already written.
    const stored = JSON.parse(JSON.stringify(signedRoles(signer)))
    const rotated = withRotatedKey(registryWith(signer), entryOf(successor, 2_000), 2_000)
    expect(readManifest(stored, rotated).ok).toBe(true)
  })

  it('stops verifying once that key is revoked', () => {
    // And revocation must invalidate them, which is the whole difference between the two states.
    const stored = JSON.parse(JSON.stringify(signedRoles(signer)))
    const rotated = withRotatedKey(registryWith(signer), entryOf(successor, 2_000), 2_000)
    const revoked = withRevokedKey(rotated, signer.keyId, 3_000)
    expect(readManifest(stored, revoked))
      .toMatchObject({ ok: false, reason: expect.stringContaining('unknown or revoked') })
  })

  it('rejects a payload edited after signing', () => {
    const stored = JSON.parse(JSON.stringify(signedRoles(signer)))
    stored.payload.roles.Editor = [{ permission: '*', resource: '*' }]
    expect(readManifest(stored, registryWith(signer)).ok).toBe(false)
  })

  it('rejects a manifest signed by a key the registry never listed', () => {
    const stored = JSON.parse(JSON.stringify(signedRoles(successor)))
    expect(readManifest(stored, registryWith(signer)))
      .toMatchObject({ ok: false, reason: expect.stringContaining('unknown or revoked') })
  })

  it('rejects a bare unsigned manifest, which is no longer a form that exists', () => {
    expect(readManifest(serializeRolesManifest(roles), registryWith(signer)))
      .toMatchObject({ ok: false, reason: 'not an envelope' })
  })

  it('rejects an envelope whose declared type is another document', () => {
    const stored = JSON.parse(JSON.stringify(signedRoles(signer)))
    stored.type = 'genoacms.users.v1'
    expect(readManifest(stored, registryWith(signer)).ok).toBe(false)
  })

  it('round-trips an empty manifest, which is what first start writes', () => {
    const empty = sign('genoacms.roles.v1', { roles: {} }, {
      alg: SUBORDINATE_ALGORITHM, keyId: signer.keyId, secretKey: signer.keypair.secretKey
    })
    const stored = JSON.parse(JSON.stringify(empty))
    expect(readManifest(stored, registryWith(signer))).toEqual({ ok: true, value: [] })
  })
})
