import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { attribute, header } from '#lib/script/testing/components.js'
import { headerHistoryPath, storeComponent, storePublication } from '#lib/script/testing/componentStorage.js'
import { principal, runAction, type Parsed } from '#lib/script/testing/requests.js'

const { request, touched } = vi.hoisted(() => ({ request: { locals: {} as Record<string, unknown> }, touched: [] as string[] }))

vi.mock('$app/server', () => ({
  command: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'command' } }),
  form: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'form' } }),
  query: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'query' } }),
  getRequestEvent: () => request
}))
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  const recording = ([method, run]: [string, unknown]): [string, unknown] => [method, async (...args: Parsed[]) => {
    touched.push(args[0].name)
    return await (run as (...args: Parsed[]) => Promise<unknown>)(...args)
  }]
  return Object.fromEntries(Object.entries(memoryProviders).map(recording))
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const registrarOne = await import('../../../routes/(admin)/components/registrar/[componentId]/+page.server')
const { updateComponent } = await import('../../../routes/(admin)/components/registrar/[componentId]/update.remote')
const { deleteUserComponentByReference } = await import('./registration.server')
const { deleteComponentHeader, getComponentHeader, uploadComponentHeader, uploadComponentHeaderHistory } = await import('./componentHeader/io.server')
const { deleteComponentDefinition, getComponentDefiniton, uploadComponentDefinition, uploadComponentDefinitionHistory } = await import('./editor/io')
const { openUserComponentSource, saveUserComponentBody } = await import('./editor/user.server')
const { deleteComponentPublications, getPublishedComponent, readPublicationEnvelope, uploadPublication, uploadPublishedComponent } = await import('./publication/io.server')
const { publishUserComponent } = await import('./publication/user.server')

const everything = principal(['*'])
const card = header('3c1d7c52-6f4e-4f47-9d0e-1a2b3c4d5e6f', 'Card', [attribute.string('heading', 'heading')])

const PLANTED = 'public/planted'
const planted = (uid: string, type: string): Parsed => ({ ...header(uid, 'Planted', []), type })
const BAIT = [
  '.genoacms/security/roles.json',
  '.genoacms/security/sessions/one.json',
  '.genoacms/components/headers/nested/other.json',
  'public/planted/data.json'
]

const FOREIGN = [
  { name: 'climbs to a planted header', id: `../../../${PLANTED}` },
  { name: 'climbs to the security folder', id: '../../security' },
  { name: 'climbs to the roles', id: '../../security/roles' },
  { name: 'climbs from a real one', id: `${card.uid}/../../../../${PLANTED}` },
  { name: 'goes down a folder', id: 'nested/other' },
  { name: 'is the folder itself', id: '.' },
  { name: 'is the folder above', id: '..' },
  { name: 'is empty', id: '' },
  { name: 'is followed by a line break', id: `${card.uid}\n` },
  { name: 'has a space', id: 'a b' },
  { name: 'has a backslash', id: 'a\\b' },
  { name: 'has a colon', id: 'a:b' },
  { name: 'has a letter outside ASCII', id: 'café' },
  { name: 'is not given', id: undefined as unknown as string }
]

const everyObject = (): Array<[string, string | undefined]> => memory.names().sort().map(name => [name, memory.text(name)])
const call = async (run: unknown, argument: unknown): Promise<unknown> => await (run as (argument: unknown) => Promise<unknown>)(argument)

beforeEach(() => {
  memory.clear()
  request.locals = { auth: everything }
  storeComponent(card)
  storePublication(card.uid)
  memory.set(headerHistoryPath(card.uid), '[{"history":"1","future":"2"},[],[]]')
  for (const name of BAIT) memory.set(name, '{}')
  touched.length = 0
})

describe('a component identifier that is no name of its own', () => {
  it.each(['dynamic', 'prebuilt'])('COMPONENTS.CATALOG-16: a planted %s header is not deleted, nor what it names', async (type) => {
    memory.set(`${PLANTED}.json`, JSON.stringify(planted('../../security', type)))
    const before = everyObject()

    await expect(deleteUserComponentByReference(everything, `../../../${PLANTED}`)).rejects.toThrow('components/no-such-component')

    expect(everyObject()).toEqual(before)
  })

  it('COMPONENTS.CATALOG-16: a planted header is not published, so that nothing is written where it says', async () => {
    memory.set(`${PLANTED}.json`, JSON.stringify(planted('../../security/roles', 'prebuilt')))
    const before = everyObject()

    await expect(publishUserComponent(everything, { componentId: `../../../${PLANTED}`, note: 'note' })).rejects.toThrow('components/no-such-component')

    expect(everyObject()).toEqual(before)
  })

  it('COMPONENTS.CATALOG-16: a planted header is not changed', async () => {
    const uid = `../../../${PLANTED}`
    memory.set(`${PLANTED}.json`, JSON.stringify(planted(uid, 'prebuilt')))
    const before = everyObject()

    expect(await call(updateComponent, { header: { ...planted(uid, 'prebuilt'), name: 'Renamed' }, version: memory.versionOf(`${PLANTED}.json`) }))
      .toEqual({ status: 'fail', text: `components/no-such-component: ${uid} does not exist.` })

    expect(everyObject()).toEqual(before)
  })

  it('COMPONENTS.CATALOG-16: the composition of a planted header is not found', async () => {
    memory.set(`${PLANTED}.json`, JSON.stringify(planted('x', 'prebuilt')))
    const event = { locals: { auth: everything }, params: { componentId: `../../../${PLANTED}` } }

    await expect((registrarOne.load as (event: unknown) => Promise<unknown>)(event)).rejects.toMatchObject({ status: 404 })
  })

  it.each(FOREIGN)('COMPONENTS.CATALOG-16: one that $name reads as absent, and no object is asked for', async ({ id }) => {
    memory.set(`${PLANTED}.json`, JSON.stringify(planted('x', 'prebuilt')))

    expect(await getComponentHeader(id)).toBeNull()
    expect(await getPublishedComponent(id)).toBeNull()
    expect(await readPublicationEnvelope(id, 'one')).toBeNull()
    expect(await readPublicationEnvelope(card.uid, id)).toBeNull()
    await expect(getComponentDefiniton(id)).rejects.toMatchObject({ name: 'ObjectNotFoundError' })
    await expect(openUserComponentSource(everything, id)).rejects.toThrow('components/no-such-component')
    expect(touched).toEqual([])
  })

  it.each(FOREIGN)('COMPONENTS.CATALOG-16: one that $name writes and deletes nothing', async ({ id }) => {
    const before = everyObject()

    await Promise.allSettled([
      deleteComponentHeader(id),
      uploadComponentHeaderHistory(id, { history: [], future: [] }),
      uploadComponentDefinitionHistory(id, { history: [], future: [] }),
      uploadPublication({ payload: { uid: id, publicationId: 'one' } } as never),
      uploadPublication({ payload: { uid: card.uid, publicationId: id } } as never),
      uploadPublishedComponent({ uid: id } as never),
      deleteComponentPublications(id),
      deleteComponentDefinition(id),
      uploadComponentHeader({ ...card, uid: id } as never),
      uploadComponentDefinition({ uid: id, language: 'typescript', targets: { 'web-esmodule': { body: '', publishedBody: '', publishedSignature: '' } } }),
      saveUserComponentBody(everything, id, 'web-esmodule', 'return 1', '1')
    ])

    expect(touched).toEqual([])
    expect(everyObject()).toEqual(before)
  })
})

it('COMPONENTS.CATALOG-16: a component stored under another plain name is read', async () => {
  storeComponent({ ...card, uid: 'Hero_Banner-2' })

  expect(await getComponentHeader('Hero_Banner-2')).toMatchObject({ uid: 'Hero_Banner-2', name: 'Card' })
})

it('COMPONENTS.CATALOG-16: a component core made is deleted as before, and nothing else', async () => {
  await runAction(registrarOne.actions, 'delete', {}, { auth: everything, params: { componentId: card.uid } }).catch(() => {})

  expect(memory.names().sort()).toEqual([...BAIT].sort())
})
