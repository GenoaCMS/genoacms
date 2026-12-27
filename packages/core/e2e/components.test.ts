import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { randomBytes } from 'node:crypto'
import type { Locator, Page } from 'playwright'
import { parse as parseFlatted } from 'flatted'
import { startServer, type RunningServer, type User } from './server'
import runtime from '@genoacms/adapter-gcp/storage/runtime'
import { enabled, removeInstance } from './bucket'
import { launchBrowser, closeBrowser, signedInSession, visit, hydrated, type Session } from './browser'
import { attributeTypeLabel } from '../src/lib/components/components/utils'
import type { AttributeType } from '../src/lib/script/components/componentHeader/component/types'
import { encodeValues, instantiate } from '../../language-adapter-ts/testing/runModule'

const password = (): string => randomBytes(18).toString('base64url')
const run = randomBytes(4).toString('hex')

const ada: User = { subject: 'e2e-ada', email: 'ada@e2e.test', password: password() }

const SETUP_TIMEOUT_MS = 300_000
const TEARDOWN_TIMEOUT_MS = 120_000
const TEST_TIMEOUT_MS = 120_000
const SLOW_MS = 30_000
const PROJECT = process.env.GENOACMS_TEST_GCP_PROJECT ?? 'genoacms'
const BUCKET = process.env.GENOACMS_TEST_GCP_BUCKET ?? 'genoacms-tests'
const NO_SUCH_COMPONENT = '00000000-0000-4000-8000-000000000000'

let server: RunningServer
let session: Session
let pageErrors: string[] = []

const shown = async (locator: Locator): Promise<void> => { await locator.first().waitFor({ state: 'visible', timeout: SLOW_MS }) }
const toast = (page: Page, text: string): Locator => page.getByText(text, { exact: true })
const reported = async (page: Page, text: string | RegExp): Promise<void> => { await shown(page.getByText(text)) }
const card = (page: Page, name: string): Locator => page.getByRole('link', { name })
const button = (page: Page, name: string | RegExp): Locator => page.getByRole('button', { name })

// COMPONENTS.CODE-6
async function chooseTypeScript (dialog: Locator): Promise<void> {
  await dialog.getByRole('radio', { name: 'typescript' }).check()
}

async function register (page: Page, name: string, kind: 'Already coded in my app' | 'Code it here'): Promise<string> {
  await visit(page, '/components/registrar')
  await page.getByRole('button', { name: 'Register component' }).click()
  const dialog = page.getByRole('dialog', { name: 'Register a new component' })
  await dialog.getByLabel('Component name:').fill(name)
  await dialog.getByRole('radio', { name: kind }).check()
  if (kind === 'Code it here') await chooseTypeScript(dialog)
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.waitForURL(/\/components\/registrar\/[^/]+$/, { timeout: SLOW_MS })
  return new URL(page.url()).pathname.split('/').pop() ?? ''
}

async function writeBody (page: Page, uid: string, body: string): Promise<void> {
  await visit(page, `/components/editor/${uid}`)
  const editor = page.locator('.cm-content').first()
  await shown(editor)
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(body)
}

async function registerPrebuilt (page: Page, name: string): Promise<string> {
  const uid = await register(page, name, 'Already coded in my app')
  await shown(page.getByText(`Component: ${name}`))
  return uid
}

async function registerDynamic (page: Page, name: string): Promise<string> {
  const uid = await register(page, name, 'Code it here')
  await shown(page.getByText(`Component: ${name}`))
  return uid
}

async function registerFor (page: Page, name: string, platforms: string[]): Promise<string> {
  await visit(page, '/components/registrar')
  await page.getByRole('button', { name: 'Register component' }).click()
  const dialog = page.getByRole('dialog', { name: 'Register a new component' })
  await dialog.getByLabel('Component name:').fill(name)
  await dialog.getByRole('radio', { name: 'Code it here' }).check()
  await chooseTypeScript(dialog)
  for (const platform of platforms) await dialog.getByRole('checkbox', { name: platform, exact: true }).check()
  if (!platforms.includes('web-esmodule')) await dialog.getByRole('checkbox', { name: 'web-esmodule', exact: true }).uncheck()
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.waitForURL(/\/components\/registrar\/[^/]+$/, { timeout: SLOW_MS })
  return new URL(page.url()).pathname.split('/').pop() ?? ''
}

async function publishedBuilds (uid: string): Promise<{ builds: unknown, executables: Array<{ platform: string, executableCode: string }> }> {
  const pointer = await storedFlatted<{ publicationId: string, builds: unknown }>(`.genoacms/components/publications/${uid}.json`)
  const publication = JSON.parse(await storedText(`.genoacms/components/public/${uid}/${pointer.publicationId}.json`)) as { payload: { executables: Array<{ platform: string, executableCode: string }> } }
  return { builds: pointer.builds, executables: publication.payload.executables }
}

async function rename (page: Page, to: string): Promise<void> {
  await button(page, 'Change name').click()
  const dialog = page.getByRole('dialog', { name: 'Change name' })
  await dialog.getByRole('textbox').pressSequentially(to)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await reported(page, /updated|saved/i)
}

async function addAttribute (page: Page, type: AttributeType): Promise<void> {
  await button(page, 'Add attribute').click()
  const dialog = page.getByRole('dialog', { name: 'New attribute' })
  await dialog.getByRole('button', { name: attributeTypeLabel(type), exact: true }).click()
}

async function submitHeader (page: Page): Promise<void> {
  await button(page, 'Submit').click()
}

async function publishRegistered (page: Page): Promise<void> {
  await button(page, 'Publish').click()
  const dialog = page.getByRole('dialog', { name: 'Publish the component' })
  await dialog.getByRole('textbox').last().pressSequentially('published by the end-to-end suite')
  await dialog.getByRole('button', { name: /publish/i }).click()
}

async function saveBody (page: Page): Promise<void> {
  await button(page, 'Save').click()
  await reported(page, 'Code saved')
}

async function openEditor (page: Page): Promise<void> {
  await visit(page, '/components/editor')
  await shown(page.getByRole('heading', { name: 'Component editor' }))
}

async function openCode (page: Page, uid: string): Promise<void> {
  await visit(page, `/components/editor/${uid}`)
  await shown(page.locator('.cm-content'))
}

async function writeAndSave (page: Page, body: string): Promise<void> {
  const editor = page.locator('.cm-content').first()
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(body)
  await saveBody(page)
}

async function publishedObjects (uid: string): Promise<string[]> {
  const storage = await runtime.create({ projectId: PROJECT }, { name: 'e2e', resources: [BUCKET] })
  const { files, directories } = await storage.listDirectory({ bucket: BUCKET, name: `.genoacms/components/public/${uid}/` })
  return [...files.map(file => file.name), ...directories.map(directory => directory.name)]
}

async function storedHeader (uid: string): Promise<{ attributes: Record<string, unknown> }> {
  const storage = await runtime.create({ projectId: PROJECT }, { name: 'e2e', resources: [BUCKET] })
  const object = await storage.getObject({ bucket: BUCKET, name: `.genoacms/components/headers/${uid}.json` })
  const chunks: Buffer[] = []
  for await (const chunk of object.data as AsyncIterable<Buffer>) chunks.push(Buffer.from(chunk))
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as { attributes: Record<string, unknown> }
}

async function storedText (name: string): Promise<string> {
  const storage = await runtime.create({ projectId: PROJECT }, { name: 'e2e', resources: [BUCKET] })
  const object = await storage.getObject({ bucket: BUCKET, name })
  const chunks: Buffer[] = []
  for await (const chunk of object.data as AsyncIterable<Buffer>) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

const storedFlatted = async <T>(name: string): Promise<T> => parseFlatted(await storedText(name)) as T

async function selectNamed (page: Page, names: string[]): Promise<void> {
  const boxes = page.locator(names.map(name => `button[aria-label="select-${name}"]`).join(', '))
  await expect.poll(async () => await boxes.count(), { timeout: SLOW_MS }).toBe(names.length)
  for (const box of await boxes.all()) await box.click()
  await button(page, 'Delete selected').click()
}

async function confirmationPhrase (page: Page): Promise<string> {
  return (await page.locator('code').innerText()).trim()
}

async function absentFrom (page: Page, url: string, names: string[]): Promise<void> {
  await expect.poll(async () => {
    await visit(page, url)
    let present = 0
    for (const name of names) present += await card(page, name).count()
    return present
  }, { timeout: SLOW_MS, interval: 500 }).toBe(0)
}

describe.skipIf(!enabled).sequential('the component remote forms through the running server', { timeout: TEST_TIMEOUT_MS }, () => {
  beforeAll(async () => {
    await removeInstance()
    server = await startServer({ primary: [ada] })
    await launchBrowser()
    session = await signedInSession(server, ada)
    session.page.on('pageerror', error => { pageErrors.push(error.message) })
  }, SETUP_TIMEOUT_MS)

  afterAll(async () => {
    await closeBrowser()
    await server?.stop()
    await removeInstance()
  }, TEARDOWN_TIMEOUT_MS)

  beforeEach(() => {
    pageErrors = []
  })

  it('COMPONENTS.J-3c, COMPONENTS.PUBLICATION-1, COMPONENTS.PUBLICATION-6: a note typed into the registrar\'s dialog publishes the component', async () => {
    const { page } = session
    await register(page, `E2E published ${run}`, 'Already coded in my app')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Publish the component' })
    await dialog.getByPlaceholder('Describe what you are releasing...').pressSequentially('published by e2e')
    await dialog.getByRole('button', { name: 'Publish', exact: true }).click()

    await shown(toast(page, 'Component published'))
    expect(pageErrors).toStrictEqual([])
  })

  it('COMPONENTS.J-2a, COMPONENTS.CODE-4: a body saved from the editor is stored and read back', async () => {
    const { page } = session
    const uid = await register(page, `E2EStored${run}`, 'Code it here')
    await writeBody(page, uid, "return 'stored'")
    await page.getByRole('button', { name: 'Save' }).click()
    await shown(toast(page, 'Code saved'))

    await visit(page, `/components/editor/${uid}`)
    await shown(page.locator('.cm-content').getByText("return 'stored'"))
    expect(pageErrors).toStrictEqual([])
  })

  it('COMPONENTS.J-4a, COMPONENTS.CATALOG-9: a dynamic component is deleted from the editor once its name is typed', async () => {
    const { page } = session
    const name = `E2EDeleted${run}`
    const uid = await register(page, name, 'Code it here')
    await visit(page, `/components/editor/${uid}`)
    await page.getByRole('button', { name: 'Delete component' }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete the component' })
    await dialog.getByRole('textbox').pressSequentially(name)
    await dialog.getByRole('button', { name: `Yes, delete ${name}` }).click()

    await shown(toast(page, 'Component deleted'))
    await page.waitForURL(url => url.pathname === '/components/editor', { timeout: SLOW_MS })
    expect(pageErrors).toStrictEqual([])
  })
  it('COMPONENTS.J-1a, COMPONENTS.CODE-6: the code editor shows the language a component was created in', async () => {
    const { page } = session
    const name = `E2ELanguage${run}`
    const uid = await registerDynamic(page, name)

    await openCode(page, uid)

    const besideTheName = page.getByRole('heading', { name: `Component: ${name}` }).locator('..')
    await shown(besideTheName.getByText('typescript'))
  })

  it('COMPONENTS.J-1a, COMPONENTS.CATALOG-6, COMPONENTS.CATALOG-7: a registered prebuilt component appears in the catalog', async () => {
    const { page } = session
    const name = `E2EPrebuilt${run}a`
    await registerPrebuilt(page, name)

    await visit(page, '/components/registrar')
    await shown(card(page, name))
  })

  it('COMPONENTS.J-1a, COMPONENTS.CATALOG-8, COMPONENTS.CATALOG-7: a prebuilt component can be renamed, and the new name persists', async () => {
    const { page } = session
    const name = `E2EPrebuilt${run}b`
    await registerPrebuilt(page, name)

    const renamed = `${name}-renamed`
    await rename(page, renamed)

    await page.reload()
    await hydrated(page)
    await shown(page.getByText(`Component: ${renamed}`))
  })

  it('COMPONENTS.J-3c, COMPONENTS.PUBLICATION-1, COMPONENTS.PUBLICATION-5, COMPONENTS.PUBLICATION-6: a prebuilt component publishes a signed header, and no executable', async () => {
    const { page } = session
    const uid = await registerPrebuilt(page, `E2EPrebuilt${run}c`)
    await shown(page.getByText('Unpublished'))

    await publishRegistered(page)
    await reported(page, 'Component published')
    await shown(page.getByText('Published', { exact: true }))

    await expect.poll(async () => (await publishedObjects(uid)).length, { timeout: SLOW_MS }).toBe(1)
    expect((await publishedObjects(uid))[0]).toMatch(/[0-9a-f-]{36}\.json$/)
  })

  it('COMPONENTS.PUBLICATION-2: publishing twice with nothing changed is refused', async () => {
    const { page } = session
    await registerPrebuilt(page, `E2EPrebuilt${run}d`)

    await publishRegistered(page)
    await reported(page, 'Component published')

    await publishRegistered(page)
    await reported(page, /Nothing has changed/)
  })

  it('COMPONENTS.J-1a, COMPONENTS.CATALOG-3, COMPONENTS.CATALOG-8: a prebuilt component takes an attribute, which survives saving', async () => {
    const { page } = session
    await registerPrebuilt(page, `E2EPrebuilt${run}e`)

    await addAttribute(page, 'string')
    await submitHeader(page)
    await reported(page, /updated|saved/i)

    await page.reload()
    await hydrated(page)
    await shown(page.getByRole('textbox'))
  })

  it('COMPONENTS.J-1b, COMPONENTS.HISTORY-1, COMPONENTS.CATALOG-8: undo is enabled as soon as a change is saved, without a reload', async () => {
    const { page } = session
    const name = `E2EPrebuilt${run}f`
    await registerPrebuilt(page, name)

    await rename(page, `${name}-undone`)

    await expect.poll(async () => await button(page, 'Undo').isEnabled(), { timeout: SLOW_MS }).toBe(true)
  })

  it('COMPONENTS.J-1b, COMPONENTS.HISTORY-1: a rename is undone, and redone, without leaving the page', async () => {
    const { page } = session
    const original = `E2EPrebuilt${run}g`
    const renamed = `${original}-undone`
    await registerPrebuilt(page, original)
    await rename(page, renamed)

    await page.reload()
    await hydrated(page)
    const undo = button(page, 'Undo')
    await expect.poll(async () => await undo.isEnabled(), { timeout: SLOW_MS }).toBe(true)

    await page.evaluate(() => { (window as unknown as Record<string, unknown>).kept = true })
    await undo.click()

    await page.getByText(`Component: ${renamed}`).waitFor({ state: 'hidden', timeout: SLOW_MS })
    await shown(page.getByText(`Component: ${original}`))
    expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).kept)).toBe(true)

    const redo = button(page, 'Redo')
    await expect.poll(async () => await redo.isEnabled(), { timeout: SLOW_MS }).toBe(true)
    await redo.click()
    await shown(page.getByText(`Component: ${renamed}`))
  })

  it('COMPONENTS.J-1b, COMPONENTS.HISTORY-1: a component that was only just created has nothing to undo or redo', async () => {
    const { page } = session
    await registerPrebuilt(page, `E2EPrebuilt${run}h`)

    expect(await button(page, 'Undo').isDisabled()).toBe(true)
    expect(await button(page, 'Redo').isDisabled()).toBe(true)
  })

  it('COMPONENTS.CATALOG-3, COMPONENTS.CATALOG-8: a numeric constraint that was entered and then cleared is saved without a key', async () => {
    const { page } = session
    await registerPrebuilt(page, `E2EPrebuilt${run}i`)

    await addAttribute(page, 'number')
    const minimum = page.getByLabel('Minimum value:')
    await minimum.pressSequentially('5')
    await minimum.fill('')
    await submitHeader(page)
    await reported(page, /updated|saved/i)

    await page.reload()
    await hydrated(page)
    await expect.poll(async () => await page.getByLabel('Minimum value:').inputValue(), { timeout: SLOW_MS }).toBe('')
  })

  it('COMPONENTS.J-1c, COMPONENTS.CATALOG-14: a document reference is limited to the collections chosen', async () => {
    const { page } = session
    const uid = await registerPrebuilt(page, `E2EPrebuilt${run}r`)
    const acceptedCollections = async (): Promise<Record<string, unknown>> => {
      const header = await storedHeader(uid)
      const [attribute] = Object.values(header.attributes) as Array<{ type: string, schema: { items: { properties: { collection: Record<string, unknown> } } } }>
      expect(attribute.type).toBe('documentReference')
      return attribute.schema.items.properties.collection
    }

    await addAttribute(page, 'documentReference')
    await shown(page.getByText('Accepted collections'))
    await page.getByRole('listbox', { name: 'Accepted collections' }).getByRole('option', { name: 'authors', exact: true }).click()
    await submitHeader(page)
    await reported(page, /updated|saved/i)
    expect((await acceptedCollections()).enum).toEqual(['authors'])

    await page.reload()
    await hydrated(page)
    await page.getByRole('listbox', { name: 'Accepted collections' }).getByRole('option', { name: 'authors', exact: true }).click()
    await shown(page.getByText('Any collection'))
    await submitHeader(page)
    await expect.poll(async () => 'enum' in await acceptedCollections(), { timeout: SLOW_MS }).toBe(false)
  })

  it('COMPONENTS.CODE-2: opening a component the editor has nothing to show answers 404', async () => {
    const { page } = session
    const response = await page.goto(`/components/editor/${NO_SUCH_COMPONENT}`)

    expect(response?.status()).toBe(404)
  })

  it('COMPONENTS.J-4a, COMPONENTS.CATALOG-9: the registrar\'s Yes, delete stays disabled until the name is typed in full', async () => {
    const { page } = session
    const name = `E2EPrebuilt${run}x`
    await registerPrebuilt(page, name)

    await button(page, 'Delete component').click()
    const dialog = page.getByRole('dialog', { name: 'Delete the component' })
    const confirmation = dialog.getByRole('button', { name: `Yes, delete ${name}` })
    await dialog.getByRole('textbox').pressSequentially(name.slice(0, -1))
    expect(await confirmation.isDisabled()).toBe(true)
    await dialog.getByRole('textbox').pressSequentially(name.slice(-1))
    expect(await confirmation.isEnabled()).toBe(true)
  })

  it('COMPONENTS.CATALOG-6: a dynamic component is created and opens in the registrar, where its shape is described', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}a`, 'Code it here')

    expect(new URL(page.url()).pathname).toBe(`/components/registrar/${uid}`)
    await shown(button(page, 'Add attribute'))
  })

  it('COMPONENTS.J-2a, COMPONENTS.CODE-2: the registrar links a dynamic component to its code', async () => {
    const { page } = session
    const uid = await registerDynamic(page, `E2EDynamic${run}b`)

    await page.getByRole('link', { name: 'Edit the code' }).click()

    await page.waitForURL(url => url.pathname === `/components/editor/${uid}`, { timeout: SLOW_MS })
  })

  it('COMPONENTS.J-2a, COMPONENTS.CODE-3: the editor shows the signature the body is wrapped in', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}c`, 'Code it here')
    await openCode(page, uid)

    await shown(page.getByText('export default function component'))
  })

  it('COMPONENTS.CODE-3, COMPONENTS.CATALOG-3: the signature names a parameter after the attribute\'s prop name, not after its label or uid', async () => {
    const { page } = session
    const uid = await registerDynamic(page, `E2EDynamic${run}d`)

    await addAttribute(page, 'string')
    await page.getByLabel('Label:').last().pressSequentially('Heading text')
    await page.getByLabel('Prop name:').last().pressSequentially('heading')
    await submitHeader(page)
    await reported(page, 'Component updated')

    await visit(page, `/components/editor/${uid}`)
    await shown(page.getByText('heading: string'))
  })

  it('COMPONENTS.J-1d, COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8: registrar shows Label and empty Prop name and refuses invalid or reserved names', async () => {
    const { page } = session
    const registrations = [registerPrebuilt, registerDynamic]
    for (const [index, registerKind] of registrations.entries()) {
      const uid = await registerKind(page, `E2EPropName${run}${index}`)
      await addAttribute(page, 'string')
      await shown(page.getByLabel('Label:'))
      const propName = page.getByLabel('Prop name:')
      expect(await propName.inputValue()).toBe('')

      await propName.fill('1bad')
      await submitHeader(page)
      await reported(page, /components\/invalid-prop-name:/)

      await propName.fill('key')
      await submitHeader(page)
      await reported(page, /components\/reserved-prop-name:/)

      expect((await storedHeader(uid)).attributes).toStrictEqual({})
    }
  })

  it('COMPONENTS.J-1d, COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8: registrar saves qualifying Prop name on both prebuilt and dynamic components', async () => {
    const { page } = session
    const registrations = [registerPrebuilt, registerDynamic]
    for (const [index, registerKind] of registrations.entries()) {
      await registerKind(page, `E2EPropSaved${run}${index}`)
      await addAttribute(page, 'string')
      await page.getByLabel('Label:').fill('heading')
      await page.getByLabel('Prop name:').fill('heading')
      await submitHeader(page)
      await reported(page, 'Component updated')

      await page.reload()
      await hydrated(page)
      await expect.poll(async () => await page.getByLabel('Label:').inputValue(), { timeout: SLOW_MS }).toBe('heading')
      await expect.poll(async () => await page.getByLabel('Prop name:').inputValue(), { timeout: SLOW_MS }).toBe('heading')
    }
  })

  it('COMPONENTS.J-1d, COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8: registrar refuses one prop name on two attributes and writes nothing', async () => {
    const { page } = session
    const registrations = [registerPrebuilt, registerDynamic]
    for (const [index, registerKind] of registrations.entries()) {
      const uid = await registerKind(page, `E2EPropTwice${run}${index}`)
      for (const [position, label] of ['First', 'Second'].entries()) {
        await addAttribute(page, 'string')
        await page.getByLabel('Label:').nth(position).fill(label)
        await page.getByLabel('Prop name:').nth(position).fill('heading')
      }

      await submitHeader(page)

      await reported(page, /components\/duplicate-prop-name:/)
      expect((await storedHeader(uid)).attributes).toStrictEqual({})
    }
  })

  it('COMPONENTS.J-1d, COMPONENTS.CATALOG-15, COMPONENTS.CATALOG-8, COMPONENTS.PUBLICATION-4: a dynamic component saves an empty prop name, and publishing it is refused', async () => {
    const { page } = session
    const uid = await registerDynamic(page, `E2EPropEmpty${run}`)
    await addAttribute(page, 'string')
    expect(await page.getByLabel('Prop name:').inputValue()).toBe('')
    await submitHeader(page)
    await reported(page, 'Component updated')

    await publishRegistered(page)

    await reported(page, /components\/missing-prop-name:/)
    expect(await publishedObjects(uid)).toStrictEqual([])
  })

  it('COMPONENTS.J-3d, COMPONENTS.PUBLICATION-4, COMPONENTS.PUBLICATION-6, COMPONENTS.CATALOG-15: publishing refuses a component with an empty prop name and succeeds once named', async () => {
    const { page } = session
    const uid = await registerPrebuilt(page, `E2EPropPublish${run}`)
    await addAttribute(page, 'string')
    expect(await page.getByLabel('Prop name:').inputValue()).toBe('')
    await submitHeader(page)
    await reported(page, 'Component updated')

    await publishRegistered(page)
    await reported(page, /components\/missing-prop-name:/)
    expect(await publishedObjects(uid)).toStrictEqual([])

    await visit(page, `/components/registrar/${uid}`)
    await page.getByLabel('Prop name:').fill('heading')
    await submitHeader(page)
    await reported(page, 'Component updated')

    await publishRegistered(page)
    await reported(page, 'Component published')
    await expect.poll(async () => (await publishedObjects(uid)).length, { timeout: SLOW_MS }).toBe(1)
  })

  it('COMPONENTS.J-2a, COMPONENTS.CODE-4: a saved draft is kept', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}e`, 'Code it here')
    await openCode(page, uid)
    await writeAndSave(page, 'const answer = 42\nreturn answer\n')

    await page.reload()
    await hydrated(page)
    await expect.poll(async () => await page.locator('.cm-content').first().innerText(), { timeout: SLOW_MS }).toContain('answer')
  })

  it('COMPONENTS.J-2a, COMPONENTS.CODE-4, COMPONENTS.HISTORY-1: the body steps back and forward through saved states', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}f`, 'Code it here')
    await openCode(page, uid)
    await writeAndSave(page, 'return 1\n')
    await writeAndSave(page, 'return 2\n')

    const editor = page.locator('.cm-content').first()
    await button(page, 'Undo').click()
    await expect.poll(async () => await editor.innerText(), { timeout: SLOW_MS }).toContain('return 1')

    await button(page, 'Redo').click()
    await expect.poll(async () => await editor.innerText(), { timeout: SLOW_MS }).toContain('return 2')

    await page.reload()
    await hydrated(page)
    await expect.poll(async () => await page.locator('.cm-content').first().innerText(), { timeout: SLOW_MS }).toContain('return 2')
  })

  it('COMPONENTS.J-2c, COMPONENTS.HISTORY-2: a save from an editor opened before another save is refused, and the other save is kept', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}conflict`, 'Code it here')
    await openCode(page, uid)
    const stale = await session.context.newPage()
    try {
      await openCode(stale, uid)
      await writeAndSave(page, 'return 1')

      const editor = stale.locator('.cm-content').first()
      await editor.click()
      await stale.keyboard.press('ControlOrMeta+a')
      await stale.keyboard.type('return 2')
      await button(stale, 'Save').click()
      await reported(stale, 'Changed elsewhere. Reload to see the latest version.')
    } finally {
      await stale.close()
    }

    await openCode(page, uid)
    expect(await page.locator('.cm-content').first().innerText()).toContain('return 1')
  })

  it('COMPONENTS.HISTORY-1: a body nobody has saved has nothing to undo or redo', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}g`, 'Code it here')
    await openCode(page, uid)

    expect(await button(page, 'Undo').isDisabled()).toBe(true)
    expect(await button(page, 'Redo').isDisabled()).toBe(true)
  })

  it('COMPONENTS.J-2b, COMPONENTS.CODE-5: an editor with unsaved changes asks before leaving, and declining keeps the body', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}h`, 'Code it here')
    await openCode(page, uid)
    await page.locator('.cm-content').first().click()
    await page.keyboard.type('return 2')

    const asked = new Promise<string>(resolve => {
      page.once('dialog', async dialog => {
        const message = dialog.message()
        await dialog.dismiss()
        resolve(message)
      })
    })
    await page.getByRole('link', { name: 'Edit the description' }).click()

    expect(await asked).toMatch(/unsaved changes/i)
    expect(new URL(page.url()).pathname).toBe(`/components/editor/${uid}`)
    expect(await page.locator('.cm-content').first().innerText()).toContain('return 2')

    await saveBody(page)
  })

  it('COMPONENTS.J-3a, COMPONENTS.PUBLICATION-1, COMPONENTS.PUBLICATION-3, COMPONENTS.PUBLICATION-5, COMPONENTS.PUBLICATION-6: a dynamic component publishes, which compiles and signs it into one object', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}i`, 'Code it here')
    await openCode(page, uid)
    await writeAndSave(page, "return 'hi'\n")

    await visit(page, `/components/registrar/${uid}`)
    await publishRegistered(page)
    await reported(page, 'Component published')

    await expect.poll(async () => (await publishedObjects(uid)).length, { timeout: SLOW_MS }).toBe(1)
    expect((await publishedObjects(uid))[0]).toMatch(/[0-9a-f-]{36}\.json$/)
  })

  it('COMPONENTS.J-3b, COMPONENTS.PUBLICATION-3, COMPONENTS.PUBLICATION-5, COMPONENTS.PUBLICATION-6: a refused publication is reported with its line and writes nothing', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}j`, 'Code it here')
    await openCode(page, uid)
    await writeAndSave(page, 'import { format } from "date-fns"\nreturn \'hi\'\n')

    await visit(page, `/components/registrar/${uid}`)
    await publishRegistered(page)

    await reported(page, /line \d+/)
    expect(await page.getByText('Component published').count()).toBe(0)
    expect(await publishedObjects(uid)).toStrictEqual([])
  })

  it.fails('COMPONENTS.CODE-7, COMPONENTS.PUBLICATION-8: a component is published with one build, bound to the web', async () => {
    const { page } = session
    const uid = await registerDynamic(page, `E2ETargets${run}`)
    await writeBody(page, uid, "return dom.text('targets')")
    await saveBody(page)
    await visit(page, `/components/registrar/${uid}`)
    await publishRegistered(page)
    await reported(page, 'Component published')

    const definition = await storedFlatted<{ targets: Record<string, unknown> }>(`.genoacms/components/dynamic/${uid}/data.json`)
    const pointer = await storedFlatted<{ publicationId: string, builds: unknown }>(`.genoacms/components/publications/${uid}.json`)
    const publication = JSON.parse(await storedText(`.genoacms/components/public/${uid}/${pointer.publicationId}.json`)) as { payload: { executables: unknown[] } }

    expect(Object.keys(definition.targets)).toEqual(['web-esmodule'])
    expect(publication.payload.executables).toEqual([expect.objectContaining({ platform: 'web-esmodule', encoding: 'text', platformBound: true })])
    expect(pointer.builds).toEqual([{ platform: 'web-esmodule', platformBound: true }])
    expect(pageErrors).toStrictEqual([])
  })

  it.fails('COMPONENTS.J-2d, COMPONENTS.CODE-7, COMPONENTS.PUBLICATION-8: an author adds a target', async () => {
    const { page } = session
    const uid = await registerDynamic(page, `E2EAdded${run}`)
    await writeBody(page, uid, "return dom.text('added')")
    await saveBody(page)

    await page.getByRole('button', { name: /\bwasm\b/ }).click({ timeout: SLOW_MS })
    await page.waitForURL(url => url.searchParams.get('target') === 'wasm', { timeout: SLOW_MS })
    await shown(page.getByText('): Uint8Array {'))
    await writeAndSave(page, 'return passthrough')
    await visit(page, `/components/registrar/${uid}`)
    await publishRegistered(page)
    await reported(page, 'Component published')

    const { builds, executables } = await publishedBuilds(uid)
    expect(builds).toEqual([{ platform: 'web-esmodule', platformBound: true }, { platform: 'wasm', platformBound: false }])
    expect(executables).toEqual([
      expect.objectContaining({ platform: 'web-esmodule', encoding: 'text', platformBound: true }),
      expect.objectContaining({ platform: 'wasm', encoding: 'base64', platformBound: false })
    ])
    const module = await instantiate(Buffer.from(executables[1].executableCode, 'base64'))
    expect(module.call(encodeValues([], new Uint8Array([1, 2, 3])))).toEqual({ stopped: false, result: new Uint8Array([1, 2, 3]) })
    expect(pageErrors).toStrictEqual([])
  })

  it.fails('WASM.J-1a, WASM.SOURCE-2: an author writes a skin, first with a mistake', async () => {
    const { page } = session
    const uid = await registerFor(page, `E2ESkin${run}`, ['wasm'])
    await writeBody(page, uid, 'const size: any = 16\nreturn new Uint8Array(size)')
    await saveBody(page)
    await visit(page, `/components/registrar/${uid}`)
    await publishRegistered(page)

    await reported(page, /Cannot find name 'any'\. \(line 1, column 13\)/)
    expect(await publishedObjects(uid)).toStrictEqual([])

    await writeBody(page, uid, 'const size = 16\nreturn new Uint8Array(size)')
    await saveBody(page)
    await visit(page, `/components/registrar/${uid}`)
    await publishRegistered(page)

    await reported(page, 'Component published')
    expect(pageErrors).toStrictEqual([])
  })

  it('COMPONENTS.CATALOG-6: a name no source file could declare is accepted', async () => {
    const { page } = session
    const uid = await register(page, `E2EDynamic${run}k-with-hyphens`, 'Code it here')

    expect(uid).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('COMPONENTS.J-4c, COMPONENTS.CATALOG-9: several dynamic components are removed in one action', async () => {
    const { page } = session
    const names = [`E2EDynamic${run}l`, `E2EDynamic${run}m`]
    for (const name of names) await register(page, name, 'Code it here')

    await openEditor(page)
    await selectNamed(page, names)
    const phrase = await confirmationPhrase(page)
    expect(phrase.split(',').length).toBe(2)
    await page.locator('input[name="confirmation"]').fill(phrase)
    await button(page, /^Yes, delete/).click()
    await reported(page, 'Deleted 2 components')

    await absentFrom(page, '/components/editor', names)
  })

  it('COMPONENTS.J-4c, COMPONENTS.CATALOG-9: a bulk confirmation that does not name everything selected is refused', async () => {
    const { page } = session
    const names = [`E2EDynamic${run}n`, `E2EDynamic${run}o`]
    for (const name of names) await register(page, name, 'Code it here')

    await openEditor(page)
    await selectNamed(page, names)
    const phrase = await confirmationPhrase(page)
    await page.locator('input[name="confirmation"]').fill(phrase.split(',')[0])

    expect(await button(page, /^Yes, delete/).isDisabled()).toBe(true)
    await page.keyboard.press('Escape')
  })

  it('COMPONENTS.CATALOG-9: a dynamic component deleted from the code editor is gone from the list', async () => {
    const { page } = session
    const name = `E2EDynamic${run}p`
    const uid = await register(page, name, 'Code it here')
    await openCode(page, uid)

    await button(page, 'Delete component').click()
    const dialog = page.getByRole('dialog', { name: 'Delete the component' })
    await dialog.getByRole('textbox').pressSequentially(name)
    await dialog.getByRole('button', { name: /Yes, delete/ }).click()
    await reported(page, 'Component deleted')

    await absentFrom(page, '/components/editor', [name])
  })
})
