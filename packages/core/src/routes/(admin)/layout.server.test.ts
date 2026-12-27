import { describe, it, expect } from 'vitest'
import { isHttpError, isRedirect } from '@sveltejs/kit'
import { principal } from '#lib/script/testing/requests.js'
import { load } from './+layout.server'

const USER = { sub: 'u1', provider: 'array' }

type Load = (event: { locals: App.Locals }) => Promise<unknown>
const loadWith = async (locals: App.Locals): Promise<unknown> => await (load as unknown as Load)({ locals })

async function thrownBy (run: Promise<unknown>): Promise<unknown> {
  return await run.then(() => { throw new Error('nothing was thrown') }, (thrown: unknown) => thrown)
}

describe('the admin area', () => {
  it('CONTRACT.SIGNIN-12: a request without a session goes to the start page', async () => {
    const thrown = await thrownBy(loadWith({}))

    expect(isRedirect(thrown) && [thrown.status, thrown.location]).toEqual([303, '/'])
  })

  it('ACCESS.CHECK-2: every page answers 503 while the permissions cannot be read', async () => {
    const thrown = await thrownBy(loadWith({ user: USER, authUnavailable: true }))

    expect(isHttpError(thrown) && [thrown.status, thrown.body.message]).toEqual([503, 'Your permissions cannot be read right now. Try again in a moment.'])
  })

  it('ACCESS.CHECK-2: a principal nobody knows still gets the page, without grants', async () => {
    expect(await loadWith({ user: USER })).toEqual({ user: USER, grants: [] })
  })

  it('ACCESS.CHECK-4: a known principal gets its grants', async () => {
    const auth = principal(['compositions:read'])

    expect(await loadWith({ user: USER, auth })).toEqual({ user: USER, grants: auth.grants })
  })
})
