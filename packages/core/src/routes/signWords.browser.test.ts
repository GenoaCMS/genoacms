import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, tick, unmount, type Component } from 'svelte'
import StartPage from './+page.svelte'
import Logout from '#lib/components/Logout.svelte'

const app = vi.hoisted(() => ({
  submitted: [] as string[],
  applied: [] as unknown[],
  toasts: [] as string[]
}))

vi.mock('$app/forms', () => {
  const applyAction = async (result: unknown) => { app.applied.push(result) }
  return {
    applyAction,
    deserialize: (text: string) => JSON.parse(text),
    enhance: (formElement: HTMLFormElement, submit?: (input: Record<string, unknown>) => unknown) => {
      const listener = async (event: SubmitEvent) => {
        event.preventDefault()
        const action = formElement.getAttribute('action') ?? ''
        const callback = await submit?.({ formElement, formData: new FormData(formElement), cancel: () => {} })
        app.submitted.push(action)
        const result = { type: 'redirect', status: 303, location: '/login' }
        if (typeof callback !== 'function') return await applyAction(result)
        await callback({ result, formElement, update: async () => { await applyAction(result) } })
      }
      formElement.addEventListener('submit', listener)
      return { destroy: () => formElement.removeEventListener('submit', listener) }
    }
  }
})
vi.mock('$app/navigation', () => ({
  invalidateAll: async () => {},
  refreshAll: async () => {},
  invalidate: async () => {},
  goto: async () => {}
}))
vi.mock('#lib/script/alert.svelte.js', () => ({
  alertPending: () => ({ close: () => {}, cancel: () => {} }),
  toastSuccess: (message: string) => { app.toasts.push(message) },
  toastError: (message: string) => { app.toasts.push(message) },
  toastWarning: (message: string) => { app.toasts.push(message) }
}))

let mounted: ReturnType<typeof mount> | undefined

async function show (shown: Component): Promise<void> {
  mounted = mount(shown, { target: document.body })
  await tick()
}

const nameOf = (element: Element): string => element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''

const linksTo = (path: string): string[] =>
  [...document.querySelectorAll('a')].filter(link => link.getAttribute('href') === path).map(nameOf)

beforeEach(() => {
  app.submitted.length = 0
  app.applied.length = 0
  app.toasts.length = 0
})

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

describe('the words of signing in and out', () => {
  it.fails('AUTHN-17: the start page offers to sign in', async () => {
    await show(StartPage as Component)

    expect(linksTo('/login')).toEqual(['Sign in'])
    expect(document.body.textContent).not.toContain('Login')
  })

  it.fails('AUTHN-17: signing out is called so', async () => {
    await show(Logout as Component)

    const [button] = document.querySelectorAll('button')
    expect(nameOf(button)).toBe('Sign out')

    button.click()

    await vi.waitFor(() => expect(app.submitted).toEqual(['/?/logout']))
    await vi.waitFor(() => expect(app.toasts).toEqual(['Signed out']))
  })
})
