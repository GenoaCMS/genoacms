import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

type Submission = (submission: { submit: () => Promise<boolean> }) => Promise<void>

const form = vi.hoisted(() => ({ submission: undefined as unknown, result: undefined as unknown }))
const warned = vi.hoisted(() => vi.fn((_message: string) => {}))

vi.mock('./publish.remote.js', () => ({
  publishComponentRemote: {
    enhance: (submission: unknown) => {
      form.submission = submission
      return {}
    },
    get result () { return form.result },
    fields: { componentId: { as: () => ({}) }, note: { as: () => ({}), set: () => {} } }
  }
}))
vi.mock('#lib/script/alert.svelte.js', () => ({ toastError: vi.fn(), toastSuccess: vi.fn(), toastWarning: warned }))

const { default: PublishComponent } = await import('./PublishComponent.svelte')

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
  warned.mockClear()
})

describe('the warnings of a publication', () => {
  it.fails('COMPONENTS.PUBLICATION-6: a warning is shown with its platform when it has one', async () => {
    mounted = mount(PublishComponent, { target: document.body, props: { componentId: 'hero', onpublished: () => {} } })
    flushSync()
    form.result = {
      status: 'success',
      text: 'Component published',
      publishedAt: 1,
      warnings: [{ platform: 'second', rule: 'w', message: 'careful' }, { rule: 'v', message: 'elsewhere' }]
    }

    await (form.submission as Submission)({ submit: async () => true })

    const [[first], [second]] = warned.mock.calls
    expect(first).toMatch(/second: .*careful/)
    expect(second).toBe('v: elsewhere')
  })
})
