import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import type { Cookies } from '@sveltejs/kit'
import { memory } from '#lib/script/testing/memoryStorage.js'

const COOKIE_NAME = 'session'
const PENDING_PREFIX = '.genoacms/security/sign-in/pending-'

const configured = vi.hoisted(() => ({ adapters: {} as Record<string, unknown> }))
const storage = vi.hoisted(() => ({ unreadable: undefined as string | undefined }))

vi.mock('#lib/script/host.server.js', () => ({
  host: {
    get cookieName () { return COOKIE_NAME },
    get authenticationProviderKeys () { return Object.keys(configured.adapters) },
    get authenticationProviderLabels () {
      return Object.fromEntries(Object.keys(configured.adapters).map(key => [key, key[0].toUpperCase() + key.slice(1)]))
    },
    authentication: async (key: string) => {
      const adapter = configured.adapters[key]
      if (adapter === undefined) throw new Error(`provider/not-found: ${key}`)
      if (adapter instanceof Error) throw adapter
      return adapter
    },
    defaultBucket: 'genoacms-tests',
    buckets: ['genoacms-tests'],
    logging: async () => undefined
  }
}))
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  type Reference = Parameters<typeof memoryProviders.getObject>[0]
  return {
    ...memoryProviders,
    getObject: async (reference: Reference) => {
      if (storage.unreadable !== undefined && reference.name.startsWith(storage.unreadable)) throw new Error('storage/outage')
      return await memoryProviders.getObject(reference)
    }
  }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const loginPageModule: string = './loginPage.server'
const pendingModule: string = './pendingSignIn.server'

const field = (name: string, type: string) => ({ name, label: name, type })
const option = (id: string, ...fields: Array<ReturnType<typeof field>>) => ({ id, label: id, step: { kind: 'form', fields } })

const PASSWORD_OPTION = option('password', field('email', 'email'), field('password', 'password'))
const CODE_OPTION = option('code', field('code', 'code'))
const BACKUP_OPTION = option('backup', field('backup', 'text'))

const offering = (...signIn: unknown[]) => ({ signIn, respond: async () => ({ rejected: 'credentials' }), getIdentity: async () => null })

function cookieJar (initial: Record<string, string> = {}) {
  const jar = new Map(Object.entries(initial))
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => { jar.set(name, value) },
    delete: (name: string) => { jar.delete(name) }
  } as unknown as Cookies
  return { cookies, jar }
}

interface Shown { kind: string, entries: Array<Record<string, string>>, named: string | null, options: unknown[], open: string, pending: string }

async function shown (cookies: Cookies, address = '/login'): Promise<Shown> {
  const { loginPage } = await import(/* @vite-ignore */ loginPageModule)
  return await loginPage(cookies, new URL(address, 'http://localhost'))
}

const unknownToken = (): string => randomBytes(32).toString('base64url')
const hashOf = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex')

async function pendingCookie (state = 'state-1'): Promise<ReturnType<typeof cookieJar> & { token: string }> {
  const { keepPending } = await import(/* @vite-ignore */ pendingModule)
  const token: string = await keepPending({
    provider: 'good',
    identifier: 'ada@example.com',
    passwordAccepted: true,
    challenge: { options: [CODE_OPTION, BACKUP_OPTION], state },
    expiresAt: Date.now() + 600_000
  })
  return { ...cookieJar({ [COOKIE_NAME]: token }), token }
}

let lines: string[]

beforeEach(() => {
  configured.adapters = { good: offering(PASSWORD_OPTION) }
  storage.unreadable = undefined
  memory.clear()
  lines = []
  for (const channel of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, channel).mockImplementation((...parts: unknown[]) => { lines.push(parts.map(String).join(' ')) })
  }
})

afterEach(() => { vi.restoreAllMocks() })

describe('the first screen', () => {
  it('CONTRACT.SIGNIN-15: the page offers every provider that can be constructed', async () => {
    configured.adapters = {
      broken: new Error('provider/secret-unavailable: broken'),
      invalid: offering(),
      good: offering(PASSWORD_OPTION)
    }

    const page = await shown(cookieJar().cookies)

    expect(page.kind).toBe('first-screen')
    expect(page.entries).toMatchObject([
      { provider: 'good', option: 'password', name: 'Good', address: '/login?provider=good&option=password', step: PASSWORD_OPTION.step }
    ])
    expect([...lines].sort()).toEqual([
      '[genoacms:auth] provider broken is not offered: provider/secret-unavailable: broken',
      '[genoacms:auth] provider invalid is not offered: authentication/invalid-first-screen'
    ])
  })

  it('CONTRACT.SIGNIN-15: without an entry signing in is unavailable', async () => {
    configured.adapters = { broken: new Error('provider/secret-unavailable: broken'), invalid: offering() }

    expect(await shown(cookieJar().cookies)).toEqual({ kind: 'unavailable' })
  })

  it('CONTRACT.SIGNIN-15: the address names the open entry', async () => {
    configured.adapters = { staff: offering(PASSWORD_OPTION), guest: offering(PASSWORD_OPTION) }
    const { entries } = await shown(cookieJar().cookies)
    expect(entries.map(entry => entry.provider)).toEqual(['staff', 'guest'])
    const second = entries[1].address

    expect((await shown(cookieJar().cookies, second)).named).toBe(second)
    expect((await shown(cookieJar().cookies, '/login?provider=nobody&option=password')).named).toBeNull()
  })
})

describe('the step of a pending sign-in', () => {
  it('CONTRACT.SIGNIN-16: a pending sign-in shows its step, whatever provider the address names', async () => {
    configured.adapters = { good: offering(PASSWORD_OPTION), other: offering(PASSWORD_OPTION) }
    const { cookies, token } = await pendingCookie()
    const step = { kind: 'next-step', options: [CODE_OPTION, BACKUP_OPTION], pending: hashOf(token) }

    expect(await shown(cookies, '/login?provider=other')).toEqual({ ...step, open: 'code' })
    expect(await shown(cookies, '/login?option=backup')).toEqual({ ...step, open: 'backup' })
    expect(await shown(cookies, '/login?option=unknown')).toEqual({ ...step, open: 'code' })
  })

  it('CONTRACT.SIGNIN-16: what the page gets holds no state', async () => {
    const { cookies } = await pendingCookie('recognizable-state')

    const page = await shown(cookies)

    expect(page.kind).toBe('next-step')
    expect(JSON.stringify(page)).not.toContain('recognizable-state')
  })

  it('CONTRACT.SIGNIN-16: a token that names nothing is dropped without a message', async () => {
    const { cookies, jar } = cookieJar({ [COOKIE_NAME]: unknownToken() })

    const page = await shown(cookies)

    expect(page).toEqual({ kind: 'first-screen', entries: expect.any(Array), named: null })
    expect(page.entries).toHaveLength(1)
    expect(jar.size).toBe(0)
  })

  it('CONTRACT.SIGNIN-16: a storage that cannot be read makes signing in unavailable', async () => {
    const token = unknownToken()
    const { cookies, jar } = cookieJar({ [COOKIE_NAME]: token })
    storage.unreadable = PENDING_PREFIX

    expect(await shown(cookies)).toEqual({ kind: 'unavailable' })
    expect(jar.get(COOKIE_NAME)).toBe(token)
  })
})
