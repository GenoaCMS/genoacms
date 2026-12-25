import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Cookies } from '@sveltejs/kit'
import { memory, type memoryProviders as MemoryProviders, type refuseStorage as RefuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, passkeySigned, testAddChallengeOf } from '#lib/script/testing/keyManifests.js'
import { softwarePasskey } from '#lib/script/testing/softwarePasskey.js'
import { toBase64 } from '#lib/script/signing/envelope.js'
import { createAuthContext, withRequestIdentity } from '#lib/script/authorization/context.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import type { Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

const COOKIE_NAME = '__session'
const ORIGIN = 'https://cms.example.com'
const MINUTE_MS = 60_000

const configured = vi.hoisted(() => ({ passkeys: undefined as undefined | { origin: string } }))

const mockedStorage = vi.hoisted(() => ({
  refuse: undefined as unknown as typeof RefuseStorage,
  providers: undefined as unknown as typeof MemoryProviders
}))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const replaced: Record<PropertyKey, () => unknown> = {
    passkeys: () => configured.passkeys,
    authorization: () => ({ roles: {}, assignments: {} }),
    logging: () => async () => undefined
  }
  return {
    host: new Proxy(host, {
      get: (target, key) => Object.hasOwn(replaced, key) ? replaced[key]() : Reflect.get(target, key)
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { spyableProviders, refuseStorage, memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  mockedStorage.refuse = refuseStorage
  mockedStorage.providers = memoryProviders
  return spyableProviders
})
const secrets = vi.hoisted(() => ({ unreadable: undefined as string | undefined }))

vi.mock('#lib/script/secrets/providers.server.js', async () => {
  const { memorySecretsProviders } = await import('#lib/script/testing/memorySecrets.js')
  return {
    ...memorySecretsProviders,
    getSecret: async (key: string) => {
      if (key === secrets.unreadable) throw new Error('secrets unreachable')
      return await memorySecretsProviders.getSecret(key)
    }
  }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testPolicyReaders)

const PATH = '.genoacms/security/passkeys.json'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'
const SESSIONS = '.genoacms/security/sessions/'
const LOGIN = { status: 303, location: '/login?provider=passkey' }

const passkey = (id: string, name: string) => ({ id, publicKey: 'cHVibGljLWtleQ', name, addedAt: 1_000 })
const LAPTOP = passkey('YWRhLWxhcHRvcA', 'Laptop')
const PHONE = passkey('YWRhLXBob25l', 'Phone')

type Handler = (event: unknown) => Promise<unknown>

interface Route { load: Handler, actions: Record<'add' | 'remove' | 'signInAgain', Handler> }

const routeModulePath: string = './+page.server'
const authModulePath: string = '#lib/script/auth/auth.server.js'
const sessionCookieModulePath: string = '#lib/script/auth/sessionCookie.js'

async function route (): Promise<Route> {
  return await import(/* @vite-ignore */ routeModulePath) as unknown as Route
}

async function storeState (): Promise<void> {
  const payload = { sequence: 1, endedAt: 0, people: { ada: { passkeys: [LAPTOP, PHONE] } } }
  memory.set(PATH, JSON.stringify(passkeySigned(payload as unknown as JsonValue)))
  memorySecrets.set(MARK, '1')
  const { writeUsersManifest } = await import('#lib/script/authorization/manifests.server.js')
  await writeUsersManifest([{ subject: 'passkey:ada', email: 'ada@example.com', roles: [] }])
}

interface Signed { cookies: Cookies, jar: Map<string, string> }

function cookieJar (): Signed {
  const jar = new Map<string, string>()
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => { jar.set(name, value) },
    delete: (name: string) => { jar.delete(name) }
  } as unknown as Cookies
  return { cookies, jar }
}

async function sessionOfAda (provider = 'passkey', age = 0): Promise<Signed> {
  const { openSession } = await import(/* @vite-ignore */ authModulePath)
  const signed = cookieJar()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - age })
  await openSession(signed.cookies, { subject: 'ada', email: 'ada@example.com' }, provider)
  vi.useRealTimers()
  return signed
}

async function addChallengeOfSession ({ jar }: Signed): Promise<string> {
  const { unpackSessionCookie } = await import(/* @vite-ignore */ sessionCookieModulePath)
  return testAddChallengeOf(unpackSessionCookie(jar.get(COOKIE_NAME)).familyId)
}

const newDevice = softwarePasskey()

async function newPasskeyFor (session: Signed): Promise<string> {
  const challenge = await addChallengeOfSession(session)
  const asked = { challenge, rpId: new URL(ORIGIN).hostname, origin: ORIGIN, subject: 'ada' }
  return JSON.stringify(newDevice.created(asked))
}

interface Visit { session: Signed, provider?: string, authorized?: boolean }

function localsOf ({ provider = 'passkey', authorized = true }: Visit) {
  const user = { sub: 'ada', email: 'ada@example.com', provider }
  if (!authorized) return { user }
  const auth = withRequestIdentity(createAuthContext(`${provider}:ada`, []), { email: user.email, address: '127.0.0.1' })
  return { user, auth }
}

function eventOf (visit: Visit, action: string, members: Record<string, string> = {}) {
  const body = new FormData()
  for (const [name, value] of Object.entries(members)) body.set(name, value)
  const url = new URL(`${ORIGIN}/configuration/passkeys?/${action}`)
  return {
    locals: localsOf(visit),
    cookies: visit.session.cookies,
    url,
    params: {},
    request: new Request(url, { method: 'POST', body }),
    getClientAddress: () => '127.0.0.1'
  }
}

async function load (visit: Visit): Promise<Parsed> {
  const { load } = await route()
  return await load(eventOf(visit, 'load'))
}

async function act (visit: Visit, action: 'add' | 'remove' | 'signInAgain', members: Record<string, string> = {}): Promise<Parsed> {
  const { actions } = await route()
  return await actions[action](eventOf(visit, action, members))
}

async function answerOf (run: () => Promise<unknown>): Promise<Parsed> {
  try {
    return await run()
  } catch (thrown) {
    return thrown
  }
}

const families = (): string[] => memory.names().filter(name => name.startsWith(SESSIONS))

async function everyAnswer (visit: Visit): Promise<Parsed[]> {
  return [
    await answerOf(() => load(visit)),
    await answerOf(() => act(visit, 'add')),
    await answerOf(() => act(visit, 'remove', { id: LAPTOP.id })),
    await answerOf(() => act(visit, 'signInAgain'))
  ]
}

let written: string[]

beforeEach(async () => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  secrets.unreadable = undefined
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  configured.passkeys = { origin: ORIGIN }
  written = captureConsole()
  await storeState()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the route of My passkeys', () => {
  const ABSENT: Array<{ name: string, provider: string, configured: boolean, authorized: boolean }> = [
    { name: 'a session of another provider', provider: 'array', configured: true, authorized: true },
    { name: 'a session of another provider whose person is not known', provider: 'array', configured: true, authorized: false },
    { name: 'a config without passkeys', provider: 'passkey', configured: false, authorized: true }
  ]

  it.each(ABSENT)('PASSKEYS.KEY-12: without a session of passkey the address does not exist: $name', async ({ provider, configured: present, authorized }) => {
    const session = await sessionOfAda(provider)
    if (!present) configured.passkeys = undefined
    const before = memory.text(PATH)

    const answers = await everyAnswer({ session, provider, authorized })

    for (const answer of answers) expect(answer).toMatchObject({ status: 404 })
    expect(memory.text(PATH)).toBe(before)
  })

  it('PASSKEYS.KEY-12, ACCESS.CHECK-2: a person who is not known any more gets nothing', async () => {
    const session = await sessionOfAda()
    const before = memory.text(PATH)

    const answers = await everyAnswer({ session, authorized: false })

    for (const answer of answers) expect(answer).toMatchObject({ status: 401 })
    expect(memory.text(PATH)).toBe(before)
  })

  it('PASSKEYS.KEY-12: the page needs no permission', async () => {
    const session = await sessionOfAda()

    const page = await load({ session })
    const added = await act({ session }, 'add', { name: 'Tablet', credential: await newPasskeyFor(session) })

    expect(page).toMatchObject({
      passkeys: [LAPTOP, PHONE].map(({ id, name, addedAt }) => ({ id, name, addedAt })),
      recent: true,
      options: { challenge: await addChallengeOfSession(session) }
    })
    expect(added).toBeUndefined()
    expect(memory.json(PATH).payload.people.ada.passkeys)
      .toEqual([LAPTOP, PHONE, expect.objectContaining({ id: newDevice.id, name: 'Tablet' })])
  })

  const REFUSED_ADDITIONS = [
    { name: 'an empty name', age: 0, members: { name: '' }, reason: 'invalid-name' },
    { name: 'an answer that is no JSON', age: 0, members: { credential: 'not json {' }, reason: 'not-accepted' },
    { name: 'an old session', age: 11 * MINUTE_MS, members: {}, reason: 'sign-in-again' }
  ]

  it.each(REFUSED_ADDITIONS)('PASSKEYS.KEY-12: the form gives the reason why a passkey was not added: $name', async ({ age, members, reason }) => {
    const session = await sessionOfAda('passkey', age)
    const submitted = { name: 'Tablet', credential: await newPasskeyFor(session), ...members }
    const before = memory.text(PATH)

    const answer = await act({ session }, 'add', submitted)

    expect(answer).toMatchObject({ status: 400, data: { reason } })
    expect(memory.text(PATH)).toBe(before)
  })

  async function expectSignedOut (session: Signed, action: () => Promise<unknown>): Promise<void> {
    expect(await answerOf(action)).toMatchObject(LOGIN)
    expect(session.jar.has(COOKIE_NAME)).toBe(false)
    expect(families()).toEqual([])
  }

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-11: removing signs the person out here too', async () => {
    const session = await sessionOfAda()

    await expectSignedOut(session, () => act({ session }, 'remove', { id: LAPTOP.id }))

    expect(memory.json(PATH).payload.people.ada.passkeys).toEqual([PHONE])
  })

  function expectStillSignedIn (session: Signed): void {
    expect(session.jar.has(COOKIE_NAME)).toBe(true)
    expect(families()).toHaveLength(1)
  }

  const OUTAGES = [
    { name: 'the document cannot be read', fail: () => { mockedStorage.refuse('getObject', PATH, 'storage unreachable') }, cause: 'storage unreachable' },
    { name: 'the mark cannot be read', fail: () => { secrets.unreadable = MARK }, cause: 'secrets unreachable' },
    { name: 'the session record cannot be read', fail: () => { mockedStorage.refuse('getObject', SESSIONS, 'storage unreachable') }, cause: 'storage unreachable' },
    { name: 'the document cannot be written', fail: () => { mockedStorage.refuse('uploadObject', PATH, 'storage unreachable') }, cause: 'storage unreachable' }
  ]

  it.each(OUTAGES)('PASSKEYS.KEY-3, PASSKEYS.KEY-11: during an outage removing says that passkeys are unavailable: $name', async ({ fail, cause }) => {
    const session = await sessionOfAda()
    const before = memory.text(PATH)
    fail()

    const answer = await answerOf(() => act({ session }, 'remove', { id: LAPTOP.id }))

    expect(answer.status).toBe(409)
    expect(answer.data).toStrictEqual({ reason: 'passkeys/unavailable' })
    expect(written).toContainEqual(expect.stringMatching(new RegExp(`^\\[genoacms:passkeys\\] the action failed: .*${cause}`)))
    expectStillSignedIn(session)
    expect(memory.text(PATH)).toBe(before)
  })

  const onlyLaptop = (): void => {
    const payload = { sequence: 1, endedAt: 0, people: { ada: { passkeys: [LAPTOP] } } }
    memory.set(PATH, JSON.stringify(passkeySigned(payload as unknown as JsonValue)))
  }

  function keepOutrunningWrites (): void {
    const providers = mockedStorage.providers
    const real = providers.uploadObject
    vi.spyOn(providers, 'uploadObject').mockImplementation(async (reference, data, options) => {
      if (reference.name === PATH) memory.set(PATH, memory.text(PATH) as string)
      await real(reference, data, options)
    })
  }

  const MINUTES_11 = 11 * MINUTE_MS

  it.each([
    { name: 'a damaged document', age: 0, arrange: () => { memory.set(PATH, 'not json {') }, id: LAPTOP.id, reason: 'passkeys/damaged: not JSON' },
    { name: 'the only passkey', age: 0, arrange: onlyLaptop, id: LAPTOP.id, reason: 'passkeys/last-passkey' },
    { name: 'one that is gone', age: 0, arrange: () => {}, id: 'Z29uZQ', reason: 'passkeys/not-found' },
    { name: 'an old session', age: MINUTES_11, arrange: () => {}, id: LAPTOP.id, reason: 'passkeys/sign-in-again' },
    { name: 'a document that stays busy', age: 0, arrange: keepOutrunningWrites, id: LAPTOP.id, reason: 'passkeys/busy' }
  ])('PASSKEYS.KEY-3, PASSKEYS.KEY-11: a refused removal keeps its reason: $name', async ({ age, arrange, id, reason }) => {
    const session = await sessionOfAda('passkey', age)
    arrange()
    const before = memory.text(PATH)

    const answer = await answerOf(() => act({ session }, 'remove', { id }))

    expect(answer).toMatchObject({ status: 409, data: { reason } })
    expectStillSignedIn(session)
    expect(memory.text(PATH)).toBe(before)
  })

  it('PASSKEYS.KEY-3, PASSKEYS.KEY-12: adding says that passkeys are unavailable while the session record cannot be read', async () => {
    const session = await sessionOfAda()
    const submitted = { name: 'Tablet', credential: await newPasskeyFor(session) }
    const before = memory.text(PATH)
    mockedStorage.refuse('getObject', SESSIONS, 'storage unreachable')

    const answer = await answerOf(() => act({ session }, 'add', submitted))

    expect(answer).toMatchObject({ status: 400 })
    expect(answer.data).toStrictEqual({ reason: 'unavailable' })
    expect(written).toContainEqual(expect.stringMatching(/^\[genoacms:passkeys\] .*storage unreachable/))
    expect(written.join('\n')).not.toContain('Tablet')
    expect(memory.text(PATH)).toBe(before)
  })

  it('PASSKEYS.KEY-13: signing in again leaves the session', async () => {
    const session = await sessionOfAda('passkey', 11 * MINUTE_MS)
    expect(await load({ session })).toMatchObject({ recent: false })
    const before = memory.text(PATH)

    await expectSignedOut(session, () => act({ session }, 'signInAgain'))

    expect(memory.text(PATH)).toBe(before)
  })

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-3: while the passkeys cannot be read the page says so', async () => {
    const session = await sessionOfAda()
    memory.set(PATH, 'not json {')

    expect(await load({ session })).toEqual({ unavailable: true })

    expect(written.join('\n')).toContain('passkeys/damaged')
  })

  it('PASSKEYS.KEY-12, PASSKEYS.KEY-3: while the session record cannot be read the page says so', async () => {
    const session = await sessionOfAda()
    mockedStorage.refuse('getObject', SESSIONS, 'storage unreachable')

    expect(await load({ session })).toEqual({ unavailable: true })

    expect(written.join('\n')).toContain('storage unreachable')
  })
})
