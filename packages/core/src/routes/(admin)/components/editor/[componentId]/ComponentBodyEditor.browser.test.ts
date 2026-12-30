import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { page } from 'vitest/browser'

vi.mock('$app/forms', () => ({ applyAction: vi.fn(), enhance: () => ({ destroy: () => {} }) }))
vi.mock('$app/navigation', () => ({ afterNavigate: vi.fn(), beforeNavigate: vi.fn(), goto: vi.fn(), invalidateAll: vi.fn() }))
vi.mock('$app/state', () => ({ page: { data: { grants: [] }, url: new URL('http://localhost/components/editor/hero') } }))
vi.mock('./save.remote.js', () => ({ saveComponentRemote: { enhance: () => ({}), fields: {} } }))
vi.mock('./delete.remote.js', () => ({ deleteComponentRemote: { enhance: () => ({}), fields: {} } }))

const { default: ComponentBodyEditor } = await import('./ComponentBodyEditor.svelte')

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

function show (language: string): void {
  mounted = mount(ComponentBodyEditor, {
    target: document.body,
    props: {
      component: { uid: 'hero', name: 'Hero' },
      definition: { uid: 'hero', language, targets: { 'web-esmodule': { body: '', publishedBody: '', publishedSignature: '' } } },
      target: 'web-esmodule',
      targets: ['web-esmodule'],
      addable: [],
      signature: { text: 'export default function component ()', diagnostics: [] },
      version: '1',
      historyLength: 0,
      futureLength: 0
    }
  })
  flushSync()
}

describe('the code editor', () => {
  it("COMPONENTS.CODE-6: the code editor shows the component's language", async () => {
    show('other')
    const name = page.getByRole('heading', { name: /Component: Hero/ })

    await expect.element(name).toBeVisible()
    expect(name.element().parentElement?.textContent).toMatch(/\bother\b/)
  })
})
