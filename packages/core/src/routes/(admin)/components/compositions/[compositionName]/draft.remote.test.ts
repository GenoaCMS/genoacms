import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ml_dsa65 as scheme } from '@noble/post-quantum/ml-dsa.js'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { attribute, header, node, compositionEntry } from '#lib/script/testing/components.js'
import { storePublishedComponent, storeComposition, publicationIdOf } from '#lib/script/testing/componentStorage.js'
import { principal, type Parsed } from '#lib/script/testing/requests.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'

const request = vi.hoisted(() => ({ locals: {} as Record<string, unknown> }))

vi.mock('$app/server', () => ({
  command: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'command' } }),
  getRequestEvent: () => request
}))
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const remote = async (name: string, argument: unknown): Promise<Parsed> => {
  const path = './draft.remote'
  const commands = await import(/* @vite-ignore */ path)
  return await commands[name](argument)
}

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))
const publicKey = toBase64(scheme.keygen(new Uint8Array(scheme.lengths.seed as number).fill(4)).publicKey)

const card = header('1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', 'Card', [attribute.link('l', 'link')])

beforeEach(() => {
  memory.clear()
  storePublishedComponent(card)
  storeComposition(compositionEntry('home', 'n1', [node('n1', card, { l: [{ isExternal: false, compositionName: 'about' }] })]))
  storeComposition({ ...compositionEntry('about', 'n1', [node('n1', card)]), previewURL: 'https://site.example/about' })
  request.locals = { auth: principal(['compositions:read']) }
})

describe('the preview grant commands', () => {
  it('COMPONENTS.PREVIEW-1: a grant for a stored composition is answered with its lookups', async () => {
    const answer = await remote('issuePreviewGrant', { composition: 'home', publicKey })

    expect(answer.grant.type).toBe('genoacms.previewGrant.v1')
    expect(answer.compositionURLs).toEqual({ about: 'https://site.example/about' })
    expect(answer.publications[card.uid]).toMatchObject({ publicationId: publicationIdOf(card.uid) })
  })

  it('COMPONENTS.PREVIEW-1: an absent composition and a bad key are refused with their message', async () => {
    await expect(remote('issuePreviewGrant', { composition: 'ghost', publicKey })).rejects.toMatchObject({ status: 404 })
    await expect(remote('issuePreviewGrant', { composition: 'home', publicKey: 'AAAA' }))
      .rejects.toMatchObject({ status: 400, body: { message: expect.stringContaining('compositions/invalid-preview-key') } })
  })

  it('COMPONENTS.PREVIEW-1: only a composition name and a key are accepted', async () => {
    for (const argument of [{ composition: '', publicKey }, { composition: 42, publicKey }, { composition: 'home' }]) {
      await expect(remote('issuePreviewGrant', argument), JSON.stringify(argument)).rejects.toMatchObject({ status: 400 })
    }
  })

  it('COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: the lookups answer with compositions:read alone', async () => {
    expect(await remote('resolvePreviewComponentPin', card.uid)).toMatchObject({ type: 'prebuilt', uid: card.uid, publicationId: publicationIdOf(card.uid) })
    expect(await remote('resolvePreviewLinkURL', 'about')).toBe('https://site.example/about')
    expect(await remote('resolvePreviewStorageURL', { bucket: memory.bucket, name: 'a.png' })).toMatch(/^https:\/\/storage\.test\//)
  })

  it('COMPONENTS.PREVIEW-1: looking up a composition that does not exist answers 404 and names it', async () => {
    const refusal = { status: 404, body: { message: 'No composition named "ghost"' } }

    await expect(remote('resolvePreviewLinkURL', 'ghost')).rejects.toMatchObject(refusal)
    await expect(remote('issuePreviewGrant', { composition: 'ghost', publicKey })).rejects.toMatchObject(refusal)
  })

  it('COMPONENTS.PREVIEW-1, COMPONENTS.COMPOSITION-10: a denial propagates', async () => {
    request.locals = { auth: principal(['components:read']) }

    await expect(remote('issuePreviewGrant', { composition: 'home', publicKey })).rejects.toBeInstanceOf(PermissionDeniedError)
    await expect(remote('resolvePreviewLinkURL', 'about')).rejects.toBeInstanceOf(PermissionDeniedError)
  })
})
