import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'

const createComponent = vi.hoisted(() => vi.fn(async (_creation: unknown) => ({ status: 'success', text: 'Component created', uid: 'created' })))

vi.mock('./create.remote.js', () => ({ createComponent }))
vi.mock('$app/navigation', () => ({ goto: vi.fn() }))

const { default: CreateComponentHeader } = await import('./CreateComponentHeader.svelte')

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
  createComponent.mockClear()
})

async function openDialog (languages: string[]): Promise<void> {
  mounted = mount(CreateComponentHeader as unknown as Component<Record<string, unknown>>, { target: document.body, props: { languages } })
  flushSync()
  await page.getByRole('button', { name: 'Register component' }).click()
  await page.getByLabelText('Component name:').fill('Hero')
}

const codeItHere = async (): Promise<void> => { await page.getByRole('radio', { name: /Code it here/ }).click() }
const codedInMyApp = async (): Promise<void> => { await page.getByRole('radio', { name: /Already coded in my app/ }).click() }
const create = async (): Promise<void> => { await page.getByRole('button', { name: 'Create' }).click() }
const language = (name: string) => page.getByRole('radio', { name, exact: true })
const languageChoice = () => page.getByRole('group', { name: 'Language' })

async function chooseLanguage (name: string): Promise<void> {
  await expect.element(language(name)).toBeVisible()
  await language(name).click()
}

describe('the language in the register dialog', () => {
  it.fails('COMPONENTS.CODE-6: with several languages the dialog asks, with none chosen', async () => {
    await openDialog(['typescript', 'other'])

    await codeItHere()

    await expect.element(languageChoice()).toBeVisible()
    await expect.element(language('typescript')).not.toBeChecked()
    await expect.element(language('other')).not.toBeChecked()

    await create()
    expect(createComponent).not.toHaveBeenCalled()

    await chooseLanguage('other')
    await create()
    expect(createComponent).toHaveBeenCalledTimes(1)
  })

  it.fails('COMPONENTS.CODE-6: the chosen language is sent', async () => {
    await openDialog(['typescript', 'other'])
    await codeItHere()
    await chooseLanguage('other')

    await create()

    expect(createComponent.mock.calls).toStrictEqual([[{ name: 'Hero', type: 'dynamic', language: 'other' }]])
  })

  it('COMPONENTS.CODE-6: with one language the dialog does not ask', async () => {
    await openDialog(['typescript'])
    await codeItHere()

    await expect.element(languageChoice()).not.toBeInTheDocument()
    await expect.element(language('typescript')).not.toBeInTheDocument()
    await create()

    expect(createComponent.mock.calls).toStrictEqual([[{ name: 'Hero', type: 'dynamic' }]])
  })

  it.fails('COMPONENTS.CODE-6, COMPONENTS.CATALOG-6: a prebuilt component has no language', async () => {
    await openDialog(['typescript', 'other'])
    await codeItHere()
    await chooseLanguage('other')

    await codedInMyApp()

    await expect.element(languageChoice()).not.toBeInTheDocument()
    await create()
    expect(createComponent.mock.calls).toStrictEqual([[{ name: 'Hero', type: 'prebuilt' }]])
  })
})
