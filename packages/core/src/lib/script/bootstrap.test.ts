import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'

/**
 * Drives the real bootstrap with storage and secrets replaced by in-memory stubs.
 *
 * The point is the **wiring**: that starting a fresh instance actually produces a root key, a
 * registry and signed manifests. That claim was previously made by the specification and not by the
 * code, and nothing in a type-check or a unit test of the parts would have caught the difference.
 */

const objects = new Map<string, string>()
const secrets = new Map<string, string>()

vi.mock('#lib/script/secrets/providers.server.js', () => ({
  getSecret: async (key: string) => secrets.get(key),
  setSecret: async (key: string, value: string) => { secrets.set(key, value); return true },
  deleteSecret: async (key: string) => secrets.delete(key),
  setSecretIfAbsent: async (key: string, value: string) => {
    if (secrets.has(key)) return false
    secrets.set(key, value)
    return true
  },
  getOrClaimSecret: async (key: string, generate: () => string) => {
    const existing = secrets.get(key)
    if (existing !== undefined) return { value: existing, claimed: false }
    const value = generate()
    secrets.set(key, value)
    return { value, claimed: true }
  }
}))

vi.mock('#lib/script/storage/storage.server.js', () => {
  const notFound = (name: string): never => { throw Object.assign(new Error(`no such object: ${name}`), { name: 'ObjectNotFoundError' }) }
  return {
    defaultBucketId: 'test-bucket',
    getObject: async ({ name }: { name: string }) => {
      const text = objects.get(name)
      if (text === undefined) notFound(name)
      return { data: text, version: `v${text?.length ?? 0}` }
    },
    uploadObject: async ({ name }: { name: string }, data: string) => { objects.set(name, data) },
    getInternalObjectStringVersioned: async (path: string) => {
      const text = objects.get(path)
      if (text === undefined) notFound(path)
      return { text, version: `v${text?.length ?? 0}` }
    },
    uploadInternalObjectJSON: async (path: string, data: unknown) => {
      objects.set(path, JSON.stringify(data))
    }
  }
})

vi.mock('#lib/script/utils.server.js', () => ({
  streamToString: async (data: string) => data
}))

const declaredRoles: { value: unknown } = { value: undefined }
const declaredPasskeys: { value: unknown } = { value: undefined }

vi.mock('#lib/script/host.server.js', async () => {
  const { authorizationFor } = await import('../../../genoa.config/authorization')
  const { security } = await import('../../../genoa.config/security')
  return {
    host: {
      get authorization () { return { ...authorizationFor('array'), roles: declaredRoles.value, assignments: {} } },
      security,
      get passkeys () { return declaredPasskeys.value },
      defaultBucket: 'test-bucket'
    }
  }
})

const registryPath = '.genoacms/keys/public.json'
const policyPath = '.genoacms/security/policy.json'
const rolesPath = '.genoacms/security/roles.json'
const usersPath = '.genoacms/security/users.json'

const runBootstrap = async (): Promise<void> => {
  const { ensureInstanceInitialized } = await import('./bootstrap.server')
  await ensureInstanceInitialized()
}

const freshState = (): void => {
  objects.clear()
  secrets.clear()
  vi.resetModules()
  // A spy set by one case would otherwise persist into the next, which is how the rotation cases
  // first failed with "bucket unreachable".
  vi.restoreAllMocks()
}

/**
 * Bootstrapping signs several documents, and an SLH-DSA signature costs about a second. Running it
 * once and asserting against the result keeps the file from sitting at the edge of the default
 * timeout, where it fails intermittently rather than usefully.
 */
describe('bootstrapping a fresh instance', () => {
  beforeAll(async () => {
    freshState()
    await runBootstrap()
  }, 60_000)

  it('creates the root key seed', async () => {
    expect(secrets.get('GENOACMS_ROOT_KEY_SEED')).toBeDefined()
  })

  it('creates the key registry', async () => {
    expect(objects.has(registryPath)).toBe(true)
  })

  it('creates both authorization manifests, signed and empty', async () => {
    // The thing that was missing: a fresh instance had none of these, and nothing said so.
    expect(objects.has(rolesPath)).toBe(true)
    expect(objects.has(usersPath)).toBe(true)

    const roles = JSON.parse(objects.get(rolesPath) as string)
    expect(roles).toMatchObject({ type: 'genoacms.roles.v1', payload: { roles: {} } })
    expect(typeof roles.signature).toBe('string')

    const users = JSON.parse(objects.get(usersPath) as string)
    expect(users).toMatchObject({ type: 'genoacms.users.v1', payload: { users: {} } })
  })

  it('signs the manifests with the registry\'s current subordinate key', async () => {
    const registry = JSON.parse(objects.get(registryPath) as string)
    const roles = JSON.parse(objects.get(rolesPath) as string)
    expect(roles.keyId).toBe(registry.payload.current)
  })

  it('stores a seed for that subordinate key', async () => {
    const registry = JSON.parse(objects.get(registryPath) as string)
    expect(secrets.has(`GENOACMS_SUBORDINATE_KEY_SEED_${registry.payload.current}`)).toBe(true)
  })

  it('records the registry sequence high-water mark outside the bucket', async () => {
    expect(secrets.get('GENOACMS_KEY_REGISTRY_SEQUENCE')).toBe('1')
  })

  it('creates the security policy document from the Tier-1 default', async () => {
    expect(objects.has(policyPath)).toBe(true)
    const stored = JSON.parse(objects.get(policyPath) as string)
    expect(stored).toMatchObject({
      type: 'genoacms.securityPolicy.v2',
      payload: { subordinateKeyRotationDays: 90, maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 }
    })
  })

  it('signs the policy with the root, not with a subordinate key', async () => {
    // The policy governs the subordinate keys — when they rotate, and later what ceilings constrain
    // the code they sign. A subordinate signing it could rewrite the rule that retires it.
    const policy = JSON.parse(objects.get(policyPath) as string)
    const registry = JSON.parse(objects.get(registryPath) as string)
    expect(policy.alg).toBe('SLH-DSA-SHA2-128s')
    expect(policy.keyId).toBe(registry.keyId)
    expect(policy.keyId).not.toBe(registry.payload.current)
  })

  it('completes without recursing, since a root-signed policy needs no subordinate key', async () => {
    // Deciding whether to rotate reads the policy; writing it with a subordinate key would have
    // required the very decision being made.
    expect(objects.has(policyPath)).toBe(true)
    expect(objects.has(registryPath)).toBe(true)
  })
})

describe('re-running bootstrap', () => {
  beforeEach(freshState)

  it('is idempotent — a restart changes nothing', async () => {
    await runBootstrap()
    const first = new Map(objects)
    const firstSeed = secrets.get('GENOACMS_ROOT_KEY_SEED')

    vi.resetModules()
    await runBootstrap()

    expect(secrets.get('GENOACMS_ROOT_KEY_SEED')).toBe(firstSeed)
    expect(objects.get(registryPath)).toBe(first.get(registryPath))
    expect(objects.get(rolesPath)).toBe(first.get(rolesPath))
  }, 30_000)

  it('does not reject when storage is unreachable, so the seed admin can still sign in', async () => {
    const { ensureInstanceInitialized } = await import('./bootstrap.server')
    const storage = await import('#lib/script/storage/storage.server.js')
    vi.spyOn(storage, 'uploadInternalObjectJSON').mockRejectedValue(new Error('bucket unreachable'))

    await expect(ensureInstanceInitialized()).resolves.toBeUndefined()
  }, 30_000)
})

describe('rotating the root trust anchor', () => {
  interface StoredRegistry { keyId: string, payload: { current: string, sequence: number } }
  let before: { rootSeed?: string, registry: StoredRegistry, roles: string }
  let result: { keyId: string, publicKey: string, subordinateKeyId: string, sequence: number }

  // Bootstrap and rotate are several root signatures at ~1.2s each; done once for all of the
  // assertions below rather than per case.
  beforeAll(async () => {
    freshState()
    await runBootstrap()
    before = {
      rootSeed: secrets.get('GENOACMS_ROOT_KEY_SEED'),
      registry: JSON.parse(objects.get(registryPath) as string),
      roles: objects.get(rolesPath) as string
    }
    const { rotateRootKey } = await import('./signing/rootRotation.server')
    result = await rotateRootKey()
  }, 60_000)

  it('replaces the stored root seed', async () => {
    expect(secrets.get('GENOACMS_ROOT_KEY_SEED')).not.toBe(before.rootSeed)
  })

  it('reports a 32 byte public key for consumers to embed', async () => {
    expect(Buffer.from(result.publicKey, 'base64')).toHaveLength(32)
  })

  it('re-signs the registry under the new root', async () => {
    const after = JSON.parse(objects.get(registryPath) as string)
    expect(after.keyId).toBe(result.keyId)
    expect(after.keyId).not.toBe(before.registry.keyId)
  })

  it('discards the previous subordinate keys', async () => {
    // A compromised root could have signed a registry naming keys the adversary controls, and once
    // the anchor that vouched for them is untrusted nothing tells those from the legitimate ones.
    const after = JSON.parse(objects.get(registryPath) as string)
    expect(after.payload.keys).toHaveLength(1)
    expect(after.payload.current).toBe(result.subordinateKeyId)
    expect(after.payload.keys.map((k: { keyId: string }) => k.keyId))
      .not.toContain(before.registry.payload.current)
  })

  it('re-signs the security policy, which is also root-signed', async () => {
    const policy = JSON.parse(objects.get(policyPath) as string)
    expect(policy.keyId).toBe(result.keyId)
  })

  it('SIGNING.POLICY-4: root rotation writes the configured policy under the new root at the policy mark plus 1', async () => {
    const policy = JSON.parse(objects.get(policyPath) as string)
    expect(policy).toMatchObject({
      type: 'genoacms.securityPolicy.v2',
      keyId: result.keyId,
      payload: { sequence: 2, subordinateKeyRotationDays: 90, maxDepth: 100 }
    })
    expect(secrets.get('GENOACMS_SECURITY_POLICY_SEQUENCE')).toBe('2')
  })

  it('continues the sequence from the high-water mark, not from the old registry', async () => {
    // After the root changes the old registry cannot be verified, so its sequence may not be
    // believed. Continuing from the mark preserves rollback detection across the rotation.
    expect(result.sequence).toBeGreaterThan(before.registry.payload.sequence)
    expect(secrets.get('GENOACMS_KEY_REGISTRY_SEQUENCE')).toBe(String(result.sequence))
  })

  it('leaves the manifests unverifiable, which is the stated cost', async () => {
    // The manifest bytes are untouched by rotation itself...
    expect(objects.get(rolesPath)).toBe(before.roles)
    // ...but they are signed by a key the new registry no longer lists.
    const roles = JSON.parse(objects.get(rolesPath) as string)
    const registry = JSON.parse(objects.get(registryPath) as string)
    expect(registry.payload.keys.map((k: { keyId: string }) => k.keyId)).not.toContain(roles.keyId)
  })
})

describe('rotating the root with passkeys', () => {
  const passkeysPath = '.genoacms/security/passkeys.json'
  const passkeysMark = 'GENOACMS_PASSKEYS_SEQUENCE'

  const storeOldPasskeys = async (): Promise<void> => {
    const { passkeySigned } = await import('./testing/keyManifests')
    const people = { ada: { passkeys: [] } }
    objects.set(passkeysPath, JSON.stringify(passkeySigned({ sequence: 9, endedAt: 0, people })))
    secrets.set(passkeysMark, '3')
  }

  const rotate = async () => {
    const { rotateRootKey } = await import('./signing/rootRotation.server')
    return await rotateRootKey()
  }

  const useThePasskeyKey = async (): Promise<void> => {
    const { changePasskeys } = await import('./passkeys/store.server')
    await changePasskeys(document => document)
  }

  const storedSeed = async (): Promise<string> => {
    const { ROOT_SEED_SECRET } = await import('./testing/keyManifests')
    return secrets.get(ROOT_SEED_SECRET) as string
  }

  const verifiedUnder = async (encodedSeed: string, envelope: unknown) => {
    const { passkeyKeypairOf } = await import('./testing/keyManifests')
    const { verify } = await import('./signing/envelope')
    const { publicKey } = passkeyKeypairOf(new Uint8Array(Buffer.from(encodedSeed, 'base64')))
    return verify(envelope, 'genoacms.passkeys.v1' as never, { alg: 'ML-DSA-65', publicKey })
  }

  beforeEach(async () => {
    freshState()
    declaredPasskeys.value = { origin: 'https://cms.example.com' }
    await runBootstrap()
  }, 60_000)

  afterAll(() => { declaredPasskeys.value = undefined })

  it('PASSKEYS.KEY-15, SIGNING.POLICY-4: rotating the root replaces the passkey document, signed by the passkey key of the new root', async () => {
    await useThePasskeyKey()
    const oldSeed = await storedSeed()
    await storeOldPasskeys()
    const storage = await import('#lib/script/storage/storage.server.js')
    const uploaded = vi.spyOn(storage, 'uploadInternalObjectJSON')
    const before = Date.now()

    const result = await rotate()

    const after = Date.now()
    const stored = JSON.parse(objects.get(passkeysPath) as string)
    expect(await verifiedUnder(await storedSeed(), stored))
      .toEqual({ valid: true, payload: { sequence: 4, endedAt: expect.any(Number), people: {} } })
    expect(await verifiedUnder(oldSeed, stored)).toMatchObject({ valid: false })
    expect(secrets.get(passkeysMark)).toBe('4')
    expect(result.passkeys).toBe('reset')
    expect(stored.payload.endedAt).toBeGreaterThanOrEqual(before + 10_000)
    expect(stored.payload.endedAt).toBeLessThanOrEqual(after + 10_000)
    const conditions = uploaded.mock.calls.filter(([path]) => path === passkeysPath).map(([, , condition]) => condition ?? {})
    expect(conditions).toEqual([{}])
  }, 60_000)

  it('PASSKEYS.KEY-15: a rotation replaces the document whatever the mark holds', async () => {
    await storeOldPasskeys()
    secrets.set(passkeysMark, 'x')

    const result = await rotate()

    expect(JSON.parse(objects.get(passkeysPath) as string).payload).toMatchObject({ sequence: 1, people: {} })
    expect(secrets.get(passkeysMark)).toBe('1')
    expect(result.passkeys).toBe('reset')
  }, 60_000)

  it('PASSKEYS.KEY-15: a reset that fails does not fail the rotation', async () => {
    const storage = await import('#lib/script/storage/storage.server.js')
    const upload = storage.uploadInternalObjectJSON
    vi.spyOn(storage, 'uploadInternalObjectJSON').mockImplementation(async (...args) => {
      if (args[0] === passkeysPath) throw new Error('bucket refuses')
      return await upload(...args)
    })

    const result = await rotate()

    expect(Buffer.from(result.publicKey, 'base64')).toHaveLength(32)
    expect(result.passkeys).toBe('failed')
    expect(objects.has(passkeysPath)).toBe(false)
  }, 60_000)

  it('PASSKEYS.KEY-15: without the stanza a rotation leaves the passkeys alone', async () => {
    declaredPasskeys.value = undefined

    const result = await rotate()

    expect(objects.has(passkeysPath)).toBe(false)
    expect(result.passkeys).toBe('none')
  }, 60_000)
})

describe('Tier-1 role declarations', () => {
  beforeEach(() => {
    freshState()
    declaredRoles.value = undefined
  })

  const rolesPayload = (): Record<string, unknown> =>
    JSON.parse(objects.get(rolesPath) as string).payload.roles

  it('creates an empty roles manifest when nothing is declared', async () => {
    await runBootstrap()
    expect(rolesPayload()).toEqual({})
  }, 30_000)

  it('are never written into the manifest', async () => {
    // Declarations are merged when authorization is read, not persisted. Writing
    // them would leave a copy behind that survived deleting the declaration — and revoking access
    // by deleting a line from genoa.config is the behavior that depends on this.
    declaredRoles.value = { Editor: [{ permission: 'compositions:content_edit', resource: '*' }] }
    await runBootstrap()
    expect(rolesPayload()).toEqual({})
  }, 30_000)

  it('are in effect anyway, because resolution merges them', async () => {
    // The other direction: absent from storage must not mean absent from authority, or the
    // declaration would be decorative.
    declaredRoles.value = { Editor: [{ permission: 'compositions:content_edit', resource: '*' }] }
    await runBootstrap()

    const { loadAuthorizationSource } = await import('./authorization/resolution.server')
    const { source } = await loadAuthorizationSource()

    expect(source.available).toBe(true)
    if (!source.available) throw new Error('unreachable')
    expect(source.roles.map(role => role.name)).toEqual(['Editor'])
  }, 30_000)

  it('signs the empty manifest it creates like any other', async () => {
    declaredRoles.value = { Editor: [{ permission: 'compositions:publish', resource: '*' }] }
    await runBootstrap()
    const stored = JSON.parse(objects.get(rolesPath) as string)
    expect(stored.type).toBe('genoacms.roles.v1')
    expect(typeof stored.signature).toBe('string')
  }, 30_000)

  /** Re-signs roles.json properly, as the configuration service will once it exists. */
  const rewriteRolesValidly = async (roles: Record<string, unknown>): Promise<void> => {
    const { getAlgorithm, SUBORDINATE_ALGORITHM } = await import('./signing/algorithms')
    const { sign, fromBase64 } = await import('./signing/envelope')
    const registry = JSON.parse(objects.get(registryPath) as string)
    const keyId = registry.payload.current as string
    const seed = fromBase64(secrets.get(`GENOACMS_SUBORDINATE_KEY_SEED_${keyId}`) as string)
    const keypair = getAlgorithm(SUBORDINATE_ALGORITHM).generateKeypair(seed)
    const envelope = sign('genoacms.roles.v1', { roles } as never, {
      alg: SUBORDINATE_ALGORITHM, keyId, secretKey: keypair.secretKey
    })
    objects.set(rolesPath, JSON.stringify(envelope))
  }

  it('leaves runtime-created roles in the manifest untouched', async () => {
    // Declarations and stored roles coexist: Tier 1 is a floor, not a ceiling. The rewrite has to
    // be properly signed — an edited payload would simply be rejected, which would make this pass
    // for the wrong reason.
    declaredRoles.value = { Editor: [{ permission: 'compositions:publish', resource: '*' }] }
    await runBootstrap()
    await rewriteRolesValidly({ Runtime: [{ permission: 'compositions:delete', resource: '*' }] })

    vi.resetModules()
    await runBootstrap()

    expect(JSON.parse(objects.get(rolesPath) as string).payload.roles)
      .toEqual({ Runtime: [{ permission: 'compositions:delete', resource: '*' }] })
  }, 30_000)

  it('does not reseed configured roles when a manifest is rejected', async () => {
    // Replacement is recovery and must grant nothing. Restoring configured roles at the moment
    // tampering is detected would hand back permissions exactly when least should be assumed.
    declaredRoles.value = { Editor: [{ permission: 'compositions:publish', resource: '*' }] }
    await runBootstrap()

    const tampered = JSON.parse(objects.get(rolesPath) as string)
    tampered.payload.roles = { Sneaky: [{ permission: '*', resource: '*' }] }
    objects.set(rolesPath, JSON.stringify(tampered))

    vi.resetModules()
    const { loadAuthorizationSource } = await import('./authorization/resolution.server')
    await loadAuthorizationSource()

    expect(JSON.parse(objects.get(rolesPath) as string).payload.roles).toEqual({})
  }, 30_000)

  it('fails on a malformed declaration rather than ignoring it', async () => {
    // Silently skipping would leave an instance with fewer permissions than its configuration
    // describes, and nothing to say so.
    declaredRoles.value = { Editor: [{ permission: 'not:a:permission', resource: '*' }] }
    const { loadAuthorizationSource } = await import('./authorization/resolution.server')
    await expect(loadAuthorizationSource()).rejects.toThrow(/security\/invalid-declarations/)
  }, 30_000)
})
