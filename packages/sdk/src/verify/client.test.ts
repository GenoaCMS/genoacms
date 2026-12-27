import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { slh_dsa_sha2_128s as rootScheme } from '@noble/post-quantum/slh-dsa.js'
import { ml_dsa65 as subordinateScheme } from '@noble/post-quantum/ml-dsa.js'
import { Verifier, UnreachableError, REGISTRY_PATH, httpSource } from './index.js'
import * as publicEntry from './index.js'
import { digest, type JsonValue } from './canonical.js'
import { deriveKeyId } from './registry.js'
import * as keys from '../../test/keyManifests.js'
import { pastRefreshWait } from '../../test/timers.js'

/**
 * The verifier, against real signatures.
 *
 * Nothing here is mocked but the network. Real SLH-DSA and ML-DSA keypairs sign real envelopes, and
 * the verifier is asked to accept and to refuse them — so what is asserted is that a document this
 * SDK accepts is one that was genuinely signed, rather than that the right functions were called.
 *
 * The envelopes are built here rather than imported from the CMS. That is the point of the whole
 * package: a verifier built on the signer's own code agrees with it whatever either of them does.
 */

const toBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

const root = rootScheme.keygen(new Uint8Array(rootScheme.lengths.seed).fill(1))
const subordinate = subordinateScheme.keygen(new Uint8Array(subordinateScheme.lengths.seed).fill(2))
const other = subordinateScheme.keygen(new Uint8Array(subordinateScheme.lengths.seed).fill(3))

const subordinateId = deriveKeyId(subordinate.publicKey)
const otherId = deriveKeyId(other.publicKey)

/** Signs an envelope exactly as the specification says one is signed. */
const sign = (
  alg: string,
  keyId: string,
  type: string,
  payload: JsonValue,
  secretKey: Uint8Array,
  scheme: { sign: (msg: Uint8Array, key: Uint8Array) => Uint8Array }
) => ({
  alg,
  keyId,
  type,
  payload,
  signature: toBase64(scheme.sign(digest({ alg, keyId, type, payload }), secretKey))
})

const rootKeyId = deriveKeyId(root.publicKey)

const registryPayload = (overrides: Record<string, unknown> = {}): JsonValue => ({
  sequence: 3,
  current: subordinateId,
  keys: [
    {
      keyId: subordinateId,
      alg: 'ML-DSA-65',
      digest: keys.digestOf(subordinate.publicKey),
      createdAt: 1_700_000_000_000
    }
  ],
  ...overrides
} as JsonValue)

const signedRegistries = new Map<string, ReturnType<typeof sign>>()

const signedRegistry = (payload: JsonValue = registryPayload()) => {
  const key = JSON.stringify(payload)
  if (!signedRegistries.has(key)) {
    signedRegistries.set(key, sign('SLH-DSA-SHA2-128s', rootKeyId, 'genoacms.keyRegistry.v2', payload, root.secretKey, rootScheme))
  }
  return structuredClone(signedRegistries.get(key)!)
}

let served: Record<string, unknown>

/** A `Source` over an in-memory bucket. Absent is `undefined`, exactly as the contract says. */
const verifier = (): Verifier => new Verifier({
  rootPublicKey: root.publicKey,
  source: {
    read: async (path) => path in served ? JSON.stringify(served[path]) : undefined
  }
})

beforeEach(() => {
  served = {
    [REGISTRY_PATH]: signedRegistry(),
    [keys.keyFilePathOf(subordinateId)]: keys.keyFileOf(subordinate),
    [keys.keyFilePathOf(otherId)]: keys.keyFileOf(other)
  }
})

describe('loading the registry', () => {
  it('accepts one the root signed', async () => {
    const verdict = await verifier().loadRegistry()

    expect(verdict).toMatchObject({ valid: true })
    expect(verdict.valid && verdict.value.current).toBe(subordinateId)
    expect(verdict.valid && verdict.value.sequence).toBe(3)
  })

  it('refuses one signed by anything but the root', async () => {
    // The registry is what makes every other key resolvable, so it cannot be resolved through the
    // thing it defines. Verifying against the anchor is what makes the chain terminate.
    const impostor = keys.rootKeypair(9)
    served[REGISTRY_PATH] = sign(
      'SLH-DSA-SHA2-128s', rootKeyId, 'genoacms.keyRegistry.v2',
      registryPayload(), impostor.secretKey, rootScheme
    )

    expect(await verifier().loadRegistry())
      .toMatchObject({ valid: false, reason: 'envelope-signature-invalid' })
  })

  it('refuses an entry whose id does not derive from its own key', async () => {
    // What stops a tampered registry publishing an attacker's key under an id documents already name.
    served[REGISTRY_PATH] = signedRegistry(registryPayload({
      current: subordinateId,
      keys: [{
        keyId: subordinateId,
        alg: 'ML-DSA-65',
        digest: keys.digestOf(other.publicKey),
        createdAt: 1
      }]
    }))

    expect(await verifier().loadRegistry())
      .toMatchObject({ valid: false, reason: expect.stringContaining('digest-mismatch') })
  })

  it('refuses the whole registry when one entry is bad', async () => {
    // Keeping the entries that happen to validate would let whoever corrupted one choose which keys
    // survive.
    served[REGISTRY_PATH] = signedRegistry(registryPayload({
      keys: [
        { keyId: subordinateId, alg: 'ML-DSA-65', digest: keys.digestOf(subordinate.publicKey), createdAt: 1 },
        { keyId: 'deadbeefdeadbeef', alg: 'ML-DSA-65', digest: keys.digestOf(other.publicKey), createdAt: 1 }
      ]
    }))

    expect(await verifier().loadRegistry()).toMatchObject({ valid: false })
  })

  it('refuses a duplicated key id', async () => {
    const entry = { keyId: subordinateId, alg: 'ML-DSA-65', digest: keys.digestOf(subordinate.publicKey), createdAt: 1 }
    served[REGISTRY_PATH] = signedRegistry(registryPayload({ keys: [entry, entry] }))

    expect(await verifier().loadRegistry())
      .toMatchObject({ valid: false, reason: expect.stringContaining('duplicate-key-id') })
  })

  it('refuses a current key that is not listed', async () => {
    served[REGISTRY_PATH] = signedRegistry(registryPayload({ current: otherId }))

    expect(await verifier().loadRegistry())
      .toMatchObject({ valid: false, reason: expect.stringContaining('current-not-listed') })
  })

  it.each([
    ['zero', 0],
    ['negative', -1],
    ['fractional', 1.5]
  ])('refuses a %s sequence', async (_name, sequence) => {
    served[REGISTRY_PATH] = signedRegistry(registryPayload({ sequence }))

    expect(await verifier().loadRegistry())
      .toMatchObject({ valid: false, reason: expect.stringContaining('sequence') })
  })
})

describe('rollback', () => {
  it('refuses a registry older than one already seen', async () => {
    // A signature says a document came from the instance, not when. An older registry replays a
    // valid signature and undoes whatever the newer one recorded — a revocation, above all.
    const client = verifier()
    await client.loadRegistry()

    served[REGISTRY_PATH] = signedRegistry(registryPayload({ sequence: 2 }))

    // Asserted on `reason`, the machine-readable code, rather than on the sentence: the message
    // names the sequences and is meant to be read, the reason is what a caller branches on.
    expect(await client.loadRegistry())
      .toMatchObject({ valid: false, reason: expect.stringContaining('registry-rollback') })
  })

  it('accepts a newer one', async () => {
    const client = verifier()
    await client.loadRegistry()

    served[REGISTRY_PATH] = signedRegistry(registryPayload({ sequence: 4 }))

    const verdict = await client.loadRegistry()
    expect(verdict.valid && verdict.value.sequence).toBe(4)
  })

  it('holds only within one verifier, as the specification asks it to say', async () => {
    const client = verifier()
    await client.loadRegistry()
    served[REGISTRY_PATH] = signedRegistry(registryPayload({ sequence: 2 }))

    // A fresh verifier is a fresh page load: no high-water mark, so no protection. Asserted rather
    // than left implicit, because it is the limit of what this implementation claims.
    const verdict = await verifier().loadRegistry()
    expect(verdict.valid && verdict.value.sequence).toBe(2)
  })
})

describe('verifying a document', () => {
  const document = (payload: JsonValue = { hello: 'world' }, keyId = subordinateId, secret = subordinate.secretKey) =>
    sign('ML-DSA-65', keyId, 'genoacms.compositionTree.v1', payload, secret, subordinateScheme)

  it('accepts one signed by a key the registry lists', async () => {
    expect(await verifier().verifyDocument(document(), 'genoacms.compositionTree.v1'))
      .toEqual({ valid: true, value: { hello: 'world' } })
  })

  it('refuses one whose payload was edited after signing', async () => {
    const envelope = { ...document(), payload: { hello: 'tampered' } }

    expect(await verifier().verifyDocument(envelope, 'genoacms.compositionTree.v1'))
      .toMatchObject({ valid: false, reason: 'envelope-signature-invalid' })
  })

  it('refuses one presented as a different document type', async () => {
    // A distinct reason from a bad signature: the signature is genuine and the document is genuine,
    // the caller is simply being handed the wrong one.
    expect(await verifier().verifyDocument(document(), 'genoacms.roles.v1'))
      .toMatchObject({ valid: false, reason: expect.stringContaining('envelope-wrong-type') })
  })

  it('refuses one signed by a key the registry does not list', async () => await pastRefreshWait(async () => {
      expect(await verifier().verifyDocument(document({ hello: 'world' }, otherId, other.secretKey), 'genoacms.compositionTree.v1'))
        .toMatchObject({ valid: false, reason: expect.stringContaining('key-unresolvable') })
  }))

  it('refuses a revoked key, including for documents it signed before revocation', async () => {
    served[REGISTRY_PATH] = signedRegistry(registryPayload({
      current: otherId,
      keys: [
        { keyId: subordinateId, alg: 'ML-DSA-65', digest: keys.digestOf(subordinate.publicKey), createdAt: 1, revokedAt: 2 },
        { keyId: otherId, alg: 'ML-DSA-65', digest: keys.digestOf(other.publicKey), createdAt: 2 }
      ]
    }))

    expect(await verifier().verifyDocument(document(), 'genoacms.compositionTree.v1'))
      .toMatchObject({ valid: false, reason: expect.stringContaining('key-unresolvable') })
  })

  it('accepts a superseded key, whose signatures remain valid', async () => {
    // Refusing one would invalidate every document written before the last rotation.
    served[REGISTRY_PATH] = signedRegistry(registryPayload({
      current: otherId,
      keys: [
        { keyId: subordinateId, alg: 'ML-DSA-65', digest: keys.digestOf(subordinate.publicKey), createdAt: 1, supersededAt: 2 },
        { keyId: otherId, alg: 'ML-DSA-65', digest: keys.digestOf(other.publicKey), createdAt: 2 }
      ]
    }))

    expect(await verifier().verifyDocument(document(), 'genoacms.compositionTree.v1'))
      .toEqual({ valid: true, value: { hello: 'world' } })
  })

  it('refuses an algorithm it does not recognize, rather than defaulting', async () => {
    const envelope = { ...document(), alg: 'ML-DSA-44' }

    expect(await verifier().verifyDocument(envelope, 'genoacms.compositionTree.v1'))
      .toMatchObject({ valid: false, reason: 'not-an-envelope' })
  })
})

describe('fetching a composition tree', () => {
  const treePayload = {
    component: 'Page',
    type: 'dynamic',
    uid: 'component-1',
    publicationId: 'publication-1',
    data: { body: [{ component: 'Card', type: 'prebuilt', uid: 'component-2', publicationId: 'publication-2', data: {} }] }
  }

  const publish = (payload: JsonValue = treePayload as JsonValue) => {
    served['.genoacms/compositions/readables/home'] =
      sign('ML-DSA-65', subordinateId, 'genoacms.compositionTree.v1', payload, subordinate.secretKey, subordinateScheme)
  }

  it('SDK.READ-2: returns the tree when it verifies', async () => {
    publish()

    const verdict = await verifier().compositionTree('home')

    expect(verdict).toMatchObject({ valid: true })
    expect(verdict?.valid === true && verdict.value.component).toBe('Page')
  })

  it('SDK.READ-2: reports a composition that was never published as absent', async () => {
    // A different answer from one that failed to verify, and the caller has to be able to tell.
    expect(await verifier().compositionTree('never-built')).toBeUndefined()
  })

  it('SDK.READ-2: a tree signed under the type of before is refused', async () => {
    served['.genoacms/compositions/readables/home'] =
      sign('ML-DSA-65', subordinateId, 'genoacms.pageTree.v1', treePayload as JsonValue, subordinate.secretKey, subordinateScheme)

    expect(await verifier().compositionTree('home')).toEqual({
      valid: false,
      reason: 'envelope-wrong-type: expected genoacms.compositionTree.v1, found genoacms.pageTree.v1'
    })
  })

  it('SDK.READ-1, SDK.READ-2: a tree at the path of before is absent', async () => {
    served['.genoacms/pages/readables/home'] =
      sign('ML-DSA-65', subordinateId, 'genoacms.compositionTree.v1', treePayload as JsonValue, subordinate.secretKey, subordinateScheme)
    const { source, reads } = keys.recordingSource(served)
    const reading = new Verifier({ rootPublicKey: root.publicKey, source })

    expect(await reading.compositionTree('home')).toBeUndefined()
    expect(reads).not.toContain('.genoacms/pages/readables/home')
  })

  it('SDK.READ-2: refuses a tree whose node was repointed after signing', async () => {
    publish()
    const envelope = served['.genoacms/compositions/readables/home'] as { payload: Record<string, unknown> }
    served['.genoacms/compositions/readables/home'] =
      { ...envelope, payload: { ...envelope.payload, component: 'Attacker' } }

    // Asserted on the reason, not merely on the verdict: a tree that fell through the signature
    // check and then failed to parse is also `valid: false`, and the two must not be conflated.
    expect(await verifier().compositionTree('home'))
      .toMatchObject({ valid: false, reason: 'envelope-signature-invalid' })
  })

  it('SDK.READ-2: refuses a tree whose publication pin was rolled back after signing', async () => {
    publish()
    const envelope = served['.genoacms/compositions/readables/home'] as { payload: Record<string, unknown> }
    served['.genoacms/compositions/readables/home'] =
      { ...envelope, payload: { ...envelope.payload, publicationId: 'an-older-publication' } }

    expect(await verifier().compositionTree('home'))
      .toMatchObject({ valid: false, reason: 'envelope-signature-invalid' })
  })

  it('SDK.READ-2: refuses a malformed tree that is correctly signed', async () => {
    // A signature attests to the bytes, not to their shape. Whoever holds the key can sign this.
    publish({ component: 'Page', type: 'dynamic' } as JsonValue)

    expect(await verifier().compositionTree('home'))
      .toMatchObject({ valid: false, reason: 'node-missing-data' })
  })

  it('SDK.READ-2: does not return a degraded tree when one fails', async () => {
    // There is no safe partial form: the plausible tampering leaves a document that looks entirely
    // ordinary, so anything handed back would be whatever was written to the bucket.
    publish({ component: 'Page', type: 'dynamic' } as JsonValue)
    const verdict = await verifier().compositionTree('home')

    expect(verdict?.valid).toBe(false)
    expect(verdict !== undefined && 'value' in verdict).toBe(false)
  })
})

describe('fetching a publication', () => {
  const pin = { uid: 'component-1', publicationId: 'publication-2' }
  /*
   * **One object per release.** It used to be a directory holding `header.json` and, for a component
   * with code, `executable.json` — two fetches, two signatures, and a pairing between them that no
   * amount of verifying either document could establish.
   */
  const path = '.genoacms/components/public/component-1/publication-2.json'

  const bundle = (over: Record<string, unknown> = {}) => ({
    platform: 'web-esmodule',
    executableCode: 'export default function component () { return 1 }',
    encoding: 'text', platformBound: true, compiledAt: 1_700_000_001_000,
    ceilings: { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 },
    ...over
  })

  const payload = (over: Record<string, unknown> = {}) => ({
    uid: 'component-1',
    publicationId: 'publication-2',
    publisherId: 'user-1',
    publishedAt: 1_700_000_000_000,
    note: 'released by the suite',
    type: 'dynamic',
    name: 'Hero',
    attributes: {},
    attributeOrder: [],
    executables: [bundle()],
    ...over
  })

  /** A prebuilt payload: the key absent rather than empty, which is what the CMS writes. */
  const prebuiltPayload = (over: Record<string, unknown> = {}) => {
    const { executables: _dropped, ...rest } = payload({ type: 'prebuilt', ...over })
    return rest
  }

  const publish = (body: Record<string, unknown> = payload(), at = path) => {
    served[at] = sign(
      'ML-DSA-65', subordinateId, 'genoacms.componentPublication.v1',
      body as JsonValue, subordinate.secretKey, subordinateScheme
    )
  }

  it('SDK.PUBLICATION-1: returns the description and the code in one fetch', async () => {
    publish()

    const verdict = await verifier().component(pin)

    expect(verdict).toMatchObject({ valid: true })
    expect(verdict?.valid === true && verdict.value.publication.name).toBe('Hero')
    expect(verdict?.valid === true && verdict.value.executable?.executableCode)
      .toContain('function component')
  })

  it('SDK.PUBLICATION-1: returns a prebuilt component as a description alone', async () => {
    // Its code is in the consuming application, so the description is the whole of what was
    // published — and the absent key is the answer rather than a bundle that failed to arrive.
    publish(prebuiltPayload())

    const verdict = await verifier().component(pin)

    expect(verdict).toMatchObject({ valid: true })
    expect(verdict?.valid === true && 'executable' in verdict.value).toBe(false)
  })

  it('SDK.PUBLICATION-1: reports a publication that was never written as absent', async () => {
    // An ordinary answer, and a different one from a publication that failed to verify.
    expect(await verifier().component(pin)).toBeUndefined()
  })

  it('SDK.PUBLICATION-1: refuses a publication whose payload was edited after signing', async () => {
    publish()
    const envelope = served[path] as { payload: Record<string, unknown> }
    served[path] = { ...envelope, payload: { ...envelope.payload, name: 'Attacker' } }

    expect(await verifier().component(pin))
      .toMatchObject({ valid: false, reason: 'envelope-signature-invalid' })
  })

  it('SDK.PUBLICATION-1: refuses a genuine release of another publication moved onto this path', async () => {
    /*
     * The attack the pin check exists for, and the one the merge does **not** close. Whoever can
     * write to storage can move a correctly signed older release onto the path a newer one occupies;
     * every signature stays valid, and only comparing the pin against the document catches it.
     */
    publish(payload({ publicationId: 'publication-1' }))

    const verdict = await verifier().component(pin)

    expect(verdict?.valid === false && verdict.reason).toContain('publication-wrong-publication')
  })

  it('SDK.PUBLICATION-1: refuses another component published at this path', async () => {
    publish(payload({ uid: 'component-9' }))

    const verdict = await verifier().component(pin)

    expect(verdict?.valid === false && verdict.reason).toContain('publication-wrong-component')
  })

  it('SDK.PUBLICATION-1: refuses a publication whose kind is not the one the composition pinned', async () => {
    /*
     * The composition tree states the kind under its own signature; the publication states it under
     * another, made at a different time. Verifying either alone settles nothing about the other.
     *
     * Here the composition composed a prebuilt component — code the consuming application supplies — and
     * the publication carries code of its own.
     */
    publish()

    const verdict = await verifier().component({ ...pin, type: 'prebuilt' })

    expect(verdict?.valid === false && verdict.reason).toContain('publication-wrong-type')
  })

  it('SDK.PUBLICATION-1: accepts a publication whose kind is the one the composition pinned', async () => {
    publish()

    expect(await verifier().component({ ...pin, type: 'dynamic' })).toMatchObject({ valid: true })
  })

  it('SDK.PUBLICATION-1: refuses a dynamic component with no code published', async () => {
    // A release that verifies and renders nothing, kept apart from "never published".
    publish(prebuiltPayload({ type: 'dynamic' }))

    const verdict = await verifier().component(pin)

    expect(verdict?.valid === false && verdict.reason).toContain('publication-missing-executables')
  })

  it('SDK.PUBLICATION-1: refuses a prebuilt component that carries code', () => {
    /*
     * This and the case above used to be **cross-document** failures — a bundle sitting beside a
     * prebuilt header, a dynamic header with none beside it — reachable only after two fetches and
     * two verifications. They are now one payload's shape, and the CMS cannot emit either: only a
     * signing key in the wrong hands produces one, which is exactly what must not render.
     */
    publish(payload({ type: 'prebuilt' }))

    return verifier().component(pin).then(verdict => {
      expect(verdict?.valid === false && verdict.reason).toContain('publication-unexpected-executables')
    })
  })

  it('SDK.PUBLICATION-1: refuses a release with nothing this runtime can run', async () => {
    // Checked after verification: a correctly signed artifact meant for another runtime, not a
    // corrupted one, and the two deserve different answers.
    publish(payload({ executables: [bundle({ platform: 'android-dex' })] }))

    const verdict = await verifier().component(pin)

    expect(verdict?.valid === false && verdict.reason).toContain('publication-unsupported-platform')
  })

  it('SDK.PUBLICATION-1: runs the supported bundle from a release that also serves another runtime', async () => {
    // What the list of targets buys: one release, several platforms, and a composition that pins the
    // release rather than the platform.
    publish(payload({ executables: [bundle({ platform: 'android-dex' }), bundle()] }))

    const verdict = await verifier().component(pin)

    expect(verdict?.valid === true && verdict.value.executable?.platform).toBe('web-esmodule')
  })

  it('SDK.PUBLICATION-1: runs a bundle a consumer configured itself to run', async () => {
    publish(payload({ executables: [bundle({ platform: 'android-dex' })] }))
    const client = new Verifier({
      rootPublicKey: root.publicKey,
      source: { read: async (path) => path in served ? JSON.stringify(served[path]) : undefined },
      platforms: ['android-dex']
    })

    expect(await client.component(pin)).toMatchObject({ valid: true })
  })

  it('SDK.PUBLICATION-1: refuses a publication that is correctly signed but malformed', async () => {
    // A signature attests to bytes, not to their shape. Whoever holds the key can sign this.
    publish(payload({ attributeOrder: 'attr-1' }))

    expect(await verifier().component(pin))
      .toMatchObject({ valid: false, reason: 'publication-missing-attribute-order' })
  })

  it('SDK.PUBLICATION-1: refuses a publication signed as some other kind of document', async () => {
    // The envelope binds the document type into the digest, so a composition tree cannot be served here.
    served[path] = sign(
      'ML-DSA-65', subordinateId, 'genoacms.compositionTree.v1',
      payload() as JsonValue, subordinate.secretKey, subordinateScheme
    )

    const verdict = await verifier().component(pin)

    expect(verdict?.valid === false && verdict.reason).toContain('envelope-wrong-type')
  })
})


describe('unreachable is neither answer', () => {
  it('SDK.READ-1: reports an object that is not there as absent, not as invalid', async () => {
    // A composition that was never published is an ordinary answer, and a different one from a composition that
    // failed to verify.
    expect(await verifier().fetchVerified('.genoacms/compositions/readables/absent', 'genoacms.compositionTree.v1'))
      .toBeUndefined()
  })

  it('SDK.READ-1: reports a response that is not JSON', async () => {
    served['bad.json'] = undefined
    const client = new Verifier({
      rootPublicKey: root.publicKey,
      source: { read: async () => 'not json at all' }
    })

    await expect(client.loadRegistry()).rejects.toMatchObject({ reason: 'not-json' })
  })

  it('SDK.READ-1: does not answer about a document when the registry cannot be fetched', async () => {
    const client = new Verifier({
      rootPublicKey: root.publicKey,
      source: { read: async () => { throw new UnreachableError('storage-down') } }
    })

    await expect(client.verifyDocument(signedRegistry(), 'genoacms.keyRegistry.v2'))
      .rejects.toBeInstanceOf(UnreachableError)
  })
})

describe('loading the registry alongside a fetch', () => {
  const COMPOSITION = '.genoacms/somewhere/composition.json'
  const signedComposition = () => sign('ML-DSA-65', subordinateId, 'genoacms.compositionTree.v1', { hello: 'world' }, subordinate.secretKey, subordinateScheme)

  const recording = (respond: (path: string) => Promise<string | undefined>) => {
    const reads: string[] = []
    const held = new Map<string, () => void>()
    const instance = new Verifier({
      rootPublicKey: root.publicKey,
      source: {
        read: async (path) => {
          reads.push(path)
          if (path === COMPOSITION) await new Promise<void>(resolve => held.set(path, resolve))
          return await respond(path)
        }
      }
    })
    return { instance, reads, release: () => held.get(COMPOSITION)?.() }
  }

  const fromServed = async (path: string): Promise<string | undefined> =>
    path in served ? JSON.stringify(served[path]) : undefined

  const settle = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 0)) }

  it('asks for the registry while the document is still on its way', async () => {
    served[COMPOSITION] = signedComposition()
    const { instance, reads, release } = recording(fromServed)

    const fetching = instance.fetchVerified(COMPOSITION, 'genoacms.compositionTree.v1')
    await settle()
    const readBeforeArrival = [...reads]
    release()

    expect({ readBeforeArrival: readBeforeArrival.sort(), verdict: await fetching }).toEqual({
      readBeforeArrival: [COMPOSITION, REGISTRY_PATH].sort(),
      verdict: { valid: true, value: { hello: 'world' } }
    })
  })

  it('reads the registry once for documents verified at the same time', async () => {
    const reads: string[] = []
    const instance = new Verifier({
      rootPublicKey: root.publicKey,
      source: { read: async (path) => { reads.push(path); return await fromServed(path) } }
    })
    const envelope = signedComposition()

    await Promise.all([1, 2, 3].map(async () => await instance.verifyDocument(structuredClone(envelope), 'genoacms.compositionTree.v1')))

    expect(reads.filter(path => path === REGISTRY_PATH)).toHaveLength(1)
  })

  it('still answers that a document is absent when the registry cannot be reached', async () => {
    const instance = new Verifier({
      rootPublicKey: root.publicKey,
      source: {
        read: async (path) => {
          if (path === REGISTRY_PATH) throw new UnreachableError('storage-down')
          return undefined
        }
      }
    })
    const unhandled: unknown[] = []
    const record = (reason: unknown): void => { unhandled.push(reason) }
    process.on('unhandledRejection', record)

    const verdict = await instance.fetchVerified(COMPOSITION, 'genoacms.compositionTree.v1')
    await settle()
    process.off('unhandledRejection', record)

    expect({ verdict, unhandled }).toEqual({ verdict: undefined, unhandled: [] })
  })

  it('tries the registry again after a load that failed', async () => {
    let attempts = 0
    const instance = new Verifier({
      rootPublicKey: root.publicKey,
      source: {
        read: async (path) => {
          if (path === REGISTRY_PATH && ++attempts === 1) throw new UnreachableError('storage-down')
          return await fromServed(path)
        }
      }
    })

    await expect(instance.registry()).rejects.toThrow()
    expect(await instance.registry()).toMatchObject({ valid: true })
  })
})

describe('keys on demand', () => {
  const v2Root = keys.rootKeypair(1)
  const current = keys.subordinateKeypair(2)
  const older = keys.subordinateKeypair(3)
  const stranger = keys.subordinateKeypair(4)
  const currentId = keys.keyIdOf(current.publicKey)
  const olderId = keys.keyIdOf(older.publicKey)
  const strangerId = keys.keyIdOf(stranger.publicKey)
  const COMPOSITION = '.genoacms/compositions/readables/home'

  const manifest = (sequence = 3, olderMoments: { supersededAt?: number, revokedAt?: number } = { supersededAt: 2 }) =>
    keys.signedManifest(v2Root, {
      sequence,
      current: currentId,
      keys: [keys.entryOf(older, { createdAt: 1, ...olderMoments }), keys.entryOf(current, { createdAt: 2 })]
    } as JsonValue)

  const treePayload = { component: 'Page', type: 'dynamic', uid: 'component-1', publicationId: 'publication-1', data: {} } as JsonValue

  const published = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    [keys.MANIFEST_PATH]: manifest(),
    [keys.keyFilePathOf(currentId)]: keys.keyFileOf(current),
    [keys.keyFilePathOf(olderId)]: keys.keyFileOf(older),
    ...overrides
  })

  const verifierOver = (bucket: Record<string, unknown>, minimumRegistrySequence?: number) => {
    const { source, reads } = keys.recordingSource(bucket)
    const options = minimumRegistrySequence === undefined ? {} : { minimumRegistrySequence }
    return { client: new Verifier({ rootPublicKey: v2Root.publicKey, source, ...options }), reads }
  }

  const keyFileReads = (reads: string[]): string[] => reads.filter(path => path.startsWith('.genoacms/keys/public/'))

  it('SIGNING.VERIFY-1, SDK.READ-4: a revoked or unknown key is refused before any key file is fetched', async () => {
    const cases = [[older, olderId, 1], [stranger, strangerId, 2]] as const
    for (const [key, keyId, manifestReads] of cases) {
      await pastRefreshWait(async () => {
        const { client, reads } = verifierOver(published({
          [keys.MANIFEST_PATH]: manifest(3, { revokedAt: 2 }),
          [COMPOSITION]: keys.signedBySubordinate(key, 'genoacms.compositionTree.v1', treePayload)
        }))

        expect(await client.fetchVerified(COMPOSITION, 'genoacms.compositionTree.v1'))
          .toEqual({ valid: false, reason: `key-unresolvable: ${keyId} is unknown or revoked` })
        expect(reads.filter(path => path !== keys.MANIFEST_PATH)).toEqual([COMPOSITION])
        expect(reads.filter(path => path === keys.MANIFEST_PATH)).toHaveLength(manifestReads)
      })
    }
  }, 60_000)

  it('SIGNING.VERIFY-1, SIGNING.ENVELOPE-6: an envelope naming another algorithm than its entry is refused before the key file is fetched', async () => {
    const slh = keys.rootKeypair(7)
    const envelope = keys.signEnvelope('SLH-DSA-SHA2-128s', currentId, 'genoacms.compositionTree.v1', treePayload, slh.secretKey, rootScheme)
    const { client, reads } = verifierOver(published())

    expect(await client.verifyDocument(envelope, 'genoacms.compositionTree.v1')).toEqual({
      valid: false,
      reason: `envelope-algorithm-mismatch: ${currentId} is registered for ML-DSA-65, the envelope names SLH-DSA-SHA2-128s`
    })
    expect(keyFileReads(reads)).toEqual([])
  }, 60_000)

  it('SIGNING.VERIFY-1: a verifier fetches each key file once, for any number of documents', async () => {
    const names = Array.from({ length: 10 }, (_, index) => `composition-${index}`)
    const bucket = published(Object.fromEntries(names.map(name => [
      `.genoacms/compositions/readables/${name}`,
      keys.signedBySubordinate(current, 'genoacms.compositionTree.v1', { ...treePayload as object, uid: name } as JsonValue)
    ])))
    const { client, reads } = verifierOver(bucket)

    const verdicts = await Promise.all(names.map(async name => await client.compositionTree(name)))

    expect(verdicts.map(verdict => verdict?.valid)).toEqual(names.map(() => true))
    expect(keyFileReads(reads)).toEqual([keys.keyFilePathOf(currentId)])
  }, 60_000)

  it('SIGNING.VERIFY-1: a key file that fails to load is fetched again, and a mismatch is not', async () => {
    const document = keys.signedBySubordinate(current, 'genoacms.compositionTree.v1', treePayload)
    const bucket = published()
    let failures = 1
    const reads: string[] = []
    const flaky = new Verifier({
      rootPublicKey: v2Root.publicKey,
      source: {
        read: async (path) => {
          reads.push(path)
          if (path === keys.keyFilePathOf(currentId) && failures-- > 0) throw new UnreachableError('storage-down')
          return path in bucket ? JSON.stringify(bucket[path]) : undefined
        }
      }
    })

    await expect(flaky.verifyDocument(structuredClone(document), 'genoacms.compositionTree.v1')).rejects.toThrow()
    expect(await flaky.verifyDocument(structuredClone(document), 'genoacms.compositionTree.v1'))
      .toEqual({ valid: true, value: treePayload })
    expect(keyFileReads(reads)).toEqual([keys.keyFilePathOf(currentId), keys.keyFilePathOf(currentId)])

    const mismatch = { valid: false, reason: `key-file-mismatch: ${currentId} publicKey does not match the key manifest` }
    const { client, reads: mismatchReads } = verifierOver(published({ [keys.keyFilePathOf(currentId)]: keys.keyFileOf(stranger, currentId) }))
    expect(await client.verifyDocument(structuredClone(document), 'genoacms.compositionTree.v1')).toEqual(mismatch)
    const readsAfterFirst = mismatchReads.length
    expect(await client.verifyDocument(structuredClone(document), 'genoacms.compositionTree.v1')).toEqual(mismatch)
    expect(mismatchReads.length).toBe(readsAfterFirst)
  }, 60_000)

  it('SIGNING.VERIFY-1: an absent key file is the verdict key-file-absent', async () => {
    const bucket = published()
    delete bucket[keys.keyFilePathOf(currentId)]
    const { client } = verifierOver(bucket)

    expect(await client.verifyDocument(keys.signedBySubordinate(current, 'genoacms.compositionTree.v1', treePayload), 'genoacms.compositionTree.v1'))
      .toEqual({ valid: false, reason: `key-file-absent: ${currentId}` })
  }, 60_000)

  it('SIGNING.VERIFY-2: a manifest below the consumer\'s mark is refused', async () => {
    const { client } = verifierOver(published({ [keys.MANIFEST_PATH]: manifest(79) }), 80)

    expect(await client.loadRegistry()).toEqual({ valid: false, reason: 'registry-rollback: sequence 79 is below 80' })
  }, 60_000)

  it('SIGNING.VERIFY-2: a manifest at or above the consumer\'s mark is accepted', async () => {
    for (const sequence of [80, 81]) {
      const { client } = verifierOver(published({ [keys.MANIFEST_PATH]: manifest(sequence) }), 80)
      const verdict = await client.loadRegistry()

      expect(verdict).toMatchObject({ valid: true })
      expect(verdict.valid && verdict.value.sequence).toBe(sequence)
    }
  }, 60_000)

  it('SIGNING.VERIFY-2: an invalid mark fails the constructor', () => {
    for (const mark of [-1, 1.5, Number.NaN, '80', 2 ** 53]) {
      const construct = () => new Verifier({
        rootPublicKey: v2Root.publicKey,
        source: { read: async () => undefined },
        minimumRegistrySequence: mark as number
      })

      expect(construct).toThrow(TypeError)
      expect(construct).toThrow('minimumRegistrySequence must be a non-negative integer')
    }
  })

  it('SIGNING.VERIFY-2: without a mark, only manifests the same verifier loaded are compared', async () => {
    const bucket = published({ [keys.MANIFEST_PATH]: manifest(81) })
    const { client: first } = verifierOver(bucket)
    expect(await first.loadRegistry()).toMatchObject({ valid: true })

    bucket[keys.MANIFEST_PATH] = manifest(80)
    expect(await first.loadRegistry()).toEqual({ valid: false, reason: 'registry-rollback: sequence 80 is below 81' })

    const { client: second } = verifierOver(bucket)
    const verdict = await second.loadRegistry()
    expect(verdict.valid && verdict.value.sequence).toBe(80)
  }, 60_000)
})

describe('reading documents over HTTP', () => {
  it('SDK.READ-1: httpSource answers undefined for 404, throws fetch-failed for another error, and the verifier throws not-json', async () => {
    const requested: string[] = []
    const answers: Record<string, Response> = {
      'https://cdn.example/absent.json': new Response('', { status: 404 }),
      'https://cdn.example/broken.json': new Response('', { status: 500 }),
      'https://cdn.example/bad.json': new Response('{', { status: 200 })
    }
    const fetch = (async (url: string) => {
      requested.push(url)
      return answers[url] ?? new Response('', { status: 404 })
    }) as unknown as typeof globalThis.fetch
    const source = httpSource('https://cdn.example//', fetch)
    const client = new Verifier({ rootPublicKey: root.publicKey, source })

    expect(await source.read('absent.json')).toBeUndefined()
    const broken = await source.read('broken.json').catch((error: unknown) => error)
    expect(broken).toBeInstanceOf(UnreachableError)
    expect(broken).toMatchObject({ reason: 'fetch-failed', message: 'broken.json: HTTP 500' })
    const bad = await client.fetchVerified('bad.json', 'genoacms.compositionTree.v1').catch((error: unknown) => error)
    expect(bad).toBeInstanceOf(UnreachableError)
    expect(bad).toMatchObject({ reason: 'not-json', message: 'bad.json is not JSON' })
    expect(requested.filter(url => url in answers)).toEqual(['https://cdn.example/absent.json', 'https://cdn.example/broken.json', 'https://cdn.example/bad.json'])
  })
})


type EventVerdict = { valid: true, value: { composition: string, treeDigest: string } } | { valid: false, reason: string }

const compositionEventVerdict = async (client: Verifier, candidate: unknown): Promise<EventVerdict> =>
  await (client as unknown as { compositionEvent: (candidate: unknown) => Promise<EventVerdict> }).compositionEvent(candidate)

const signedBySubordinate = (type: string, payload: JsonValue) =>
  sign('ML-DSA-65', subordinateId, type, payload, subordinate.secretKey, subordinateScheme)

const eventPayload = (treeDigest: string) => ({
  event: 'composition.built',
  deliveryId: '3f2b8c1a-5d6e-4f70-8a9b-0c1d2e3f4a5b',
  composition: 'home',
  treeDigest,
  sentAt: '2026-12-13T10:00:00.000Z'
})

describe('receiving a composition event', () => {
  const treeWith = (title: string) => ({ component: 'Page', type: 'dynamic', data: { title } })

  const publishTree = (title: string): void => {
    served['.genoacms/compositions/readables/home'] = signedBySubordinate('genoacms.compositionTree.v1', treeWith(title))
  }

  it('WEBHOOKS.J-3a, SIGNING.VERIFY-4, WEBHOOKS.EVENT-2: a receiver verifies the event, fetches the tree it names and matches its digest', async () => {
    const { compositionTreeDigest } = publicEntry as unknown as { compositionTreeDigest: (tree: unknown) => string }
    const client = verifier()
    publishTree('first')
    const event = signedBySubordinate('genoacms.compositionWebhook.v1', eventPayload(compositionTreeDigest(treeWith('first'))))

    const walk = async (): Promise<{ named: string, fetched: string }> => {
      const received = await compositionEventVerdict(client, event)
      if (!received.valid) throw new Error(received.reason)
      const tree = await client.compositionTree(received.value.composition)
      if (tree?.valid !== true) throw new Error('the tree did not verify')
      return { named: received.value.treeDigest, fetched: compositionTreeDigest(tree.value) }
    }

    const built = await walk()
    expect(built.fetched).toBe(built.named)

    publishTree('second')
    const rebuilt = await walk()
    expect(rebuilt.fetched).not.toBe(rebuilt.named)
  })

  it('WEBHOOKS.J-3b, SIGNING.VERIFY-4: verifier.compositionEvent verifies the envelope and reads the event, and refuses a forged one', async () => await pastRefreshWait(async () => {
      const client = verifier()
      const payload = eventPayload('ab'.repeat(32))
      const event = signedBySubordinate('genoacms.compositionWebhook.v1', payload)

      expect(await compositionEventVerdict(client, event)).toEqual({ valid: true, value: payload })

      expect(await compositionEventVerdict(client, { ...event, payload: { ...payload, composition: 'other' } }))
        .toEqual({ valid: false, reason: 'envelope-signature-invalid' })

      const unlisted = sign('ML-DSA-65', otherId, 'genoacms.compositionWebhook.v1', payload, other.secretKey, subordinateScheme)
      expect(await compositionEventVerdict(client, unlisted))
        .toEqual({ valid: false, reason: expect.stringMatching(/^key-unresolvable: /) })

      expect(await compositionEventVerdict(client, signedBySubordinate('genoacms.compositionTree.v1', treeWith('first'))))
        .toEqual({ valid: false, reason: expect.stringMatching(/^envelope-wrong-type: /) })

      expect(await compositionEventVerdict(client, signedBySubordinate('genoacms.compositionWebhook.v1', { ...payload, event: 'composition.deleted' })))
        .toEqual({ valid: false, reason: expect.stringMatching(/^composition-event-malformed: /) })
  }))
})

describe('a network request that rejects', () => {
  it('SDK.READ-1: a request or a body read that rejects is unreachable', async () => {
    const requestError = new TypeError('fetch failed')
    const bodyError = new Error('body cut short')
    const rejectingRequest = (async () => { throw requestError }) as unknown as typeof globalThis.fetch
    const rejectingBody = (async () => ({ status: 200, ok: true, text: async () => { throw bodyError } })) as unknown as typeof globalThis.fetch

    for (const [fetch, error] of [[rejectingRequest, requestError], [rejectingBody, bodyError]] as const) {
      const failure = await httpSource('https://cdn.example', fetch).read('a').catch((thrown: unknown) => thrown)

      expect(failure).toBeInstanceOf(UnreachableError)
      expect(failure).toMatchObject({ reason: 'fetch-failed', message: `a: ${String(error)}` })
    }
  })
})

describe('a long-lived verifier', () => {
  const rotationRoot = keys.rootKeypair(1)
  const first = keys.subordinateKeypair(2)
  const second = keys.subordinateKeypair(3)
  const firstId = keys.keyIdOf(first.publicKey)
  const secondId = keys.keyIdOf(second.publicKey)
  const TYPE = 'genoacms.compositionTree.v1'
  const PAYLOAD = { component: 'Page', type: 'dynamic', data: {} } as JsonValue

  type Keypair = ReturnType<typeof keys.subordinateKeypair>
  interface Listed { key: Keypair, supersededAt?: number, revokedAt?: number }

  const manifest = (sequence: number, current: Keypair, listed: Listed[]) =>
    keys.signedManifest(rotationRoot, {
      sequence,
      current: keys.keyIdOf(current.publicKey),
      keys: listed.map(({ key, ...moments }) => keys.entryOf(key, { createdAt: 1, ...moments }))
    } as JsonValue)

  const onlyFirst = () => manifest(3, first, [{ key: first }])
  const rotated = () => manifest(4, second, [{ key: first, supersededAt: 2 }, { key: second }])
  const firstRevoked = () => manifest(4, second, [{ key: first, revokedAt: 2 }, { key: second }])

  const unresolvable = (keyId: string) => ({ valid: false, reason: `key-unresolvable: ${keyId} is unknown or revoked` })

  const published = (registry: unknown): Record<string, unknown> => ({
    [keys.MANIFEST_PATH]: registry,
    [keys.keyFilePathOf(firstId)]: keys.keyFileOf(first),
    [keys.keyFilePathOf(secondId)]: keys.keyFileOf(second)
  })

  const signedBy = (key: Keypair) => keys.signedBySubordinate(key, TYPE, PAYLOAD)
  /** A document naming a key id that no manifest lists; its signature is never reached. */
  const signedByUnknown = (keyId: string) => ({ ...signedBy(first), keyId })

  const unknownIdOf = (index: number): string => `ff${index.toString(16).padStart(14, '0')}`

  /** A verifier over a bucket the test can rewrite, counting the reads of the manifest. */
  const watched = (registry: unknown = onlyFirst()) => {
    const bucket = published(registry)
    const { source, reads } = keys.recordingSource(bucket)
    let outage: Error | undefined
    const client = new Verifier({
      rootPublicKey: rotationRoot.publicKey,
      source: {
        read: async path => {
          if (path === keys.MANIFEST_PATH && outage !== undefined) throw outage
          return await source.read(path)
        }
      }
    })
    return {
      client,
      publish: (next: unknown) => { bucket[keys.MANIFEST_PATH] = next },
      breakStorage: (error: Error | undefined) => { outage = error },
      manifestReads: () => reads.filter(path => path === keys.MANIFEST_PATH).length,
      verify: async (document: unknown) => await client.verifyDocument(structuredClone(document), TYPE)
    }
  }

  const after = async (milliseconds: number): Promise<void> => { await vi.advanceTimersByTimeAsync(milliseconds) }
  /** Awaits a verification whose read may be scheduled on a timer that is already due. */
  const due = async <T>(verification: Promise<T>): Promise<T> => {
    await after(0)
    return await verification
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('SDK.READ-4: a copy younger than 60,000 ms is used without a read', async () => {
    const { verify, manifestReads } = watched()
    expect(await verify(signedBy(first))).toMatchObject({ valid: true })

    await after(59_999)
    expect(await verify(signedBy(first))).toMatchObject({ valid: true })

    expect(manifestReads()).toBe(1)
  }, 60_000)

  it('SDK.READ-4: a copy 60,000 ms old is read again, so a revocation takes effect', async () => {
    const { verify, publish } = watched()
    expect(await verify(signedBy(first))).toMatchObject({ valid: true })

    publish(firstRevoked())
    await after(60_000)

    expect(await verify(signedBy(first))).toEqual(unresolvable(firstId))
  }, 60_000)

  it('SDK.READ-4, SDK.J-1f: an unknown keyId re-reads once and resolves a rotated key', async () => {
    const { verify, publish, manifestReads } = watched()
    expect(await verify(signedBy(first))).toMatchObject({ valid: true })
    publish(rotated())

    const verifying = verify(signedBy(second))
    await after(5_000)

    expect(await verifying).toEqual({ valid: true, value: PAYLOAD })
    expect(manifestReads()).toBe(2)
  }, 60_000)

  it('SDK.READ-4: the re-read waits 5,000 ms since the last one', async () => {
    const { client, verify, manifestReads } = watched()
    await client.loadRegistry()

    const verifying = verify(signedByUnknown(unknownIdOf(0)))
    await after(4_999)
    expect(manifestReads()).toBe(1)

    await after(1)
    expect(manifestReads()).toBe(2)
    expect(await verifying).toEqual(unresolvable(unknownIdOf(0)))
  }, 60_000)

  it('SDK.READ-4: an id still unknown is not asked for again for 60,000 ms', async () => {
    const { client, verify, manifestReads } = watched()
    const document = signedByUnknown(unknownIdOf(0))
    await client.loadRegistry()
    await after(5_000)

    expect(await due(verify(document))).toEqual(unresolvable(unknownIdOf(0)))
    expect(manifestReads()).toBe(2)
    expect(await due(verify(document))).toEqual(unresolvable(unknownIdOf(0)))
    expect(manifestReads()).toBe(2)

    // A fresh copy at the time the absence expires, so that the one read is the unknown id's.
    await after(30_000)
    await client.loadRegistry()
    await after(29_999)
    expect(await due(verify(document))).toEqual(unresolvable(unknownIdOf(0)))
    expect(manifestReads()).toBe(3)

    await after(1)
    expect(await due(verify(document))).toEqual(unresolvable(unknownIdOf(0)))
    expect(manifestReads()).toBe(4)
  }, 60_000)

  it('SDK.READ-4: unknown ids that arrive during the wait share one read', async () => {
    const { client, verify, manifestReads } = watched()
    await client.loadRegistry()
    const ids = Array.from({ length: 10 }, (_, index) => unknownIdOf(index))

    const verifying = Promise.all(ids.map(async id => await verify(signedByUnknown(id))))
    await after(5_000)

    expect(await verifying).toEqual(ids.map(unresolvable))
    expect(manifestReads()).toBe(2)
  }, 60_000)

  it('SDK.READ-4: ten unknown ids with a read allowed cost two reads', async () => {
    const { client, verify, manifestReads } = watched()
    await client.loadRegistry()
    await after(5_000)
    const ids = Array.from({ length: 10 }, (_, index) => unknownIdOf(index))

    const verifying = Promise.all(ids.map(async id => await verify(signedByUnknown(id))))
    await after(0)
    expect(manifestReads()).toBe(2)
    await after(4_999)
    expect(manifestReads()).toBe(2)
    await after(1)

    expect(manifestReads()).toBe(3)
    expect(await verifying).toEqual(ids.map(unresolvable))
  }, 60_000)

  it('SDK.READ-4: an old copy that does not list the keyId is read twice', async () => {
    const { client, verify, manifestReads } = watched()
    await client.loadRegistry()
    await after(60_000)

    const verifying = verify(signedByUnknown(unknownIdOf(0)))
    await after(0)
    expect(manifestReads()).toBe(2)
    await after(4_999)
    expect(manifestReads()).toBe(2)
    await after(1)

    expect(manifestReads()).toBe(3)
    expect(await verifying).toEqual(unresolvable(unknownIdOf(0)))
  }, 60_000)

  it('SDK.READ-4: a failed read records nothing and does not start the wait anew', async () => {
    const { client, verify, manifestReads, breakStorage } = watched()
    const outage = new UnreachableError('fetch-failed', 'storage is down')
    const ids = [unknownIdOf(0), unknownIdOf(1)]
    await client.loadRegistry()

    breakStorage(outage)
    const failing = Promise.allSettled(ids.map(async id => await verify(signedByUnknown(id))))
    await after(5_000)
    expect(await failing).toEqual(ids.map(() => ({ status: 'rejected', reason: outage })))

    breakStorage(undefined)
    const before = manifestReads()
    const again = verify(signedByUnknown(ids[0]))
    await after(0)

    expect(manifestReads()).toBe(before + 1)
    expect(await again).toEqual(unresolvable(ids[0]))
  }, 60_000)

  it('SDK.READ-4: a keyId a newer copy lists is accepted although it was recorded absent', async () => {
    const { client, verify, publish } = watched()
    await client.loadRegistry()
    await after(5_000)
    expect(await due(verify(signedBy(second)))).toEqual(unresolvable(secondId))

    publish(rotated())
    await after(5_000)
    await due(verify(signedByUnknown(unknownIdOf(0))))

    expect(await due(verify(signedBy(second)))).toEqual({ valid: true, value: PAYLOAD })
  }, 60_000)

  it('SDK.READ-4: a key listed as revoked is refused without a read', async () => {
    const { client, verify, manifestReads } = watched(firstRevoked())
    await client.loadRegistry()
    await after(5_000)

    expect(await verify(signedBy(first))).toEqual(unresolvable(firstId))
    expect(manifestReads()).toBe(1)
  }, 60_000)

  it('SDK.READ-4: at most 1,024 ids are recorded absent, the oldest dropped first', async () => {
    const { client, verify, manifestReads } = watched()
    const single = unknownIdOf(0)
    const batch = Array.from({ length: 1_024 }, (_, index) => unknownIdOf(index + 1))
    await client.loadRegistry()
    await after(5_000)
    await due(verify(signedByUnknown(single)))
    expect(manifestReads()).toBe(2)

    await after(5_000)
    const verifying = Promise.all(batch.map(async id => await verify(signedByUnknown(id))))
    await after(5_000)
    await verifying
    await after(5_000)

    const before = manifestReads()
    expect(await due(verify(signedByUnknown(batch[0])))).toEqual(unresolvable(batch[0]))
    expect(manifestReads()).toBe(before)
    expect(await due(verify(signedByUnknown(single)))).toEqual(unresolvable(single))
    expect(manifestReads()).toBe(before + 1)
  }, 60_000)

  it('SDK.READ-4: a failed or refused re-read is not answered from the old copy', async () => {
    const { verify, publish, breakStorage } = watched()
    const outage = new UnreachableError('fetch-failed', 'storage is down')
    expect(await verify(signedBy(first))).toMatchObject({ valid: true })
    await after(60_000)

    breakStorage(outage)
    await expect(verify(signedBy(first))).rejects.toBe(outage)

    breakStorage(undefined)
    publish(manifest(2, first, [{ key: first }]))
    const rolledBack = verify(signedBy(first))
    await after(5_000)
    expect(await rolledBack).toEqual({ valid: false, reason: 'registry-rollback: sequence 2 is below 3' })

    publish(onlyFirst())
    const recovered = verify(signedBy(first))
    await after(5_000)
    expect(await recovered).toMatchObject({ valid: true })
  }, 60_000)
})
