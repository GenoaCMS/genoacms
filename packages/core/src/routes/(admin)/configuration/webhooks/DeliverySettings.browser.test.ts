import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'

vi.mock('$app/forms', () => ({
  applyAction: vi.fn(),
  enhance: () => ({ destroy: () => {} })
}))

const modules = import.meta.glob<{ default: Component<Record<string, unknown>> }>('./DeliverySettings.svelte')

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

async function open (props: Record<string, unknown>): Promise<void> {
  const { default: DeliverySettings } = await modules['./DeliverySettings.svelte']()
  mounted = mount(DeliverySettings, { target: document.body, props })
  flushSync()
}

const setting = (name: string, value: number, min: number, max: number, declared = false) =>
  ({ setting: name, value, min, max, declared })

const shownText = (): string => (document.body.textContent ?? '').replace(/\s+/g, ' ')
function spacedText (): string {
  const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const parts: string[] = []
  while (nodes.nextNode() !== null) parts.push(nodes.currentNode.textContent ?? '')
  return parts.join(' ').replace(/\s+/g, ' ')
}
const input = (name: string): HTMLInputElement | null => document.querySelector(`input[name="${name}"]`)

describe('the delivery settings card', () => {
  it('WEBHOOKS.SETTINGS-4: damaged settings show their reason, and a declared setting is locked', async () => {
    await open({
      settings: [
        setting('attempts', 3, 1, 5),
        setting('attemptTimeoutSeconds', 5, 1, 30),
        setting('backoffMilliseconds', 1000, 0, 10_000),
        setting('budgetSeconds', 8, 1, 120, true)
      ],
      damaged: 'settings have unexpected fields: foo',
      version: 'v1'
    })

    expect(shownText()).toContain('The stored settings could not be read: settings have unexpected fields: foo. Delivery uses genoa.config and the defaults until they are saved here.')
    expect(shownText()).toContain('Budget (seconds)')
    expect(shownText()).toContain('Set in genoa.config')
    const readOnlyValues = [...document.querySelectorAll<HTMLInputElement>('input[readonly], input:disabled')].map(field => field.value)
    expect(readOnlyValues.includes('8') || /Budget \(seconds\)[\s\S]*?(?<![\d.])8(?![\d.])/.test(spacedText())).toBe(true)
    expect(input('budgetSeconds')).toBeNull()
    expect(input('attempts')?.value).toBe('3')
    expect(input('attemptTimeoutSeconds')?.value).toBe('5')
    expect(input('backoffMilliseconds')?.value).toBe('1000')
  })
})
