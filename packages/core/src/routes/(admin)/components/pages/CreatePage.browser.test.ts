import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { page } from 'vitest/browser'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'

vi.mock('$app/forms', () => ({
  applyAction: vi.fn(),
  enhance: () => ({ destroy: () => {} })
}))

const { default: CreatePage } = await import('./CreatePage.svelte')

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

const header = (uid: string, name: string): ComponentHeader => ({
  uid,
  type: 'prebuilt',
  name,
  attributes: {},
  attributeOrder: []
})

function openCreatePage (components: Promise<Array<ComponentHeader>> | null): void {
  mounted = mount(CreatePage, {
    target: document.body,
    props: { components }
  })
  flushSync()
}

describe('the create-page dialog', () => {
  it('COMPONENTS.COMPOSITION-10: CreatePage renders no creation control when components is null', async () => {
    openCreatePage(null)

    await expect.element(page.getByRole('button', { name: 'Create page' })).not.toBeInTheDocument()
  })

  it('COMPONENTS.PUBLICATION-7, COMPONENTS.F-29: CreatePage shows Loading components... while pending and lists components on resolve', async () => {
    let finish!: (value: Array<ComponentHeader>) => void
    const pending = new Promise<Array<ComponentHeader>>(resolve => { finish = resolve })

    openCreatePage(pending)
    await page.getByRole('button', { name: 'Create page' }).click()

    await expect.element(page.getByText('Loading components...')).toBeVisible()

    finish([header('c1', 'Hero'), header('c2', 'Card')])
    await expect.element(page.getByRole('option', { name: 'Hero' })).toBeInTheDocument()
    await expect.element(page.getByRole('option', { name: 'Card' })).toBeInTheDocument()
  })

  it('COMPONENTS.PUBLICATION-7, COMPONENTS.F-29: CreatePage shows Could not load components with the message when reading fails', async () => {
    const failed = Promise.reject(new Error('bucket down'))
    failed.catch(() => {})

    openCreatePage(failed)
    await page.getByRole('button', { name: 'Create page' }).click()

    await expect.element(page.getByRole('alert')).toHaveTextContent('Could not load components: bucket down')
    await expect.element(page.getByText('Nothing to compose')).not.toBeInTheDocument()
  })
})
