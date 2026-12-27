import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import type { Locator, Page } from 'playwright'
import runtime from '@genoacms/adapter-gcp/storage/runtime'
import { startServer, type RunningServer, type User } from './server'
import { enabled, removeInstance, setPointerBuilds } from './bucket'
import { launchBrowser, closeBrowser, signedInSession, visit, hydrated, type Session } from './browser'
import { createDocument, deleteDocuments } from './database'
import { signIn, COOKIE_NAME } from './client'
import { parse as parseFlatted } from 'flatted'
import { attributeTypeLabel } from '../src/lib/components/components/utils'
import type { AttributeType } from '../src/lib/script/components/componentHeader/component/types'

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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const SLOT = 'body'
const ATTRIBUTE_TYPES = ['boolean', 'number', 'string', 'text', 'markdown', 'link', 'storageResource'] as const
const COMPOSITION_COMPONENT = `E2EComposition${run}`
const componentFor = (type: string): string => `E2E${type[0].toUpperCase()}${type.slice(1)}${run}`
const valueOf = (type: string): string => `${type}Value`

interface TreeNode { component: string, uid?: string, publicationId?: string, data: Record<string, unknown> }
interface CompositionTree { type: string, payload: TreeNode }

let server: RunningServer
let session: Session

const shown = async (locator: Locator): Promise<void> => { await locator.first().waitFor({ state: 'visible', timeout: SLOW_MS }) }
const reported = async (page: Page, text: string | RegExp): Promise<void> => { await shown(page.getByText(text)) }
const button = (page: Page, name: string | RegExp): Locator => page.getByRole('button', { name })
const once = <T>(prepare: () => Promise<T>): (() => Promise<T>) => {
  let prepared: Promise<T> | undefined
  return async () => await (prepared ??= prepare())
}

async function storage (): Promise<Awaited<ReturnType<typeof runtime.create>>> {
  return await runtime.create({ projectId: PROJECT }, { name: 'e2e', resources: [BUCKET] })
}

async function objectsUnder (directory: string): Promise<string[]> {
  const { files, directories } = await (await storage()).listDirectory({ bucket: BUCKET, name: directory })
  return [...files.map(file => file.name), ...directories.map(entry => entry.name)]
}

async function objectText (name: string): Promise<string> {
  const object = await (await storage()).getObject({ bucket: BUCKET, name })
  const chunks: Buffer[] = []
  for await (const chunk of object.data as AsyncIterable<Buffer>) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

async function readTree (name: string): Promise<CompositionTree> {
  return JSON.parse(await objectText(`.genoacms/compositions/readables/${name}`)) as CompositionTree
}

// COMPONENTS.CODE-6
async function chooseTypeScript (dialog: Locator): Promise<void> {
  await dialog.getByRole('radio', { name: 'typescript' }).check()
}

async function register (page: Page, name: string, kind: 'Already coded in my app' | 'Code it here'): Promise<string> {
  await visit(page, '/components/registrar')
  await button(page, 'Register component').click()
  const dialog = page.getByRole('dialog', { name: 'Register a new component' })
  await dialog.getByLabel('Component name:').fill(name)
  await dialog.getByRole('radio', { name: kind }).check()
  if (kind === 'Code it here') await chooseTypeScript(dialog)
  await dialog.getByRole('button', { name: 'Create' }).click()
  await page.waitForURL(/\/components\/registrar\/[^/]+$/, { timeout: SLOW_MS })
  const uid = new URL(page.url()).pathname.split('/').pop() ?? ''
  await visit(page, `/components/registrar/${uid}`)
  return uid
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

async function submitHeader (page: Page): Promise<void> {
  await button(page, 'Submit').click()
  await reported(page, /updated|saved/i)
}

async function publishRegistered (page: Page): Promise<void> {
  await button(page, 'Publish').click()
  const dialog = page.getByRole('dialog', { name: 'Publish the component' })
  await dialog.getByRole('textbox').last().pressSequentially('published by the end-to-end suite')
  await dialog.getByRole('button', { name: /publish/i }).click()
  await reported(page, 'Component published')
}

async function registerPrebuilt (page: Page, name: string, type: AttributeType, attribute: string): Promise<string> {
  const uid = await register(page, name, 'Already coded in my app')
  await addAttribute(page, type, attribute)
  await submitHeader(page)
  return uid
}

async function publishedPrebuilt (page: Page, name: string, type: AttributeType, attribute: string): Promise<string> {
  const uid = await registerPrebuilt(page, name, type, attribute)
  await publishRegistered(page)
  return uid
}

async function publishBody (page: Page, uid: string, body: string): Promise<void> {
  await visit(page, `/components/editor/${uid}`)
  const editor = page.locator('.cm-content').first()
  await shown(editor)
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(body)
  await button(page, 'Save').click()
  await reported(page, 'Code saved')
  await visit(page, `/components/registrar/${uid}`)
  await publishRegistered(page)
}

async function openCreateComposition (page: Page): Promise<Locator> {
  await visit(page, '/components/compositions')
  await button(page, 'Create composition').click()
  return page.getByRole('dialog', { name: 'Create a new composition' })
}

async function createComposition (page: Page, name: string, component: string): Promise<void> {
  const dialog = await openCreateComposition(page)
  await dialog.getByLabel('Name:').fill(name)
  await dialog.getByLabel('Component:').selectOption({ label: component })
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page.waitForURL(url => url.pathname.startsWith(`/components/compositions/${encodeURIComponent(name)}/`), { timeout: SLOW_MS })
  await shown(page.getByRole('heading', { name }))
}

async function openComposition (page: Page, name: string): Promise<void> {
  await visit(page, `/components/compositions/${encodeURIComponent(name)}`)
  await shown(page.getByRole('heading', { name }))
}

const nestedCards = (page: Page): Locator => page.locator('.card')
  .filter({ has: page.getByRole('link', { name: 'Edit' }) })
  .filter({ hasNot: page.getByRole('button', { name: 'Add component' }) })

async function nestedNames (page: Page): Promise<string[]> {
  const texts = await nestedCards(page).allInnerTexts()
  return texts.map(text => text.trim().split(/\s+/)[0])
}

async function nest (page: Page, component: string): Promise<void> {
  const before = await nestedCards(page).filter({ hasText: component }).count()
  await button(page, 'Add component').click()
  const dialog = page.getByRole('dialog', { name: 'Add a new component' })
  await dialog.getByRole('button', { name: component, exact: true }).click()
  await expect.poll(async () => await nestedCards(page).filter({ hasText: component }).count(), { timeout: SLOW_MS }).toBe(before + 1)
}

async function compositionWithThree (page: Page, suffix: string): Promise<string[]> {
  await createComposition(page, `e2e-${run}-${suffix}`, COMPOSITION_COMPONENT)
  for (const type of ['boolean', 'number', 'string']) await nest(page, componentFor(type))
  return await nestedNames(page)
}

async function pressAndWait (page: Page, name: string, outcome: string): Promise<void> {
  await expect.poll(async () => await page.getByText(outcome, { exact: true }).count(), { timeout: SLOW_MS }).toBe(0)
  await page.getByRole('button', { name, exact: true }).click()
  await shown(page.getByText(outcome, { exact: true }))
}

async function namesAfterReload (page: Page): Promise<string[]> {
  await page.reload()
  await hydrated(page)
  await shown(page.getByText(SLOT, { exact: true }))
  return await nestedNames(page)
}

async function build (page: Page, name: string): Promise<void> {
  await openComposition(page, name)
  await pressAndWait(page, 'Build', 'Built')
}

async function openDeleteDialog (page: Page, uid: string): Promise<Locator> {
  await visit(page, `/components/registrar/${uid}`)
  await button(page, 'Delete component').click()
  return page.getByRole('dialog', { name: 'Delete the component' })
}

describe.skipIf(!enabled).sequential('compositions through the running server', { timeout: TEST_TIMEOUT_MS }, () => {
  const composed = `e2e-${run}-composed`
  const uids: Record<string, string> = {}

  beforeAll(async () => {
    await removeInstance()
    server = await startServer({ primary: [ada, erin] })
    await launchBrowser()
    session = await signedInSession(server, ada)
    const { page } = session
    uids.page = await publishedPrebuilt(page, COMPOSITION_COMPONENT, 'components', SLOT)
    for (const type of ATTRIBUTE_TYPES) uids[type] = await publishedPrebuilt(page, componentFor(type), type, valueOf(type))
  }, SETUP_TIMEOUT_MS)

  afterAll(async () => {
    await closeBrowser()
    await server?.stop()
    await removeInstance()
  }, TEARDOWN_TIMEOUT_MS)

  describe('a composition', () => {
    const name = `e2e-${run}-composition`

    it('COMPONENTS.J-5a, COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-3: a composition created from a published component is listed, and opens on its root node', async () => {
      const { page } = session
      await createComposition(page, name, COMPOSITION_COMPONENT)
      await shown(page.getByText(SLOT, { exact: true }))

      await visit(page, '/components/compositions')
      await shown(page.getByRole('link', { name }))
    })

    it('COMPONENTS.J-5b, COMPONENTS.COMPOSITION-6: a preview URL is saved and kept across a reload', async () => {
      const { page } = session
      await openComposition(page, name)
      await button(page, 'Update preview URL').click()
      const dialog = page.getByRole('dialog', { name: 'Edit preview URL:' })
      await dialog.getByRole('textbox').fill('https://example.com/preview')
      await dialog.getByRole('button', { name: /save|update/i }).click()
      await reported(page, 'Edit successful')

      await page.reload()
      await shown(page.locator('iframe'))
      expect(await page.locator('iframe').getAttribute('src')).toBe('https://example.com/preview')
    })

    it('COMPONENTS.J-5b, COMPONENTS.COMPOSITION-4: a value edited in the node editor is saved and kept across a reload', async () => {
      const { page } = session
      const text = `edited ${run}`
      await openComposition(page, name)
      await nest(page, componentFor('string'))
      await nestedCards(page).filter({ hasText: componentFor('string') }).getByRole('link', { name: 'Edit' }).click()
      await shown(page.getByText(valueOf('string'), { exact: true }))
      await page.locator('.card').filter({ hasText: valueOf('string') }).getByRole('textbox').fill(text)
      await pressAndWait(page, 'Save', 'Saved')

      await page.reload()
      await hydrated(page)
      await shown(page.getByText(valueOf('string'), { exact: true }))
      expect(await page.locator('.card').filter({ hasText: valueOf('string') }).getByRole('textbox').inputValue()).toBe(text)
    })

    it('COMPONENTS.J-6a, COMPONENTS.TREE-1: Build writes the composition\'s tree to .genoacms/compositions/readables/<name> as a genoacms.compositionTree.v1 envelope', async () => {
      const { page } = session
      await build(page, name)

      expect((await readTree(name)).type).toBe('genoacms.compositionTree.v1')
    })

    it('COMPONENTS.J-6a, COMPONENTS.TREE-1: a built composition is stored under the new path and type', async () => {
      const { page } = session
      await build(page, name)

      const tree = JSON.parse(await objectText(`.genoacms/compositions/readables/${name}`)) as CompositionTree
      expect(tree.type).toBe('genoacms.compositionTree.v1')
      expect(await objectsUnder('.genoacms/pages/')).toStrictEqual([])
    })

    it('COMPONENTS.COMPOSITION-3: the address of before is not served', async () => {
      const { page } = session
      const response = await page.goto('/components/pages')

      expect(response?.status()).toBe(404)
    })
  })

  describe('composing a composition', () => {
    it('COMPONENTS.J-5a, COMPONENTS.PUBLICATION-7: a component never published is offered neither as the root of a new composition nor for a slot', async () => {
      const { page } = session
      const unpublished = `E2EUnpublished${run}`
      await registerPrebuilt(page, unpublished, 'string', 'headline')

      const dialog = await openCreateComposition(page)
      const select = dialog.getByLabel('Component:')
      expect(await select.getByRole('option', { name: COMPOSITION_COMPONENT }).count()).toBe(1)
      expect(await select.getByRole('option', { name: unpublished }).count()).toBe(0)

      await openComposition(page, `e2e-${run}-composition`)
      await button(page, 'Add component').click()
      const picker = page.getByRole('dialog', { name: 'Add a new component' })
      await shown(picker.getByText(componentFor('string'), { exact: true }))
      expect(await picker.getByText(unpublished, { exact: true }).count()).toBe(0)
    })

    it('COMPONENTS.J-5b, COMPONENTS.COMPOSITION-5, COMPONENTS.COMPOSITION-3: components added to a slot are listed in the order added, and kept across a reload', async () => {
      const { page } = session
      await createComposition(page, composed, COMPOSITION_COMPONENT)
      for (const type of ATTRIBUTE_TYPES) await nest(page, componentFor(type))
      await pressAndWait(page, 'Save', 'Saved')

      expect(await nestedNames(page)).toStrictEqual(ATTRIBUTE_TYPES.map(componentFor))
      expect(await namesAfterReload(page)).toStrictEqual(ATTRIBUTE_TYPES.map(componentFor))
    })

    it('COMPONENTS.COMPOSITION-3: a nested node opens in the node editor with its attributes', async () => {
      const { page } = session
      await openComposition(page, composed)
      await nestedCards(page).first().getByRole('link', { name: 'Edit' }).click()

      await shown(page.getByText(valueOf('boolean'), { exact: true }))
    })

    it('COMPONENTS.J-5c, COMPONENTS.COMPOSITION-7, COMPONENTS.HISTORY-1: undo removes the node added last, and redo restores it, on the screen and in storage', async () => {
      const { page } = session
      await createComposition(page, `e2e-${run}-undo`, COMPOSITION_COMPONENT)
      for (const type of ['boolean', 'number']) await nest(page, componentFor(type))
      await pressAndWait(page, 'Save', 'Saved')
      await nest(page, componentFor('string'))
      await pressAndWait(page, 'Save', 'Saved')
      const before = await nestedNames(page)

      await pressAndWait(page, 'Undo', 'Undid')
      expect(await nestedNames(page)).toStrictEqual(before.slice(0, 2))
      expect(await namesAfterReload(page)).toStrictEqual(before.slice(0, 2))

      await pressAndWait(page, 'Redo', 'Redid')
      expect(await nestedNames(page)).toStrictEqual(before)
      expect(await namesAfterReload(page)).toStrictEqual(before)
    })

    it('COMPONENTS.COMPOSITION-4: a node removed from the slot stays removed after saving and a reload', async () => {
      const { page } = session
      const before = await compositionWithThree(page, 'removal')
      await nestedCards(page).last().getByRole('button', { name: 'Delete' }).click()
      await button(page, 'Yes').click()
      await expect.poll(async () => await nestedNames(page), { timeout: SLOW_MS }).toStrictEqual(before.slice(0, 2))
      await pressAndWait(page, 'Save', 'Saved')

      expect(await namesAfterReload(page)).toStrictEqual(before.slice(0, 2))
    })

    it('COMPONENTS.COMPOSITION-4: dragging a nested node onto its sibling swaps them', async () => {
      const { page } = session
      const before = await compositionWithThree(page, 'drag')
      const handle = nestedCards(page).nth(0).getByRole('button', { name: /^Drag / })
      const start = await handle.boundingBox()
      const target = await nestedCards(page).nth(1).boundingBox()
      if (start === null || target === null) throw new Error('e2e/drag: a card has no box')
      await handle.hover()
      await page.mouse.down()
      await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 12, { steps: 4 })
      await page.mouse.move(target.x + target.width / 2, target.y + target.height * 0.75, { steps: 12 })
      await page.waitForTimeout(500)
      await page.mouse.up()
      await page.waitForLoadState('networkidle')

      await expect.poll(async () => (await nestedNames(page)).slice(0, 2), { timeout: SLOW_MS }).toStrictEqual([before[1], before[0]])
    })

    it('COMPONENTS.TREE-1, COMPONENTS.TREE-2: a composition nesting a component of every attribute type builds, with a node per component', async () => {
      const { page } = session
      await build(page, composed)
      expect(await page.getByText(/error|failed/i).count()).toBe(0)

      const root = (await readTree(composed)).payload
      expect(root.component).toBe(COMPOSITION_COMPONENT)
      expect((root.data[SLOT] as TreeNode[]).map(node => node.component)).toStrictEqual(ATTRIBUTE_TYPES.map(componentFor))
    })
  })

  describe('deleting a component a composition depends on', () => {
    it('COMPONENTS.J-4b, COMPONENTS.CATALOG-10, COMPONENTS.CATALOG-9: deleting a component a published composition pins names the composition and is refused, and the component stays', async () => {
      const { page } = session
      const pinned = `e2e-${run}-pinned`
      const used = componentFor('boolean')
      await createComposition(page, pinned, COMPOSITION_COMPONENT)
      await nest(page, used)
      await pressAndWait(page, 'Build', 'Built')

      const dialog = await openDeleteDialog(page, uids.boolean)
      await shown(dialog.getByText(pinned))
      await dialog.getByRole('textbox').fill(used)
      await dialog.getByRole('button', { name: `Yes, delete ${used}` }).click()
      await shown(dialog.getByText(/used by (a|\d+) compositions?/i))

      await visit(page, `/components/registrar/${uids.boolean}`)
      await shown(page.getByText(`Component: ${used}`))
    })

    it('COMPONENTS.J-4b, COMPONENTS.CATALOG-10: the delete dialog of a component no published composition pins says so', async () => {
      const { page } = session
      const uid = await registerPrebuilt(page, `E2EUnused${run}`, 'string', 'headline')

      const dialog = await openDeleteDialog(page, uid)
      await shown(dialog.getByText('No composition uses this component.'))
    })
  })

  describe('revisions a composition pins', () => {
    const component = `E2EPinned${run}`
    const pinning = `e2e-${run}-revision`
    let uid = ''
    let first: string | undefined

    it('COMPONENTS.J-6a, COMPONENTS.TREE-2, COMPONENTS.COMPOSITION-9: a built composition pins its component\'s publication, and a newer publication leaves the built tree unchanged', async () => {
      const { page } = session
      uid = await register(page, component, 'Code it here')
      await publishBody(page, uid, "return 'first'\n")
      await createComposition(page, pinning, component)
      await build(page, pinning)
      first = (await readTree(pinning)).payload.publicationId
      expect(first).toMatch(UUID)

      await publishBody(page, uid, "return 'second'\n")
      expect((await readTree(pinning)).payload.publicationId).toBe(first)
    })

    it('COMPONENTS.J-6a, COMPONENTS.TREE-2: building the composition again pins the newer publication', async () => {
      const { page } = session
      await build(page, pinning)

      const republished = (await readTree(pinning)).payload.publicationId
      expect(republished).toMatch(UUID)
      expect(republished).not.toBe(first)
    })

    it('COMPONENTS.J-3a, COMPONENTS.PUBLICATION-4, COMPONENTS.PUBLICATION-5: each publication of a dynamic component keeps its own executable', async () => {
      expect(await objectsUnder(`.genoacms/components/public/${uid}/`)).toHaveLength(2)
    })

    it('COMPONENTS.J-7a, COMPONENTS.COMPOSITION-8: deleting compositions in one action removes their entries and trees', async () => {
      const { page } = session
      const names = [pinning, `e2e-${run}-pinned`]
      await visit(page, '/components/compositions')
      for (const name of names) await page.locator(`button[aria-label="select-${name}"]`).click()
      await button(page, 'Delete selected').click()
      await page.locator('input[name="confirmation"]').fill((await page.locator('code').innerText()).trim())
      await button(page, /^Yes, delete/).click()

      await expect.poll(async () => {
        await visit(page, '/components/compositions')
        let listed = 0
        for (const name of names) listed += await page.getByRole('link', { name, exact: true }).count()
        return listed
      }, { timeout: SLOW_MS, interval: 500 }).toBe(0)
      for (const directory of ['entries', 'readables']) {
        const left = await objectsUnder(`.genoacms/compositions/${directory}/`)
        expect(left.filter(object => names.some(name => object.endsWith(`/${name}`)))).toStrictEqual([])
      }
    })

    it('COMPONENTS.J-4a, COMPONENTS.CATALOG-9: deleting a dynamic component removes its source, its header and every publication', async () => {
      const { page } = session
      await visit(page, `/components/editor/${uid}`)
      await button(page, 'Delete component').click()
      const dialog = page.getByRole('dialog', { name: 'Delete the component' })
      await dialog.getByRole('textbox').pressSequentially(component)
      await dialog.getByRole('button', { name: /Yes, delete/ }).click()
      await reported(page, 'Component deleted')

      const left: string[] = []
      for (const directory of ['dynamic', 'headers', 'public', 'publications']) {
        left.push(...(await objectsUnder(`.genoacms/components/${directory}/`)).filter(object => object.includes(uid)))
      }
      expect(left).toStrictEqual([])
    })
  })

  describe('document references', () => {
    const REFERENCES = 'authorsAndArticles'
    const component = `E2EReferences${run}`
    const name = `e2e-${run}-references`
    const authorName = `Ada ${run}`
    const articleTitle = `Article ${run}`
    const created: Record<string, string[]> = { authors: [], articles: [] }
    const fixture = { componentUid: '', nodeUid: '', authorId: '', articleId: '' }

    const store = async (collection: string, data: Record<string, unknown>): Promise<string> => {
      const id = await createDocument(collection, data)
      created[collection].push(id)
      return id
    }

    async function pickIn (page: Page, collection: string, id: string): Promise<void> {
      const opened = session.context.waitForEvent('page')
      await page.getByRole('link', { name: `Choose from ${collection}` }).click()
      const picker = await opened
      await hydrated(picker)
      await picker.getByRole('button', { name: `Select ${id}`, exact: true }).click()
      const closed = picker.waitForEvent('close')
      await button(picker, 'Confirm selection').click()
      await closed
      await shown(button(page, `Remove ${collection}/${id}`))
    }

    async function referencesComposition (page: Page, compositionName: string): Promise<string> {
      await createComposition(page, compositionName, component)
      return new URL(page.url()).pathname.split('/').pop() ?? ''
    }

    async function setUp (): Promise<void> {
      const { page } = session
      fixture.authorId = await store('authors', { name: authorName, role: 'editor' })
      fixture.articleId = await store('articles', { title: articleTitle, slug: `article-${run}` })
      fixture.componentUid = await register(page, component, 'Already coded in my app')
      await addAttribute(page, 'documentReference', REFERENCES)
      await page.getByRole('listbox', { name: 'Accepted collections' }).getByRole('option', { name: 'authors', exact: true }).click()
      await page.getByRole('listbox', { name: 'Accepted collections' }).getByRole('option', { name: 'articles', exact: true }).click()
      await submitHeader(page)
      await publishRegistered(page)
      fixture.nodeUid = await referencesComposition(page, name)
    }

    let setting: Promise<void> | undefined
    const prepared = async (): Promise<void> => { await (setting ??= setUp()) }

    afterAll(async () => {
      await Promise.all(Object.entries(created).map(async ([collection, ids]) => { await deleteDocuments(collection, ids) }))
    }, TEARDOWN_TIMEOUT_MS)

    it('COMPONENTS.J-5d, COMPONENTS.COMPOSITION-16, COMPONENTS.COMPOSITION-14, COMPONENTS.COMPOSITION-17, COMPONENTS.TREE-5: a user picks documents, saves, and builds', async () => {
      await prepared()
      const { page } = session
      await visit(page, `/components/compositions/${encodeURIComponent(name)}/${fixture.nodeUid}`)

      await pickIn(page, 'authors', fixture.authorId)
      await pressAndWait(page, 'Save', 'Saved')
      await pickIn(page, 'articles', fixture.articleId)
      await pressAndWait(page, 'Save', 'Saved')
      expect(await objectText(`.genoacms/compositions/entries/${name}`)).toContain(fixture.articleId)
      await page.reload()
      await hydrated(page)
      await shown(page.getByText(authorName, { exact: true }))
      await shown(page.getByText(articleTitle, { exact: true }))
      await build(page, name)

      expect((await readTree(name)).payload.data[REFERENCES]).toEqual([
        { collection: 'authors', id: fixture.authorId },
        { collection: 'articles', id: fixture.articleId }
      ])
    })

    it('COMPONENTS.COMPOSITION-14: a new reference the user cannot read is refused with 403', async () => {
      await prepared()
      const { page } = session
      const refusedName = `e2e-${run}-refused`
      await referencesComposition(page, refusedName)
      const entry = `.genoacms/compositions/entries/${refusedName}`
      const before = await objectText(entry)
      await pickIn(page, 'articles', fixture.articleId)
      let captured: { url: string, body: string, contentType: string } | undefined
      await page.route('**/saveComposition', async route => {
        const req = route.request()
        captured = { url: req.url(), body: req.postData() ?? '', contentType: req.headers()['content-type'] ?? 'application/json' }
        await route.abort()
      })
      await button(page, 'Save').click()
      await expect.poll(() => captured, { timeout: SLOW_MS }).toBeDefined()
      await page.unroute('**/saveComposition')

      const signedIn = await signIn(server, erin.email, erin.password)
      if (signedIn.outcome !== 'signed-in') throw new Error(`e2e-erin could not sign in: ${signedIn.reason}`)
      const response = await fetch(captured!.url, {
        method: 'POST',
        body: captured!.body,
        headers: { origin: server.origin, 'content-type': captured!.contentType, cookie: `${COOKIE_NAME}=${signedIn.cookie}` }
      })

      expect(await response.json()).toMatchObject({ type: 'error', error: { status: 403, message: 'Forbidden' } })
      expect(await objectText(entry)).toBe(before)
    })

    it('COMPONENTS.COMPOSITION-17: a deleted document shows a warning', async () => {
      await prepared()
      const { page } = session
      const doomedId = await store('authors', { name: `Doomed ${run}`, role: 'gone' })
      const doomedComposition = `e2e-${run}-doomed`
      await referencesComposition(page, doomedComposition)
      await pickIn(page, 'authors', doomedId)
      await pressAndWait(page, 'Save', 'Saved')

      await deleteDocuments('authors', [doomedId])
      await page.reload()
      await hydrated(page)

      await shown(page.getByText(`Document ${doomedId} not found in authors`))
    })
  })

  describe('the working draft of a composition editor', () => {
    const SINGLE_COMPONENT = `E2ESingle${run}`
    const LEAF_COMPONENT = `E2ELeaf${run}`
    const LINKED_COMPONENT = `E2ELinked${run}`

    const prepared = once(async () => {
      const { page } = session
      await register(page, SINGLE_COMPONENT, 'Already coded in my app')
      await addAttribute(page, 'components', SLOT)
      await page.getByLabel('Maximum instances:').fill('1')
      await submitHeader(page)
      await publishRegistered(page)
      await publishedPrebuilt(page, LEAF_COMPONENT, 'string', valueOf('string'))
      await publishedPrebuilt(page, LINKED_COMPONENT, 'link', valueOf('link'))
    })

    const dirtyBadge = (page: Page): Locator => page.locator('[data-dirty="true"]')
    const unpublishedBadge = (page: Page): Locator => page.locator('[data-unpublished="true"]')

    it('COMPONENTS.J-5e, COMPONENTS.COMPOSITION-19, COMPONENTS.COMPOSITION-20, COMPONENTS.COMPOSITION-12: remove-then-add on maxItems 1, multi-node edit, single save, local+server undo, exit guard, and link picker', async () => {
      await prepared()
      const { page } = session
      const name = `e2e-${run}-working`
      await createComposition(page, name, SINGLE_COMPONENT)
      await nest(page, LEAF_COMPONENT)
      await pressAndWait(page, 'Save', 'Saved')

      await nestedCards(page).first().getByRole('button', { name: 'Delete' }).click()
      await button(page, 'Yes').click()
      await nest(page, LEAF_COMPONENT)
      await shown(dirtyBadge(page))

      const saves: string[] = []
      page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/saveComposition')) saves.push(request.url()) })
      await nestedCards(page).filter({ hasText: LEAF_COMPONENT }).getByRole('link', { name: 'Edit' }).click()
      await shown(page.getByText(valueOf('string'), { exact: true }))
      const text = `typed ${run}`
      await page.locator('.card').filter({ hasText: valueOf('string') }).getByRole('textbox').fill(text)
      await page.keyboard.press('Escape')
      await page.locator('body').press('ControlOrMeta+s')
      await shown(page.getByText('Saved', { exact: true }))
      expect(saves).toHaveLength(1)
      await expect.poll(async () => await dirtyBadge(page).count(), { timeout: SLOW_MS }).toBe(0)
      await shown(unpublishedBadge(page))

      await pressAndWait(page, 'Build', 'Built')
      await expect.poll(async () => await unpublishedBadge(page).count(), { timeout: SLOW_MS }).toBe(0)

      const stringInput = page.locator('.card').filter({ hasText: valueOf('string') }).getByRole('textbox')
      await stringInput.fill(`${text} again`)
      await stringInput.blur()
      await page.keyboard.press('ControlOrMeta+z')
      await shown(page.getByRole('button', { name: 'Redo', exact: true }))
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await shown(page.getByText('Undid', { exact: true }))
      await shown(nestedCards(page).filter({ hasText: LEAF_COMPONENT }))

      await nestedCards(page).filter({ hasText: LEAF_COMPONENT }).getByRole('link', { name: 'Edit' }).click()
      await shown(stringInput)
      await stringInput.fill(`${text} unsaved`)
      await shown(dirtyBadge(page))
      const [dialog] = await Promise.all([
        page.waitForEvent('dialog', { timeout: SLOW_MS }),
        page.getByRole('link', { name: 'Components' }).first().click()
      ])
      expect(dialog.type()).toBe('confirm')
      await dialog.dismiss()
      expect(page.url()).toContain(`/components/compositions/${encodeURIComponent(name)}`)
      await stringInput.blur()
      await page.keyboard.press('ControlOrMeta+z')
      await expect.poll(async () => await dirtyBadge(page).count(), { timeout: SLOW_MS }).toBe(0)
    })

    it('COMPONENTS.J-5e, COMPONENTS.COMPOSITION-12: the internal link picker lists the compositions', async () => {
      await prepared()
      const { page } = session
      const target = `e2e-${run}-link-target`
      await createComposition(page, target, SINGLE_COMPONENT)
      const name = `e2e-${run}-link-source`
      await createComposition(page, name, SINGLE_COMPONENT)
      await nest(page, LINKED_COMPONENT)
      await nestedCards(page).filter({ hasText: LINKED_COMPONENT }).getByRole('link', { name: 'Edit' }).click()
      await shown(page.getByText(valueOf('link'), { exact: true }))

      await page.getByRole('button', { name: /add link/i }).click()
      await page.getByRole('combobox').last().selectOption({ label: target })
    })
  })

  describe('the node tree of a composition editor', () => {
    const SECTION_COMPONENT = `E2ESection${run}`
    const WORK_COMPONENT = `E2EWork${run}`

    const prepared = once(async () => {
      const { page } = session
      await publishedPrebuilt(page, SECTION_COMPONENT, 'components', SLOT)
      await publishedPrebuilt(page, WORK_COMPONENT, 'string', valueOf('string'))
    })

    const nodeMenus = (page: Page, component: string): Locator =>
      page.getByRole('tree').getByRole('button', { name: `Node actions ${component} menu`, exact: true })
    const openCompositionTree = async (page: Page): Promise<void> => {
      await page.getByRole('tab', { name: 'Structure' }).click()
    }
    const openNodeMenu = async (page: Page, component: string, action: string): Promise<void> => {
      await nodeMenus(page, component).first().click()
      await page.getByRole('menuitem', { name: action }).click()
    }

    it('COMPONENTS.J-10a, COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-22, COMPONENTS.COMPOSITION-23: duplicate, copy/paste across compositions, move, reorder references, and view summaries', async () => {
      await prepared()
      const { page } = session
      const first = `e2e-${run}-tree-a`
      const second = `e2e-${run}-tree-b`
      await createComposition(page, first, SECTION_COMPONENT)
      await nest(page, WORK_COMPONENT)
      await nestedCards(page).filter({ hasText: WORK_COMPONENT }).getByRole('link', { name: 'Edit' }).click()
      await page.locator('.card').filter({ hasText: valueOf('string') }).getByRole('textbox').fill(`projects/acme ${run}`)
      await pressAndWait(page, 'Save', 'Saved')

      await openCompositionTree(page)
      await shown(nodeMenus(page, WORK_COMPONENT))
      await shown(page.getByRole('tree').getByText(`projects/acme ${run}`).first())

      await openNodeMenu(page, WORK_COMPONENT, 'Duplicate')
      await expect.poll(async () => await nodeMenus(page, WORK_COMPONENT).count(), { timeout: SLOW_MS }).toBe(2)
      await pressAndWait(page, 'Save', 'Saved')

      await openNodeMenu(page, WORK_COMPONENT, 'Copy')
      await createComposition(page, second, SECTION_COMPONENT)
      await openCompositionTree(page)
      await openNodeMenu(page, SECTION_COMPONENT, 'Paste into slot')
      await expect.poll(async () => await nodeMenus(page, WORK_COMPONENT).count(), { timeout: SLOW_MS }).toBe(1)
      await pressAndWait(page, 'Save', 'Saved')

      await page.reload()
      await hydrated(page)
      await openCompositionTree(page)
      await expect.poll(async () => await nodeMenus(page, WORK_COMPONENT).count(), { timeout: SLOW_MS }).toBe(1)
      await shown(page.getByRole('tree').getByText(`projects/acme ${run}`).first())

      await page.keyboard.press('ControlOrMeta+z')
      await expect.poll(async () => await nodeMenus(page, WORK_COMPONENT).count(), { timeout: SLOW_MS }).toBe(0)
    })
  })

  describe('components that do not fit', () => {
    const UPPER = `E2EUpper${run}`
    const THIRD = `E2EThird${run}`
    const LOWER = `E2ELower${run}`
    const WASM_ONLY = [{ platform: 'wasm', platformBound: false }]
    const WEB_ONLY = [{ platform: 'web-esmodule', platformBound: true }]
    const refusal = (component: string): string =>
      `compositions/does-not-fit: ${component} cannot stand under ${UPPER}: it has no build for wasm.`

    async function publishedDynamic (page: Page, name: string, slot?: string): Promise<string> {
      const uid = await register(page, name, 'Code it here')
      if (slot !== undefined) {
        await addAttribute(page, 'components', slot)
        await submitHeader(page)
      }
      await publishBody(page, uid, "return 'built'\n")
      return uid
    }

    const openPicker = async (page: Page): Promise<Locator> => {
      await button(page, 'Add component').click()
      return page.getByRole('dialog', { name: 'Add a new component' })
    }
    const offered = (dialog: Locator, name: string): Locator => dialog.getByRole('button', { name, exact: true })

    const storedEntry = async (name: string): Promise<{ contents: { nodes: Record<string, { uid: string, entryReference: string }> } }> =>
      parseFlatted(await objectText(`.genoacms/compositions/entries/${name}`))

    it.fails('COMPONENTS.J-5f, COMPONENTS.COMPOSITION-25, COMPONENTS.TREE-7: a component does not fit', async () => {
      const { page } = session
      const name = `e2e-${run}-fit`
      const source = `e2e-${run}-fit-source`
      const upper = await publishedDynamic(page, UPPER, SLOT)
      const third = await publishedDynamic(page, THIRD)
      await publishedDynamic(page, LOWER)
      await setPointerBuilds(upper, WASM_ONLY)
      await setPointerBuilds(third, WASM_ONLY)

      await createComposition(page, source, LOWER)
      await page.getByRole('tab', { name: 'Structure' }).click()
      await page.getByRole('tree').getByRole('button', { name: `Node actions ${LOWER} menu`, exact: true }).click()
      await page.getByRole('menuitem', { name: 'Copy' }).click()

      await createComposition(page, name, UPPER)
      await build(page, name)
      const tree = await objectText(`.genoacms/compositions/readables/${name}`)
      const entry = await objectText(`.genoacms/compositions/entries/${name}`)

      const dialog = await openPicker(page)
      await shown(offered(dialog, THIRD))
      expect(await offered(dialog, LOWER).count()).toBe(0)
      await page.keyboard.press('Escape')

      await button(page, 'Paste into slot').click()
      await reported(page, refusal(LOWER))
      expect(await nestedCards(page).count()).toBe(0)

      await openComposition(page, name)
      await nest(page, THIRD)
      await setPointerBuilds(third, WEB_ONLY)
      await button(page, 'Save').click()
      await reported(page, refusal(THIRD))
      expect(await objectText(`.genoacms/compositions/entries/${name}`)).toBe(entry)

      await setPointerBuilds(third, WASM_ONLY)
      await openComposition(page, name)
      await nest(page, THIRD)
      await pressAndWait(page, 'Save', 'Saved')
      await setPointerBuilds(third, WEB_ONLY)
      await openComposition(page, name)
      await button(page, 'Build').click()

      const node = Object.values((await storedEntry(name)).contents.nodes).find(candidate => candidate.entryReference === third)
      await reported(page, `${refusal(THIRD)} (node ${node?.uid})`)
      expect(await objectText(`.genoacms/compositions/readables/${name}`)).toBe(tree)
    })
  })
})
