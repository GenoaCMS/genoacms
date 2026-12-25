import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const auth = vi.hoisted(() => ({ constructed: [] as unknown[], token: 'adc-token' as string | Error | Promise<string> }))

vi.mock('google-auth-library', () => ({
  GoogleAuth: class {
    constructor (options: unknown) { auth.constructed.push(options) }
    async getAccessToken (): Promise<string> {
      if (auth.token instanceof Error) throw auth.token
      return await auth.token
    }
  }
}))

const { default: runtime } = await import('./runtime.js')

interface Sent { url: URL, init: RequestInit & { headers: Record<string, string> } }
let sent: Sent[]
let reply: () => Promise<Response>

const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status })
const toolkitError = (status: number, message: string) => json(status, { error: { code: status, message } })
const body = (index = 0): Record<string, unknown> => JSON.parse(String(sent[index].init.body))
const ctx = { name: 'identity-platform', resources: [] }
const provider = (options: Record<string, unknown> = {}) => runtime.create({ projectId: 'genoacms', ...options } as never, ctx) as Awaited<ReturnType<typeof runtime.create>>
const text = (status: number, content: string) => async (): Promise<Response> => new Response(content, { status })
const outcome = async (promise: Promise<unknown>): Promise<unknown> => await promise.then(value => ({ resolved: value }), (error: Error) => error.message)
const timeoutError = (): DOMException => new DOMException('The operation was aborted due to timeout', 'TimeoutError')
const failingBody = (error: Error) => async (): Promise<Response> => new Response(new ReadableStream({ pull (controller) { controller.error(error) } }), { status: 200 })
const stringOf = (value: unknown): string => {
  try {
    return typeof value === 'string' ? value : String(JSON.stringify(value))
  } catch {
    return String(value)
  }
}
const heldValues = (target: object): string[] => {
  const values: string[] = []
  for (let holder: object | null = target; holder !== null; holder = Object.getPrototypeOf(holder)) {
    const descriptors: Record<PropertyKey, PropertyDescriptor> = Object.getOwnPropertyDescriptors(holder)
    for (const key of Reflect.ownKeys(descriptors)) {
      values.push(stringOf(descriptors[key].value), stringOf(descriptors[key].get?.call(target)))
    }
  }
  return values
}
/** Every string reachable from a value: its own properties at any depth, those of functions, and the entries of maps and sets. */
const reachableStrings = (value: unknown, seen = new Set<unknown>()): string[] => {
  if (typeof value === 'string') return [value]
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null || seen.has(value)) return []
  seen.add(value)
  const entries = value instanceof Map || value instanceof Set ? [...value].flat() : []
  const properties = Reflect.ownKeys(value).map(key => Reflect.getOwnPropertyDescriptor(value, key)?.value as unknown)
  return [...entries, ...properties].flatMap(held => reachableStrings(held, seen))
}
const captureOutput = (): string[] => {
  const written: string[] = []
  for (const key of Object.keys(console) as Array<keyof Console>) {
    if (typeof console[key] !== 'function') continue
    vi.spyOn(console, key as 'log').mockImplementation((...line: unknown[]) => { written.push(line.map(stringOf).join(' ')) })
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => { written.push(String(chunk)); return true })
  }
  return written
}
const replaceTimeout = (): AbortController[] => {
  const controllers: AbortController[] = []
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
    const controller = new AbortController()
    controllers.push(controller)
    return controller.signal
  })
  return controllers
}

interface SteppedAdapter {
  signIn: unknown
  respond: (submission: { option: string, values: Record<string, string>, state?: string }) => Promise<unknown>
}

const signIn = async (adapter: unknown, email: string, password: string): Promise<unknown> =>
  await (adapter as SteppedAdapter).respond({ option: 'password', values: { email, password } })

const PASSWORD_OPTION = {
  id: 'password',
  label: 'Email and password',
  step: {
    kind: 'form',
    fields: [
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'password', label: 'Password', type: 'password' }
    ]
  }
}

beforeEach(() => {
  sent = []
  auth.constructed.length = 0
  auth.token = 'adc-token'
  reply = json(200, { localId: 'uid-ada', email: 'ada@example.com', idToken: 'id-token', refreshToken: 'refresh-token' })
  vi.stubGlobal('fetch', vi.fn(async (url: URL, init: Sent['init']) => { sent.push({ url, init }); return await reply() }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('signing in', () => {
  it('GCP.SIGNIN-2: makes one POST to signInWithPassword, with the API key as key and no token', async () => {
    await signIn(provider({ apiKey: 'api-key' }), 'ada@example.com', 'lovelace')

    expect(sent).toHaveLength(1)
    expect(sent[0].url.origin + sent[0].url.pathname).toBe('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword')
    expect(sent[0].url.searchParams.get('key')).toBe('api-key')
    expect(sent[0].init.method).toBe('POST')
    expect(sent[0].init.headers.authorization).toBeUndefined()
    expect(body()).toEqual({ email: 'ada@example.com', password: 'lovelace', returnSecureToken: true })
  })

  it('GCP.SIGNIN-2: without an API key, carries an ADC token with the identitytoolkit scope', async () => {
    const credentials = { client_email: 'sa@genoacms.iam.gserviceaccount.com', private_key: 'k' }
    await signIn(provider({ credentials }), 'ada@example.com', 'lovelace')

    expect(sent[0].url.searchParams.has('key')).toBe(false)
    expect(sent[0].init.headers.authorization).toBe('Bearer adc-token')
    expect(auth.constructed).toEqual([{ scopes: ['https://www.googleapis.com/auth/identitytoolkit'], projectId: 'genoacms', credentials }])
  })

  it('GCP.SIGNIN-2: sends the tenant when configured', async () => {
    await signIn(provider({ tenantId: 'cms-tenant' }), 'ada@example.com', 'lovelace')

    expect(body()).toEqual({ email: 'ada@example.com', password: 'lovelace', returnSecureToken: true, tenantId: 'cms-tenant' })
  })

  it('GCP.SIGNIN-2, GCP.SIGNIN-7: abandons a call after 10 seconds and fails as a provider failure', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    reply = async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }

    await expect(signIn(provider(), 'ada@example.com', 'lovelace')).rejects.toThrow(/^authentication\/provider-failed: network The operation was aborted/)
    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(sent[0].init.signal).toBeInstanceOf(AbortSignal)
  })

  it('GCP.SIGNIN-3: a 200 returns the subject and email it carries', async () => {
    expect(await signIn(provider(), 'ada@example.com', 'lovelace')).toEqual({ subject: 'uid-ada', email: 'ada@example.com' })
  })

  it('GCP.SIGNIN-2: the first screen asks for an email and a password', () => {
    expect((provider() as unknown as SteppedAdapter).signIn).toStrictEqual([PASSWORD_OPTION])
  })

  it('GCP.SIGNIN-4: a user with only a phone gets an unsupported step', async () => {
    const phone = { mfaEnrollmentId: 'phone-1', phoneInfo: '+1*******00' }
    const enrolments = [[], [phone], [phone, { mfaEnrollmentId: '', totpInfo: {} }], [phone, { mfaEnrollmentId: 'app-1', totpInfo: 'app' }], [{ mfaEnrollmentId: 'app-1', totpInfo: null }],
      [{ mfaEnrollmentId: 'app-1', totpInfo: [] }], [{ mfaEnrollmentId: 7, totpInfo: {} }], [null], null, {}, 'app']
    for (const options of [{}, { apiKey: 'api-key' }]) {
      for (const mfaInfo of enrolments) {
        reply = json(200, { localId: 'uid-ada', email: 'ada@example.com', mfaPendingCredential: 'pending', mfaInfo })
        expect(await signIn(provider(options), 'ada@example.com', 'lovelace')).toEqual({ rejected: 'unsupported-step' })
      }
    }
  })

  it('GCP.SIGNIN-5: every credential error code is rejected for credentials, suffix or not', async () => {
    for (const code of ['INVALID_LOGIN_CREDENTIALS', 'EMAIL_NOT_FOUND', 'INVALID_PASSWORD', 'INVALID_EMAIL', 'MISSING_PASSWORD', 'USER_DISABLED']) {
      for (const message of [code, `${code} : The user account has been disabled by an administrator.`]) {
        reply = toolkitError(400, message)
        expect(await signIn(provider(), 'ada@example.com', 'wrong')).toEqual({ rejected: 'credentials' })
      }
    }
  })

  it('GCP.SIGNIN-6: too many attempts throws authentication/throttled', async () => {
    reply = toolkitError(400, 'TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account has been temporarily disabled')

    await expect(signIn(provider(), 'ada@example.com', 'wrong')).rejects.toThrow(/^authentication\/throttled$/)
  })

  it('GCP.SIGNIN-7: any other outcome throws a provider failure with its status and message', async () => {
    const cases: Array<[() => Promise<Response>, string]> = [
      [toolkitError(400, 'API_KEY_INVALID'), 'authentication/provider-failed: 400 API_KEY_INVALID'],
      [toolkitError(400, 'MISSING_RECAPTCHA_TOKEN'), 'authentication/provider-failed: 400 MISSING_RECAPTCHA_TOKEN'],
      [toolkitError(403, 'PERMISSION_DENIED'), 'authentication/provider-failed: 403 PERMISSION_DENIED'],
      [async () => new Response('<html>Bad gateway</html>', { status: 502 }), 'authentication/provider-failed: 502 '],
      [async () => { throw new TypeError('fetch failed') }, 'authentication/provider-failed: network fetch failed']
    ]
    for (const [answer, message] of cases) {
      reply = answer
      await expect(signIn(provider({ apiKey: 'k' }), 'ada@example.com', 'lovelace')).rejects.toThrow(message)
    }
  })

  it('GCP.SIGNIN-7: an ADC token that cannot be obtained is a provider failure, and nothing is sent', async () => {
    auth.token = new Error('Could not load the default credentials')

    await expect(signIn(provider(), 'ada@example.com', 'lovelace')).rejects.toThrow('authentication/provider-failed: network Could not load the default credentials')
    expect(sent).toHaveLength(0)
  })

  it('GCP.SIGNIN-8: the tokens of the response are neither returned nor logged', async () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map(level => vi.spyOn(console, level).mockImplementation(() => {}))

    const result = await signIn(provider(), 'ada@example.com', 'lovelace')

    expect(JSON.stringify(result)).not.toMatch(/id-token|refresh-token/)
    for (const spy of logged) expect(spy).not.toHaveBeenCalled()
  })

  it('GCP.SIGNIN-8: tokens are discarded (never returned, logged, stored on the adapter, or resent)', async () => {
    const tokens = { idToken: 'secret-id-token', refreshToken: 'secret-refresh-token' }
    const holdingToken = (value: string): boolean => Object.values(tokens).some(token => value.includes(token))
    for (const options of [{}, { apiKey: 'api-key' }]) {
      sent = []
      const written = captureOutput()
      const adapter = provider(options)
      const keys = Reflect.ownKeys(adapter)
      reply = json(200, { localId: 'uid-ada', email: 'ada@example.com', ...tokens })

      const result = await signIn(adapter, 'ada@example.com', 'lovelace')
      await signIn(adapter, 'ada@example.com', 'lovelace')
      reply = json(200, { users: [{ localId: 'uid-ada', email: 'ada@example.com' }] })
      const found = await adapter.getIdentity('uid-ada')

      expect(Reflect.ownKeys(result as object)).toEqual(['subject', 'email'])
      expect(Reflect.ownKeys(found as object)).toEqual(['subject', 'email'])
      expect(Reflect.ownKeys(adapter)).toEqual(keys)
      expect(reachableStrings(adapter).filter(holdingToken)).toEqual([])
      expect(sent).toHaveLength(3)
      const requests = sent.map(({ url, init }) => `${url.href} ${JSON.stringify([...new Headers(init.headers).entries()])} ${String(init.body)}`)
      expect(requests.filter(holdingToken)).toEqual([])
      expect(written.filter(holdingToken)).toEqual([])
    }
  })

  it('GCP.SIGNIN-2: sends the JSON content type with and without an API key', async () => {
    await signIn(provider({ apiKey: 'api-key' }), 'ada@example.com', 'lovelace')
    await signIn(provider(), 'ada@example.com', 'lovelace')

    expect(sent).toHaveLength(2)
    for (const request of sent) expect(new Headers(request.init.headers).get('content-type')).toBe('application/json')
  })

  it('GCP.SIGNIN-2, GCP.SIGNIN-7: a network error or a 5xx is not retried', async () => {
    const cases: Array<[() => Promise<Response>, string]> = [
      [async () => { throw new TypeError('fetch failed') }, 'authentication/provider-failed: network fetch failed'],
      [toolkitError(503, 'UNAVAILABLE'), 'authentication/provider-failed: 503 UNAVAILABLE']
    ]
    for (const [answer, message] of cases) {
      sent = []
      reply = answer
      expect(await outcome(signIn(provider({ apiKey: 'k' }), 'ada@example.com', 'lovelace'))).toBe(message)
      expect(sent).toHaveLength(1)
    }
  })

  it('GCP.SIGNIN-2, GCP.SIGNIN-7: the 10-second limit covers the ADC token', async () => {
    const controllers = replaceTimeout()
    auth.token = new Promise<string>(() => {})
    const calls = [
      async () => await signIn(provider(), 'ada@example.com', 'lovelace'),
      async () => await provider().getIdentity('uid-ada')
    ]
    for (const [index, call] of calls.entries()) {
      const pending = outcome(call())
      await vi.waitFor(() => { expect(controllers).toHaveLength(index + 1) })
      const error = timeoutError()
      controllers[index].abort(error)

      expect(await pending).toBe(`authentication/provider-failed: network ${error.message}`)
    }
    expect(sent).toHaveLength(0)
  })

  it('GCP.SIGNIN-2, GCP.SIGNIN-7: the request and the body read share the 10-second signal', async () => {
    const controllers = replaceTimeout()
    await signIn(provider(), 'ada@example.com', 'lovelace')

    expect(controllers).toHaveLength(1)
    expect(sent[0].init.signal).toBe(controllers[0].signal)

    const error = timeoutError()
    reply = failingBody(error)
    expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe(`authentication/provider-failed: network ${error.message}`)
    expect(await outcome(provider().getIdentity('uid-ada'))).toBe(`authentication/provider-failed: network ${error.message}`)
  })

  it('GCP.SIGNIN-3: the subject and email come from the response, not the request', async () => {
    reply = json(200, { localId: 'uid-ada', email: 'ada@example.com' })

    expect(await signIn(provider(), 'Ada@Example.com', 'lovelace')).toEqual({ subject: 'uid-ada', email: 'ada@example.com' })
  })

  it('GCP.SIGNIN-3, GCP.SIGNIN-7: a 200 without a usable body is a provider failure', async () => {
    const answers = [
      text(200, '<html>OK</html>'),
      json(200, {}),
      json(200, null),
      json(200, []),
      json(200, { email: 'ada@example.com' }),
      json(200, { localId: 'uid-ada' }),
      json(200, { localId: 7, email: 'ada@example.com' }),
      json(200, { localId: 'uid-ada', email: '' })
    ]
    for (const answer of answers) {
      reply = answer
      expect(await outcome(signIn(provider({ apiKey: 'k' }), 'ada@example.com', 'lovelace'))).toBe('authentication/provider-failed: 200 malformed response')
    }
  })

  it('GCP.SIGNIN-4: a second factor is recognised by mfaPendingCredential alone', async () => {
    reply = json(200, { localId: 'uid-ada', email: 'ada@example.com', mfaInfo: [{ mfaEnrollmentId: 'factor', phoneInfo: '+1*******00' }] })
    expect(await signIn(provider(), 'ada@example.com', 'lovelace')).toEqual({ subject: 'uid-ada', email: 'ada@example.com' })

    reply = json(200, { mfaPendingCredential: 'pending' })
    expect(await signIn(provider(), 'ada@example.com', 'lovelace')).toEqual({ rejected: 'unsupported-step' })
  })

  it('GCP.SIGNIN-5, GCP.SIGNIN-7: the error code is the message up to " : ", compared exactly', async () => {
    for (const message of ['INVALID_PASSWORD extra', 'INVALID_PASSWORD:extra', 'INVALID_PASSWORDS', 'OPERATION_NOT_ALLOWED', 'INVALID_ID_TOKEN']) {
      reply = toolkitError(400, message)
      expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe(`authentication/provider-failed: 400 ${message}`)
    }
  })

  it('GCP.SIGNIN-7: the message is the status and the response\'s message, and nothing else', async () => {
    reply = toolkitError(403, 'PERMISSION_DENIED')
    expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe('authentication/provider-failed: 403 PERMISSION_DENIED')

    reply = text(502, '<html>Bad gateway</html>')
    expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe('authentication/provider-failed: 502 ')
  })

  it('GCP.SIGNIN-8: no property of the result holds a token, and nothing is written anywhere', async () => {
    const consoleFunctions = Object.keys(console).filter(key => typeof (console as unknown as Record<string, unknown>)[key] === 'function')
    const written = [
      ...consoleFunctions.map(key => vi.spyOn(console as unknown as Record<string, () => void>, key).mockImplementation(() => {})),
      vi.spyOn(process.stdout, 'write'),
      vi.spyOn(process.stderr, 'write')
    ]

    const result = await signIn(provider(), 'ada@example.com', 'lovelace')
    const calls = written.map(spy => spy.mock.calls.length)
    for (const spy of written) spy.mockRestore()

    expect(calls).toEqual(written.map(() => 0))
    expect(heldValues(result as object).filter(value => /id-token|refresh-token/.test(value))).toEqual([])
  })

  it('GCP.SIGNIN-2, GCP.SIGNIN-10: a call that times out is not sent again', async () => {
    const error = timeoutError()
    reply = async () => { throw error }
    const calls = [
      async () => await signIn(provider(), 'ada@example.com', 'lovelace'),
      async () => await provider().getIdentity('uid-ada')
    ]
    for (const call of calls) {
      sent = []
      expect(await outcome(call())).toBe(`authentication/provider-failed: network ${error.message}`)
      expect(sent).toHaveLength(1)
    }
  })

  it('GCP.SIGNIN-7: the message is the error\'s own, without its cause', async () => {
    reply = async () => { throw new TypeError('fetch failed', { cause: new Error('ECONNREFUSED') }) }

    expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe('authentication/provider-failed: network fetch failed')
  })

  it('GCP.SIGNIN-7: a provider failure keeps the whole response message', async () => {
    reply = toolkitError(400, 'OPERATION_NOT_ALLOWED : Password sign-in is disabled')

    expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe('authentication/provider-failed: 400 OPERATION_NOT_ALLOWED : Password sign-in is disabled')
  })

  it('GCP.SIGNIN-3, GCP.SIGNIN-7: an empty localId or a non-string email is malformed', async () => {
    for (const answer of [json(200, { localId: '', email: 'ada@example.com' }), json(200, { localId: 'uid-ada', email: 7 })]) {
      reply = answer
      expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe('authentication/provider-failed: 200 malformed response')
    }
  })

  it('GCP.SIGNIN-3: the email is the response\'s, as it is', async () => {
    reply = json(200, { localId: 'uid-ada', email: 'Ada.Lovelace@Example.org' })

    expect(await signIn(provider(), 'ada@example.com', 'lovelace')).toEqual({ subject: 'uid-ada', email: 'Ada.Lovelace@Example.org' })
  })

  it('GCP.SIGNIN-4: a null mfaPendingCredential still requires the second factor', async () => {
    reply = json(200, { localId: 'uid-ada', email: 'ada@example.com', mfaPendingCredential: null })

    expect(await signIn(provider(), 'ada@example.com', 'lovelace')).toEqual({ rejected: 'unsupported-step' })
  })

  it('GCP.SIGNIN-2, GCP.SIGNIN-7: an ADC token that resolves empty is a provider failure, and nothing is sent', async () => {
    for (const token of [null, undefined, '']) {
      auth.token = Promise.resolve(token as never)
      expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe('authentication/provider-failed: network no access token')
    }
    expect(sent).toHaveLength(0)
  })
})

describe('the code from an app', () => {
  const MISSING_KEY = 'authentication/missing-api-key: a second factor needs the option apiKey'
  const MALFORMED = 'authentication/provider-failed: 200 malformed response'
  const APP = { mfaEnrollmentId: 'app-1', displayName: 'Phone', enrolledAt: '2026-12-23T00:00:00Z', totpInfo: {} }
  const ADA = { localId: 'uid-ada', email: 'ada@example.com' }

  const tokenOf = (payload: unknown): string => `e30.${Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload)).toString('base64url')}.signature`
  const completed = json(200, { idToken: tokenOf({ sub: 'uid-ada', name: 'Ada ÿþ~~~???>>>' }), refreshToken: 'refresh-token' })
  const found = json(200, { users: [ADA] })
  const pendingWith = (mfaInfo: unknown, mfaPendingCredential: unknown = 'pending') => json(200, { ...ADA, mfaPendingCredential, mfaInfo })
  const inTurn = (...answers: Array<() => Promise<Response>>) => async (): Promise<Response> => {
    const answer = answers.shift()
    if (answer === undefined) throw new Error('one call too many')
    return await answer()
  }
  const respondTo = async (adapter: unknown, option: string, code: string): Promise<unknown> =>
    await (adapter as SteppedAdapter).respond({ option, values: { code }, state: 'pending' })
  const enterCode = async (code = '123456', options: Record<string, unknown> = { apiKey: 'api-key' }): Promise<unknown> =>
    await respondTo(provider(options), 'totp:app-1', code)

  it('GCP.SIGNIN-4: a user with apps gets one option for each', async () => {
    const phone = { mfaEnrollmentId: 'phone-1', phoneInfo: '+1*******00' }
    const optionOf = (id: string, label: string): object => ({ id, label, step: { kind: 'form', fields: [{ name: 'code', label: 'Code from the app', type: 'code' }] } })
    for (const displayName of [undefined, '', 7]) {
      reply = pendingWith([{ ...APP, mfaEnrollmentId: 'app-2' }, phone, { mfaEnrollmentId: 'app-1', displayName, totpInfo: {} }], 'pending-credential')
      expect(await signIn(provider({ apiKey: 'api-key' }), 'ada@example.com', 'lovelace')).toStrictEqual({
        options: [optionOf('totp:app-2', 'Phone'), optionOf('totp:app-1', 'Authenticator app')],
        state: 'pending-credential'
      })
    }
  })

  it('GCP.SIGNIN-4, GCP.SIGNIN-7: an app without a usable pending credential is malformed', async () => {
    for (const credential of [null, '', 7]) {
      reply = pendingWith([APP], credential)
      expect(await outcome(signIn(provider({ apiKey: 'api-key' }), 'ada@example.com', 'lovelace'))).toBe(MALFORMED)
    }
  })

  it('GCP.SIGNIN-4: an app without an API key names the missing option', async () => {
    reply = pendingWith([APP])

    expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe(MISSING_KEY)
  })

  it('GCP.SIGNIN-11: the code goes to Google once, with the key and no token', async () => {
    const controllers = replaceTimeout()
    reply = inTurn(completed, found)
    await enterCode('012345', { apiKey: 'api-key', tenantId: 'cms-tenant' })

    expect(sent).toHaveLength(2)
    expect(sent[0].url.href).toBe('https://identitytoolkit.googleapis.com/v2/accounts/mfaSignIn:finalize?key=api-key')
    expect(sent[0].init.method).toBe('POST')
    const headers = new Headers(sent[0].init.headers)
    expect(headers.get('content-type')).toBe('application/json')
    expect(headers.has('authorization')).toBe(false)
    expect(body(0)).toEqual({ mfaPendingCredential: 'pending', mfaEnrollmentId: 'app-1', totpVerificationInfo: { verificationCode: '012345' }, tenantId: 'cms-tenant' })
    expect(sent[1].url.href).toBe('https://identitytoolkit.googleapis.com/v1/accounts:lookup')
    expect(body(1)).toEqual({ localId: ['uid-ada'], targetProjectId: 'genoacms', tenantId: 'cms-tenant' })
    expect(vi.mocked(AbortSignal.timeout).mock.calls).toEqual([[10_000], [10_000]])
    expect(sent.map(({ init }) => init.signal)).toEqual(controllers.map(({ signal }) => signal))
    expect(sent[0].init.signal).toBe(controllers[0].signal)
    expect(sent[1].init.signal).toBe(controllers[1].signal)
  })

  it('GCP.SIGNIN-11: the body has no tenant when none is configured', async () => {
    reply = inTurn(completed, found)
    await enterCode()

    expect(Object.keys(body(0)).sort()).toEqual(['mfaEnrollmentId', 'mfaPendingCredential', 'totpVerificationInfo'])
  })

  it('GCP.SIGNIN-11: the enrolment is everything after the first colon', async () => {
    reply = inTurn(completed, found)
    await respondTo(provider({ apiKey: 'api-key' }), 'totp:app:totp:1', '123456')

    expect(body(0).mfaEnrollmentId).toBe('app:totp:1')
  })

  it('GCP.SIGNIN-11, GCP.SIGNIN-10: the right code signs in the token\'s subject', async () => {
    reply = inTurn(completed, json(200, { users: [{ localId: 'uid-ada', email: 'ada@new.example.com' }] }))

    expect(await enterCode()).toStrictEqual({ subject: 'uid-ada', email: 'ada@new.example.com' })
    expect(body(1).localId).toEqual(['uid-ada'])
  })

  it('GCP.SIGNIN-11: an account that is gone after the code is disabled', async () => {
    for (const answer of [{}, { users: [{ ...ADA, disabled: true }] }, { users: [{ localId: 'uid-ada' }] }]) {
      reply = inTurn(completed, json(200, answer))
      expect(await enterCode()).toEqual({ rejected: 'disabled' })
    }
  })

  it('GCP.SIGNIN-11, GCP.SIGNIN-7: a failed lookup after the code is a provider failure', async () => {
    reply = inTurn(completed, toolkitError(503, 'UNAVAILABLE'))

    expect(await outcome(enterCode())).toBe('authentication/provider-failed: 503 UNAVAILABLE')
  })

  it('GCP.SIGNIN-11: a wrong code and an empty one can be tried again', async () => {
    for (const message of ['INVALID_CODE', 'INVALID_CODE : Wrong code.']) {
      sent = []
      reply = toolkitError(400, message)
      expect(await enterCode()).toEqual({ rejected: 'credentials', retry: true })
      expect(sent).toHaveLength(1)
    }

    sent = []
    expect(await enterCode('')).toEqual({ rejected: 'credentials', retry: true })
    expect(sent).toHaveLength(0)
  })

  it('GCP.SIGNIN-11: a sign-in Google has given up on is expired', async () => {
    for (const code of ['TOTP_CHALLENGE_TIMEOUT', 'INVALID_PENDING_TOKEN', 'INVALID_MFA_ENROLLMENT_ID']) {
      for (const message of [code, `${code} : provide first factor again.`]) {
        reply = toolkitError(400, message)
        expect(await enterCode()).toEqual({ rejected: 'expired' })
      }
    }
  })

  it('GCP.SIGNIN-11, GCP.SIGNIN-6: too many codes are throttled', async () => {
    for (const message of ['QUOTA_EXCEEDED : Exceeded quota.', 'TOO_MANY_ATTEMPTS_TRY_LATER']) {
      reply = toolkitError(400, message)
      expect(await outcome(enterCode())).toBe('authentication/throttled')
    }
  })

  it('GCP.SIGNIN-6, GCP.SIGNIN-7: an exceeded quota at the password step is a provider failure', async () => {
    reply = toolkitError(400, 'QUOTA_EXCEEDED : Exceeded quota.')

    expect(await outcome(signIn(provider({ apiKey: 'api-key' }), 'ada@example.com', 'lovelace'))).toBe('authentication/provider-failed: 400 QUOTA_EXCEEDED : Exceeded quota.')
  })

  it('GCP.SIGNIN-11, GCP.SIGNIN-7: a 200 without a usable token is malformed', async () => {
    const tokens = [undefined, 7, 'one-part', 'e30.!!!.signature', ...['no json', 'null', '[]', '{}'].map(tokenOf), tokenOf({ sub: '' }), tokenOf({ sub: 7 })]
    for (const answer of [...tokens.map(idToken => json(200, { idToken })), json(200, null), text(200, '<html>OK</html>')]) {
      sent = []
      reply = answer
      expect(await outcome(enterCode())).toBe(MALFORMED)
      expect(sent).toHaveLength(1)
    }
  })

  it('GCP.SIGNIN-11, GCP.SIGNIN-7: any other outcome is a provider failure, sent once', async () => {
    const timedOut = timeoutError()
    const mappedCodes = ['INVALID_CODE', 'TOTP_CHALLENGE_TIMEOUT', 'INVALID_PENDING_TOKEN', 'INVALID_MFA_ENROLLMENT_ID', 'QUOTA_EXCEEDED', 'TOO_MANY_ATTEMPTS_TRY_LATER']
    const answers: Array<[number, string]> = [
      ...Array.from({ length: 199 }, (_, index): [number, string] => [401 + index, 'FAILURE']),
      ...[401, 429, 503].flatMap(status => mappedCodes.map((code): [number, string] => [status, code])),
      ...mappedCodes.flatMap(code => [`${code}:extra`, `${code} extra`, `${code}S`]).map((message): [number, string] => [400, message]),
      [400, 'OPERATION_NOT_ALLOWED'],
      [400, 'INVALID_LOGIN_CREDENTIALS']
    ]
    const cases: Array<[() => Promise<Response>, string]> = [
      ...answers.map(([status, message]): [() => Promise<Response>, string] => [toolkitError(status, message), `${status} ${message}`]),
      [async () => { throw new TypeError('fetch failed') }, 'network fetch failed'],
      [async () => { throw timedOut }, `network ${timedOut.message}`]
    ]
    for (const [answer, message] of cases) {
      sent = []
      reply = answer
      expect(await outcome(enterCode())).toBe(`authentication/provider-failed: ${message}`)
      expect(sent).toHaveLength(1)
    }
  })

  it('GCP.SIGNIN-11: without an API key no code is sent', async () => {
    for (const code of ['123456', '']) expect(await outcome(enterCode(code, {}))).toBe(MISSING_KEY)
    expect(sent).toHaveLength(0)
  })

  it('GCP.SIGNIN-11: an option the adapter did not offer throws', async () => {
    for (const option of ['sms:1', 'totp:', 'totp']) {
      expect(await outcome(respondTo(provider({ apiKey: 'api-key' }), option, '123456'))).toBe(`authentication/unknown-option: ${option}`)
    }
    expect(sent).toHaveLength(0)
  })

  it('GCP.SIGNIN-8: nothing of either response is kept or written', async () => {
    const idToken = tokenOf({ sub: 'uid-ada' })
    const secrets = ['secret-first-token', 'secret-refresh-token', idToken]
    const holding = (values: string[]) => (value: string): boolean => values.some(secret => value.includes(secret))
    const written = captureOutput()
    const adapter = provider({ apiKey: 'api-key' }) as unknown as SteppedAdapter
    reply = inTurn(
      json(200, { ...ADA, mfaPendingCredential: 'secret-credential', mfaInfo: [APP], idToken: 'secret-first-token', refreshToken: 'secret-refresh-token' }),
      json(200, { idToken, refreshToken: 'secret-refresh-token' }),
      found
    )

    const challenge = await signIn(adapter, 'ada@example.com', 'lovelace') as { state: string, options: unknown }
    const identity = await adapter.respond({ option: 'totp:app-1', values: { code: '123456' }, state: challenge.state })

    expect(challenge.state).toBe('secret-credential')
    expect(reachableStrings(challenge).filter(holding(secrets))).toEqual([])
    expect(reachableStrings(challenge.options).filter(holding(['secret-credential']))).toEqual([])
    expect(identity).toStrictEqual({ subject: 'uid-ada', email: 'ada@example.com' })
    expect(Reflect.ownKeys(identity as object)).toEqual(['subject', 'email'])
    expect([...reachableStrings(adapter), ...written].filter(holding([...secrets, 'secret-credential']))).toEqual([])
    const requests = sent.map(({ url, init }) => `${url.href} ${JSON.stringify([...new Headers(init.headers).entries()])} ${String(init.body)}`)
    expect(requests).toHaveLength(3)
    expect(requests.filter(holding(secrets))).toEqual([])
    expect(requests.map(holding(['secret-credential']))).toEqual([false, true, false])
  })

  it('GCP.SIGNIN-8: a sign-in that stops after the password writes nothing of the response', async () => {
    const written = captureOutput()
    const stops: Array<[Record<string, unknown>, unknown, unknown]> = [
      [{ apiKey: 'api-key' }, [], 'secret-credential'],
      [{}, [APP], 'secret-credential'],
      [{ apiKey: 'api-key' }, [APP], ['secret-credential']]
    ]
    const answers: unknown[] = []
    for (const [options, mfaInfo, mfaPendingCredential] of stops) {
      reply = json(200, { ...ADA, mfaPendingCredential, mfaInfo, idToken: 'secret-id-token', refreshToken: 'secret-refresh-token' })
      answers.push(await outcome(signIn(provider(options), 'ada@example.com', 'lovelace')))
    }

    expect(written).toEqual([])
    expect(reachableStrings(answers).filter(value => value.includes('secret-'))).toEqual([])
  })
})

describe('the provider', () => {
  it('GCP.SIGNIN-9: offers no management capability', () => {
    expect(Object.keys(provider()).sort()).toEqual(['getIdentity', 'respond', 'signIn'])
  })

  it('GCP.SIGNIN-9: management is not reachable on the instance', () => {
    expect('management' in provider()).toBe(false)
  })
})

describe('looking a subject up', () => {
  it('GCP.SIGNIN-10: makes one POST to accounts:lookup with the project and tenant, carrying an ADC token even with an API key', async () => {
    reply = json(200, { users: [{ localId: 'uid-ada', email: 'ada@example.com' }] })

    expect(await provider({ apiKey: 'api-key', tenantId: 'cms-tenant' }).getIdentity('uid-ada')).toEqual({ subject: 'uid-ada', email: 'ada@example.com' })
    expect(sent).toHaveLength(1)
    expect(sent[0].url.href).toBe('https://identitytoolkit.googleapis.com/v1/accounts:lookup')
    expect(sent[0].init.headers.authorization).toBe('Bearer adc-token')
    expect(body()).toEqual({ localId: ['uid-ada'], targetProjectId: 'genoacms', tenantId: 'cms-tenant' })
  })

  it('GCP.SIGNIN-10: returns null for no entry, a disabled entry and an entry without an email', async () => {
    for (const users of [undefined, [], [{ localId: 'uid-ada', email: 'ada@example.com', disabled: true }], [{ localId: 'uid-ada' }]]) {
      reply = json(200, users === undefined ? {} : { users })
      expect(await provider().getIdentity('uid-ada')).toBeNull()
    }
  })

  it('GCP.SIGNIN-10: any other outcome throws as a provider failure', async () => {
    reply = toolkitError(403, 'CONFIGURATION_NOT_FOUND')

    await expect(provider().getIdentity('uid-ada')).rejects.toThrow('authentication/provider-failed: 403 CONFIGURATION_NOT_FOUND')
  })

  it('GCP.SIGNIN-10, GCP.SIGNIN-7: a 200 without a usable body is a provider failure', async () => {
    const malformed = [
      text(200, '<html>OK</html>'),
      json(200, null),
      json(200, []),
      json(200, { users: {} }),
      json(200, { users: [{ email: 'ada@example.com' }] }),
      json(200, { users: [{ localId: '', email: 'ada@example.com' }] })
    ]
    for (const answer of malformed) {
      reply = answer
      expect(await outcome(provider().getIdentity('uid-ada'))).toBe('authentication/provider-failed: 200 malformed response')
    }
    for (const answer of [json(200, {}), json(200, { users: [] })]) {
      reply = answer
      expect(await outcome(provider().getIdentity('uid-ada'))).toEqual({ resolved: null })
    }
  })

  it('GCP.SIGNIN-10, GCP.SIGNIN-7: a failed lookup never returns null', async () => {
    const cases: Array<[() => void, string]> = [
      [() => { reply = toolkitError(400, 'INVALID_ID_TOKEN') }, 'authentication/provider-failed: 400 INVALID_ID_TOKEN'],
      [() => { reply = toolkitError(404, 'NOT_FOUND') }, 'authentication/provider-failed: 404 NOT_FOUND'],
      [() => { reply = async () => { throw new TypeError('fetch failed') } }, 'authentication/provider-failed: network fetch failed'],
      [() => { auth.token = new Error('Could not load the default credentials') }, 'authentication/provider-failed: network Could not load the default credentials']
    ]
    for (const [arrange, message] of cases) {
      sent = []
      arrange()
      expect(await outcome(provider().getIdentity('uid-ada'))).toBe(message)
      expect(sent.length).toBeLessThanOrEqual(1)
    }
  })

  it('GCP.SIGNIN-10, GCP.SIGNIN-7: a 5xx lookup is a provider failure with its status, sent once', async () => {
    reply = toolkitError(503, 'UNAVAILABLE')

    expect(await outcome(provider().getIdentity('uid-ada'))).toBe('authentication/provider-failed: 503 UNAVAILABLE')
    expect(sent).toHaveLength(1)
  })

  it('GCP.SIGNIN-10: the lookup has the 10-second limit and the JSON content type', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    reply = json(200, { users: [] })
    await provider().getIdentity('uid-ada')

    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(new Headers(sent[0].init.headers).get('content-type')).toBe('application/json')
  })

  it('GCP.SIGNIN-10, GCP.SIGNIN-7: a null users, a null entry, or a disabled entry without localId is malformed', async () => {
    for (const answer of [json(200, { users: null }), json(200, { users: [null] }), json(200, { users: [{ disabled: true, email: 'ada@example.com' }] })]) {
      reply = answer
      expect(await outcome(provider().getIdentity('uid-ada'))).toBe('authentication/provider-failed: 200 malformed response')
    }
  })
})

describe('the authentication contract', () => {
  const failures: Array<[string, () => void]> = [
    ['a network error', () => { reply = async () => { throw new TypeError('fetch failed') } }],
    ['a timeout', () => { reply = async () => { throw timeoutError() } }],
    ['a 5xx', () => { reply = toolkitError(503, 'UNAVAILABLE') }],
    ['a refusal', () => { reply = toolkitError(403, 'PERMISSION_DENIED') }],
    ['a misconfiguration', () => { reply = toolkitError(400, 'CONFIGURATION_NOT_FOUND') }],
    ['a malformed answer', () => { reply = text(200, '<html>OK</html>') }],
    ['an ADC token that cannot be obtained', () => { auth.token = new Error('Could not load the default credentials') }]
  ]

  const failureOf = async (promise: Promise<unknown>): Promise<unknown> =>
    await promise.then(value => ({ resolved: value }), (error: unknown) => error)

  it('CONTRACT.SIGNIN-3: authenticate throws an Error starting with authentication/ when its service fails, never a Rejection', async () => {
    for (const [name, arrange] of failures) {
      auth.token = 'adc-token'
      arrange()
      const failure = await failureOf(signIn(provider(), 'ada@example.com', 'lovelace'))
      expect(failure, name).toBeInstanceOf(Error)
      expect((failure as Error).message, name).toMatch(/^authentication\//)
    }
  })

  it('CONTRACT.SIGNIN-3: getIdentity throws an Error starting with authentication/ when its service fails, never null', async () => {
    for (const [name, arrange] of failures) {
      auth.token = 'adc-token'
      arrange()
      const failure = await failureOf(provider().getIdentity('uid-ada'))
      expect(failure, name).toBeInstanceOf(Error)
      expect((failure as Error).message, name).toMatch(/^authentication\//)
    }
  })
})

describe('the cases GCP.S-13 found untested', () => {
  const statuses = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index)

  it('GCP.SIGNIN-10, GCP.SIGNIN-7: any non-200 lookup status throws and is sent once', async () => {
    for (const status of statuses(400, 599)) {
      sent = []
      reply = toolkitError(status, 'FAILURE')
      expect(await outcome(provider().getIdentity('uid-ada'))).toBe(`authentication/provider-failed: ${status} FAILURE`)
      expect(sent).toHaveLength(1)
    }
  })

  it('GCP.SIGNIN-2, GCP.SIGNIN-7: any sign-in status other than the mapped ones is sent once', async () => {
    const answers: Array<[number, string]> = [[400, 'OPERATION_NOT_ALLOWED'], ...statuses(401, 599).map((status): [number, string] => [status, 'FAILURE'])]
    for (const [status, message] of answers) {
      sent = []
      reply = toolkitError(status, message)
      expect(await outcome(signIn(provider({ apiKey: 'k' }), 'ada@example.com', 'lovelace'))).toBe(`authentication/provider-failed: ${status} ${message}`)
      expect(sent).toHaveLength(1)
    }
  })

  it('GCP.SIGNIN-2, GCP.SIGNIN-10: the tenant is sent on both calls, with and without an API key', async () => {
    for (const apiKey of ['api-key', undefined]) {
      sent = []
      const tenantProvider = provider(apiKey === undefined ? { tenantId: 'cms-tenant' } : { tenantId: 'cms-tenant', apiKey })
      reply = json(200, { localId: 'uid-ada', email: 'ada@example.com', idToken: 'id-token', refreshToken: 'refresh-token' })
      await signIn(tenantProvider, 'ada@example.com', 'lovelace')
      reply = json(200, { users: [{ localId: 'uid-ada', email: 'ada@example.com' }] })
      await tenantProvider.getIdentity('uid-ada')

      expect(sent).toHaveLength(2)
      expect(body(0).tenantId).toBe('cms-tenant')
      expect(body(1).tenantId).toBe('cms-tenant')
    }
  })

  it('GCP.SIGNIN-2: the password is sent exactly as given', async () => {
    await signIn(provider(), 'ada@example.com', '  pass word\t')

    expect(body().password).toBe('  pass word\t')
  })

  it('GCP.SIGNIN-6, GCP.SIGNIN-7: only a 400 with TOO_MANY_ATTEMPTS_TRY_LATER is throttled', async () => {
    const cases: Array<[() => Promise<Response>, string]> = [
      [toolkitError(429, 'RESOURCE_EXHAUSTED'), 'authentication/provider-failed: 429 RESOURCE_EXHAUSTED'],
      [toolkitError(503, 'TOO_MANY_ATTEMPTS_TRY_LATER'), 'authentication/provider-failed: 503 TOO_MANY_ATTEMPTS_TRY_LATER']
    ]
    for (const [answer, message] of cases) {
      reply = answer
      expect(await outcome(signIn(provider(), 'ada@example.com', 'lovelace'))).toBe(message)
    }
  })
})
