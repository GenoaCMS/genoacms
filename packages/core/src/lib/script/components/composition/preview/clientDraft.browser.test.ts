import { describe, it, expect } from 'vitest'
import { Verifier } from '@genoacms/sdk/verify'
import { ml_dsa65 as subordinate } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_sha2_128s as rootScheme } from '@noble/post-quantum/slh-dsa.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { digest, type JsonValue } from '#lib/script/signing/canonical.js'
import { attribute, header, node } from '#lib/script/testing/components.js'
import type { Parsed } from '#lib/script/testing/requests.js'
import { WEB_BUILD, WASM_BUILD, web, wasm, both, old, never, frame, fitHeaders, fitPublications, tree, contentsOf, doesNotFit, publishAgain } from '#lib/script/testing/fitComponents.js'

/** COMPONENTS.PREVIEW-3, SDK.PREVIEW-4: what the browser signs, read by the SDK's own verifier. */

const SIGNING_MS = 120_000
const ISSUED_AT = 1_797_206_400_000
const NOW = ISSUED_AT + 1_000
const TEN_MINUTES_MS = 600_000
const MANIFEST_PATH = '.genoacms/keys/public.json'

const clientDraft = async (): Promise<Parsed> => {
  const path = './clientDraft'
  return await import(/* @vite-ignore */ path)
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
const hex = (bytes: Uint8Array): string => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
const keyIdOf = (publicKey: Uint8Array): string => hex(sha256(publicKey)).slice(0, 16)

const signed = (alg: string, keyId: string, type: string, payload: JsonValue, secretKey: Uint8Array, scheme: { sign: (message: Uint8Array, key: Uint8Array) => Uint8Array }) => ({
  alg,
  keyId,
  type,
  payload,
  signature: toBase64(scheme.sign(digest({ alg, keyId, type, payload } as JsonValue), secretKey))
})

const root = rootScheme.keygen(new Uint8Array(rootScheme.lengths.seed as number).fill(1))
const issuer = subordinate.keygen(new Uint8Array(subordinate.lengths.seed as number).fill(2))
const issuerId = keyIdOf(issuer.publicKey)

const served = (): Record<string, unknown> => ({
  [MANIFEST_PATH]: signed('SLH-DSA-SHA2-128s', keyIdOf(root.publicKey), 'genoacms.keyRegistry.v2', {
    sequence: 1,
    current: issuerId,
    keys: [{ keyId: issuerId, alg: 'ML-DSA-65', digest: hex(sha256(issuer.publicKey)), createdAt: 1 }]
  } as JsonValue, root.secretKey, rootScheme),
  [`.genoacms/keys/public/${issuerId}.json`]: { keyId: issuerId, alg: 'ML-DSA-65', publicKey: toBase64(issuer.publicKey) }
})

const grantFor = (publicKeyBase64: string, keyId: string, over: Record<string, unknown> = {}) => signed('ML-DSA-65', issuerId, 'genoacms.previewGrant.v1', {
  composition: 'home',
  alg: 'ML-DSA-65',
  keyId,
  publicKey: publicKeyBase64,
  issuedAt: ISSUED_AT,
  expiresAt: ISSUED_AT + TEN_MINUTES_MS,
  ...over
} as JsonValue, issuer.secretKey, subordinate)

const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [attribute.components('children-uid', 'children')])
const card = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Card', [
  attribute.string('heading-uid', 'heading'),
  attribute.string('body-uid', 'body', {}, 'markdown'),
  attribute.link('links-uid', 'links'),
  attribute.storageResource('files-uid', 'files'),
  attribute.documentReference('refs-uid', 'authors')
])
const headers = new Map([[section.uid, section], [card.uid, card]])

const context = {
  publications: {
    [section.uid]: { type: 'prebuilt', uid: section.uid, publicationId: 'pub-section' },
    [card.uid]: { type: 'prebuilt', uid: card.uid, publicationId: 'pub-card' }
  },
  compositionURLs: { about: 'https://site.example/about' },
  storageURLs: { [JSON.stringify(['genoacms', 'a.png'])]: 'https://storage.test/a.png' }
}

const contents = (): Parsed => ({
  rootNodeUid: 'root',
  nodes: {
    root: node('root', section, { 'children-uid': ['c1'] }),
    c1: node('c1', card, {
      'heading-uid': 'Hello',
      'body-uid': '**bold** <script>alert(1)</script>',
      'links-uid': [{ isExternal: false, compositionName: 'about' }, { isExternal: true, url: 'https://example.com/' }],
      'files-uid': [{ bucket: 'genoacms', name: 'a.png' }],
      'refs-uid': [{ collection: 'authors', id: 'a1' }]
    })
  }
})

describe('the live draft of the browser', () => {
  it('COMPONENTS.PREVIEW-1: a composition or component named like an object member is looked up, not taken from the record', async () => {
    const { unresolvedReferences, buildClientReadableTree } = await clientDraft()
    const linking = { rootNodeUid: 'c1', nodes: { c1: node('c1', { ...card, uid: 'constructor' }, { 'links-uid': [{ isExternal: false, compositionName: 'constructor' }] }) } }
    const known = new Map([['constructor', { ...card, uid: 'constructor' }]])

    expect(unresolvedReferences(linking, known, context)).toMatchObject({ compositions: ['constructor'], components: ['constructor'] })
    expect((await buildClientReadableTree(linking, known, context)).data.links).toEqual([''])
  })

  it('COMPONENTS.TREE-3: a draft holds no style and no form of its markdown', async () => {
    const { buildClientReadableTree } = await clientDraft()
    const body = 'Kept <style>.gone { color: red }</style>\n\n<form action="https://evil.test/"><p>asked</p></form>'
    const written = { rootNodeUid: 'c1', nodes: { c1: node('c1', card, { 'body-uid': body }) } }

    const tree = await buildClientReadableTree(written, headers, context)

    expect(tree.data.body).not.toContain('<style')
    expect(tree.data.body).not.toContain('.gone')
    expect(tree.data.body).not.toContain('<form')
    expect(tree.data.body).not.toContain('action=')
    expect(tree.data.body).toContain('Kept')
    expect(tree.data.body).toContain('<p>asked</p>')
  })

  it('COMPONENTS.PREVIEW-3, SDK.PREVIEW-4: browser ephemeral ML-DSA-65 signer produces drafts verified by SDK Verifier', async () => {
    const { createEphemeralPreviewSigner, buildClientReadableTree } = await clientDraft()
    const signer = createEphemeralPreviewSigner()
    expect(signer.keyId).toMatch(/^[0-9a-f]{16}$/)
    expect(signer.keyId).toBe(keyIdOf(Uint8Array.from(atob(signer.publicKeyBase64), character => character.charCodeAt(0))))

    const tree = await buildClientReadableTree(contents(), headers, context)
    expect(tree).toMatchObject({ component: 'Section', type: 'prebuilt', uid: section.uid, publicationId: 'pub-section', nodeUid: 'root' })
    const [child] = tree.data.children
    expect(child).toMatchObject({ component: 'Card', nodeUid: 'c1', uid: card.uid, publicationId: 'pub-card' })
    expect(child.data.heading).toBe('Hello')
    expect(child.data.body).toContain('<strong>bold</strong>')
    expect(child.data.body).not.toContain('<script')
    expect(child.data.links).toEqual(['https://site.example/about', 'https://example.com/'])
    expect(child.data.files).toEqual(['https://storage.test/a.png'])
    expect(child.data.authors).toEqual([{ collection: 'authors', id: 'a1' }])

    const draft = signer.signDraft('home', tree, ISSUED_AT + 500)
    expect(draft).toMatchObject({ alg: 'ML-DSA-65', keyId: signer.keyId, type: 'genoacms.compositionDraft.v1' })
    expect(draft.payload).toMatchObject({ draft: true, name: 'home', signedAt: ISSUED_AT + 500 })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const verifier = new Verifier({ rootPublicKey: root.publicKey, source: { read: async path => path in served() ? JSON.stringify(served()[path]) : undefined } }) as any
    const grant = grantFor(signer.publicKeyBase64, signer.keyId)
    const verdict = await verifier.compositionDraft(draft, grant, NOW)

    expect(verdict).toMatchObject({ valid: true, value: { name: 'home', root: { nodeUid: 'root' } } })
    expect(verdict.value.root.data.children[0].nodeUid).toBe('c1')
    expect(verdict.value.root.data.children[0].data.authors).toEqual([{ collection: 'authors', id: 'a1' }])
    expect(await verifier.compositionDraft(draft, grantFor(signer.publicKeyBase64, signer.keyId, { composition: 'about' }), NOW))
      .toMatchObject({ valid: false })
    const other = createEphemeralPreviewSigner()
    expect(other.keyId).not.toBe(signer.keyId)
    expect(await verifier.compositionDraft(other.signDraft('home', tree, ISSUED_AT + 500), grant, NOW))
      .toEqual({ valid: false, reason: 'preview-grant-key-mismatch' })
  }, SIGNING_MS)
})

const fitContext = () => {
  const published = [...fitPublications()].map(([uid, publication]): [string, object] => {
    const type = uid === frame.uid ? 'prebuilt' : 'dynamic'
    return [uid, { type, uid, publicationId: `pub-${uid}`, ...publication }]
  })
  const unpublished: [string, object] = [never.uid, { type: 'dynamic' }]
  return { publications: Object.fromEntries([...published, unpublished]), compositionURLs: {}, storageURLs: {} }
}

describe('a draft where a component does not fit', () => {
  const draftOf = async (root: ReturnType<typeof tree>): Promise<Parsed> => {
    const { buildClientReadableTree } = await clientDraft()
    return await buildClientReadableTree(contentsOf(root), fitHeaders(), fitContext())
  }

  it.each([
    { name: 'a misfit', root: tree('root', frame, [tree('w', wasm, [tree('x', web)])]), message: `${doesNotFit('web', 'wasm')} (node x)` },
    { name: 'an old', root: tree('root', frame, [tree('o', old)]), message: `${publishAgain('old')} (node o)` }
  ])('COMPONENTS.TREE-7, COMPONENTS.PREVIEW-1: a draft is refused as a build is: $name', async ({ root, message }) => {
    await expect(draftOf(root)).rejects.toMatchObject({ message })
  })

  it.each([
    { name: 'a never under wasm', root: tree('w', wasm, [tree('n', never)]) }
  ])('COMPONENTS.TREE-7, COMPONENTS.PREVIEW-1: a draft is refused as a build is: $name', async ({ root }) => {
    const built = await draftOf(root)

    expect(built.data['slot-uid']).toEqual([{ component: 'never', type: 'dynamic', nodeUid: 'n', data: { 'slot-uid': [] } }])
  })

  it('COMPONENTS.TREE-7, COMPONENTS.PREVIEW-1: a slot under its minimum is refused before a misfit', async () => {
    const { buildClientReadableTree } = await clientDraft()
    const headers = fitHeaders()
    const strict = structuredClone(frame)
    Object.assign(strict.attributes['slot-uid'].schema, { minItems: 2 })
    headers.set(frame.uid, strict)
    const root = tree('root', frame, [tree('w', wasm, [tree('x', web)])])

    await expect(buildClientReadableTree(contentsOf(root), headers, fitContext())).rejects.toThrow(/slot-under-minimum/)
  })

  it('COMPONENTS.PREVIEW-1, COMPONENTS.TREE-2: the builds are not in the tree of a draft', async () => {
    expect(fitPublications().get(both.uid)).toEqual({ builds: [WEB_BUILD, WASM_BUILD] })

    const built = await draftOf(tree('b', both))

    expect(Object.keys(built).sort()).toEqual(['component', 'data', 'nodeUid', 'publicationId', 'type', 'uid'])
  })
})
