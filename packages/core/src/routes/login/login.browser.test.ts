import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, tick, unmount, type Component } from 'svelte'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import LoginRoute from './+page.svelte'

const REMEMBERED = 'genoacms.lastSignIn'
const OTHER_WAYS = 'If your account belongs to another way to sign in, choose it below'
const MESSAGES = {
  'invalid-credentials': 'These sign-in details were not accepted',
  'too-many-attempts': 'Too many attempts. Try again later',
  'sign-in-unavailable': 'Sign-in is unavailable right now. Try again later',
  'unsupported-step': 'This account needs a sign-in step that GenoaCMS does not support. Ask an administrator',
  'sign-in-expired': 'The sign-in expired. Start again'
}

interface Field { name: string, label: string, type: 'email' | 'username' | 'password' | 'code' | 'text' }
interface Step { kind: 'form', fields: Field[] }
interface Entry { provider: string, option: string, name: string, label: string, address: string, step: Step }
interface PasskeyRequest {
  challenge: string
  rpId: string
  userVerification: 'required'
  timeout?: number
  allowCredentials?: Array<{ type: 'public-key', id: string, transports: AuthenticatorTransport[] }>
  hints?: string[]
}
interface PasskeyStep { kind: 'webauthn', request: PasskeyRequest }
interface Option { id: string, label: string, step: Step | PasskeyStep }

type LoginPage =
  | { kind: 'first-screen', entries: Entry[], named: string | null }
  | { kind: 'next-step', options: Option[], open: string, pending: string }
  | { kind: 'unavailable' }

interface Failure { reason: keyof typeof MESSAGES, kept: Record<string, string> }

type Result =
  | { type: 'failure', status: number, data: Failure }
  | { type: 'redirect', status: number, location: string }

interface Props { data: { page: LoginPage }, form: Failure | null }

const app = vi.hoisted(() => ({
  posted: [] as Array<{ action: string, formData: FormData }>,
  results: [] as unknown[],
  redirects: [] as string[],
  toasts: [] as string[],
  waits: [] as Array<{ message: string, open: boolean }>,
  apply: (_result: unknown): void => {},
  reload: (): void => {}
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
        const callback = await submit?.({
          action: new URL(action, location.href),
          formData,
          formElement,
          submitter,
          controller: new AbortController(),
          cancel: () => { cancelled = true }
        })
        if (cancelled) return
        app.posted.push({ action, formData })
        const result = await app.results.shift()
        if (typeof callback !== 'function') return await applyAction(result)
        await callback({
          formData,
          formElement,
          action: new URL(action, location.href),
          result,
          update: async () => {
            app.reload()
            await applyAction(result)
          }
        })
      }
      formElement.addEventListener('submit', listener)
      return { destroy: () => formElement.removeEventListener('submit', listener) }
    }
  }
})
vi.mock('$app/state', async () => {
  const { reactive } = await import('#lib/script/testing/reactive.svelte.js')
  return { page: reactive({ form: null as unknown, status: 200, url: new URL('http://localhost/login'), data: {} }) }
})
vi.mock('$app/navigation', () => ({
  invalidateAll: async () => { app.reload() },
  refreshAll: async () => { app.reload() },
  invalidate: async () => { app.reload() },
  goto: async (location: string) => { app.redirects.push(location) }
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

const field = (name: string, type: Field['type'], label: string): Field => ({ name, type, label })

const step = (...fields: Field[]): Step => ({ kind: 'form', fields })

const entry = (provider: string, option: string, name: string, shown: Step, label = option): Entry =>
  ({ provider, option, name, label, address: `/login?provider=${provider}&option=${option}`, step: shown })

const EVERY_TYPE = step(
  field('email', 'email', 'Work email'),
  field('username', 'username', 'Member name'),
  field('password', 'password', 'Secret phrase'),
  field('code', 'code', 'Code from the app'),
  field('text', 'text', 'Anything else')
)

const STAFF = entry('staff', 'password', 'Staff accounts', step(field('email', 'email', 'Staff email'), field('password', 'password', 'Staff password')))
const GUEST = entry('guest', 'code', 'Guest accounts', step(field('username', 'username', 'Guest name')))
const PARTNER = entry('partner', 'mail', 'Partner accounts', step(field('email', 'email', 'Partner email')))
const THREE = [STAFF, GUEST, PARTNER]

const CODE_OPTION: Option = { id: 'code', label: 'Code', step: step(field('code', 'code', 'Code from the app')) }
const BACKUP_OPTION: Option = { id: 'backup', label: 'Backup code', step: step(field('backup', 'text', 'One backup code')) }

const firstScreen = (entries: Entry[], named: string | null = null): LoginPage => ({ kind: 'first-screen', entries, named })

const nextStep = (options: Option[], open = options[0].id): LoginPage =>
  ({ kind: 'next-step', options, open, pending: 'a'.repeat(64) })

const failureOf = (reason: keyof typeof MESSAGES, kept: Record<string, string> = {}): Result =>
  ({ type: 'failure', status: 400, data: { reason, kept } })

const redirectTo = (location: string): Result => ({ type: 'redirect', status: 303, location })

let mounted: ReturnType<typeof mount> | undefined

function close (): void {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
}

async function connectApp (props: Props, served: LoginPage): Promise<void> {
  const { page } = await import('$app/state')
  const state = page as unknown as { form: unknown, status: number, data: unknown }
  state.form = props.form
  state.data = props.data
  app.reload = () => { props.data = { page: structuredClone(served) } }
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

function mountRoute (props: Props): void {
  mounted = mount(LoginRoute as unknown as Component<Props>, { target: document.body, props })
}

async function prepare (served: LoginPage, form: Failure | null = null): Promise<Props> {
  close()
  const props = reactive<Props>({ data: { page: structuredClone(served) }, form })
  await connectApp(props, served)
  return props
}

async function settle (): Promise<void> {
  await tick()
  await new Promise(resolve => setTimeout(resolve, 20))
  await tick()
}

async function show (served: LoginPage, form: Failure | null = null): Promise<void> {
  mountRoute(await prepare(served, form))
  await settle()
}

const inputs = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('input:not([type="hidden"])')]

const labelOf = (input: HTMLInputElement): string => input.labels?.[0]?.textContent?.trim() ?? ''

const shownLabels = (): string[] => inputs().map(labelOf)

const textOf = (element: Element): string => element.textContent?.trim() ?? ''

const pageText = (): string => document.body.textContent ?? ''

const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll('button')]

const buttonTexts = (): string[] => buttons().map(textOf)

function linkedAddresses (): Array<[string, string]> {
  return [...document.querySelectorAll('a')].map(link => {
    const { pathname, search } = new URL(link.href)
    return [textOf(link), `${pathname}${search}`]
  })
}

const linkTo = (shown: Entry): [string, string] => [shown.name, shown.address]

function type (input: HTMLInputElement, value: string): void {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function fill (): void {
  for (const input of inputs()) type(input, `typed ${labelOf(input)}`)
}

function submitOpenForm (): void {
  inputs()[0].form?.querySelector('button')?.click()
}

async function submitAndAwait (result: Result | Promise<Result>): Promise<void> {
  const sent = app.posted.length
  app.results.push(result)
  fill()
  submitOpenForm()
  await vi.waitFor(() => expect(app.posted).toHaveLength(sent + 1))
  await settle()
}

const valuesByLabel = (): Record<string, string> =>
  Object.fromEntries(inputs().map(input => [labelOf(input), input.value]))

const alertTexts = (): string[] => [...document.querySelectorAll('[role="alert"]')].map(textOf)

const storageProperty = Object.getOwnPropertyDescriptor(window, 'localStorage') as PropertyDescriptor

const restoreStorage = (): void => { Object.defineProperty(window, 'localStorage', storageProperty) }

beforeEach(() => {
  app.posted.length = 0
  app.results.length = 0
  app.redirects.length = 0
  app.toasts.length = 0
  app.waits.length = 0
  localStorage.clear()
})

afterEach(() => {
  close()
  vi.restoreAllMocks()
  restoreStorage()
  localStorage.clear()
})

describe('how a form is shown', () => {
  const attributesOf = (input: HTMLInputElement) => Object.fromEntries(
    ['type', 'inputmode', 'autocomplete', 'autocapitalize'].map(name => [name, input.getAttribute(name)]))

  it('CONTRACT.SIGNIN-17: each field type has its input, keyboard and autofill', async () => {
    await show(firstScreen([entry('staff', 'all', 'Staff accounts', EVERY_TYPE)]))

    expect(shownLabels()).toEqual(EVERY_TYPE.fields.map(each => each.label))
    expect(inputs().every(input => input.required)).toBe(true)
    expect(inputs().map(input => input.placeholder)).toEqual(EVERY_TYPE.fields.map(each => each.label))
    expect(inputs().map(attributesOf)).toEqual([
      { type: 'text', inputmode: 'email', autocomplete: 'username', autocapitalize: 'none' },
      { type: 'text', inputmode: null, autocomplete: 'username', autocapitalize: 'none' },
      { type: 'password', inputmode: null, autocomplete: 'current-password', autocapitalize: null },
      { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', autocapitalize: null },
      { type: 'text', inputmode: null, autocomplete: 'off', autocapitalize: null }
    ])
  })

  it('CONTRACT.SIGNIN-17: a form without fields is one button with the option\'s label', async () => {
    const screens = [
      nextStep([{ id: 'sso', label: 'Continue with Acme', step: step() }]),
      firstScreen([entry('partner', 'sso', 'Partners', step(), 'Continue with Acme'), STAFF])
    ]

    for (const screen of screens) {
      await show(screen)
      expect(buttonTexts().filter(text => text === 'Continue with Acme'), screen.kind).toHaveLength(1)
      expect(inputs(), screen.kind).toHaveLength(0)
    }
  })

  it('CONTRACT.SIGNIN-17: a label is text', async () => {
    const markup = '<b>x</b>'
    const marked = step(field('email', 'email', markup))

    await show(firstScreen([entry('staff', 'password', markup, marked), entry('guest', 'password', `${markup}: Password`, marked)]))
    expect(shownLabels()).toEqual([markup])
    expect(pageText().split(markup).length - 1).toBeGreaterThanOrEqual(3)
    expect(linkedAddresses().map(([name]) => name)).toEqual([`${markup}: Password`])
    expect(document.querySelector('b')).toBeNull()

    await show(nextStep([{ id: 'first', label: 'First', step: marked }, { id: 'second', label: markup, step: marked }]))
    expect(shownLabels()).toEqual([markup])
    expect(linkedAddresses().map(([name]) => name)).toEqual([markup])
    expect(document.querySelector('b')).toBeNull()
  })

  it('CONTRACT.SIGNIN-17: a failure keeps the email and empties the rest', async () => {
    const kept = { email: 'typed Work email', username: 'typed Member name' }
    await show(firstScreen([entry('staff', 'all', 'Staff accounts', EVERY_TYPE)]))

    await submitAndAwait(failureOf('invalid-credentials', kept))

    await vi.waitFor(() => expect(valuesByLabel()).toEqual({
      'Work email': kept.email,
      'Member name': kept.username,
      'Secret phrase': '',
      'Code from the app': '',
      'Anything else': ''
    }))
  })

  it('CONTRACT.SIGNIN-17: a page rendered after a failure starts from the kept email', async () => {
    await show(firstScreen([STAFF]), { reason: 'invalid-credentials', kept: { email: 'ada@example.com' } })

    expect(valuesByLabel()).toEqual({ 'Staff email': 'ada@example.com', 'Staff password': '' })
  })
})

describe('what the button says', () => {
  const NAME = 'CONTRACT.SIGNIN-17: the button says what it does: $name'
  const SSO = entry('partner', 'sso', 'Partners', step(), 'Continue with Acme')

  const expectButtons = async ({ screen, texts }: { screen: LoginPage, texts: string[] }) => {
    await show(screen)
    expect(buttonTexts()).toEqual(texts)
  }

  it.each([
    { name: 'a first screen', screen: firstScreen([STAFF]), texts: ['Sign in'] },
    { name: 'a later step', screen: nextStep([CODE_OPTION]), texts: ['Continue', 'Start again'] },
    { name: 'a form without fields', screen: firstScreen([SSO]), texts: ['Continue with Acme'] }
  ])(NAME, expectButtons)
})

describe('the entries of the first screen', () => {
  it('CONTRACT.SIGNIN-15: one entry shows no list', async () => {
    await show(firstScreen([STAFF]))

    expect(shownLabels()).toEqual(['Staff email', 'Staff password'])
    expect(buttonTexts()).toEqual(['Sign in'])
    expect(pageText()).not.toContain(STAFF.name)
    expect(pageText()).not.toContain('Other ways to sign in')
    expect(linkedAddresses()).toEqual([])
  })

  it('CONTRACT.SIGNIN-15: the entry last submitted here is open', async () => {
    localStorage.setItem(REMEMBERED, PARTNER.address)

    await show(firstScreen(THREE))

    expect(shownLabels()).toEqual(['Partner email'])
    expect(pageText()).toContain(PARTNER.name)
    expect(pageText()).toContain('Other ways to sign in')
    expect(linkedAddresses()).toEqual([linkTo(STAFF), linkTo(GUEST)])
  })

  it('CONTRACT.SIGNIN-15: a submitted first screen is remembered by its address', async () => {
    await show(firstScreen(THREE, GUEST.address))

    await submitAndAwait(redirectTo('/dashboard'))

    expect(localStorage.getItem(REMEMBERED)).toBe(GUEST.address)
  })

  it('CONTRACT.SIGNIN-15: the address wins over the browser\'s memory', async () => {
    localStorage.setItem(REMEMBERED, PARTNER.address)

    await show(firstScreen(THREE, GUEST.address))

    expect(shownLabels()).toEqual(['Guest name'])
  })

  it('CONTRACT.SIGNIN-15: an entry someone has begun to fill stays open', async () => {
    localStorage.setItem(REMEMBERED, PARTNER.address)

    mountRoute(await prepare(firstScreen(THREE)))
    type(inputs()[0], 'ada@example.com')
    await settle()

    expect(shownLabels()).toEqual(['Staff email', 'Staff password'])
    expect(inputs()[0].value).toBe('ada@example.com')
  })

  it('CONTRACT.SIGNIN-15: a remembered entry that is not offered is ignored', async () => {
    localStorage.setItem(REMEMBERED, '/login?provider=gone&option=password')

    await show(firstScreen(THREE))

    expect(shownLabels()).toEqual(['Staff email', 'Staff password'])
    expect(linkedAddresses()).toEqual([linkTo(GUEST), linkTo(PARTNER)])
  })

  it('CONTRACT.SIGNIN-15: a browser without storage still signs in', async () => {
    const denied = () => { throw new DOMException('denied', 'SecurityError') }
    const storages = [
      () => { Object.defineProperty(window, 'localStorage', { configurable: true, get: denied }) },
      () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(denied)
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied)
      }
    ]

    for (const breakStorage of storages) {
      app.posted.length = 0
      breakStorage()
      await show(firstScreen(THREE))
      expect(shownLabels()).toEqual(['Staff email', 'Staff password'])

      await submitAndAwait(redirectTo('/dashboard'))

      expect(app.posted).toHaveLength(1)
      vi.restoreAllMocks()
      restoreStorage()
    }
  })
})

describe('the message of a failure', () => {
  it('CONTRACT.SIGNIN-5: each outcome has its message', async () => {
    const screens = [firstScreen([STAFF]), nextStep([CODE_OPTION])]

    for (const screen of screens) {
      for (const [reason, message] of Object.entries(MESSAGES)) {
        await show(screen, { reason: reason as keyof typeof MESSAGES, kept: {} })
        expect(alertTexts(), `${reason} on ${screen.kind}`).toEqual([message])
      }
    }
  })

  it('CONTRACT.SIGNIN-15: a page without an entry says that signing in is unavailable', async () => {
    for (const screen of [{ kind: 'unavailable' } as const, firstScreen([])]) {
      await show(screen)
      expect(alertTexts(), screen.kind).toEqual([MESSAGES['sign-in-unavailable']])
      expect(inputs(), screen.kind).toHaveLength(0)
      expect(document.querySelector('form'), screen.kind).toBeNull()
    }
  })

  it('CONTRACT.SIGNIN-15: only a refused first screen with other entries suggests them', async () => {
    const refused: Failure = { reason: 'invalid-credentials', kept: {} }
    const suggestedOn = async (screen: LoginPage) => {
      await show(screen, refused)
      expect(pageText()).toContain(MESSAGES['invalid-credentials'])
      return pageText().includes(OTHER_WAYS)
    }

    expect(await suggestedOn(firstScreen([STAFF]))).toBe(false)
    expect(await suggestedOn(firstScreen([STAFF, GUEST]))).toBe(true)
    expect(await suggestedOn(nextStep([CODE_OPTION, BACKUP_OPTION]))).toBe(false)
  })
})

describe('a later step', () => {
  it('CONTRACT.SIGNIN-16: a later step lists its other options and offers to start again', async () => {
    await show(nextStep([CODE_OPTION, BACKUP_OPTION]))

    expect(shownLabels()).toEqual(['Code from the app'])
    expect(linkedAddresses()).toEqual([['Backup code', '/login?option=backup']])
    expect([...buttonTexts()].sort()).toEqual(['Continue', 'Start again'])
  })

  it('CONTRACT.SIGNIN-16: the form of a later step carries the pending sign-in it was shown for', async () => {
    await show(nextStep([CODE_OPTION]))

    await submitAndAwait(redirectTo('/dashboard'))

    expect(Object.fromEntries(app.posted[0].formData)).toEqual({ pending: 'a'.repeat(64), 'field.code': 'typed Code from the app' })
    expect(localStorage.getItem(REMEMBERED)).toBeNull()
  })

  it('CONTRACT.SIGNIN-16: after a retry the submitted option stays open', async () => {
    await show(nextStep([CODE_OPTION, BACKUP_OPTION], 'backup'))

    await submitAndAwait(failureOf('invalid-credentials'))

    expect(app.posted[0].action).toContain('option=backup')
    await vi.waitFor(() => expect(alertTexts()).toEqual([MESSAGES['invalid-credentials']]))
    expect(shownLabels()).toEqual(['One backup code'])
  })

  it('CONTRACT.SIGNIN-16: a next step is not announced as signed in', async () => {
    const answeredWith = async (location: string) => {
      app.toasts.length = 0
      app.redirects.length = 0
      app.waits.length = 0
      await show(firstScreen([STAFF]))
      let answer!: (result: Result) => void
      await submitAndAwait(new Promise<Result>(resolve => { answer = resolve }))
      expect(app.waits).toEqual([{ message: 'Signing in', open: true }])
      expect(app.toasts).toEqual([])
      answer(redirectTo(location))
      await vi.waitFor(() => expect(app.redirects).toEqual([location]))
      expect(app.waits).toEqual([{ message: 'Signing in', open: false }])
      return [...app.toasts]
    }

    expect(await answeredWith('/login')).toEqual([])
    expect(await answeredWith('/dashboard')).toEqual(['Signed in'])
  })
})

describe('a step that asks for a passkey', () => {
  const NOT_USED = 'No passkey was used. Press the button to try again'
  const UNSUPPORTED = 'This browser cannot use a passkey here. Try another browser, or another way to sign in'
  const REQUEST: PasskeyStep['request'] = { challenge: 'dGhlLWNoYWxsZW5nZS1vZi10aGlzLXRlc3Q', rpId: 'localhost', userVerification: 'required' }
  const PASSKEY_OPTION: Option = { id: 'passkey', label: 'Use a passkey', step: { kind: 'webauthn', request: REQUEST } }
  const CREDENTIAL = { id: 'Y3JlZGVudGlhbA', type: 'public-key', response: { signature: 'c2lnbmF0dXJl' }, clientExtensionResults: {} }

  interface Asked {
    publicKey: PublicKeyCredentialRequestOptions & { hints?: string[] }
    challenge: string
    rpId: string | undefined
    userVerification: string | undefined
    signal: AbortSignal | undefined
    answer: () => void
    refuse: () => void
  }

  const asked: Asked[] = []

  const toBase64Url = (bytes: BufferSource): string =>
    btoa(String.fromCharCode(...new Uint8Array(bytes as ArrayBuffer))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

  async function answeredByTheTest (options?: CredentialRequestOptions): Promise<Credential> {
    const publicKey = options?.publicKey as PublicKeyCredentialRequestOptions
    const signal = options?.signal ?? undefined
    return await new Promise((resolve, reject) => {
      const end = () => { reject(new DOMException('ended', 'AbortError')) }
      if (signal?.aborted === true) end()
      signal?.addEventListener('abort', end)
      asked.push({
        publicKey,
        challenge: toBase64Url(publicKey.challenge),
        rpId: publicKey.rpId,
        userVerification: publicKey.userVerification,
        signal,
        answer: () => { resolve({ id: CREDENTIAL.id, type: CREDENTIAL.type, toJSON: () => structuredClone(CREDENTIAL) } as unknown as Credential) },
        refuse: () => { reject(new DOMException('cancelled', 'NotAllowedError')) }
      })
    })
  }

  const replacedParse = Object.getOwnPropertyDescriptor(PublicKeyCredential, 'parseRequestOptionsFromJSON') as PropertyDescriptor

  function pressPasskeyButton (): void {
    const button = buttons().find(each => textOf(each) === PASSKEY_OPTION.label)
    expect(button, 'the button with the option\'s label').toBeDefined()
    button?.click()
  }

  async function awaitRequests (count: number): Promise<void> {
    await vi.waitFor(() => expect(asked).toHaveLength(count))
    await settle()
  }

  async function awaitPosted (count: number): Promise<void> {
    await vi.waitFor(() => expect(app.posted).toHaveLength(count))
    await settle()
  }

  async function showStep (...others: Option[]): Promise<void> {
    await show(nextStep([PASSKEY_OPTION, ...others]))
  }

  function expectCredentialPosted (): void {
    const { action, formData } = app.posted[0]
    expect(action).toBe('?/submit&option=passkey')
    expect([...formData.keys()].sort()).toEqual(['credential', 'pending'])
    expect(formData.get('pending')).toBe('a'.repeat(64))
    expect(JSON.parse(formData.get('credential') as string)).toStrictEqual(CREDENTIAL)
  }

  const expectNoMessage = (): void => {
    expect(pageText()).not.toContain(NOT_USED)
    expect(pageText()).not.toContain(UNSUPPORTED)
  }

  beforeEach(() => {
    asked.length = 0
    vi.spyOn(navigator.credentials, 'get').mockImplementation(answeredByTheTest)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => { Object.defineProperty(PublicKeyCredential, 'parseRequestOptionsFromJSON', replacedParse) })

  it('CONTRACT.SIGNIN-18: the step asks for a passkey at once and submits the answer', async () => {
    await showStep()

    await awaitRequests(1)
    expect(asked[0]).toMatchObject({ challenge: REQUEST.challenge, rpId: REQUEST.rpId, userVerification: REQUEST.userVerification })
    expect(app.posted).toHaveLength(0)
    expectNoMessage()

    app.results.push(redirectTo('/dashboard'))
    asked[0].answer()

    await awaitPosted(1)
    expectCredentialPosted()
    expect(app.redirects).toEqual(['/dashboard'])
    expect(app.toasts).toEqual(['Signed in'])
    expect(asked).toHaveLength(1)
  })

  it('CONTRACT.SIGNIN-18: without a passkey nothing is submitted, and the button asks again', async () => {
    await showStep()
    await awaitRequests(1)

    asked[0].refuse()

    await vi.waitFor(() => expect(pageText()).toContain(NOT_USED))
    await settle()
    expect(app.posted).toHaveLength(0)
    expect(asked).toHaveLength(1)

    pressPasskeyButton()
    await awaitRequests(2)
    expect(app.posted).toHaveLength(0)

    app.results.push(redirectTo('/dashboard'))
    asked[1].answer()

    await awaitPosted(1)
    expectNoMessage()
    expectCredentialPosted()
  })

  it('CONTRACT.SIGNIN-18: a browser that cannot use passkeys is told so', async () => {
    Object.defineProperty(PublicKeyCredential, 'parseRequestOptionsFromJSON', { configurable: true, writable: true, value: undefined })

    await showStep()

    await vi.waitFor(() => expect(pageText()).toContain(UNSUPPORTED))
    await settle()
    expect(pageText()).not.toContain(NOT_USED)
    expect(app.posted).toHaveLength(0)
    expect(asked).toHaveLength(0)
  })

  it('CONTRACT.SIGNIN-18: a new request ends the one before, and so does leaving the step', async () => {
    const pressAgain = async () => {
      await showStep(CODE_OPTION)
      await awaitRequests(1)
      pressPasskeyButton()
      await awaitRequests(2)
      expect(asked.map(each => each.signal?.aborted)).toEqual([true, false])
      expectNoMessage()
    }

    await pressAgain()
    close()
    await settle()
    expect(asked[1].signal?.aborted, 'the page is left').toBe(true)
    expect(app.posted).toHaveLength(0)

    asked.length = 0
    const props = await prepare(nextStep([PASSKEY_OPTION, CODE_OPTION]))
    mountRoute(props)
    await awaitRequests(1)
    props.data = { page: nextStep([PASSKEY_OPTION, CODE_OPTION], 'code') }
    await settle()

    expect(shownLabels()).toEqual(['Code from the app'])
    expect(asked.map(each => each.signal?.aborted), 'another option is opened').toEqual([true])
    expectNoMessage()
    expect(app.posted).toHaveLength(0)
  })

  it('CONTRACT.SIGNIN-18: a failure that keeps the step does not ask by itself', async () => {
    await showStep()
    await awaitRequests(1)

    app.results.push(failureOf('too-many-attempts'))
    asked[0].answer()

    await awaitPosted(1)
    await vi.waitFor(() => expect(alertTexts()).toContain(MESSAGES['too-many-attempts']))
    await settle()
    expect(asked).toHaveLength(1)
    expect(app.posted).toHaveLength(1)
    expectNoMessage()

    pressPasskeyButton()

    await awaitRequests(2)
    expect(app.posted).toHaveLength(1)
  })

  it('CONTRACT.SIGNIN-18: the step offers the other options and starting again', async () => {
    await showStep(CODE_OPTION)
    await awaitRequests(1)

    expect(linkedAddresses()).toEqual([['Code', '/login?option=code']])
    expect([...buttonTexts()].sort()).toEqual(['Start again', 'Use a passkey'])
    expect(document.querySelector('form[action="?/restart"] button')?.textContent?.trim()).toBe('Start again')
  })

  const passkeyButton = (): HTMLButtonElement | undefined => buttons().find(each => textOf(each) === PASSKEY_OPTION.label)

  function heldResult (): { release: (result: Result) => void } {
    let release: (result: Result) => void = () => {}
    app.results.push(new Promise<Result>(resolve => { release = resolve }))
    return { release }
  }

  it('CONTRACT.SIGNIN-18: the button is disabled while a credential is submitted', async () => {
    await showStep()
    await awaitRequests(1)
    const held = heldResult()

    asked[0].answer()
    await awaitPosted(1)

    expect(passkeyButton()?.disabled).toBe(true)
    pressPasskeyButton()
    await settle()
    expect(asked).toHaveLength(1)
    expect(app.posted).toHaveLength(1)

    held.release(failureOf('too-many-attempts'))
    await vi.waitFor(() => expect(passkeyButton()?.disabled).toBe(false))
    pressPasskeyButton()

    await awaitRequests(2)
    expect(app.posted).toHaveLength(1)
  })

  it('CONTRACT.SIGNIN-18: the whole request reaches the browser', async () => {
    const allowed = { type: 'public-key' as const, id: 'YWxsb3dlZC1jcmVkZW50aWFs', transports: ['internal' as const] }
    const request: PasskeyRequest = { ...REQUEST, timeout: 45000, allowCredentials: [allowed], hints: ['client-device'] }

    await show(nextStep([{ ...PASSKEY_OPTION, step: { kind: 'webauthn', request } }]))
    await awaitRequests(1)

    const { publicKey } = asked[0]
    expect(publicKey.timeout).toBe(request.timeout)
    expect(publicKey.allowCredentials?.map(each => ({ ...each, id: toBase64Url(each.id) }))).toStrictEqual([allowed])
    expect(publicKey.hints).toEqual(request.hints)
  })
})
