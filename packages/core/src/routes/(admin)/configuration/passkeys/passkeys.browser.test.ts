import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, tick, unmount, type Component } from 'svelte'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import { confirmAlertState } from '#lib/script/alert.svelte.js'
import ConfirmAlert from '#lib/components/ConfirmAlert.svelte'

const ADD = 'Add'
const REMOVE = 'Remove'
const SIGN_IN_AGAIN = 'Sign in again'
const OPEN_HERE = 'Open here'
const ASK_TO_SIGN_IN = 'To change your passkeys, sign in again.'
const LINK_NOTE = 'Open this link on the device you want to add. It works once and for 24 hours, and cannot be shown again.'
const UNAVAILABLE = 'Passkeys are unavailable right now. Try again later.'
const LINK = `https://cms.example.com/passkey#${'a'.repeat(43)}`

const LAPTOP = { id: 'bGFwdG9w', name: 'Laptop', addedAt: Date.UTC(2026, 11, 24, 23, 30) }
const PHONE = { id: 'cGhvbmU', name: 'Phone', addedAt: Date.UTC(2026, 11, 26, 0, 30) }

const app = vi.hoisted(() => ({
  sent: [] as Array<{ action: string, members: Record<string, string> }>,
  answers: [] as unknown[],
  apply: (_result: unknown): void => {},
  data: {} as Record<string, unknown>
}))

vi.mock('$app/forms', () => {
  const applyAction = async (result: unknown) => { app.apply(result) }
  return {
    applyAction,
    deserialize: (text: string) => JSON.parse(text),
    enhance: (formElement: HTMLFormElement, submit?: (input: Record<string, unknown>) => unknown) => {
      const listener = async (event: SubmitEvent) => {
        event.preventDefault()
        const { submitter } = event
        const action = submitter?.getAttribute('formaction') ?? formElement.getAttribute('action') ?? ''
        const formData = new FormData(formElement, submitter)
        let cancelled = false
        const input = {
          action: new URL(action, location.href),
          formData,
          formElement,
          submitter,
          controller: new AbortController(),
          cancel: () => { cancelled = true }
        }
        const callback = await submit?.(input)
        if (cancelled) return
        app.sent.push({ action, members: Object.fromEntries(formData) as Record<string, string> })
        const result = app.answers.shift() ?? { type: 'redirect', status: 303, location: '/login?provider=passkey' }
        if (typeof callback !== 'function') return await applyAction(result)
        await callback({ ...input, result, update: async () => { await applyAction(result) } })
      }
      formElement.addEventListener('submit', listener)
      return { destroy: () => formElement.removeEventListener('submit', listener) }
    }
  }
})
vi.mock('$app/state', async () => {
  const { reactive } = await import('#lib/script/testing/reactive.svelte.js')
  return { page: reactive({ form: null as unknown, status: 200, url: new URL('http://localhost/configuration/passkeys'), get data () { return app.data } }) }
})
vi.mock('$app/navigation', () => ({
  invalidateAll: async () => {},
  refreshAll: async () => {},
  invalidate: async () => {},
  goto: async () => {},
  afterNavigate: () => {}
}))

const routeModule: string = './+page.svelte'

interface Props { data: object, form: unknown }

let mounted: Array<ReturnType<typeof mount>> = []

async function settle (): Promise<void> {
  await tick()
  await new Promise(resolve => setTimeout(resolve, 30))
  await tick()
}

async function show (data: object): Promise<void> {
  app.data = { grants: [], user: { sub: 'ada', provider: 'passkey' }, ...data }
  const props = reactive<Props>({ data: app.data, form: null })
  app.apply = result => { props.form = (result as { data?: unknown }).data ?? null }
  const { default: PasskeysRoute } = await import(/* @vite-ignore */ routeModule)
  mounted = [
    mount(PasskeysRoute as unknown as Component<Props>, { target: document.body, props }),
    mount(ConfirmAlert, { target: document.body })
  ]
  await settle()
}

const nameOf = (element: Element): string => element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''

const visibleButtons = (): HTMLButtonElement[] => [...document.querySelectorAll('button')].filter(button => button.checkVisibility())

const buttonsNamed = (name: string): HTMLButtonElement[] => visibleButtons().filter(button => nameOf(button) === name)

const linkNamed = (name: string): HTMLAnchorElement | undefined =>
  [...document.querySelectorAll('a')].find(link => nameOf(link) === name)

const pageText = (): string => (document.body.textContent ?? '').replace(/\s+/g, ' ')

async function press (name: string, index = 0): Promise<void> {
  await vi.waitFor(() => expect(buttonsNamed(name).length, `the button ${name}`).toBeGreaterThan(index))
  buttonsNamed(name)[index].click()
  await settle()
}

beforeEach(() => {
  app.sent.length = 0
  app.answers.length = 0
  confirmAlertState.isOpen = false
  confirmAlertState.message = ''
})

afterEach(() => {
  for (const component of mounted) unmount(component)
  mounted = []
  document.body.innerHTML = ''
})

describe('My passkeys', () => {
  it.fails('PKY-12: the page lists the passkeys with their day, and asks before removing', async () => {
    await show({ passkeys: [LAPTOP, PHONE], recent: true })
    for (const shown of ['My passkeys', 'Laptop', '2026-12-24', 'Phone', '2026-12-26']) expect(pageText()).toContain(shown)

    await press(REMOVE, 1)

    await vi.waitFor(() => expect(pageText()).toContain('Remove Phone. You are signed out everywhere, here too.'))
    await press('No')
    expect(app.sent).toEqual([])

    await press(REMOVE, 1)
    await press('Yes')

    await vi.waitFor(() => expect(app.sent).toHaveLength(1))
    expect(app.sent[0].action).toContain('?/remove')
    expect(app.sent[0].members.id).toBe(PHONE.id)
  })

  it.fails('PKY-12: the only passkey has no Remove', async () => {
    await show({ passkeys: [LAPTOP], recent: true })

    expect(buttonsNamed(ADD)).toHaveLength(1)
    expect(buttonsNamed(REMOVE)).toHaveLength(0)
  })

  it.fails('PKY-12: a new link is shown once, with Open here', async () => {
    await show({ passkeys: [LAPTOP], recent: true })
    app.answers.push({ type: 'success', status: 200, data: { link: LINK } })

    await press(ADD)

    await vi.waitFor(() => expect(pageText()).toContain(LINK))
    expect(app.sent.map(({ action }) => action)).toEqual([expect.stringContaining('?/add')])
    expect(pageText()).toContain(LINK_NOTE)
    expect(linkNamed(OPEN_HERE)?.getAttribute('href')).toBe(LINK)

    await press('Close')

    await vi.waitFor(() => expect(pageText()).not.toContain(LINK))
    expect(linkNamed(OPEN_HERE)).toBeUndefined()
  })

  it.fails('PKY-13: an old session is offered to sign in again and nothing else', async () => {
    await show({ passkeys: [LAPTOP, PHONE], recent: false })

    for (const shown of ['Laptop', 'Phone', ASK_TO_SIGN_IN]) expect(pageText()).toContain(shown)
    expect(buttonsNamed(ADD)).toHaveLength(0)
    expect(buttonsNamed(REMOVE)).toHaveLength(0)

    await press(SIGN_IN_AGAIN)

    await vi.waitFor(() => expect(app.sent.map(({ action }) => action)).toEqual([expect.stringContaining('?/signInAgain')]))
  })

  it.fails('PKY-3: unavailable passkeys are not shown as none', async () => {
    await show({ unavailable: true })

    expect(pageText()).toContain(UNAVAILABLE)
    expect(document.querySelectorAll('li, tbody tr')).toHaveLength(0)
    expect(visibleButtons()).toHaveLength(0)
  })
})
