import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'

vi.mock('$app/forms', () => ({
  applyAction: vi.fn(),
  enhance: () => ({ destroy: () => {} })
}))

const modules = import.meta.glob<{ default: Component<Record<string, unknown>> }>('./FailedDelivery.svelte')

let mounted: ReturnType<typeof mount> | undefined

function close (): void {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
}

afterEach(close)

async function open (delivery: Record<string, unknown>): Promise<void> {
  const { default: FailedDelivery } = await modules['./FailedDelivery.svelte']()
  close()
  mounted = mount(FailedDelivery, { target: document.body, props: { delivery } })
  flushSync()
}

const shownText = (): string => (document.body.textContent ?? '').replace(/\s+/g, ' ')
const hasButton = (name: string): boolean =>
  [...document.querySelectorAll('button')].some(button => button.textContent?.trim() === name)

const DELIVERY = '3f2b8c1a-5d6e-4f70-8a9b-0c1d2e3f4a5b'
const CREATED_AT = '2026-01-01T10:00:00.000Z'

const showsMoment = (moment: string): boolean =>
  [moment, new Date(moment).toLocaleString(), new Date(moment).toLocaleDateString()].some(form => shownText().includes(form)) ||
  document.querySelector(`[datetime="${moment}"]`) !== null

describe('a failed delivery\'s card', () => {
  it('WEBHOOKS.SETTINGS-6: an unreadable file offers Delete only when named by a deliveryId, and never Resend', async () => {
    await open({ ok: false, name: `${DELIVERY}.json`, deliveryId: DELIVERY })
    expect(shownText()).toContain(`${DELIVERY}.json`)
    expect(shownText()).toContain('unreadable')
    expect([hasButton('Delete'), hasButton('Resend')]).toEqual([true, false])

    await open({ ok: false, name: 'junk.json' })
    expect(shownText()).toContain('junk.json')
    expect(shownText()).toContain('unreadable')
    expect([hasButton('Delete'), hasButton('Resend')]).toEqual([false, false])

    await open({
      ok: true,
      record: {
        deliveryId: DELIVERY,
        event: { event: 'composition.built', composition: 'landing', treeDigest: 'ab'.repeat(32) },
        createdAt: CREATED_AT,
        outstanding: [
          { url: 'https://a.test/h', reason: 'status 503', at: CREATED_AT },
          { url: 'https://b.test/h', reason: 'timeout', at: CREATED_AT }
        ]
      }
    })
    for (const shown of ['landing', 'composition.built', DELIVERY, 'https://a.test/h', 'status 503', 'https://b.test/h', 'timeout']) {
      expect(shownText()).toContain(shown)
    }
    expect(showsMoment(CREATED_AT)).toBe(true)
    expect([hasButton('Delete'), hasButton('Resend')]).toEqual([true, true])
  })
})
