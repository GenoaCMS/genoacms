import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Cookies } from '@sveltejs/kit'

const signIn = vi.hoisted(() => ({ submitSignIn: vi.fn(), startAgain: vi.fn() }))
const loginPage = vi.hoisted(() => ({ loginPage: vi.fn() }))

vi.mock('#lib/script/auth/signIn.server.js', () => signIn)
vi.mock('#lib/script/auth/loginPage.server.js', () => loginPage)

const SIGNED_IN = { email: 'ada@example.com' }
const ADDRESS = 'http://localhost/login'

type Handler = (event: unknown) => Promise<unknown>

interface Route { load: Handler, actions: Record<'submit' | 'restart', Handler> }

async function route (): Promise<Route> {
  return await import('./+page.server.js') as unknown as Route
}

function untouchedCookies () {
  return { get: vi.fn(() => 'session-cookie'), set: vi.fn(), delete: vi.fn(), getAll: vi.fn(() => []), serialize: vi.fn(() => '') }
}

function formEvent (locals: Record<string, unknown>, cookies: Cookies, search: string) {
  const body = new FormData()
  body.set('field.email', 'ada@example.com')
  body.set('field.password', 'correct horse')
  const url = new URL(`${ADDRESS}${search}`)
  return { locals, cookies, url, request: new Request(url, { method: 'POST', body }), getClientAddress: () => '127.0.0.1' }
}

const submission = (locals: Record<string, unknown>, cookies: Cookies) =>
  formEvent(locals, cookies, '?/submit&provider=primary&option=password')

async function answerOf (run: () => Promise<unknown>): Promise<unknown> {
  try {
    return await run()
  } catch (thrown) {
    return thrown
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('the login route', () => {
  it('CONTRACT.SIGNIN-5: a signed-in user is redirected, and nothing they submit is processed', async () => {
    const { load, actions } = await route()
    const cookies = untouchedCookies()
    const jar = cookies as unknown as Cookies
    const locals = { user: SIGNED_IN }
    const toDashboard = { status: 303, location: '/dashboard' }

    expect(await answerOf(() => load({ locals, cookies: jar, url: new URL(ADDRESS) }))).toMatchObject(toDashboard)
    expect(await answerOf(() => actions.submit(submission(locals, jar)))).toMatchObject(toDashboard)
    expect(await answerOf(() => actions.restart(formEvent(locals, jar, '?/restart')))).toMatchObject(toDashboard)

    expect(signIn.submitSignIn).not.toHaveBeenCalled()
    expect(signIn.startAgain).not.toHaveBeenCalled()
    expect(loginPage.loginPage).not.toHaveBeenCalled()
    expect(cookies.set).not.toHaveBeenCalled()
    expect(cookies.delete).not.toHaveBeenCalled()
  })

  it('CONTRACT.SIGNIN-16: starting again ends the sign-in and shows the first screen', async () => {
    const { actions } = await route()
    const cookies = untouchedCookies() as unknown as Cookies

    expect(await answerOf(() => actions.restart(formEvent({}, cookies, '?/restart')))).toMatchObject({ status: 303, location: '/login' })

    expect(signIn.startAgain).toHaveBeenCalledExactlyOnceWith(cookies)
    expect(signIn.submitSignIn).not.toHaveBeenCalled()
  })

  it('CONTRACT.SIGNIN-5: each outcome has its answer', async () => {
    const { actions } = await route()
    const submit = async (outcome: Record<string, unknown>) => {
      signIn.submitSignIn.mockResolvedValueOnce(outcome)
      return await answerOf(() => actions.submit(submission({}, untouchedCookies() as unknown as Cookies)))
    }
    const kept = { email: 'ada@example.com' }

    expect(await submit({ outcome: 'signed-in' })).toMatchObject({ status: 303, location: '/dashboard' })
    expect(await submit({ outcome: 'next-step' })).toMatchObject({ status: 303, location: '/login' })
    expect(await submit({ outcome: 'failed', failure: 'invalid-credentials', kept }))
      .toMatchObject({ status: 400, data: { reason: 'invalid-credentials', kept } })
  })
})
