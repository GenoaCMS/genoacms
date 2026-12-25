import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, tick, unmount, type Component } from 'svelte'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import { confirmAlertState } from '#lib/script/alert.svelte.js'
import ConfirmAlert from '#lib/components/ConfirmAlert.svelte'

const ADD = 'Add'
const REMOVE = 'Remove'
const SIGN_IN_AGAIN = 'Sign in again'
const SAVING = 'Saving the passkey…'
const REMOVING = 'Removing…'
const DEVICE_FIELD = 'Name of this device'
const UNSUPPORTED = 'This browser cannot set up a passkey. Use another browser'
const NOT_CREATED = 'No passkey was created. Press the button to try again'
const ASK_TO_SIGN_IN = 'To change your passkeys, sign in again.'
const UNAVAILABLE = 'Passkeys are unavailable right now. Try again later.'

const LAPTOP = { id: 'bGFwdG9w', name: 'Laptop', addedAt: Date.UTC(2026, 11, 24, 23, 30) }
const PHONE = { id: 'cGhvbmU', name: 'Phone', addedAt: Date.UTC(2026, 11, 26, 0, 30) }

const OPTIONS = {
  rp: { id: 'localhost', name: 'GenoaCMS' },
  user: { id: 'dXNlci1oYW5kbGU', name: 'ada@example.com', displayName: 'ada@example.com' },
  challenge: 'dGhlLWNoYWxsZW5nZS1vZi10aGlzLXRlc3Q',
  pubKeyCredParams: [{ type: 'public-key', alg: -8 }, { type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
  authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
  excludeCredentials: [{ id: LAPTOP.id, type: 'public-key' }],
  attestation: 'none',
  timeout: 300_000
}

const CREDENTIAL = { id: 'Y3JlZGVudGlhbA', type: 'public-key', response: { attestationObject: 'b2JqZWN0' }, clientExtensionResults: {} }

const app = vi.hoisted(() => ({
  sent: [] as Array<{ action: string, members: Record<string, string> }>,
  answers: [] as unknown[],
  toasts: [] as string[],
  apply: (_result: unknown): void => {},
  reload: (): void => {},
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
        const result = await (app.answers.shift() ?? { type: 'redirect', status: 303, location: '/login?provider=passkey' })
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
  invalidateAll: async () => { app.reload() },
  refreshAll: async () => { app.reload() },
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

let mounted: Array<ReturnType<typeof mount>> = []
let route: HTMLElement
let reloads = 0
let reloaded: object | undefined

async function settle (): Promise<void> {
  await tick()
  await new Promise(resolve => setTimeout(resolve, 30))
  await tick()
}

async function show (data: object): Promise<void> {
  app.data = { grants: [], user: { sub: 'ada', provider: 'passkey' }, ...data }
  const props = reactive<Props>({ data: app.data, form: null })
  app.apply = result => { props.form = (result as { data?: unknown }).data ?? null }
  app.reload = () => {
    reloads += 1
    if (reloaded === undefined) return
    app.data = { ...app.data, ...reloaded }
    props.data = app.data
  }
  route = document.body.appendChild(document.createElement('div'))
  const { default: PasskeysRoute } = await import(/* @vite-ignore */ routeModule)
  mounted = [
    mount(PasskeysRoute as unknown as Component<Props>, { target: route, props }),
    mount(ConfirmAlert, { target: document.body })
  ]
  await settle()
}

const nameOf = (element: Element): string => element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''

const visibleButtons = (): HTMLButtonElement[] => [...document.querySelectorAll('button')].filter(button => button.checkVisibility())

const buttonsNamed = (name: string): HTMLButtonElement[] => visibleButtons().filter(button => nameOf(button) === name)

const pageText = (): string => (document.body.textContent ?? '').replace(/\s+/g, ' ')

async function press (name: string, index = 0): Promise<void> {
  await vi.waitFor(() => expect(buttonsNamed(name).length, `the button ${name}`).toBeGreaterThan(index))
  buttonsNamed(name)[index].click()
  await settle()
}

const pageButtons = (): Array<{ name: string, disabled: boolean }> =>
  [...route.querySelectorAll('button')]
    .filter(button => button.checkVisibility())
    .map(button => ({ name: nameOf(button), disabled: button.disabled }))

const buttons = (names: string[], disabled: boolean): Array<{ name: string, disabled: boolean }> =>
  names.map(name => ({ name, disabled }))

const nameField = (): HTMLInputElement | undefined => {
  const label = [...document.querySelectorAll('label')].find(each => each.textContent?.trim() === DEVICE_FIELD)
  return label?.control as HTMLInputElement | undefined
}

async function typeName (name: string): Promise<void> {
  await vi.waitFor(() => expect(nameField(), 'the field Name of this device').toBeDefined())
  const field = nameField() as HTMLInputElement
  field.value = name
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}

const credential = (): Credential =>
  ({ id: CREDENTIAL.id, type: CREDENTIAL.type, toJSON: () => structuredClone(CREDENTIAL) }) as unknown as Credential

const browserCreating = (answer: () => Promise<Credential | null>) =>
  vi.spyOn(navigator.credentials, 'create').mockImplementation(answer)

function held<Value> (): { promise: Promise<Value>, release: (value: Value) => void } {
  let release!: (value: Value) => void
  const promise = new Promise<Value>(resolve => { release = resolve })
  return { promise, release }
}

const failure = (reason: string) => ({ type: 'failure', status: 400, data: { reason } })

const replacedParse = Object.getOwnPropertyDescriptor(PublicKeyCredential, 'parseCreationOptionsFromJSON') as PropertyDescriptor

beforeEach(() => {
  reloads = 0
  reloaded = undefined
  app.sent.length = 0
  app.answers.length = 0
  app.toasts.length = 0
  confirmAlertState.isOpen = false
  confirmAlertState.message = ''
})

afterEach(() => {
  for (const component of mounted) unmount(component)
  mounted = []
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  Object.defineProperty(PublicKeyCredential, 'parseCreationOptionsFromJSON', replacedParse)
})

describe('My passkeys', () => {
  it('PASSKEYS.KEY-12: the page lists the passkeys with their day, and asks before removing', async () => {
    await show({ passkeys: [LAPTOP, PHONE], recent: true, options: OPTIONS })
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

  it('PASSKEYS.KEY-12: the only passkey has no Remove', async () => {
    await show({ passkeys: [LAPTOP], recent: true, options: OPTIONS })

    expect(buttonsNamed(ADD)).toHaveLength(1)
    expect(buttonsNamed(REMOVE)).toHaveLength(0)
  })

  it('PASSKEYS.KEY-12: Add creates the passkey here and shows it in the list', async () => {
    browserCreating(async () => credential())
    app.answers.push({ type: 'success', status: 200 })
    await show({ passkeys: [LAPTOP], recent: true, options: OPTIONS })
    reloaded = { passkeys: [LAPTOP, PHONE] }

    await typeName('Phone')
    await press(ADD)

    await vi.waitFor(() => expect(pageText()).toContain('2026-12-26'))
    expect(app.sent.map(({ action }) => action)).toEqual([expect.stringContaining('?/add')])
    expect(app.sent[0].members.name).toBe('Phone')
    expect(JSON.parse(app.sent[0].members.credential)).toStrictEqual(CREDENTIAL)
    expect(reloads).toBeGreaterThan(0)
    await vi.waitFor(() => expect(nameField()?.value).toBe(''))
  })

  const WHILE_CORE_WORKS = [
    {
      name: 'Add',
      work: async () => {
        await typeName('Phone')
        await press(ADD)
      },
      pressed: 2,
      working: [REMOVE, REMOVE, SAVING],
      refusal: 'unavailable'
    },
    {
      name: 'Remove',
      work: async () => {
        await press(REMOVE, 1)
        await press('Yes')
      },
      pressed: 1,
      working: [REMOVE, REMOVING, ADD],
      refusal: 'passkeys/busy'
    }
  ]

  it.each(WHILE_CORE_WORKS)('PASSKEYS.KEY-12: while core works nothing can be pressed again: $name', async ({ work, pressed, working, refusal }) => {
    browserCreating(async () => credential())
    const answer = held<unknown>()
    app.answers.push(answer.promise)
    await show({ passkeys: [LAPTOP, PHONE], recent: true, options: OPTIONS })

    await work()
    await vi.waitFor(() => expect(pageButtons()).toEqual(buttons(working, true)))
    route.querySelectorAll('button')[pressed].click()
    await settle()

    expect(app.sent).toHaveLength(1)
    expect(pageButtons()).toEqual(buttons(working, true))
    answer.release(failure(refusal))
    await vi.waitFor(() => expect(pageButtons()).toEqual(buttons([REMOVE, REMOVE, ADD], false)))
  })

  const statusElements = (): HTMLElement[] => [...route.querySelectorAll<HTMLElement>('[role="status"]')]

  const statusTexts = (elements: HTMLElement[]): string[] => elements.map(element => element.textContent?.trim() ?? '')

  const expectHeard = (element: HTMLElement): void => {
    expect(element.closest('[hidden], [inert], [aria-hidden="true"]')).toBeNull()
    expect(getComputedStyle(element).display).not.toBe('none')
    expect(getComputedStyle(element).visibility).toBe('visible')
  }

  const ANNOUNCED = [
    { ...WHILE_CORE_WORKS[0], button: () => buttonsNamed(ADD)[0], said: SAVING },
    { ...WHILE_CORE_WORKS[1], button: () => buttonsNamed(REMOVE)[1], said: REMOVING }
  ]

  it.each(ANNOUNCED)('PASSKEYS.KEY-12: a screen reader is told what core works on: $name', async ({ work, button, said, refusal }) => {
    browserCreating(async () => credential())
    const answer = held<unknown>()
    app.answers.push(answer.promise)
    await show({ passkeys: [LAPTOP, PHONE], recent: true, options: OPTIONS })
    await vi.waitFor(() => expect(buttonsNamed(ADD)).toHaveLength(1))
    const before = statusElements()
    expect(statusTexts(before)).toEqual(['', '', ''])
    const status = button().closest('form')?.querySelector<HTMLElement>('[role="status"]') as HTMLElement
    expect(before).toContain(status)
    const whileWorking = before.map(element => element === status ? said : '')

    await work()

    await vi.waitFor(() => expect(statusTexts(before)).toEqual(whileWorking))
    expectHeard(status)
    expect(app.sent).toHaveLength(1)
    expect(statusElements()).toEqual(before)

    answer.release(failure(refusal))

    await vi.waitFor(() => expect(pageButtons()).toEqual(buttons([REMOVE, REMOVE, ADD], false)))
    expect(statusTexts(before)).toEqual(['', '', ''])
    expect(statusElements()).toEqual(before)
  })

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-9: while the browser asks, Add cannot be pressed again', async () => {
    const asking = held<Credential>()
    const create = browserCreating(async () => await asking.promise)
    await show({ passkeys: [LAPTOP], recent: true, options: OPTIONS })

    await typeName('Phone')
    await press(ADD)
    buttonsNamed(ADD)[0]?.click()
    await settle()

    expect(create).toHaveBeenCalledTimes(1)
    expect(pageButtons()).toEqual(buttons([ADD], true))
    expect(app.sent).toEqual([])
  })

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-9: without an answer of the browser nothing is submitted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const create = browserCreating(async () => { throw new DOMException('refused', 'NotAllowedError') })
    await show({ passkeys: [LAPTOP], recent: true, options: OPTIONS })

    await typeName('Phone')
    await press(ADD)

    await vi.waitFor(() => expect(pageText()).toContain(NOT_CREATED))
    expect(create).toHaveBeenCalledTimes(1)
    expect(app.sent).toEqual([])
    expect(nameField()?.value).toBe('Phone')
    expect(pageButtons()).toEqual(buttons([ADD], false))
  })

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-13: a session that became too old is offered to sign in again', async () => {
    browserCreating(async () => credential())
    app.answers.push(failure('sign-in-again'))
    await show({ passkeys: [LAPTOP], recent: true, options: OPTIONS })
    reloaded = { recent: false, options: undefined }

    await typeName('Phone')
    await press(ADD)

    await vi.waitFor(() => expect(buttonsNamed(SIGN_IN_AGAIN)).toHaveLength(1))
    expect(app.sent.map(({ action }) => action)).toEqual([expect.stringContaining('?/add')])
    expect(buttonsNamed(ADD)).toHaveLength(0)
    expect(pageText()).toContain(ASK_TO_SIGN_IN)
    expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-8: a browser that cannot create a passkey is told so', async () => {
    Object.defineProperty(PublicKeyCredential, 'parseCreationOptionsFromJSON', { configurable: true, writable: true, value: undefined })

    await show({ passkeys: [LAPTOP, PHONE], recent: true, options: OPTIONS })

    await vi.waitFor(() => expect(pageText()).toContain(UNSUPPORTED))
    for (const shown of ['Laptop', 'Phone']) expect(pageText()).toContain(shown)
    expect(buttonsNamed(ADD)).toHaveLength(0)
    expect(buttonsNamed(REMOVE)).toHaveLength(2)
  })

  it('PASSKEYS.KEY-13: an old session is offered to sign in again and nothing else', async () => {
    await show({ passkeys: [LAPTOP, PHONE], recent: false })

    for (const shown of ['Laptop', 'Phone', ASK_TO_SIGN_IN]) expect(pageText()).toContain(shown)
    expect(buttonsNamed(ADD)).toHaveLength(0)
    expect(buttonsNamed(REMOVE)).toHaveLength(0)

    await press(SIGN_IN_AGAIN)

    await vi.waitFor(() => expect(app.sent.map(({ action }) => action)).toEqual([expect.stringContaining('?/signInAgain')]))
  })

  it('PASSKEYS.KEY-9, PASSKEYS.KEY-12: a name that breaks its rule never reaches the device', async () => {
    const create = browserCreating(async () => credential())
    await show({ passkeys: [LAPTOP], recent: true, options: OPTIONS })

    await typeName('   ')
    await press(ADD)

    await vi.waitFor(() => expect(pageText()).toContain('Give the device a name of 1 to 64 characters'))
    expect(create).not.toHaveBeenCalled()
    expect(app.sent).toEqual([])
    expect(nameField()?.value).toBe('   ')
    expect(pageButtons()).toEqual(buttons([ADD], false))
  })

  it('PASSKEYS.KEY-3, PASSKEYS.KEY-11: a removal during an outage says that passkeys are unavailable', async () => {
    app.answers.push({ type: 'failure', status: 409, data: { reason: 'passkeys/unavailable' } })
    await show({ passkeys: [LAPTOP, PHONE], recent: true, options: OPTIONS })

    await press(REMOVE, 1)
    await press('Yes')

    await vi.waitFor(() => expect(app.toasts).toEqual([UNAVAILABLE]))
  })

  it('PASSKEYS.KEY-3: unavailable passkeys are not shown as none', async () => {
    await show({ unavailable: true })

    expect(pageText()).toContain(UNAVAILABLE)
    expect(document.querySelectorAll('li, tbody tr')).toHaveLength(0)
    expect(visibleButtons()).toHaveLength(0)
  })
})
