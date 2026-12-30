import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import type { Locator, Page } from 'playwright'
import { bytesToHex } from '@noble/hashes/utils.js'
import runtime from '@genoacms/adapter-gcp/storage/runtime'
import { verify, fromBase64, type SignedEnvelope, type DocumentType } from '../src/lib/script/signing/envelope'
import { digest, type JsonValue } from '../src/lib/script/signing/canonical'
import { startServer, type RunningServer, type User } from './server'
import { enabled, removeInstance, deleteObjects } from './bucket'
import { launchBrowser, closeBrowser, signedInSession, visit, hydrated, type Session } from './browser'
import { readKeyFile, readStoredJSON } from './signing'
import { startReceiver, closeReceivers, type Receiver } from './receiver'

const password = (): string => randomBytes(18).toString('base64url')
const run = randomBytes(4).toString('hex')

const ada: User = { subject: 'e2e-ada', email: 'ada@e2e.test', password: password() }
const erin: User = { subject: 'e2e-erin', email: 'erin@e2e.test', password: password() }

const SETUP_TIMEOUT_MS = 600_000
const TEARDOWN_TIMEOUT_MS = 120_000
const TEST_TIMEOUT_MS = 180_000
const SLOW_MS = 30_000
const PROJECT = process.env.GENOACMS_TEST_GCP_PROJECT ?? 'genoacms'
const BUCKET = process.env.GENOACMS_TEST_GCP_BUCKET ?? 'genoacms-tests'
const DELIVERIES = '.genoacms/webhooks/deliveries/'
const UNLISTED_URL = 'https://not-listed.example/hook'
const COMPONENT = `E2EWebhooks${run}`
const COMPOSITION = `e2e-${run}-webhooks`

interface CompositionEventPayload { event: string, deliveryId: string, composition: string, treeDigest: string, sentAt: string }

let server: RunningServer
let session: Session
let receiver: Receiver

const shown = async (locator: Locator): Promise<void> => { await locator.first().waitFor({ state: 'visible', timeout: SLOW_MS }) }
const reported = async (page: Page, text: string | RegExp): Promise<void> => { await shown(page.getByText(text)) }
const button = (page: Page, name: string): Locator => page.getByRole('button', { name, exact: true })
const card = (page: Page, text: string): Locator => page.locator('.card').filter({ hasText: text })
const webhooksButton = (page: Page): Locator => button(page, 'Webhooks')
const webhookDialog = (page: Page): Locator => page.getByRole('dialog', { name: 'Webhook URLs' })
const originList = (page: Page): Locator => page.locator('div:has(> input[name="webhookOrigins"])')

async function deliveryNames (): Promise<string[]> {
  const storage = await runtime.create({ projectId: PROJECT }, { name: 'e2e', resources: [BUCKET] })
  const { files } = await storage.listDirectory({ bucket: BUCKET, name: DELIVERIES })
  return files.map(file => file.name)
}

async function registerComponent (page: Page): Promise<void> {
  await visit(page, '/components/registrar')
  await button(page, 'Register component').click()
  const dialog = page.getByRole('dialog', { name: 'Register a new component' })
  await dialog.getByLabel('Component name:').fill(COMPONENT)
  await dialog.getByRole('radio', { name: 'Already coded in my app' }).check()
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.waitForURL(/\/components\/registrar\/[^/]+$/, { timeout: SLOW_MS })
  await visit(page, new URL(page.url()).pathname)
}

async function publishComponent (page: Page): Promise<void> {
  await button(page, 'Publish').click()
  const dialog = page.getByRole('dialog', { name: 'Publish the component' })
  await dialog.getByRole('textbox').last().pressSequentially('published by the end-to-end suite')
  await dialog.getByRole('button', { name: /publish/i }).click()
  await reported(page, 'Component published')
}

async function createComposition (page: Page): Promise<void> {
  await visit(page, '/components/compositions')
  await button(page, 'Create composition').click()
  const dialog = page.getByRole('dialog', { name: 'Create a new composition' })
  await dialog.getByLabel('Name:').fill(COMPOSITION)
  await dialog.getByLabel('Component:').selectOption({ label: COMPONENT })
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page.waitForURL(url => url.pathname.startsWith(`/components/compositions/${COMPOSITION}/`), { timeout: SLOW_MS })
}

async function openEditor (page: Page): Promise<void> {
  await visit(page, `/components/compositions/${COMPOSITION}`)
  await shown(page.getByRole('heading', { name: COMPOSITION }))
}

async function openWebhookDialog (page: Page): Promise<Locator> {
  await webhooksButton(page).click()
  const dialog = webhookDialog(page)
  await shown(dialog)
  return dialog
}

async function saveWebhookURL (page: Page, url: string): Promise<void> {
  const dialog = await openWebhookDialog(page)
  await dialog.getByRole('textbox').fill(url)
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
}

async function listedURLs (page: Page): Promise<string[]> {
  await page.reload()
  await hydrated(page)
  const dialog = await openWebhookDialog(page)
  return await dialog.locator('code').allInnerTexts()
}

async function openSecurity (page: Page): Promise<void> {
  await visit(page, '/configuration/security')
  await shown(page.getByRole('heading', { name: 'Security policy' }))
}

async function savePolicy (page: Page): Promise<void> {
  await button(page, 'Save').click()
  await reported(page, 'Policy saved')
  await page.waitForLoadState('networkidle')
}

async function listOrigin (page: Page, origin: string): Promise<void> {
  await openSecurity(page)
  await page.getByLabel('Webhook origins').fill(origin)
  await originList(page).getByRole('button', { name: 'Add', exact: true }).click()
  await savePolicy(page)
}

async function unlistOrigin (page: Page, origin: string): Promise<void> {
  await openSecurity(page)
  await originList(page).getByRole('listitem').filter({ hasText: origin }).getByRole('button', { name: 'Remove' }).click()
  await savePolicy(page)
}

let listing: Promise<void> | undefined
const originListed = async (): Promise<void> => { await (listing ??= listOrigin(session.page, receiver.origin)) }

async function openWebhooks (page: Page): Promise<void> {
  await visit(page, '/configuration/webhooks')
  await shown(page.getByRole('heading', { name: 'Webhooks' }))
}

async function saveAttempts (page: Page, attempts: number): Promise<void> {
  await openWebhooks(page)
  await page.locator('input[name="attempts"]').fill(String(attempts))
  await button(page, 'Save').click()
  await reported(page, 'Settings saved')
}

async function pressBuild (page: Page): Promise<void> {
  await openEditor(page)
  await button(page, 'Build').click()
}

const warningOf = (reason: string): string =>
  `Built, but 1 of 1 webhooks failed: ${receiver.url} (${reason}). An administrator can resend them on /configuration/webhooks.`

async function failedBuild (page: Page): Promise<void> {
  receiver.answer({ status: 503 })
  await pressBuild(page)
  await reported(page, warningOf('status 503'))
}

const envelopeAt = (index: number): SignedEnvelope => JSON.parse(receiver.requests.at(index)?.body ?? '') as SignedEnvelope
const payloadAt = (index: number): CompositionEventPayload => envelopeAt(index).payload as unknown as CompositionEventPayload

async function verificationOf (envelope: SignedEnvelope): Promise<boolean> {
  const keyFile = await readKeyFile(envelope.keyId)
  const publicKey = fromBase64(keyFile?.publicKey ?? '')
  if (keyFile === undefined || publicKey === undefined) return false
  return verify(envelope, 'genoacms.compositionWebhook.v1' as DocumentType, { alg: keyFile.alg as SignedEnvelope['alg'], publicKey }).valid
}

async function storedTreeDigest (): Promise<string> {
  const tree = await readStoredJSON(`.genoacms/compositions/readables/${COMPOSITION}`) as { payload: JsonValue }
  return bytesToHex(digest(tree.payload))
}

async function failedCard (page: Page): Promise<{ card: Locator, deliveryId: string }> {
  await openWebhooks(page)
  const names = await deliveryNames()
  expect(names).toHaveLength(1)
  const deliveryId = names[0].split('/').pop()?.replace(/\.json$/, '') ?? ''
  return { card: card(page, deliveryId), deliveryId }
}

describe.skipIf(!enabled).sequential('composition webhooks through the running server', { timeout: TEST_TIMEOUT_MS }, () => {
  beforeAll(async () => {
    await removeInstance()
    server = await startServer({ primary: [ada, erin] })
    receiver = await startReceiver()
    await launchBrowser()
    session = await signedInSession(server, ada)
    await registerComponent(session.page)
    await publishComponent(session.page)
    await createComposition(session.page)
  }, SETUP_TIMEOUT_MS)

  afterAll(async () => {
    await closeBrowser()
    await server?.stop()
    await closeReceivers()
    await removeInstance()
  }, TEARDOWN_TIMEOUT_MS)

  it('COMPONENTS.J-8a, COMPONENTS.COMPOSITION-18: a publisher sets a composition\'s webhook URLs and they are kept', async () => {
    await originListed()
    const { page } = session
    await openEditor(page)

    await saveWebhookURL(page, receiver.url)

    await reported(page, 'Webhook URLs saved')
    expect(await listedURLs(page)).toEqual([receiver.url])
  })

  it('COMPONENTS.J-8b, COMPONENTS.COMPOSITION-18: a URL of an origin not listed is refused', async () => {
    await originListed()
    const { page } = session
    await openEditor(page)

    await saveWebhookURL(page, UNLISTED_URL)

    await reported(page, 'compositions/webhook-origin-not-allowed: https://not-listed.example')
    expect(await listedURLs(page)).not.toContain(UNLISTED_URL)
  })

  it('COMPONENTS.COMPOSITION-18: a reader sees no Webhooks button', async () => {
    await openEditor(session.page)
    await shown(webhooksButton(session.page))
    const reader = await signedInSession(server, erin)

    await openEditor(reader.page)

    expect(await webhooksButton(reader.page).count()).toBe(0)
    await reader.context.close()
  })

  it('COMPONENTS.J-6b, COMPONENTS.TREE-6, WEBHOOKS.EVENT-1, WEBHOOKS.EVENT-3, WEBHOOKS.DELIVERY-1: building tells the receiver with a signed composition event', async () => {
    await originListed()
    const { page } = session
    receiver.answer({ status: 204 })
    const before = receiver.requests.length

    await pressBuild(page)
    await reported(page, 'Built')

    expect(receiver.requests.slice(before)).toMatchObject([{ method: 'POST' }])
    const envelope = envelopeAt(-1)
    expect(envelope.type).toBe('genoacms.compositionWebhook.v1')
    expect(await verificationOf(envelope)).toBe(true)
    expect(payloadAt(-1)).toMatchObject({ event: 'composition.built', composition: COMPOSITION, treeDigest: await storedTreeDigest() })
    expect(await page.getByText(/webhooks failed/).count()).toBe(0)
    expect(await deliveryNames()).toEqual([])
  })

  it('COMPONENTS.J-6c, COMPONENTS.TREE-6, WEBHOOKS.DELIVERY-1: a failing receiver leaves the build built, and the editor says where to resend', async () => {
    await originListed()
    const { page } = session
    await saveAttempts(page, 1)
    await deleteObjects([`.genoacms/compositions/readables/${COMPOSITION}`])

    await failedBuild(page)

    expect(await readStoredJSON(`.genoacms/compositions/readables/${COMPOSITION}`)).toBeDefined()
    expect(await deliveryNames()).toHaveLength(1)
  })

  it('WEBHOOKS.J-1a, WEBHOOKS.SETTINGS-4, WEBHOOKS.SETTINGS-5: an administrator saves the delivery settings', async () => {
    const { page } = session

    await saveAttempts(page, 2)

    await page.reload()
    await hydrated(page)
    expect(await page.locator('input[name="attempts"]').inputValue()).toBe('2')
  })

  it('WEBHOOKS.J-1b, WEBHOOKS.SETTINGS-4: the setting genoa.config declares is shown locked and is not saved', async () => {
    const { page } = session
    await openWebhooks(page)
    const delivery = card(page, 'Budget (seconds)')

    await shown(delivery.getByText('Set in genoa.config'))
    const readOnly = await delivery.locator('input[readonly], input:disabled').evaluateAll(fields => fields.map(field => (field as HTMLInputElement).value))
    expect(readOnly.includes('8') || /Budget \(seconds\)[\s\S]*?(?<![\d.])8(?![\d.])/.test(await delivery.innerText())).toBe(true)
    expect(await page.locator('input[name="budgetSeconds"]').count()).toBe(0)

    const posted = page.waitForRequest(request => request.method() === 'POST' && request.url().includes('?/save'))
    await button(page, 'Save').click()
    expect((await posted).postData()).not.toContain('budgetSeconds')
    await reported(page, 'Settings saved')
  })

  it('WEBHOOKS.J-2a, WEBHOOKS.SETTINGS-6, WEBHOOKS.DELIVERY-3: resending a failed delivery reaches the receiver and clears the card', async () => {
    const { page } = session
    const failed = await failedCard(page)
    const first = payloadAt(-1)
    receiver.answer({ status: 200 })

    await failed.card.getByRole('button', { name: 'Resend' }).click()

    await reported(page, 'Delivered to every URL')
    await expect.poll(async () => await failed.card.count(), { timeout: SLOW_MS }).toBe(0)
    expect(payloadAt(-1).deliveryId).toBe(failed.deliveryId)
    expect(first.deliveryId).toBe(failed.deliveryId)
    expect(Date.parse(payloadAt(-1).sentAt)).toBeGreaterThan(Date.parse(first.sentAt))
  })

  it('WEBHOOKS.J-2b, WEBHOOKS.SETTINGS-6, WEBHOOKS.DELIVERY-3: a resend that fails again shows the new reason', async () => {
    const { page } = session
    await failedBuild(page)
    const failed = await failedCard(page)
    receiver.answer({ status: 500 })

    await failed.card.getByRole('button', { name: 'Resend' }).click()

    await reported(page, 'Delivery failed for 1 of 1 URLs')
    await shown(failed.card.getByText('status 500'))
  })

  it('WEBHOOKS.J-2c, WEBHOOKS.SETTINGS-6, WEBHOOKS.DELIVERY-4: deleting a failed delivery clears its card', async () => {
    const { page } = session
    await unlistOrigin(page, receiver.origin)
    const before = receiver.requests.length

    const failed = await failedCard(page)

    await failed.card.getByRole('button', { name: 'Resend' }).click()

    await reported(page, 'Delivery failed for 1 of 1 URLs')
    await shown(failed.card.getByText(`origin-not-allowed: ${receiver.origin}`))
    expect(receiver.requests).toHaveLength(before)

    await failed.card.getByRole('button', { name: 'Delete' }).click()

    await reported(page, 'Delivery deleted')
    await expect.poll(async () => await failed.card.count(), { timeout: SLOW_MS }).toBe(0)
    expect(receiver.requests).toHaveLength(before)
  })

  it('WEBHOOKS.SETTINGS-4: the configuration index shows Webhooks only to its holder', async () => {
    const webhooksCard = (page: Page): Locator => page.locator('a[href*="configuration/webhooks"]')
    await visit(session.page, '/configuration')
    await shown(webhooksCard(session.page))
    const reader = await signedInSession(server, erin)

    await visit(reader.page, '/configuration')

    expect(await webhooksCard(reader.page).count()).toBe(0)
    await reader.context.close()
  })
})
