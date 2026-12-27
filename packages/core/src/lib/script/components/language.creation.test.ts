import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { header } from '#lib/script/testing/components.js'
import { storeComponent, storedDefinition, definitionPath } from '#lib/script/testing/componentStorage.js'
import { principal, type Parsed } from '#lib/script/testing/requests.js'
import { targetOf } from '#lib/script/testing/testLanguage.js'

const request = vi.hoisted(() => ({ locals: {} as Record<string, unknown> }))
const adapters = vi.hoisted(() => ({ asked: [] as string[], loaded: [] as string[] }))
const testLanguage = vi.hoisted(() => ({ configured: false }))

vi.mock('$app/server', () => ({
  command: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'command' } }),
  form: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'form' } }),
  query: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'query' } }),
  getRequestEvent: () => request
}))
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
  ...(await import('#lib/script/testing/signingKeys.js')).testPolicyReaders
}))
vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const { switchedHost, withSecondLanguage } = await import('#lib/script/testing/languages.js')
  const { withTestLanguage } = await import('#lib/script/testing/testLanguage.js')
  const throwingLoad = async (specifier: string): Promise<never> => {
    adapters.loaded.push(specifier)
    throw new Error(`${specifier} must not be loaded`)
  }
  const both = withSecondLanguage(host, throwingLoad, adapters.asked)
  const tested = withTestLanguage(host, () => {
    adapters.loaded.push('test-language/runtime')
    throw new Error('test-language/runtime must not be loaded')
  })
  return { host: switchedHost(() => testLanguage.configured ? tested : both) }
})

const { createComponent: createComponentCommand } = await import('../../../routes/(admin)/components/registrar/create.remote')
const { saveUserComponentBody } = await import('./editor/user.server')
const { publishUserComponent } = await import('./publication/user.server')

const createComponent = async (argument: unknown): Promise<Parsed> =>
  await (createComponentCommand as unknown as (argument: unknown) => Promise<unknown>)(argument)

const everything = principal(['*'])
const hero = header('7d2e8f63-7a5f-4a58-8e1f-2b3c4d5e6f70', 'Hero', [], 'dynamic')

const componentObjects = (): string[] => memory.names().filter(name => name.startsWith('.genoacms/components/'))

beforeEach(() => {
  memory.clear()
  request.locals = { auth: everything }
  adapters.asked.length = 0
  adapters.loaded.length = 0
  testLanguage.configured = false
})

describe('a new component in one of several languages', () => {
  it('COMPONENTS.CODE-6, COMPONENTS.CODE-1: the definition is stored with the chosen language, and no adapter is constructed', async () => {
    const created = await createComponent({ name: 'Hero', type: 'dynamic', language: 'other' })

    expect(created).toMatchObject({ status: 'success' })
    expect(storedDefinition(created.uid)).toEqual({ uid: created.uid, language: 'other', targets: { 'web-esmodule': targetOf('') } })
    expect(adapters).toEqual({ asked: [], loaded: [] })
  })

  it.each([
    { name: 'absent', language: {}, text: 'components/language-required: choose one of typescript, other.' },
    {
      name: 'unknown',
      language: { language: 'kotlin' },
      text: "language/not-configured: No language adapter is configured for 'kotlin'. Configured languages: typescript, other."
    }
  ])('COMPONENTS.CODE-6, COMPONENTS.CATALOG-6: a refused language writes nothing: $name', async ({ language, text }) => {
    expect(await createComponent({ name: 'Hero', type: 'dynamic', ...language })).toEqual({ status: 'fail', text })

    expect(componentObjects()).toEqual([])
    expect(adapters).toEqual({ asked: [], loaded: [] })
  })

  it.each([
    { name: 'the empty text', argument: { name: 'Hero', type: 'dynamic', language: '' } },
    { name: 'a number', argument: { name: 'Hero', type: 'dynamic', language: 5 } },
    { name: 'a prebuilt component with one', argument: { name: 'Card', type: 'prebuilt', language: 'typescript' } }
  ])('COMPONENTS.CATALOG-6: an argument with a wrong language is invalid: $name', async ({ argument }) => {
    expect(await createComponent(argument)).toEqual({ status: 'fail', text: 'Invalid data' })

    expect(memory.names()).toEqual([])
  })

  it('COMPONENTS.CODE-6, COMPONENTS.CATALOG-11: the permission comes before the language', async () => {
    request.locals = { auth: principal(['components:read', 'components:modify', 'components:code']) }

    await expect(createComponent({ name: 'Hero', type: 'dynamic', language: 'kotlin' })).rejects.toBeInstanceOf(PermissionDeniedError)

    expect(componentObjects()).toEqual([])
  })
})

describe('the language of a stored component', () => {
  it('COMPONENTS.CODE-6: saving and publishing keep the language', async () => {
    storeComponent(hero, 'return 1')

    await saveUserComponentBody(everything, hero.uid, 'web-esmodule', 'return 2', memory.versionOf(definitionPath(hero.uid)) as string)
    await publishUserComponent(everything, { componentId: hero.uid, note: '' })

    expect(storedDefinition(hero.uid)).toMatchObject({ language: 'typescript', targets: { 'web-esmodule': { body: 'return 2', publishedBody: 'return 2' } } })
  })
})

describe('a new component with targets', () => {
  beforeEach(() => { testLanguage.configured = true })

  it('COMPONENTS.CATALOG-6, COMPONENTS.CODE-7: creating with targets constructs no adapter', async () => {
    const created = await createComponent({ name: 'Hero', type: 'dynamic', language: 'test', targets: ['first', 'second'] })

    expect(created).toMatchObject({ status: 'success' })
    expect(storedDefinition(created.uid)).toEqual({ uid: created.uid, language: 'test', targets: { first: targetOf(''), second: targetOf('') } })
    expect(adapters).toEqual({ asked: [], loaded: [] })
  })

  it.each([
    { name: 'none', targets: [], text: 'components/target-required: a dynamic component needs at least one target.' },
    { name: 'an unknown one', targets: ['third'], text: 'components/unknown-target: third' }
  ])('COMPONENTS.CATALOG-6: refused targets write nothing: $name', async ({ targets, text }) => {
    expect(await createComponent({ name: 'Hero', type: 'dynamic', language: 'test', targets })).toEqual({ status: 'fail', text })

    expect(componentObjects()).toEqual([])
  })

  it.each([
    { name: 'one twice', argument: { name: 'Hero', type: 'dynamic', language: 'test', targets: ['first', 'first'] } },
    { name: 'one with prebuilt', argument: { name: 'Card', type: 'prebuilt', targets: ['first'] } }
  ])('COMPONENTS.CATALOG-6: refused targets write nothing: $name', async ({ argument }) => {
    expect(await createComponent(argument)).toEqual({ status: 'fail', text: 'Invalid data' })

    expect(memory.names()).toEqual([])
  })
})
