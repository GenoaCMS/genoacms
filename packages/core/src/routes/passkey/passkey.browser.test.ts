import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, tick, unmount, type Component } from 'svelte'
import { reactive } from '#lib/script/testing/reactive.svelte.js'

const INVALID_LINK = 'This link is no longer valid. Ask for a new one'
const UNAVAILABLE = 'Passkeys are unavailable right now. Try again later'
const UNSUPPORTED = 'This browser cannot set up a passkey. Use another browser'
const ALREADY_THERE = 'This device already has a passkey for this account. Sign in with it'
const NOT_CREATED = 'No passkey was created. Press the button to try again'
const INVALID_NAME = 'Give the device a name of 1 to 64 characters'
const NOT_ACCEPTED = 'This passkey was not accepted. Press the button to try again'

const CREATE = 'Create passkey'
const SAVING = 'Saving the passkey…'
const DEVICE_FIELD = 'Name of this device'

const TOKEN = 'a'.repeat(43)
const OTHER_TOKEN = 'b'.repeat(43)

const OPTIONS = {
  rp: { id: 'localhost', name: 'GenoaCMS' },
  user: { id: 'dXNlci1oYW5kbGU', name: 'filip@example.com', displayName: 'filip@example.com' },
  challenge: 'dGhlLWNoYWxsZW5nZS1vZi10aGlzLXRlc3Q',
  pubKeyCredParams: [{ type: 'public-key', alg: -8 }, { type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
  authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
  excludeCredentials: [{ id: 'aGVsZC1jcmVkZW50aWFs', type: 'public-key' }],
  attestation: 'none',
  timeout: 300_000
}

const OPEN = { kind: 'open', person: 'filip@example.com', options: OPTIONS }

const CREDENTIAL = { id: 'Y3JlZGVudGlhbA', type: 'public-key', response: { attestationObject: 'b2JqZWN0' }, clientExtensionResults: {} }

type Result =
  | { type: 'success', status: number, data: unknown }
  | { type: 'failure', status: number, data: { reason: string } }
  | { type: 'redirect', status: number, location: string }

interface Sent { action: 'open' | 'add', members: Record<string, string> }

const app = vi.hoisted(() => ({
  sent: [] as Sent[],
  answers: { open: (_token: string): unknown => ({ kind: 'invalid-link' }), add: [] as unknown[] },
  redirects: [] as string[],
  apply: (_result: unknown): void => {},
  navigated: [] as Array<() => void>,
  serve: async (_action: string, _body: unknown): Promise<unknown> => undefined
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
        const result = await app.serve(action, formData)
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
  return { page: reactive({ form: null as unknown, status: 200, url: new URL('http://localhost/passkey'), data: {} }) }
})
vi.mock('$app/navigation', () => ({
  invalidateAll: async () => {},
  refreshAll: async () => {},
  invalidate: async () => {},
  goto: async (location: string) => { app.redirects.push(location) },
  afterNavigate: (callback: () => void) => {
    app.navigated.push(callback)
    queueMicrotask(callback)
  }
}))
vi.mock('#lib/script/alert.svelte.js', () => ({
  alertPending: () => ({ close: () => {}, cancel: () => {} }),
  toastSuccess: () => {},
  toastError: () => {},
  toastWarning: () => {}
}))

const actionOf = (address: string): 'open' | 'add' => address.includes('/add') ? 'add' : 'open'

async function answerFor ({ action, members }: Sent): Promise<unknown> {
  if (action === 'add') return await app.answers.add.shift()
  return { type: 'success', status: 200, data: await app.answers.open(members.token ?? '') }
}

async function serve (address: string, body: unknown): Promise<unknown> {
  const members = Object.fromEntries(new URLSearchParams(body as string).entries())
  const sent = { action: actionOf(address), members: body instanceof FormData ? Object.fromEntries(body) as Record<string, string> : members }
  app.sent.push(sent)
  return await answerFor(sent)
}

function replaceFetch (): void {
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) =>
    new Response(JSON.stringify(await serve(String(input), init?.body))))
}

const routeModule: string = './+page.svelte'

interface Props { data: object, form: unknown }

let mounted: ReturnType<typeof mount> | undefined

function close (): void {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
  app.navigated.length = 0
}

async function settle (): Promise<void> {
  await tick()
  await new Promise(resolve => setTimeout(resolve, 30))
  await tick()
}

const withoutHash = (): string => `${location.pathname}${location.search}`

async function pageState () {
  const { page } = await import('$app/state')
  return page as unknown as { form: unknown, status: number, url: URL }
}

async function connectApp (props: Props): Promise<void> {
  const state = await pageState()
  state.form = null
  state.status = 200
  state.url = new URL(location.href)
  app.apply = applied => {
    const result = applied as Result
    if (result.type === 'redirect') {
      app.redirects.push(result.location)
      return
    }
    props.form = result.data
    state.form = result.data
    state.status = result.status
  }
}

async function show (token: string): Promise<void> {
  close()
  history.replaceState(history.state, '', token === '' ? withoutHash() : `${withoutHash()}#${token}`)
  const props = reactive<Props>({ data: {}, form: null })
  await connectApp(props)
  const { default: PasskeyRoute } = await import(/* @vite-ignore */ routeModule)
  mounted = mount(PasskeyRoute as unknown as Component<Props>, { target: document.body, props })
  await settle()
}

async function changeToken (token: string): Promise<void> {
  location.hash = token
  const state = await pageState()
  state.url = new URL(location.href)
  for (const navigated of app.navigated) navigated()
  await settle()
}

const textOf = (element: Element): string => element.textContent?.trim() ?? ''

const pageText = (): string => document.body.textContent ?? ''

const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll('button')]

const inputs = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('input:not([type="hidden"])')]

const createButton = (): HTMLButtonElement | undefined => buttons().find(button => textOf(button) === CREATE)

const buttonNamed = (name: string): HTMLButtonElement | undefined => buttons().find(button => textOf(button) === name)

const submitButton = (): HTMLButtonElement | null => document.querySelector('button[type="submit"]')

const sentTo = (action: 'open' | 'add'): Array<Record<string, string>> =>
  app.sent.filter(sent => sent.action === action).map(sent => sent.members)

function typeName (name: string): void {
  const [field] = inputs()
  field.value = name
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

async function press (): Promise<void> {
  const button = createButton()
  expect(button, 'the button Create passkey').toBeDefined()
  button?.click()
  await settle()
}

function expectForm (): void {
  expect(inputs()).toHaveLength(1)
  expect(textOf(inputs()[0].labels?.[0] as Element)).toContain(DEVICE_FIELD)
  expect(createButton()).toBeDefined()
}

function expectNothingToPress (message: string): void {
  expect(pageText()).toContain(message)
  expect(inputs()).toHaveLength(0)
  expect(buttons()).toHaveLength(0)
}

const toBase64Url = (bytes: BufferSource): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes as ArrayBuffer))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

const credential = (): Credential =>
  ({ id: CREDENTIAL.id, type: CREDENTIAL.type, toJSON: () => structuredClone(CREDENTIAL) }) as unknown as Credential

const browserCreating = (answer: () => Promise<Credential | null>) =>
  vi.spyOn(navigator.credentials, 'create').mockImplementation(answer)

const refusedWith = (name: string) => async (): Promise<never> => { throw new DOMException('refused', name) }

function held<Value> (): { promise: Promise<Value>, release: (value: Value) => void } {
  let release!: (value: Value) => void
  const promise = new Promise<Value>(resolve => { release = resolve })
  return { promise, release }
}

const redirect: Result = { type: 'redirect', status: 303, location: '/login?provider=passkey' }

const replacedParse = Object.getOwnPropertyDescriptor(PublicKeyCredential, 'parseCreationOptionsFromJSON') as PropertyDescriptor

beforeEach(() => {
  app.sent.length = 0
  app.redirects.length = 0
  app.answers.add.length = 0
  app.answers.open = token => token === TOKEN || token === OTHER_TOKEN ? OPEN : { kind: 'invalid-link' }
  app.serve = serve
  replaceFetch()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  close()
  vi.restoreAllMocks()
  Object.defineProperty(PublicKeyCredential, 'parseCreationOptionsFromJSON', replacedParse)
  history.replaceState(history.state, '', withoutHash())
})

describe('the setup page', () => {
  it('PASSKEYS.KEY-8: the page sends the token of the address and shows whose account it is', async () => {
    await show(TOKEN)

    await vi.waitFor(expectForm)
    expect(sentTo('open').map(members => members.token)).toEqual([TOKEN])
    expect(pageText()).toContain('filip@example.com')
    expect(sentTo('add')).toEqual([])
  })

  it.each([
    { name: 'the link is not valid', token: TOKEN, answer: { kind: 'invalid-link' }, message: INVALID_LINK },
    { name: 'passkeys are unavailable', token: TOKEN, answer: { kind: 'unavailable' }, message: UNAVAILABLE },
    { name: 'the address has no token', token: '', answer: { kind: 'invalid-link' }, message: INVALID_LINK }
  ])('PASSKEYS.KEY-8: a link that is not valid, or passkeys that are unavailable, offer nothing: $name', async ({ token, answer, message }) => {
    app.answers.open = () => answer

    await show(token)

    await vi.waitFor(() => expectNothingToPress(message))
  })

  it('PASSKEYS.KEY-8: a browser that cannot create a passkey is told so', async () => {
    Object.defineProperty(PublicKeyCredential, 'parseCreationOptionsFromJSON', { configurable: true, writable: true, value: undefined })

    await show(TOKEN)

    await vi.waitFor(() => expect(pageText()).toContain(UNSUPPORTED))
    await settle()
    expect(createButton()).toBeUndefined()
  })

  it('PASSKEYS.KEY-8: another token in the address starts the page again', async () => {
    app.answers.open = token => token === OTHER_TOKEN ? OPEN : { kind: 'invalid-link' }
    await show(TOKEN)
    await vi.waitFor(() => expect(pageText()).toContain(INVALID_LINK))

    await changeToken(OTHER_TOKEN)

    await vi.waitFor(expectForm)
    expect(sentTo('open').map(members => members.token)).toEqual([TOKEN, OTHER_TOKEN])
    expect(pageText()).not.toContain(INVALID_LINK)
  })

  it('PASSKEYS.KEY-9: the button creates the passkey and submits it with its name', async () => {
    const asking = held<Credential>()
    const create = browserCreating(async () => await asking.promise)
    const adding = held<Result>()
    app.answers.add.push(adding.promise)
    await show(TOKEN)
    await vi.waitFor(expectForm)

    typeName('Laptop')
    await press()

    expect(create).toHaveBeenCalledTimes(1)
    const publicKey = create.mock.calls[0][0]?.publicKey as PublicKeyCredentialCreationOptions
    expect(publicKey).toMatchObject({
      rp: OPTIONS.rp,
      pubKeyCredParams: OPTIONS.pubKeyCredParams,
      authenticatorSelection: OPTIONS.authenticatorSelection,
      attestation: 'none',
      timeout: OPTIONS.timeout
    })
    expect(toBase64Url(publicKey.challenge)).toBe(OPTIONS.challenge)
    expect(toBase64Url(publicKey.user.id)).toBe(OPTIONS.user.id)
    expect(publicKey.excludeCredentials?.map(each => toBase64Url(each.id))).toEqual([OPTIONS.excludeCredentials[0].id])
    expect(submitButton()?.disabled, 'while the browser asks').toBe(true)
    expect(sentTo('add')).toEqual([])

    asking.release(credential())
    await vi.waitFor(() => expect(sentTo('add')).toHaveLength(1))
    await settle()

    expect(submitButton()?.disabled, 'while the answer is submitted').toBe(true)
    const [members] = sentTo('add')
    expect(members).toMatchObject({ token: TOKEN, name: 'Laptop' })
    expect(JSON.parse(members.credential)).toStrictEqual(CREDENTIAL)

    adding.release(redirect)
    await vi.waitFor(() => expect(app.redirects).toEqual(['/login?provider=passkey']))
  })

  const CHECKING = 'Checking the link…'
  const statusTexts = (): string[] => [...document.querySelectorAll('[role="status"]')].map(textOf)

  it('PASSKEYS.KEY-8: the page says that it checks the link until core answers', async () => {
    const opening = held<unknown>()
    app.answers.open = () => opening.promise

    await show(TOKEN)

    await vi.waitFor(() => expect(statusTexts()).toContain(CHECKING))
    expect(inputs()).toHaveLength(0)
    expect(buttons()).toHaveLength(0)

    opening.release(OPEN)

    await vi.waitFor(expectForm)
    expect(pageText()).not.toContain(CHECKING)
  })

  it.each([
    { name: 'spaces alone', wrong: '   ' },
    { name: '65 characters', wrong: 'a'.repeat(65) },
    { name: 'a line separator', wrong: 'Lap\u2028top' }
  ])('PASSKEYS.KEY-9: a name that breaks its rule never reaches the device: $name', async ({ wrong }) => {
    const create = browserCreating(async () => credential())
    app.answers.add.push(redirect)
    await show(TOKEN)
    await vi.waitFor(expectForm)

    typeName(wrong)
    await press()

    await vi.waitFor(() => expect(pageText()).toContain(INVALID_NAME))
    expect(create).not.toHaveBeenCalled()
    expect(sentTo('add')).toEqual([])
    expect(inputs()[0].value).toBe(wrong)

    const longest = 'a'.repeat(64)
    typeName(`  ${longest}  `)
    await press()

    await vi.waitFor(() => expect(app.redirects).toEqual(['/login?provider=passkey']))
    expect(create).toHaveBeenCalledTimes(1)
    expect(sentTo('add').map(members => members.name.trim())).toEqual([longest])
  })

  const statusElements = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[role="status"]')]

  const expectHeardBy = (element: HTMLElement, text: string): void => {
    expect(element.isConnected).toBe(true)
    expect(element.closest('[hidden], [inert], [aria-hidden="true"]')).toBeNull()
    expect(getComputedStyle(element).display).not.toBe('none')
    expect(getComputedStyle(element).visibility).toBe('visible')
    expect(textOf(element)).toBe(text)
  }

  it('PASSKEYS.KEY-9: a screen reader is told that the passkey is being saved', async () => {
    const asking = held<Credential>()
    browserCreating(async () => await asking.promise)
    const adding = held<Result>()
    app.answers.add.push(adding.promise)
    await show(TOKEN)
    await vi.waitFor(expectForm)
    expect(statusElements()).toHaveLength(1)
    const [status] = statusElements()
    expectHeardBy(status, '')

    typeName('Laptop')
    await press()

    expect(sentTo('add')).toEqual([])
    expectHeardBy(status, '')

    asking.release(credential())

    await vi.waitFor(() => expect(textOf(status)).toBe(SAVING))
    expectHeardBy(status, SAVING)

    adding.release({ type: 'failure', status: 400, data: { reason: 'unavailable' } })

    await vi.waitFor(() => expect(pageText()).toContain(UNAVAILABLE))
    await vi.waitFor(() => expect(textOf(status)).toBe(''))
    expectHeardBy(status, '')
    expect(statusElements()).toEqual([status])
  })

  async function pressTwice (): Promise<void> {
    await press()
    submitButton()?.click()
    await settle()
  }

  it('PASSKEYS.KEY-9: while core saves the passkey the button says so and cannot be pressed again', async () => {
    browserCreating(async () => credential())
    const adding = held<Result>()
    app.answers.add.push(adding.promise)
    await show(TOKEN)
    await vi.waitFor(expectForm)

    typeName('Laptop')
    await pressTwice()

    await vi.waitFor(() => expect(buttonNamed(SAVING)?.disabled).toBe(true))
    expect(sentTo('add')).toHaveLength(1)

    adding.release({ type: 'failure', status: 400, data: { reason: 'unavailable' } })

    await vi.waitFor(() => expect(createButton()?.disabled).toBe(false))
    expect(buttonNamed(SAVING)).toBeUndefined()
  })

  it('PASSKEYS.KEY-9: while the browser asks, the button cannot be pressed again', async () => {
    const asking = held<Credential>()
    const create = browserCreating(async () => await asking.promise)
    await show(TOKEN)
    await vi.waitFor(expectForm)

    typeName('Laptop')
    await pressTwice()

    expect(create).toHaveBeenCalledTimes(1)
    expect(createButton()?.disabled).toBe(true)
    expect(sentTo('add')).toEqual([])
  })

  async function expectTryingAgain (create: ReturnType<typeof browserCreating>): Promise<void> {
    expect(inputs()[0].value).toBe('Laptop')
    expect(createButton()?.disabled).toBe(false)
    create.mockImplementation(async () => credential())
    app.answers.add.push(redirect)

    await press()

    await vi.waitFor(() => expect(app.redirects).toEqual(['/login?provider=passkey']))
  }

  it.each([
    { name: 'the browser gave no answer', refusal: 'NotAllowedError', message: NOT_CREATED },
    { name: 'the device holds one already', refusal: 'InvalidStateError', message: ALREADY_THERE }
  ])('PASSKEYS.KEY-9: without an answer nothing is submitted, and the page says why: $name', async ({ refusal, message }) => {
    const create = browserCreating(refusedWith(refusal))
    await show(TOKEN)
    await vi.waitFor(expectForm)

    typeName('Laptop')
    await press()

    await vi.waitFor(() => expect(pageText()).toContain(message))
    expect(sentTo('add')).toEqual([])
    await expectTryingAgain(create)
    expect(create).toHaveBeenCalledTimes(2)
    expect(sentTo('add')).toHaveLength(1)
  })

  it.each([
    { name: 'invalid-link', message: INVALID_LINK },
    { name: 'invalid-name', message: INVALID_NAME },
    { name: 'not-accepted', message: NOT_ACCEPTED },
    { name: 'unavailable', message: UNAVAILABLE }
  ])('PASSKEYS.KEY-9: a refusal is shown and the person can try again: $name', async ({ name, message }) => {
    const create = browserCreating(async () => credential())
    app.answers.add.push({ type: 'failure', status: 400, data: { reason: name } })
    await show(TOKEN)
    await vi.waitFor(expectForm)

    typeName('Laptop')
    await press()

    await vi.waitFor(() => expect(pageText()).toContain(message))
    await settle()
    if (name === 'invalid-link') return expectNothingToPress(message)
    await expectTryingAgain(create)
    expect(sentTo('add')).toHaveLength(2)
  })
})
