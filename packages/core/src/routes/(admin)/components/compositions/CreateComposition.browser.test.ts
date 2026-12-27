import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { page } from 'vitest/browser'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'

vi.mock('$app/forms', () => ({
  applyAction: vi.fn(),
  enhance: () => ({ destroy: () => {} })
}))

const { default: CreateComposition } = await import('./CreateComposition.svelte')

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

function openCreateComposition (components: Promise<Array<ComponentHeader>> | null): void {
  mounted = mount(CreateComposition, {
    target: document.body,
    props: { components }
  })
  flushSync()
}

describe('the create-composition dialog', () => {
  it('COMPONENTS.COMPOSITION-10: CreateComposition renders no creation control when components is null', async () => {
    openCreateComposition(null)

    await expect.element(page.getByRole('button', { name: 'Create composition' })).not.toBeInTheDocument()
  })

  it('COMPONENTS.PUBLICATION-7, COMPONENTS.F-29: CreateComposition shows Loading components... while pending and lists components on resolve', async () => {
    let finish!: (value: Array<ComponentHeader>) => void
    const pending = new Promise<Array<ComponentHeader>>(resolve => { finish = resolve })

    openCreateComposition(pending)
    await page.getByRole('button', { name: 'Create composition' }).click()

    await expect.element(page.getByText('Loading components...')).toBeVisible()

    finish([header('c1', 'Hero'), header('c2', 'Card')])
    await expect.element(page.getByRole('option', { name: 'Hero' })).toBeInTheDocument()
    await expect.element(page.getByRole('option', { name: 'Card' })).toBeInTheDocument()
  })

  it('COMPONENTS.PUBLICATION-7, COMPONENTS.F-29: CreateComposition shows Could not load components with the message when reading fails', async () => {
    const failed = Promise.reject(new Error('bucket down'))
    failed.catch(() => {})

    openCreateComposition(failed)
    await page.getByRole('button', { name: 'Create composition' }).click()

    await expect.element(page.getByRole('alert')).toHaveTextContent('Could not load components: bucket down')
    await expect.element(page.getByText('Nothing to compose')).not.toBeInTheDocument()
  })
})
