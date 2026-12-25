import { describe, it, expect, afterEach } from 'vitest'
import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { page } from 'vitest/browser'
import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import ComposableComponentsState from './ComposableComponentsState.svelte'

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

const renderNames = createRawSnippet<[Array<ComponentHeader>]>((getHeaders) => ({
  render: () => `<ul data-testid="list">${getHeaders().map(item => `<li>${item.name}</li>`).join('')}</ul>`
}))

function openState (components: Promise<Array<ComponentHeader>>): void {
  mounted = mount(ComposableComponentsState, {
    target: document.body,
    props: {
      components,
      children: renderNames
    }
  })
  flushSync()
}

describe('composable components picker state', () => {
  it('COMPONENTS.PUBLICATION-7: shows Loading components... until the components arrive, then renders them', async () => {
    let finish!: (value: Array<ComponentHeader>) => void
    const pending = new Promise<Array<ComponentHeader>>(resolve => { finish = resolve })

    openState(pending)
    await expect.element(page.getByText('Loading components...')).toBeVisible()

    finish([header('c1', 'Hero'), header('c2', 'Card')])
    await expect.element(page.getByTestId('list')).toHaveTextContent('HeroCard')
  })

  it('COMPONENTS.PUBLICATION-7: shows Could not load components with the error message when reading fails', async () => {
    const failed = Promise.reject(new Error('bucket unreachable'))
    failed.catch(() => {})

    openState(failed)
    await expect.element(page.getByRole('alert')).toHaveTextContent('Could not load components: bucket unreachable')
  })
})
