import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ObjectNotFoundError } from '@genoacms/contracts/storage'
import { getAlgorithm, SUBORDINATE_ALGORITHM } from '#lib/script/signing/algorithms.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import { verify } from '#lib/script/signing/envelope.js'
import type { ReadablePageNode } from './types'

/**
 * Publishing a page tree, and reading it back.
 *
 * The tree names which component every node runs and which revision of it. Signing the executables
 * alone would secure *what a component is* while leaving *which components a page has* open to
 * anyone who can write to the bucket — every executable would still verify, they would simply be
 * the wrong ones. So the chain has to reach the page, and these assert that it does.
 *
 * Signing and verification are real. Only storage and the key store are stood in for.
 */

const algorithm = getAlgorithm(SUBORDINATE_ALGORITHM)
const keypair = algorithm.generateKeypair(new Uint8Array(algorithm.lengths.seed).fill(11))
const keyId = deriveKeyId(keypair.publicKey)

vi.mock('#lib/script/signing/keyResolution.server.js', () => ({
  getCurrentSigningKey: async () => ({
    alg: SUBORDINATE_ALGORITHM,
    keyId,
    secretKey: keypair.secretKey
  }),
  resolveVerificationKey: async (candidate: string) =>
    candidate === keyId
      ? { ok: true, key: { alg: SUBORDINATE_ALGORITHM, publicKey: keypair.publicKey } }
      : { ok: false, reason: `key-unresolvable: ${candidate} is unknown or revoked` }
}))

let stored: unknown
let readFails = false

vi.mock('#lib/script/storage/storage.server.js', () => ({
  uploadInternalObjectJSON: async (_path: string, data: unknown) => { stored = data },
  getInternalObjectJSON: async () => {
    if (readFails) throw new ObjectNotFoundError({ bucket: 'default', name: 'never-built' })
    return stored
  }
}))

const { uploadReadablePageTree, getReadablePageTree, PAGE_TREE_DOCUMENT, readablePageTreePath } =
  await import('./io.server')

const tree: ReadablePageNode = {
  component: 'Hero',
  type: 'dynamic',
  uid: 'component-1',
  publicationId: 'publication-1',
  data: {
    heading: 'hello',
    links: ['https://example.com'],
    children: [{
      component: 'Card',
      type: 'prebuilt',
      uid: 'component-2',
      publicationId: 'publication-2',
      data: {}
    }]
  }
}

beforeEach(() => {
  stored = undefined
  readFails = false
})

describe('publishing a tree', () => {
  it('writes it where a page tree lives', () => {
    expect(readablePageTreePath('home')).toBe('.genoacms/pages/readables/home')
  })

  it('COMPONENTS.TREE-1: writes a signed envelope, not the bare tree', async () => {
    await uploadReadablePageTree('home', tree)

    expect(stored).toMatchObject({ type: PAGE_TREE_DOCUMENT, keyId })
    expect(verify(stored, PAGE_TREE_DOCUMENT, { alg: SUBORDINATE_ALGORITHM, publicKey: keypair.publicKey }).valid).toBe(true)
  })

  it('signs the publication pins and the kinds, not only the component names', async () => {
    // The pins are the part worth protecting: repointing a page at an older publication of the same
    // component changes what runs without changing which component it is. The kind is signed for
    // the same reason — it is what tells a consumer whether to run published code or its own.
    await uploadReadablePageTree('home', tree)

    const payload = (stored as { payload: ReadablePageNode }).payload
    const child = (payload.data.children as ReadablePageNode[])[0]
    expect(payload.publicationId).toBe('publication-1')
    expect(payload.type).toBe('dynamic')
    expect(child.publicationId).toBe('publication-2')
    expect(child.type).toBe('prebuilt')
  })
})

describe('reading one back', () => {
  it('COMPONENTS.TREE-1: returns the tree when it verifies', async () => {
    await uploadReadablePageTree('home', tree)

    expect(await getReadablePageTree('home')).toEqual(tree)
  })

  it('COMPONENTS.TREE-1: refuses a tree whose nodes were repointed after signing', async () => {
    await uploadReadablePageTree('home', tree)
    const envelope = stored as { payload: ReadablePageNode }
    stored = { ...envelope, payload: { ...envelope.payload, component: 'Attacker' } }

    await expect(getReadablePageTree('home')).rejects.toThrow(/did not verify/)
  })

  it('COMPONENTS.TREE-1: refuses a tree whose revision pin was rolled back after signing', async () => {
    await uploadReadablePageTree('home', tree)
    const envelope = stored as { payload: ReadablePageNode }
    stored = { ...envelope, payload: { ...envelope.payload, publicationId: 'an-older-commit' } }

    await expect(getReadablePageTree('home')).rejects.toThrow(/did not verify/)
  })

  it('COMPONENTS.TREE-1: refuses one signed by a key the registry does not list', async () => {
    await uploadReadablePageTree('home', tree)
    stored = { ...(stored as object), keyId: 'not-in-the-registry' }

    await expect(getReadablePageTree('home')).rejects.toThrow(/did not verify/)
  })

  it('does not serve a tree it could not verify', async () => {
    // Fails closed. There is no degraded form to fall back to: the plausible tampering leaves a
    // document that looks entirely ordinary, so rendering it would be rendering whatever was written.
    await uploadReadablePageTree('home', tree)
    stored = { ...(stored as object), signature: 'AAAA' }

    await expect(getReadablePageTree('home')).rejects.toThrow()
  })

  it('COMPONENTS.TREE-1: reports a page that was never published as absent, not as tampered with', async () => {
    readFails = true

    expect(await getReadablePageTree('never-built')).toBeNull()
  })
})

describe('where a published tree lives', () => {
  it.each(['../../security/roles.json', 'a/../b'])('COMPONENTS.COMPOSITION-11: the name %s is appended as given', (name) => {
    expect(readablePageTreePath(name)).toBe(`.genoacms/pages/readables/${name}`)
  })
})
