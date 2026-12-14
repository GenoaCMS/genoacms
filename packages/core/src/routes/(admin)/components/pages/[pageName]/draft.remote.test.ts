import { describe, it, expect, vi, beforeEach } from 'vitest'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import { attribute, header, node, pageEntry, storePublishedComponent, storePage, entryPath } from '#lib/script/testing/components.js'
import { principal, type Parsed } from '#lib/script/testing/requests.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'

const request = vi.hoisted(() => ({ locals: {} as Record<string, unknown> }))

vi.mock('$app/server', () => ({
  command: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'command' } }),
  getRequestEvent: () => request
}))
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const savedPageDraft = async (page: unknown): Promise<Parsed> => {
  const path = './draft.remote'
  const remote = await import(/* @vite-ignore */ path)
  return await remote.savedPageDraft(page)
}

const linky = header('1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', 'Linky', [attribute.link('l', 'link')])
const strict = header('7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e', 'Strict', [attribute.components('slot-uid', 'slot', undefined, { minItems: 1 })])

const storageMessageFor = async (name: string): Promise<string> =>
  await memoryProviders.getObject({ bucket: memory.bucket, name: entryPath(name) })
    .then(() => '', (cause: Error) => cause.message)

beforeEach(() => {
  memory.clear()
  storePublishedComponent(linky)
  storePublishedComponent(strict)
  storePage(pageEntry('home', 'n1', [node('n1', linky)]))
  request.locals = { auth: principal(['pages:read']) }
})

describe('the savedPageDraft command', () => {
  it.fails('DRF-1: a draft of a stored page is answered', async () => {
    const answer = await savedPageDraft('home')

    expect(answer).toMatchObject({
      ok: true,
      draft: { envelope: { type: 'genoacms.pageDraft.v1', payload: { name: 'home' } }, built: false }
    })
  })

  it.fails('DRF-1: an absent page is refused by name', async () => {
    expect(await savedPageDraft('ghost')).toEqual({ ok: false, reason: 'No page named "ghost"' })
  })

  it.fails('DRF-1: a failure of building is answered with its message', async () => {
    storePage(pageEntry('constrained', 'root', [node('root', strict)]))

    expect(await savedPageDraft('constrained'))
      .toEqual({ ok: false, reason: 'pages/slot-under-minimum: root: slot-uid needs at least 1 items' })
  })

  it.fails('DRF-1: a link to a page without an entry is answered with its message', async () => {
    storePage(pageEntry('home', 'n1', [node('n1', linky, { l: [{ isExternal: false, pageName: 'nowhere' }] })]))

    expect(await savedPageDraft('home')).toEqual({ ok: false, reason: await storageMessageFor('nowhere') })
  })

  it.fails('DRF-1: only a page name is accepted', async () => {
    for (const argument of ['', 42, { page: 'home' }]) {
      await expect(savedPageDraft(argument), JSON.stringify(argument))
        .rejects.toMatchObject({ status: 400, body: { message: 'pages/invalid-page' } })
    }
  })

  it.fails('DRF-1, PGE-10: a denial propagates', async () => {
    request.locals = { auth: principal(['components:read']) }

    await expect(savedPageDraft('home')).rejects.toBeInstanceOf(PermissionDeniedError)
  })
})
