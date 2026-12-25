import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, tick, unmount, type Component } from 'svelte'
import StartPage from './+page.svelte'
import Logout from '#lib/components/Logout.svelte'

const app = vi.hoisted(() => ({
  submitted: [] as string[],
  applied: [] as unknown[],
  toasts: [] as string[],
  waits: [] as Array<{ message: string, open: boolean }>,
  answer: undefined as unknown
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
        const result = await app.answer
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
  alertPending: (message: string) => {
    const wait = { message, open: true }
    const close = () => { wait.open = false }
    app.waits.push(wait)
    return { close, cancel: close }
  },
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
  app.waits.length = 0
  app.answer = { type: 'redirect', status: 303, location: '/login' }
})

async function pressSignOut (): Promise<void> {
  await show(Logout as Component)
  document.querySelector('button')?.click()
  await vi.waitFor(() => expect(app.submitted).toEqual(['/?/logout']))
}

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

describe('the words of signing in and out', () => {
  it('CONTRACT.SIGNIN-17: the start page offers to sign in', async () => {
    await show(StartPage as Component)

    expect(linksTo('/login')).toEqual(['Sign in'])
    expect(document.body.textContent).not.toContain('Login')
  })

  it('CONTRACT.SIGNIN-17: signing out is called so', async () => {
    let answer!: (result: unknown) => void
    app.answer = new Promise(resolve => { answer = resolve })
    await show(Logout as Component)
    const [button] = document.querySelectorAll('button')
    expect(nameOf(button)).toBe('Sign out')

    button.click()

    await vi.waitFor(() => expect(app.submitted).toEqual(['/?/logout']))
    expect(app.waits).toEqual([{ message: 'Signing out', open: true }])
    expect(app.toasts).toEqual([])

    answer({ type: 'redirect', status: 303, location: '/login' })

    await vi.waitFor(() => expect(app.toasts).toEqual(['Signed out']))
    expect(app.waits).toEqual([{ message: 'Signing out', open: false }])
  })

  it('CONTRACT.SIGNIN-17: a sign-out that fails is called so', async () => {
    app.answer = { type: 'error', status: 500, error: {} }

    await pressSignOut()

    await vi.waitFor(() => expect(app.toasts).toEqual(['Signing out failed']))
    expect(app.toasts).not.toContain('Signed out')
    expect(app.applied).toEqual([])
  })
})
