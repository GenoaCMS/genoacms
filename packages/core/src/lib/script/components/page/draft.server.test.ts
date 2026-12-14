import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { isNotFound } from '@genoacms/contracts/storage'
import { readPageDraft } from '@genoacms/sdk/verify'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import {
  attribute, header, node, pageEntry, storeComponent, storePublishedComponent, storePublication, storePage, storedPage,
  publicationIdOf, pointerPath, entryPath, treePath
} from '#lib/script/testing/components.js'
import { clearDeclarations, declareWebhooks } from '#lib/script/testing/host.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { storeWebhookPolicy } from '#lib/script/testing/webhooks.js'
import { signingKey, testKeyResolution } from '#lib/script/testing/signingKeys.js'
import { importModule, principal, type Parsed } from '#lib/script/testing/requests.js'
import { sign, verify, type DocumentType } from '#lib/script/signing/envelope.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { PageEditError } from './edits'
import { getPageEntry } from './page.server'
import { generateUserReadablePageTree, getUserPageEntry, setUserValues } from './user.server'
import { pageEntryToReadableTree } from './tree/index'
import { getReadablePageTree } from './tree/io.server'

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).spyableProviders)
vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/signing/envelope.js', async (importOriginal) => {
  const envelope = await importOriginal<typeof import('#lib/script/signing/envelope.js')>()
  return { ...envelope, sign: vi.fn(envelope.sign) }
})

interface SavedPageDraft {
  envelope: Parsed
  signedAt: number
  built: boolean
}

const signUserPageDraft = async (ctx: AuthContext, name: string): Promise<SavedPageDraft> => {
  const service = await importModule('#lib/script/components/page/user.server.js')
  return await service.signUserPageDraft(ctx, name)
}

const signPageDraftAt = async (name: string, time: number): Promise<SavedPageDraft> => {
  const { signPageDraft } = await importModule('#lib/script/components/page/draft.server.js')
  return await signPageDraft(await getPageEntry(name), undefined, () => time)
}

const DRAFT_TYPE = 'genoacms.pageDraft.v1' as DocumentType
const WEBHOOK_URL = 'https://hooks.test/h'
const SECOND_PUBLICATION = '22222222-2222-4222-8222-222222222222'

const editor = principal(['*'])

const card = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Card', [
  attribute.string('heading-uid', 'heading'),
  attribute.string('body-uid', 'body', {}, 'markdown'),
  attribute.link('links-uid', 'links')
])
const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [attribute.components('children-uid', 'children')])
const strict = header('7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e', 'Strict', [attribute.components('slot-uid', 'slot', undefined, { minItems: 1 })])
const unpublished = header('6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', 'Unpublished', [], 'dynamic')

const storeHome = (values: Record<string, unknown> = {}): void => {
  storePage(pageEntry('home', 'root', [
    node('root', section, { 'children-uid': ['c1'] }),
    node('c1', card, {
      'heading-uid': 'first',
      'body-uid': '**bold**',
      'links-uid': [{ isExternal: true, url: 'https://example.com/' }],
      ...values
    })
  ]))
}

const versionOf = (name: string): string => memory.versionOf(entryPath(name)) as string
const build = async (name = 'home'): Promise<unknown> => await generateUserReadablePageTree(editor, await getUserPageEntry(editor, name))
const treeOf = async (name: string): Promise<Parsed> => await pageEntryToReadableTree(await getPageEntry(name))
const objectVersions = (): Array<[string, string | undefined]> => memory.names().sort().map(name => [name, memory.versionOf(name)])

beforeEach(() => {
  memory.clear()
  memorySecrets.clear()
  clearDeclarations()
  storePublishedComponent(card)
  storePublishedComponent(section)
  storePublishedComponent(strict)
  storeComponent(unpublished)
  storeHome()
  vi.mocked(sign).mockClear()
})

afterEach(() => {
  clearDeclarations()
  vi.restoreAllMocks()
})

describe('a draft of the saved page', () => {
  it.fails('DRF-1: a draft is the tree building would write, signed as a page draft', async () => {
    const { envelope } = await signUserPageDraft(editor, 'home')

    const key = await testKeyResolution.resolveVerificationKey(signingKey.keyId)
    if (!key.ok) throw new Error(key.reason)
    expect(envelope.keyId).toBe(signingKey.keyId)
    expect(verify(envelope, DRAFT_TYPE, key.key)).toMatchObject({ valid: true })
    expect(envelope.payload.root).toStrictEqual(await treeOf('home'))
  })

  it.fails('DRF-1: the SDK reads the payload as a page draft', async () => {
    const { envelope } = await signUserPageDraft(editor, 'home')

    const read = readPageDraft(envelope.payload)

    expect(read).toMatchObject({ ok: true, value: { draft: true, name: 'home', root: await treeOf('home') } })
  })

  it.fails('DRF-1: signedAt is the time of signing', async () => {
    const draft = await signPageDraftAt('home', 1797206400000)

    expect(draft.envelope.payload.signedAt).toBe(1797206400000)
    expect(draft.signedAt).toBe(1797206400000)
  })

  it.fails('DRF-1: each node pins its component\'s current publication', async () => {
    await build()
    storePublication(card.uid, SECOND_PUBLICATION)

    const { envelope } = await signUserPageDraft(editor, 'home')

    expect(envelope.payload.root.publicationId).toBe(publicationIdOf(section.uid))
    expect(envelope.payload.root.data.children[0].publicationId).toBe(SECOND_PUBLICATION)
  })

  it.fails('DRF-1: a node of a component never published is signed without a pin', async () => {
    storePage(pageEntry('drafts', 'n1', [node('n1', unpublished)]))
    expect(memory.has(pointerPath(unpublished.uid))).toBe(false)

    const { envelope } = await signUserPageDraft(editor, 'drafts')

    expect(envelope.payload.root).toMatchObject({ component: 'Unpublished' })
    expect(envelope.payload.root).not.toHaveProperty('uid')
    expect(envelope.payload.root).not.toHaveProperty('publicationId')
  })

  it.fails('DRF-1: obtaining a draft writes nothing and tells no webhook', async () => {
    await build()
    declareWebhooks({ attempts: 1 })
    storeWebhookPolicy([new URL(WEBHOOK_URL).origin])
    storePage({ ...storedPage('home'), webhookURLs: [WEBHOOK_URL] })
    const sent = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
    const before = objectVersions()

    await signUserPageDraft(editor, 'home')
    await signUserPageDraft(editor, 'home')

    expect(objectVersions()).toStrictEqual(before)
    expect(sent).not.toHaveBeenCalled()
  })

  it.fails('DRF-1: a draft is never read as a published tree', async () => {
    const { envelope } = await signUserPageDraft(editor, 'home')
    memory.set(treePath('home'), JSON.stringify(envelope))

    await expect(getReadablePageTree('home')).rejects.toThrow(/^pages\/tree-unverifiable:/)
  })

  it.fails('DRF-1: a slot under its minimum is refused', async () => {
    storePage(pageEntry('constrained', 'root', [node('root', strict, { 'slot-uid': [] })]))

    await expect(signUserPageDraft(editor, 'constrained')).rejects.toMatchObject({
      message: 'pages/slot-under-minimum: root: slot-uid needs at least 1 items'
    })
    expect(sign).not.toHaveBeenCalled()
  })

  it.fails('DRF-1: an absent page is no such page, a missing link target is not', async () => {
    storeHome({ 'links-uid': [{ isExternal: false, pageName: 'nowhere' }] })

    const ghost = await signUserPageDraft(editor, 'ghost').catch((cause: unknown) => cause)
    const linking = await signUserPageDraft(editor, 'home').catch((cause: unknown) => cause)

    expect(ghost).toBeInstanceOf(PageEditError)
    expect(ghost).toMatchObject({ code: 'pages/no-such-page', message: 'No page named "ghost"' })
    expect(isNotFound(linking), String(linking)).toBe(true)
    expect(linking).not.toBeInstanceOf(PageEditError)
  })

  it.fails('DRF-1, PGE-10: a principal without pages:read is denied', async () => {
    const reads = vi.spyOn(memoryProviders, 'getObject')
    const listings = vi.spyOn(memoryProviders, 'listDirectory')

    await expect(signUserPageDraft(principal(['pages:content_edit']), 'home')).rejects.toBeInstanceOf(PermissionDeniedError)

    expect(reads).not.toHaveBeenCalled()
    expect(listings).not.toHaveBeenCalled()
  })
})

describe('whether the saved page differs from the one built', () => {
  const builtAfterSigning = async (): Promise<boolean> => (await signUserPageDraft(editor, 'home')).built

  it.fails('DRF-3: a page never built differs', async () => {
    expect(await builtAfterSigning()).toBe(false)
  })

  it.fails('DRF-3: a page built since its last save does not differ', async () => {
    await build()

    expect(await builtAfterSigning()).toBe(true)
  })

  it.fails('DRF-3: a saved change makes the page differ', async () => {
    await build()
    await setUserValues(editor, 'home', versionOf('home'), 'c1', { 'heading-uid': 'second' })

    expect(await builtAfterSigning()).toBe(false)
  })

  it.fails('DRF-3: a component published again does not make the page differ', async () => {
    await build()
    storePublication(card.uid, SECOND_PUBLICATION)

    const draft = await signUserPageDraft(editor, 'home')

    expect(draft.built).toBe(true)
    expect(draft.envelope.payload.root.data.children[0].publicationId).toBe(SECOND_PUBLICATION)
  })

  it.fails('DRF-3: an unusable record makes the page differ', async () => {
    await build()
    memory.set('.genoacms/pages/builds/home', '{}')

    const draft = await signUserPageDraft(editor, 'home')

    expect(draft.built).toBe(false)
    expect(draft.envelope.type).toBe(DRAFT_TYPE)
  })
})
