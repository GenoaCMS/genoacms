import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import type { Locator, Page } from 'playwright'
import runtime from '@genoacms/adapter-gcp/storage/runtime'
import { startServer, type RunningServer, type User } from './server'
import { enabled, removeInstance } from './bucket'
import { launchBrowser, closeBrowser, signedInSession, visit, hydrated, type Session } from './browser'
import { readRootVerificationKey } from './signing'
import { startConsumingSite, type ConsumingSite, type SiteFailure } from './consumingSite'
import { attributeTypeLabel } from '../src/lib/components/components/utils'
import type { AttributeType } from '../src/lib/script/components/componentHeader/component/types'

const password = (): string => randomBytes(18).toString('base64url')
const run = randomBytes(4).toString('hex')

const ada: User = { subject: 'e2e-ada', email: 'ada@e2e.test', password: password() }

const SETUP_TIMEOUT_MS = 600_000
const TEARDOWN_TIMEOUT_MS = 120_000
const TEST_TIMEOUT_MS = 240_000
const SLOW_MS = 30_000
const PROJECT = process.env.GENOACMS_TEST_GCP_PROJECT ?? 'genoacms'
const BUCKET = process.env.GENOACMS_TEST_GCP_BUCKET ?? 'genoacms-tests'

const VALUE = 'heading'
const SLOT = 'body'
const PANEL_TEMPLATE = '<section><h1>{{ heading }}</h1>{{ body }}</section>'
const CHILD_TEMPLATE = '<em>a child from Liquid</em>'
const MISSPELLED_TEMPLATE = '<section>\n  <h1>{{ titel }}</h1>\n</section>'
const MARKUP_VALUE = '<b>bold</b> & {{ more }}'

let server: RunningServer
let session: Session
let site: ConsumingSite | undefined

const shown = async (locator: Locator): Promise<void> => { await locator.first().waitFor({ state: 'visible', timeout: SLOW_MS }) }
const reported = async (page: Page, text: string | RegExp): Promise<void> => { await shown(page.getByText(text)) }
const button = (page: Page, name: string): Locator => page.getByRole('button', { name })

async function fillRegistration (page: Page, name: string): Promise<Locator> {
  await visit(page, '/components/registrar')
  await button(page, 'Register component').click()
  const dialog = page.getByRole('dialog', { name: 'Register a new component' })
  await dialog.getByLabel('Component name:').fill(name)
  await dialog.getByRole('radio', { name: 'Code it here' }).check()
  return dialog
}

async function created (page: Page, dialog: Locator): Promise<string> {
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.waitForURL(/\/components\/registrar\/[^/]+$/, { timeout: SLOW_MS })
  const uid = new URL(page.url()).pathname.split('/').pop() ?? ''
  await visit(page, `/components/registrar/${uid}`)
  return uid
}

async function registerTemplate (page: Page, name: string): Promise<string> {
  const dialog = await fillRegistration(page, name)
  await dialog.getByRole('radio', { name: 'liquid' }).check()
  return await created(page, dialog)
}

async function addAttribute (page: Page, type: AttributeType, name: string): Promise<void> {
  const labels = page.getByLabel('Label:')
  const present = await labels.count()
  await button(page, 'Add attribute').click()
  const dialog = page.getByRole('dialog', { name: 'New attribute' })
  await dialog.getByRole('button', { name: attributeTypeLabel(type), exact: true }).click()
  const field = labels.nth(present)
  await shown(field)
  await field.fill(name)
  await page.getByLabel('Prop name:').last().fill(name)
}

async function submitHeader (page: Page): Promise<void> {
  await button(page, 'Submit').click()
  await reported(page, /updated|saved/i)
}

async function openCode (page: Page, uid: string): Promise<void> {
  await visit(page, `/components/editor/${uid}`)
  await shown(page.locator('.cm-content'))
}

async function writeTemplate (page: Page, uid: string, template: string): Promise<void> {
  await openCode(page, uid)
  await page.locator('.cm-content').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(template)
  await button(page, 'Save').click()
  await reported(page, 'Code saved')
}

async function publish (page: Page, uid: string): Promise<void> {
  await visit(page, `/components/registrar/${uid}`)
  await button(page, 'Publish').click()
  const dialog = page.getByRole('dialog', { name: 'Publish the component' })
  await dialog.getByRole('textbox').last().pressSequentially('published by the end-to-end suite')
  await dialog.getByRole('button', { name: /publish/i }).click()
}

async function publishedTemplate (page: Page, uid: string, template: string): Promise<void> {
  await writeTemplate(page, uid, template)
  await publish(page, uid)
  await reported(page, 'Component published')
}

async function publishedObjects (uid: string): Promise<string[]> {
  const storage = await runtime.create({ projectId: PROJECT }, { name: 'e2e', resources: [BUCKET] })
  const { files, directories } = await storage.listDirectory({ bucket: BUCKET, name: `.genoacms/components/public/${uid}/` })
  return [...files.map(file => file.name), ...directories.map(directory => directory.name)]
}

async function createComposition (page: Page, name: string, component: string): Promise<void> {
  await visit(page, '/components/compositions')
  await button(page, 'Create composition').click()
  const dialog = page.getByRole('dialog', { name: 'Create a new composition' })
  await dialog.getByLabel('Name:').fill(name)
  await dialog.getByLabel('Component:').selectOption({ label: component })
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page.waitForURL(url => url.pathname.startsWith(`/components/compositions/${name}/`), { timeout: SLOW_MS })
}

async function nest (page: Page, component: string): Promise<void> {
  await button(page, 'Add component').click()
  const dialog = page.getByRole('dialog', { name: 'Add a new component' })
  await dialog.getByRole('button', { name: component, exact: true }).click()
  await shown(page.getByRole('link', { name: 'Edit' }))
}

async function pressAndWait (page: Page, name: string, outcome: string): Promise<void> {
  await expect.poll(async () => await page.getByText(outcome, { exact: true }).count(), { timeout: SLOW_MS }).toBe(0)
  await page.getByRole('button', { name, exact: true }).click()
  await shown(page.getByText(outcome, { exact: true }))
}

async function composeComposition (page: Page, name: string, root: string, child: string, value: string): Promise<void> {
  await createComposition(page, name, root)
  await visit(page, `/components/compositions/${name}`)
  await shown(page.getByRole('heading', { name }))
  await nest(page, child)
  await page.locator('.card').filter({ hasText: VALUE }).getByRole('textbox').fill(value)
  await pressAndWait(page, 'Save', 'Saved')
  await page.reload()
  await hydrated(page)
  await pressAndWait(page, 'Build', 'Built')
}

async function visitSite (name: string, look: (visitor: Page) => Promise<void>): Promise<void> {
  site = await startConsumingSite((await readRootVerificationKey()).publicKey)
  const visitor = await session.context.newPage()
  try {
    await visitor.goto(site.url(name))
    await visitor.locator('html[data-rendered]').waitFor({ state: 'attached', timeout: SLOW_MS })
    await look(visitor)
  } finally {
    await visitor.close()
  }
}

const failuresOf = async (visitor: Page): Promise<SiteFailure[]> =>
  await visitor.evaluate(() => (window as unknown as { failures: SiteFailure[] }).failures)

describe.skipIf(!enabled).sequential('Liquid templates through the running server', { timeout: TEST_TIMEOUT_MS }, () => {
  beforeAll(async () => {
    await removeInstance()
    server = await startServer({ primary: [ada] })
    await launchBrowser()
    session = await signedInSession(server, ada)
  }, SETUP_TIMEOUT_MS)

  afterAll(async () => {
    await site?.close()
    await closeBrowser()
    await server?.stop()
    await removeInstance()
  }, TEARDOWN_TIMEOUT_MS)

  it('LIQUID.J-1a, COMPONENTS.CODE-6: with two languages the author chooses one', async () => {
    const { page } = session
    const dialog = await fillRegistration(page, `E2ELiquidChosen${run}`)
    const typescript = dialog.getByRole('radio', { name: 'typescript' })
    const liquid = dialog.getByRole('radio', { name: 'liquid' })
    await shown(typescript)
    await shown(liquid)
    expect(await typescript.isChecked()).toBe(false)
    expect(await liquid.isChecked()).toBe(false)

    await liquid.check()
    const uid = await created(page, dialog)

    await openCode(page, uid)
    await shown(page.getByText('liquid', { exact: true }))
    await shown(page.getByText('{% enddoc %}'))
  })

  it('LIQUID.J-1a, LIQUID.ADAPTER-2, LIQUID.OUTPUT-1, COMPONENTS.CODE-3, COMPONENTS.PUBLICATION-3: a published template is rendered by a site', async () => {
    const { page } = session
    const panelName = `E2ELiquidPanel${run}`
    const childName = `E2ELiquidChild${run}`
    const compositionName = `e2e-${run}-liquid`

    const child = await registerTemplate(page, childName)
    await publishedTemplate(page, child, CHILD_TEMPLATE)
    const panel = await registerTemplate(page, panelName)
    await addAttribute(page, 'text', VALUE)
    await addAttribute(page, 'components', SLOT)
    await submitHeader(page)

    await openCode(page, panel)
    await shown(page.getByText('{% doc %}'))
    await shown(page.getByText(`@param {string} ${VALUE}`))
    await shown(page.getByText(`@param {nodes} ${SLOT}`))

    await publishedTemplate(page, panel, PANEL_TEMPLATE)
    await composeComposition(page, compositionName, panelName, childName, MARKUP_VALUE)

    await visitSite(compositionName, async visitor => {
      const section = visitor.locator('#page > section')
      await shown(section)
      expect(await section.locator('h1').textContent()).toBe(MARKUP_VALUE)
      expect(await section.locator('h1 > *').count()).toBe(0)
      expect(await section.locator(':scope > em').textContent()).toBe('a child from Liquid')
      expect(await failuresOf(visitor)).toStrictEqual([])
    })
  })

  it('LIQUID.J-1b, LIQUID.ADAPTER-4, COMPONENTS.PUBLICATION-3: a misspelled variable is refused with its place', async () => {
    const { page } = session
    const uid = await registerTemplate(page, `E2ELiquidMisspelled${run}`)
    await writeTemplate(page, uid, MISSPELLED_TEMPLATE)

    await publish(page, uid)

    await reported(page, 'There is no variable "titel" here. (line 2, column 10)')
    expect(await publishedObjects(uid)).toStrictEqual([])
  })
})
