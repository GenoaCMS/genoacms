import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import type { Frame, Locator, Page } from 'playwright'
import { parse as parseFlatted, stringify as stringifyFlatted } from 'flatted'
import runtime from '@genoacms/adapter-gcp/storage/runtime'
import { startServer, type RunningServer, type User } from './server'
import { enabled, removeInstance, writeObject } from './bucket'
import { launchBrowser, closeBrowser, signedInSession, visit, hydrated, type Session } from './browser'
import { readKeyFile, readManifestPayload, readStoredJSON } from './signing'
import { startPreviewSite, type PreviewSite } from './previewSite'
import { verify, fromBase64, type DocumentType, type SignedEnvelope } from '../src/lib/script/signing/envelope'
import type { AlgorithmName } from '../src/lib/script/signing/algorithms'
import { attributeTypeLabel } from '../src/lib/components/components/utils'
import type { AttributeType } from '../src/lib/script/components/componentHeader/component/types'

const password = (): string => randomBytes(18).toString('base64url')
const run = randomBytes(4).toString('hex')

const ada: User = { subject: 'e2e-ada', email: 'ada@e2e.test', password: password() }

const SETUP_TIMEOUT_MS = 600_000
const TEARDOWN_TIMEOUT_MS = 120_000
const TEST_TIMEOUT_MS = 180_000
const SLOW_MS = 30_000
const SETTLE_MS = 2_000
const PROJECT = process.env.GENOACMS_TEST_GCP_PROJECT ?? 'genoacms'
const BUCKET = process.env.GENOACMS_TEST_GCP_BUCKET ?? 'genoacms-tests'

const DRAFT_TYPE = 'genoacms.compositionDraft.v1' as DocumentType
const GRANT_TYPE = 'genoacms.previewGrant.v1' as DocumentType
const NOT_A_WEB_URL = 'The preview URL must be an http: or https: URL without credentials'
const INVALID_PREVIEW_URL = 'compositions/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials'

const VALUE = 'headline'
const SLOT = 'body'
const COMPONENT = `E2EPreviewed${run}`
const STRICT_COMPONENT = `E2EStrict${run}`
const compositionName = (suffix: string): string => `e2e-${run}-${suffix}`

interface CompositionDraft { draft: true, name: string, signedAt: number, root: { nodeUid?: string, data: Record<string, unknown> } }
type DraftEnvelope = SignedEnvelope & { payload: CompositionDraft }
type GrantEnvelope = SignedEnvelope & { payload: { composition: string, alg: AlgorithmName, keyId: string, publicKey: string, issuedAt: number, expiresAt: number } }
interface Received { origin: string, data: { protocol: string, kind: string, id: string, draft: DraftEnvelope, grant?: GrantEnvelope } }

let server: RunningServer
let session: Session
let site: PreviewSite

const shown = async (locator: Locator): Promise<void> => { await locator.first().waitFor({ state: 'visible', timeout: SLOW_MS }) }
const reported = async (page: Page, text: string | RegExp): Promise<void> => { await shown(page.getByText(text)) }
const button = (page: Page, name: string): Locator => page.getByRole('button', { name })
const settle = async (page: Page): Promise<void> => { await page.waitForTimeout(SETTLE_MS) }
const once = <T>(prepare: () => Promise<T>): (() => Promise<T>) => {
  let prepared: Promise<T> | undefined
  return async () => await (prepared ??= prepare())
}

const entryPath = (name: string): string => `.genoacms/compositions/entries/${name}`
const treePath = (name: string): string => `.genoacms/compositions/readables/${name}`
const buildRecordPath = (name: string): string => `.genoacms/compositions/builds/${name}`

async function register (page: Page, name: string): Promise<void> {
  await visit(page, '/components/registrar')
  await button(page, 'Register component').click()
  const dialog = page.getByRole('dialog', { name: 'Register a new component' })
  await dialog.getByLabel('Component name:').fill(name)
  await dialog.getByRole('radio', { name: 'Already coded in my app' }).check()
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.waitForURL(/\/components\/registrar\/[^/]+$/, { timeout: SLOW_MS })
  await visit(page, new URL(page.url()).pathname)
}

async function addAttribute (page: Page, type: AttributeType, name: string): Promise<void> {
  await button(page, 'Add attribute').click()
  const dialog = page.getByRole('dialog', { name: 'New attribute' })
  await dialog.getByRole('button', { name: attributeTypeLabel(type), exact: true }).click()
  const field = page.getByLabel('Label:').last()
  await shown(field)
  await field.fill(name)
  await page.getByLabel('Prop name:').last().fill(name)
}

async function submitAndPublish (page: Page): Promise<void> {
  await button(page, 'Submit').click()
  await reported(page, /updated|saved/i)
  await button(page, 'Publish').click()
  const dialog = page.getByRole('dialog', { name: 'Publish the component' })
  await dialog.getByRole('textbox').last().pressSequentially('published by the end-to-end suite')
  await dialog.getByRole('button', { name: /publish/i }).click()
  await reported(page, 'Component published')
}

async function publishComponents (page: Page): Promise<void> {
  await register(page, COMPONENT)
  await addAttribute(page, 'string', VALUE)
  await submitAndPublish(page)

  await register(page, STRICT_COMPONENT)
  await addAttribute(page, 'components', SLOT)
  await page.getByLabel('Minimum instances:').fill('1')
  await submitAndPublish(page)
}

async function createComposition (page: Page, name: string, component = COMPONENT): Promise<void> {
  await visit(page, '/components/compositions')
  await button(page, 'Create composition').click()
  const dialog = page.getByRole('dialog', { name: 'Create a new composition' })
  await dialog.getByLabel('Name:').fill(name)
  await dialog.getByLabel('Component:').selectOption({ label: component })
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page.waitForURL(url => url.pathname.startsWith(`/components/compositions/${name}/`), { timeout: SLOW_MS })
}

async function openComposition (page: Page, name: string): Promise<void> {
  await visit(page, `/components/compositions/${name}`)
  await shown(page.getByRole('heading', { name }))
}

async function submitPreviewURL (page: Page, url: string): Promise<void> {
  await button(page, 'Update preview URL').click()
  const dialog = page.getByRole('dialog', { name: 'Edit preview URL:' })
  await dialog.getByRole('textbox').fill(url)
  await dialog.getByRole('button', { name: /save/i }).click()
}

async function framedComposition (page: Page, name: string, url = site.url(name), component = COMPONENT): Promise<string> {
  await createComposition(page, name, component)
  await openComposition(page, name)
  await submitPreviewURL(page, url)
  await reported(page, 'Edit successful')
  return name
}

async function pressAndWait (page: Page, name: string, outcome: string): Promise<void> {
  await expect.poll(async () => await page.getByText(outcome, { exact: true }).count(), { timeout: SLOW_MS }).toBe(0)
  await page.getByRole('button', { name, exact: true }).click()
  await shown(page.getByText(outcome, { exact: true }))
}

async function build (page: Page, name: string): Promise<void> {
  await openComposition(page, name)
  await pressAndWait(page, 'Build', 'Built')
}

const valueField = (page: Page): Locator => page.locator('.card').filter({ hasText: VALUE }).getByRole('textbox')

async function saveValue (page: Page, value: string): Promise<void> {
  await valueField(page).fill(value)
  await pressAndWait(page, 'Save', 'Saved')
}

async function objectText (name: string): Promise<string> {
  const storage = await runtime.create({ projectId: PROJECT }, { name: 'e2e', resources: [BUCKET] })
  const object = await storage.getObject({ bucket: BUCKET, name })
  const chunks: Buffer[] = []
  for await (const chunk of object.data as AsyncIterable<Buffer>) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

async function withStoredPreviewURL (page: Page, name: string, previewURL: string): Promise<void> {
  await createComposition(page, name)
  const stored = parseFlatted(await objectText(entryPath(name))) as object
  await writeObject(entryPath(name), stringifyFlatted({ ...stored, previewURL }))
}

const siteFrame = (page: Page): Frame | undefined => page.frames().find(frame => frame.url().startsWith(site.origin))

async function loadedSiteFrame (page: Page): Promise<Frame> {
  await expect.poll(async () => await siteFrame(page)?.evaluate(() => 'received' in window), { timeout: SLOW_MS }).toBe(true)
  return siteFrame(page) as Frame
}

async function received (page: Page): Promise<Received[]> {
  const frame = await loadedSiteFrame(page)
  return await frame.evaluate(() => (window as unknown as { received: Received[] }).received)
}

async function drafts (page: Page): Promise<DraftEnvelope[]> {
  const envelopes = (await received(page)).map(message => message.data.draft)
  return [...new Map(envelopes.map(envelope => [envelope.signature, envelope])).values()]
}

async function latestDraft (page: Page): Promise<DraftEnvelope> {
  await expect.poll(async () => (await drafts(page)).length, { timeout: SLOW_MS }).toBeGreaterThan(0)
  return (await drafts(page)).at(-1) as DraftEnvelope
}

async function draftHolding (page: Page, value: string): Promise<DraftEnvelope> {
  await expect.poll(async () => (await drafts(page)).at(-1)?.payload.root.data[VALUE], { timeout: SLOW_MS }).toBe(value)
  return await latestDraft(page)
}

async function sendReady (page: Page, name: string): Promise<void> {
  const frame = await loadedSiteFrame(page)
  await frame.evaluate(ready => { window.parent.postMessage({ protocol: 'genoacms.preview.v1', kind: 'ready', composition: ready }, '*') }, name)
}

async function verifiedDelegatedDraft (message: Received['data'], compositionName: string): Promise<boolean> {
  const { grant, draft } = message
  if (grant === undefined) return false
  const { current } = await readManifestPayload()
  const key = await readKeyFile(current)
  const cmsPublicKey = fromBase64(key?.publicKey ?? '')
  if (key === undefined || cmsPublicKey === undefined || grant.keyId !== current) return false
  if (!verify(grant, GRANT_TYPE, { alg: key.alg as AlgorithmName, publicKey: cmsPublicKey }).valid) return false
  if (grant.payload.composition !== compositionName || draft.keyId !== grant.payload.keyId) return false
  const delegatedPublicKey = fromBase64(grant.payload.publicKey)
  if (delegatedPublicKey === undefined) return false
  return verify(draft, DRAFT_TYPE, { alg: grant.payload.alg, publicKey: delegatedPublicKey }).valid
}

async function navigateByLink (page: Page, name: string): Promise<void> {
  await page.evaluate(href => {
    const link = Object.assign(document.createElement('a'), { href, textContent: 'e2e navigation' })
    document.querySelector('h1')?.after(link)
    Object.assign(window, { notReloaded: true })
  }, `/components/compositions/${name}`)
  await page.getByRole('link', { name: 'e2e navigation' }).click()
  await shown(page.getByRole('heading', { name }))
  await expect.poll(() => siteFrame(page)?.url(), { timeout: SLOW_MS }).toBe(site.url(name))
  expect(await page.evaluate(() => 'notReloaded' in window)).toBe(true)
}

async function expectNotFramed (page: Page, name: string): Promise<void> {
  await openComposition(page, name)
  await reported(page, NOT_A_WEB_URL)
  expect(await page.locator('iframe').count()).toBe(0)
}

describe.skipIf(!enabled).sequential('composition preview through the running server', { timeout: TEST_TIMEOUT_MS }, () => {
  beforeAll(async () => {
    await removeInstance()
    site = await startPreviewSite()
    server = await startServer({ primary: [ada] })
    await launchBrowser()
    session = await signedInSession(server, ada)
    await publishComponents(session.page)
  }, SETUP_TIMEOUT_MS)

  afterAll(async () => {
    await closeBrowser()
    await server?.stop()
    await site?.close()
    await removeInstance()
  }, TEARDOWN_TIMEOUT_MS)

  describe('a composition never built', () => {
    const neverBuilt = once(async () => await framedComposition(session.page, compositionName('never-built')))

    it('COMPONENTS.J-9a, COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3: a composition never built is previewed when it opens', async () => {
      const { page } = session
      const name = await neverBuilt()

      await openComposition(page, name)
      const draft = await latestDraft(page)
      await settle(page)

      expect(await drafts(page)).toHaveLength(1)
      const messages = await received(page)
      expect(messages.every(message => message.origin === server.origin)).toBe(true)
      expect(await verifiedDelegatedDraft(messages[0].data, name)).toBe(true)
      expect(draft.payload.name).toBe(name)
    })

    it('COMPONENTS.J-9a, COMPONENTS.PREVIEW-1: obtaining a draft writes no tree and no build record', async () => {
      const { page } = session
      const name = await neverBuilt()

      await openComposition(page, name)
      await latestDraft(page)

      expect(await readStoredJSON(treePath(name))).toBeUndefined()
      expect(await readStoredJSON(buildRecordPath(name))).toBeUndefined()
    })
  })

  describe('a built composition', () => {
    const built = once(async () => {
      const name = await framedComposition(session.page, compositionName('built'))
      await build(session.page, name)
      return name
    })

    it('COMPONENTS.J-6a, COMPONENTS.PREVIEW-5: building records the digest of the contents built', async () => {
      const name = await built()

      expect(await readStoredJSON(buildRecordPath(name))).toEqual({ contentsDigest: expect.stringMatching(/^[0-9a-f]{64}$/) })
    })

    it('COMPONENTS.J-9a, COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-5: a built composition still sends an initial delegated draft with nodeUid on opening', async () => {
      const { page } = session
      const name = await built()

      await openComposition(page, name)
      const draft = await latestDraft(page)
      const messages = await received(page)

      expect(draft.payload.name).toBe(name)
      expect(typeof draft.payload.root.nodeUid).toBe('string')
      expect(await verifiedDelegatedDraft(messages.at(-1)!.data, name)).toBe(true)
    })
  })

  describe('an open composition', () => {
    async function openFramedComposition (page: Page, suffix: string): Promise<string> {
      const name = await framedComposition(page, compositionName(suffix))
      await openComposition(page, name)
      await latestDraft(page)
      return name
    }

    it('COMPONENTS.J-9a, COMPONENTS.PREVIEW-3: each save sends a draft holding the saved value', async () => {
      const { page } = session
      await openFramedComposition(page, 'each-save')
      const previous = await latestDraft(page)

      await saveValue(page, `saved ${run}`)
      const next = await draftHolding(page, `saved ${run}`)

      expect(next.payload.signedAt).toBeGreaterThan(previous.payload.signedAt)
    })

    it('COMPONENTS.J-9a, COMPONENTS.PREVIEW-3: a ready is answered with the latest draft', async () => {
      const { page } = session
      const name = await openFramedComposition(page, 'ready')
      await saveValue(page, `first ${run}`)
      await draftHolding(page, `first ${run}`)
      await saveValue(page, `second ${run}`)
      const second = await draftHolding(page, `second ${run}`)
      await settle(page)
      const before = (await received(page)).length

      await sendReady(page, name)

      await expect.poll(async () => (await received(page)).length, { timeout: SLOW_MS }).toBeGreaterThan(before)
      expect((await received(page)).at(-1)?.data.draft.payload.signedAt).toBe(second.payload.signedAt)
    })

    it('COMPONENTS.J-9a, COMPONENTS.PREVIEW-3: typing sends a live draft without saving', async () => {
      const { page } = session
      await openFramedComposition(page, 'typed')
      await settle(page)
      const typed = `typed ${run}`

      await valueField(page).pressSequentially(typed)
      await draftHolding(page, typed)

      expect(await page.getByText('Saved', { exact: true }).count()).toBe(0)
    })

    it('COMPONENTS.J-9a, COMPONENTS.PREVIEW-4: an accepted draft shows nothing', async () => {
      const { page } = session
      await openFramedComposition(page, 'accepted')

      await saveValue(page, `accepted ${run}`)
      await draftHolding(page, `accepted ${run}`)
      await settle(page)

      expect(await page.getByText(/Preview (unavailable|refused)/).count()).toBe(0)
    })
  })

  describe('a draft that cannot be shown', () => {
    it('COMPONENTS.J-9b, COMPONENTS.PREVIEW-4: a refused draft is shown', async () => {
      const { page } = session
      const name = compositionName('refused')
      await framedComposition(page, name, site.url(name, 'node-unpublished: Hero'))
      await openComposition(page, name)

      await saveValue(page, `refused ${run}`)

      await reported(page, 'Preview refused: node-unpublished: Hero')
    })

    it('COMPONENTS.J-9b, COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-4: a slot under its minimum is shown as unavailable', async () => {
      const { page } = session
      const name = compositionName('strict')
      await framedComposition(page, name, site.url(name), STRICT_COMPONENT)

      await openComposition(page, name)

      await reported(page, /Preview unavailable: compositions\/slot-under-minimum: /)
      await settle(page)
      expect(await received(page)).toEqual([])
    })
  })

  describe('a preview URL of another scheme', () => {
    it('COMPONENTS.J-9c, COMPONENTS.COMPOSITION-6: a javascript: preview URL is refused in the dialog', async () => {
      const { page } = session
      const name = await framedComposition(page, compositionName('dialog'))
      await openComposition(page, name)

      await submitPreviewURL(page, 'javascript:parent.ran=1')

      await reported(page, INVALID_PREVIEW_URL)
      await page.reload()
      await hydrated(page)
      await shown(page.locator('iframe'))
      expect(await page.locator('iframe').getAttribute('src')).toBe(site.url(name))
    })
  })

  describe('navigating between compositions', () => {
    it('COMPONENTS.J-9a, COMPONENTS.PREVIEW-3: navigating to another composition opens it afresh', async () => {
      const { page } = session
      const a = await framedComposition(page, compositionName('a'))
      await build(page, a)
      await saveValue(page, `changed ${run}`)
      const b = await framedComposition(page, compositionName('b'))
      await build(page, b)
      await openComposition(page, a)
      expect((await latestDraft(page)).payload.name).toBe(a)

      await navigateByLink(page, b)
      await latestDraft(page)
      await sendReady(page, a)
      await sendReady(page, b)
      await settle(page)

      const messages = await received(page)
      expect(messages.length).toBeGreaterThan(0)
      expect(messages.every(message => message.data.draft.payload.name === b)).toBe(true)
    })
  })

  describe('a preview URL stored already', () => {
    it('COMPONENTS.J-9c, COMPONENTS.PREVIEW-2: a stored preview URL with credentials is not framed', async () => {
      const { page } = session
      const name = compositionName('credentials')
      await withStoredPreviewURL(page, name, 'https://user:pass@127.0.0.1:1/')

      await expectNotFramed(page, name)
    })

    it('COMPONENTS.J-9c, COMPONENTS.PREVIEW-2: a stored javascript: preview URL is not framed', async () => {
      const { page } = session
      const name = compositionName('scripted')
      await withStoredPreviewURL(page, name, 'javascript:parent.ran=1')

      await expectNotFramed(page, name)

      expect(await page.evaluate(() => (window as unknown as { ran?: unknown }).ran)).toBeUndefined()
    })
  })

  describe('a live delegated preview', () => {
    it('SDK.J-2c, COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3, SDK.PREVIEW-5: live typing updates preview before save, click selects node, presets resize', async () => {
      const { page } = session
      const name = compositionName('live')
      await createComposition(page, name)
      const rootUid = new URL(page.url()).pathname.split('/').pop() ?? ''
      await openComposition(page, name)
      await submitPreviewURL(page, site.url(name, undefined, rootUid))
      await reported(page, 'Edit successful')
      await page.reload()
      await hydrated(page)
      await latestDraft(page)

      const typed = `typed without saving ${run}`
      await valueField(page).fill(typed)
      await expect.poll(async () => (await received(page)).some(message => JSON.stringify(message.data.draft).includes(typed)), { timeout: SLOW_MS }).toBe(true)
      const live = (await received(page)).at(-1)?.data as unknown as { grant: SignedEnvelope, draft: DraftEnvelope }
      expect(live.grant.type).toBe('genoacms.previewGrant.v1')
      expect(await page.getByText('Saved').count()).toBe(0)

      const frame = await loadedSiteFrame(page)
      await frame.locator('#target').click()
      await expect.poll(() => page.url(), { timeout: SLOW_MS }).toContain(`/${rootUid}`)
      await expect.poll(async () => await frame.evaluate(() => (window as unknown as { highlights: Array<{ nodeUid: string }> }).highlights.at(-1)?.nodeUid), { timeout: SLOW_MS }).toBe(rootUid)

      await button(page, 'Tablet').click()
      await expect.poll(async () => (await page.locator('iframe').boundingBox())?.width, { timeout: SLOW_MS }).toBe(768)
    })
  })
})
