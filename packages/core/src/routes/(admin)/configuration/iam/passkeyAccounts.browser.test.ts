import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, tick, unmount, type Component } from 'svelte'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import type { Grant } from '#lib/script/authorization/grants.js'

const CREATE_LINK = 'Create setup link'
const CREATING = 'Creating the link…'
const LINK = `https://cms.example.com/passkey#${'a'.repeat(43)}`
const linkNote = (person: string): string =>
  `Send this link to ${person}. It works once and for 24 hours, and cannot be shown again.`

const app = vi.hoisted(() => ({
  sent: [] as Array<{ action: string, members: Record<string, string> }>,
  answers: [] as unknown[],
  toasts: [] as string[],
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
        const result = await app.answers.shift()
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
  return { page: reactive({ form: null as unknown, status: 200, url: new URL('http://localhost/configuration/iam'), get data () { return app.data } }) }
})
vi.mock('$app/navigation', () => ({
  invalidateAll: async () => {},
  refreshAll: async () => {},
  invalidate: async () => {},
  goto: async () => {},
  afterNavigate: () => {}
}))

vi.mock('#lib/script/alert.svelte.js', async (importOriginal) => ({
  ...await importOriginal<object>(),
  toastError: (message: string) => { app.toasts.push(message) }
}))

const routeModule: string = './+page.svelte'

interface Props { data: object, form: unknown }

interface Entry { account: { subject: string, email: string, roles: string[] }, editable: boolean }

const entry = (subject: string, email: string, editable = true): Entry =>
  ({ account: { subject, email, roles: [] }, editable })

const STORED = entry('passkey:jo', 'jo@example.com')
const DECLARED = entry('passkey:filip', 'filip@example.com', false)
const PRIMARY = entry('primary:ada', 'ada@example.com')

const BOTH: Grant[] = ['config:users:manage', 'config:roles:manage'].map(permission => ({ permission, resource: '*' }) as Grant)
const USERS_ONLY: Grant[] = BOTH.slice(0, 1)

let mounted: ReturnType<typeof mount> | undefined

async function settle (): Promise<void> {
  await tick()
  await new Promise(resolve => setTimeout(resolve, 30))
  await tick()
}

function close (): void {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
}

async function show (accounts: Entry[], grants = BOTH): Promise<void> {
  close()
  app.data = {
    grants,
    roles: [],
    accounts,
    locked: false,
    resources: { buckets: [], collections: [] },
    agents: [],
    authProviders: ['primary', 'passkey']
  }
  const props = reactive<Props>({ data: app.data, form: null })
  app.apply = result => { props.form = (result as { data?: unknown }).data ?? null }
  const { default: IamRoute } = await import(/* @vite-ignore */ routeModule)
  mounted = mount(IamRoute as unknown as Component<Props>, { target: document.body, props })
  await settle()
}

const nameOf = (element: Element): string => element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''

const buttonsNamed = (name: string): HTMLButtonElement[] =>
  [...document.querySelectorAll('button')].filter(button => button.checkVisibility() && nameOf(button) === name)

const pageText = (): string => (document.body.textContent ?? '').replace(/\s+/g, ' ')

async function press (name: string): Promise<void> {
  await vi.waitFor(() => expect(buttonsNamed(name).length, `the button ${name}`).toBeGreaterThan(0))
  buttonsNamed(name)[0].click()
  await settle()
}

const linkCards = (): string[] => buttonsNamed(CREATE_LINK).map(button => button.closest('.card')?.textContent ?? '')

const subjectField = (): Element | null => document.querySelector('input[name="subject"]:not([type="hidden"])')

const emailField = (): Element | null => document.querySelector('input[name="email"]')

async function choose (provider: string): Promise<void> {
  const select = document.querySelector<HTMLSelectElement>('select[name="provider"]') as HTMLSelectElement
  select.value = provider
  select.dispatchEvent(new Event('input', { bubbles: true }))
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
}

const linkButtons = (): Array<{ element: HTMLButtonElement, name: string, disabled: boolean }> =>
  [...document.querySelectorAll('button')]
    .filter(button => [CREATE_LINK, CREATING].includes(nameOf(button)))
    .map(element => ({ element, name: nameOf(element), disabled: element.disabled }))

const stateOfLinkButtons = () => linkButtons().map(({ name, disabled }) => ({ name, disabled }))

function held<Value> (): { promise: Promise<Value>, release: (value: Value) => void } {
  let release!: (value: Value) => void
  const promise = new Promise<Value>(resolve => { release = resolve })
  return { promise, release }
}

beforeEach(() => {
  app.sent.length = 0
  app.answers.length = 0
  app.toasts.length = 0
})

afterEach(close)

describe('passkeys in Roles and access', () => {
  const OTHER_CARDS: Array<{ name: string, accounts: Entry[], grants: Grant[], offered: number }> = [
    { name: 'a stored passkey account', accounts: [STORED], grants: BOTH, offered: 1 },
    { name: 'a declared passkey account', accounts: [STORED, DECLARED], grants: BOTH, offered: 1 },
    { name: 'an account of another provider', accounts: [STORED, PRIMARY], grants: BOTH, offered: 1 },
    { name: 'a manager without config:roles:manage', accounts: [STORED], grants: USERS_ONLY, offered: 0 }
  ]

  it.each(OTHER_CARDS)('PASSKEYS.KEY-10: only a stored passkey account offers a setup link: $name', async ({ accounts, grants, offered }) => {
    await show([STORED])
    expect(linkCards()).toHaveLength(1)

    await show(accounts, grants)

    expect(linkCards()).toHaveLength(offered)
    for (const card of linkCards()) expect(card).toContain('jo@example.com')
  })

  it('PASSKEYS.KEY-10, PASSKEYS.KEY-4: adding a passkey account asks for no subject', async () => {
    await show([])
    await press('Add account')
    await vi.waitFor(() => expect(document.querySelector('select[name="provider"]')).not.toBeNull())

    await choose('primary')
    expect(subjectField()).not.toBeNull()

    await choose('passkey')
    expect(subjectField()).toBeNull()
    expect(emailField()).not.toBeNull()

    await choose('primary')
    expect(subjectField()).not.toBeNull()
  })

  it('PASSKEYS.KEY-3, PASSKEYS.KEY-10: a link during an outage says that passkeys are unavailable', async () => {
    app.answers.push({ type: 'failure', status: 409, data: { reason: 'passkeys/unavailable' } })
    await show([STORED])

    await press(CREATE_LINK)

    await vi.waitFor(() => expect(app.toasts).toEqual(['Passkeys are unavailable right now. Try again later.']))
    expect(pageText()).not.toContain('Send this link to')
    expect(pageText()).not.toContain('/passkey#')
    expect(stateOfLinkButtons()).toEqual([{ name: CREATE_LINK, disabled: false }])
  })

  const PEOPLE = [
    { name: 'an account with an email', account: STORED, person: 'jo@example.com' },
    { name: 'an account without an email', account: entry('passkey:jo', ''), person: 'jo' }
  ]

  it.each(PEOPLE)('PASSKEYS.KEY-10: the link is shown once, with whom it is for: $name', async ({ account, person }) => {
    await show([account])
    app.answers.push({ type: 'success', status: 200, data: { link: LINK } })

    await press(CREATE_LINK)

    await vi.waitFor(() => expect(pageText()).toContain(LINK))
    expect(app.sent).toHaveLength(1)
    expect(app.sent[0].action).toContain('?/createSetupLink')
    expect(app.sent[0].members.subject).toBe('passkey:jo')
    expect(pageText()).toContain(linkNote(person))

    await press('Close')

    await vi.waitFor(() => expect(pageText()).not.toContain(LINK))
  })

  it('PASSKEYS.KEY-10: while the link is made the button says so and cannot be pressed again', async () => {
    const answer = held<unknown>()
    app.answers.push(answer.promise, answer.promise)
    await show([STORED, entry('passkey:ann', 'ann@example.com')])
    const [first] = linkButtons()

    first.element.click()
    await settle()
    first.element.click()
    await settle()

    expect(app.sent).toHaveLength(1)
    expect(stateOfLinkButtons()).toEqual([{ name: CREATING, disabled: true }, { name: CREATE_LINK, disabled: true }])

    answer.release({ type: 'success', status: 200, data: { link: LINK } })

    await vi.waitFor(() => expect(pageText()).toContain(LINK))
    await vi.waitFor(() => expect(stateOfLinkButtons()).toEqual([{ name: CREATE_LINK, disabled: false }, { name: CREATE_LINK, disabled: false }]))
  })

  const statusElements = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[role="status"]')]

  const statusTexts = (elements: HTMLElement[]): string[] => elements.map(element => element.textContent?.trim() ?? '')

  const expectHeard = (element: HTMLElement): void => {
    expect(element.closest('[hidden], [inert], [aria-hidden="true"]')).toBeNull()
    expect(getComputedStyle(element).display).not.toBe('none')
    expect(getComputedStyle(element).visibility).toBe('visible')
  }

  it('PASSKEYS.KEY-10: a screen reader is told that the link is being made', async () => {
    const answer = held<unknown>()
    app.answers.push(answer.promise)
    await show([STORED, entry('passkey:ann', 'ann@example.com')])
    const before = statusElements()
    expect(statusTexts(before)).toEqual(['', ''])
    const [, second] = linkButtons()
    const status = second.element.closest('form')?.querySelector<HTMLElement>('[role="status"]') as HTMLElement
    expect(before[1]).toBe(status)

    second.element.click()
    await settle()

    expect(app.sent[0].members.subject).toBe('passkey:ann')
    expect(statusTexts(before)).toEqual(['', CREATING])
    expectHeard(status)
    expect(before.every(element => element.isConnected)).toBe(true)

    answer.release({ type: 'success', status: 200, data: { link: LINK } })

    await vi.waitFor(() => expect(pageText()).toContain(LINK))
    await vi.waitFor(() => expect(statusTexts(before)).toEqual(['', '']))
    expect(before.every(element => element.isConnected)).toBe(true)
  })
})
