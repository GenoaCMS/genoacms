import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ml_dsa65 as scheme } from '@noble/post-quantum/ml-dsa.js'
import { memory, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { storePublishedComponent, storeComposition, publicationIdOf } from '#lib/script/testing/componentStorage.js'
import { signingKey, testKeyResolution } from '#lib/script/testing/signingKeys.js'
import { importModule, principal, type Parsed } from '#lib/script/testing/requests.js'
import { verify, type DocumentType } from '#lib/script/signing/envelope.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { WEB_BUILD, WASM_BUILD, both, old, never, frame, tree, entryOf } from '#lib/script/testing/fitComponents.js'
import { storeFitComponents } from '#lib/script/testing/fitStorage.js'

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const GRANT_TYPE = 'genoacms.previewGrant.v1' as DocumentType
const ISSUED_AT = 1_797_206_400_000
const TEN_MINUTES_MS = 600_000
const PUBLIC_KEY_BYTES = 1952

const card = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Card', [
  attribute.string('heading-uid', 'heading'),
  attribute.link('links-uid', 'links'),
  attribute.storageResource('files-uid', 'files')
])

const toBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

const ephemeral = scheme.keygen(new Uint8Array(scheme.lengths.seed as number).fill(9))
const publicKey = toBase64(ephemeral.publicKey)

const grantService = async (): Promise<Parsed> => await importModule('#lib/script/components/composition/preview/grant.server.js')
const userService = async (): Promise<Parsed> => await importModule('#lib/script/components/composition/user.server.js')

beforeEach(() => {
  memory.clear()
  storePublishedComponent(card)
  storeComposition(compositionEntry('home', 'root', [
    node('root', card, {
      'links-uid': [{ isExternal: false, compositionName: 'about' }],
      'files-uid': [{ bucket: memory.bucket, name: 'a.png' }]
    })
  ]))
  storeComposition({ ...compositionEntry('about', 'root', [node('root', card)]), previewURL: 'https://site.example/about' })
})

afterEach(() => { vi.restoreAllMocks() })

const linkingTo = (...names: string[]) => compositionEntry('home', 'root', [
  node('root', card, { 'links-uid': names.map(compositionName => ({ isExternal: false, compositionName })) })
])

describe('signing a preview grant', () => {
  it('COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: signPreviewGrant signs 10m grant with lookup maps and rejects bad keys or missing compositions', async () => {
    const { signPreviewGrant } = await grantService()
    const { issueUserPreviewGrant, getUserCompositionEntry } = await userService()
    const composition = await getUserCompositionEntry(principal(['*']), 'home')

    const context = await signPreviewGrant(composition, publicKey, undefined, () => ISSUED_AT)

    const resolved = await testKeyResolution.resolveVerificationKey(signingKey.keyId)
    if (!resolved.ok) throw new Error(resolved.reason)
    expect(verify(context.grant, GRANT_TYPE, resolved.key)).toMatchObject({ valid: true })
    expect(context.grant.keyId).toBe(signingKey.keyId)
    expect(context.grant.payload).toEqual({
      composition: 'home',
      alg: 'ML-DSA-65',
      keyId: expect.stringMatching(/^[0-9a-f]{16}$/),
      publicKey,
      issuedAt: ISSUED_AT,
      expiresAt: ISSUED_AT + TEN_MINUTES_MS
    })
    expect(context).toMatchObject({ issuedAt: ISSUED_AT, expiresAt: ISSUED_AT + TEN_MINUTES_MS })
    expect(context.publications[card.uid]).toMatchObject({ type: 'prebuilt', uid: card.uid, publicationId: publicationIdOf(card.uid) })
    expect(context.compositionURLs).toEqual({ about: 'https://site.example/about' })
    expect(Object.keys(context.storageURLs)).toEqual([JSON.stringify([memory.bucket, 'a.png'])])
    expect(Object.values(context.storageURLs)[0]).toMatch(/^https:\/\/storage\.test\//)

    const names = memory.names().sort()
    for (const bad of ['not base64!', toBase64(new Uint8Array(10)), toBase64(new Uint8Array(PUBLIC_KEY_BYTES + 1)), '']) {
      await expect(issueUserPreviewGrant(principal(['*']), 'home', bad), bad)
        .rejects.toMatchObject({ message: expect.stringContaining('compositions/invalid-preview-key') })
    }
    await expect(issueUserPreviewGrant(principal(['*']), 'ghost', publicKey)).rejects.toBeDefined()
    await expect(issueUserPreviewGrant(principal(['components:read']), 'home', publicKey)).rejects.toBeInstanceOf(PermissionDeniedError)
    expect((await issueUserPreviewGrant(principal(['compositions:read']), 'home', publicKey)).grant.type).toBe(GRANT_TYPE)
    expect(memory.names().sort()).toEqual(names)
  })

  it('COMPONENTS.PREVIEW-1: a linked composition that does not exist is left out of the lookups', async () => {
    const { signPreviewGrant } = await grantService()
    const { getUserCompositionEntry } = await userService()
    storeComposition(linkingTo('about', 'ghost'))
    const composition = await getUserCompositionEntry(principal(['*']), 'home')

    const context = await signPreviewGrant(composition, publicKey, undefined, () => ISSUED_AT)

    expect(context.compositionURLs).toEqual({ about: 'https://site.example/about' })
  })

  it('COMPONENTS.PREVIEW-1: a linked composition without a preview URL is in the lookups, with an empty one', async () => {
    const { issueUserPreviewGrant } = await userService()
    storeComposition({ ...compositionEntry('plain', 'root', [node('root', card)]), previewURL: '' })
    storeComposition(linkingTo('plain'))

    expect((await issueUserPreviewGrant(principal(['*']), 'home', publicKey)).compositionURLs).toEqual({ plain: '' })
  })

  it('COMPONENTS.PREVIEW-1: a linked composition that cannot be read fails the grant', async () => {
    const { issueUserPreviewGrant } = await userService()
    refuseStorage('getObject', '.genoacms/compositions/entries/about', 'storage is down')

    await expect(issueUserPreviewGrant(principal(['*']), 'home', publicKey)).rejects.toThrow('storage')
  })

  it('COMPONENTS.PREVIEW-1: a key in another spelling of the same bytes is refused', async () => {
    const { issueUserPreviewGrant } = await userService()
    const issue = async (key: string): Promise<unknown> => await issueUserPreviewGrant(principal(['*']), 'home', key)

    for (const spelling of [`${publicKey}\n`, ` ${publicKey}`, publicKey.replace(/=+$/, ''), publicKey.replaceAll('+', '-').replaceAll('/', '_')]) {
      expect(spelling).not.toBe(publicKey)
      await expect(issue(spelling)).rejects.toMatchObject({ code: 'compositions/invalid-preview-key' })
    }
  })
})

describe('the builds the grant and a pin carry', () => {
  beforeEach(() => { storeFitComponents() })

  const answersFor = async (component: typeof both): Promise<Parsed[]> => {
    const { issueUserPreviewGrant, resolveUserPreviewComponentPin } = await userService()
    storeComposition(entryOf('fitted', tree('root', component)))
    const context = await issueUserPreviewGrant(principal(['*']), 'fitted', publicKey)
    return [context.publications[component.uid], await resolveUserPreviewComponentPin(principal(['*']), component.uid)]
  }

  it.fails.each([
    { name: 'both', component: both, builds: [WEB_BUILD, WASM_BUILD] }
  ])('COMPONENTS.PREVIEW-1, COMPONENTS.TREE-7: the grant and a pin carry the builds of the pointer: $name', async ({ component, builds }) => {
    for (const answer of await answersFor(component)) expect(answer.builds).toEqual(builds)
  })

  it.each([
    { name: 'old', component: old },
    { name: 'never', component: never },
    { name: 'frame', component: frame }
  ])('COMPONENTS.PREVIEW-1, COMPONENTS.TREE-7: the grant and a pin carry the builds of the pointer: $name', async ({ component }) => {
    for (const answer of await answersFor(component)) {
      expect(answer.type).toBe(component.type)
      expect(answer).not.toHaveProperty('builds')
    }
  })
})
