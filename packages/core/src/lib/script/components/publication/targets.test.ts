import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { stringify as stringifyFlatted } from 'flatted'
import { memory, memoryProviders } from '#lib/script/testing/memoryStorage.js'
import { header } from '#lib/script/testing/components.js'
import { headerPath, definitionPath, pointerPath, storedDefinition, readFlatted } from '#lib/script/testing/componentStorage.js'
import {
  createTestLanguage, signatureText, textBuild, bytesBuild, targetOf, storeTargets, type TestLanguage
} from '#lib/script/testing/testLanguage.js'
import { principal, type Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 30_000 })

const request = vi.hoisted(() => ({ locals: {} as Record<string, unknown> }))
const testLanguage = vi.hoisted(() => ({ current: undefined as unknown }))

vi.mock('$app/server', () => ({
  command: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'command' } }),
  form: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'form' } }),
  query: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'query' } }),
  getRequestEvent: () => request
}))
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).spyableProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
  ...(await import('#lib/script/testing/signingKeys.js')).testPolicyReaders
}))
vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const { withTestLanguage } = await import('#lib/script/testing/testLanguage.js')
  return { host: withTestLanguage(host, () => (testLanguage.current as TestLanguage).adapter) }
})

const { publishComponent } = await import('./index')
const { publishComponentRemote: publishForm } = await import('../../../../routes/(admin)/components/registrar/[componentId]/publish.remote')
const { publishedPublicationPath } = await import('./io.server')

const publishComponentRemote = async (argument: unknown): Promise<Parsed> => await (publishForm as unknown as (argument: unknown) => Promise<unknown>)(argument)

const hero = header('7d2e8f63-7a5f-4a58-8e1f-2b3c4d5e6f70', 'Hero', [], 'dynamic')
const UNCHANGED = 'Nothing has changed since the last publication: neither the component\'s description nor, where it has one, its code.'
const fatal = (message: string) => ({ type: 'language-rule', severity: 'fatal', rule: 'r', message })
const warning = { type: 'language-rule', severity: 'warning', rule: 'w', message: 'careful' }

let language: TestLanguage

const publish = async (): Promise<Parsed> => await publishComponent({ componentId: hero.uid, note: '' }, 'publisher')
const publicationsOf = (): string[] => memory.names().filter(name => name.startsWith(`.genoacms/components/public/${hero.uid}/`))
const publicationOf = (publicationId: string): Parsed => memory.json(publishedPublicationPath(hero.uid, publicationId)).payload
const pointer = (): Parsed => readFlatted(pointerPath(hero.uid))
const storedTargets = (): Parsed => storedDefinition(hero.uid).targets
const publishedAs = (platform: string, body: string) => targetOf(body, body, signatureText(platform))

const BOTH = { first: targetOf('A'), second: targetOf('B') }

function changeStoredTargets (change: (targets: Parsed) => void): void {
  const definition = storedDefinition(hero.uid)
  change(definition.targets)
  memory.set(definitionPath(hero.uid), stringifyFlatted(definition))
}

beforeEach(() => {
  memory.clear()
  language = createTestLanguage()
  testLanguage.current = language
  request.locals = { auth: principal(['*'], 'publisher') }
  memory.set(headerPath(hero.uid), JSON.stringify(hero))
})

afterEach(() => { vi.restoreAllMocks() })

describe('publishing every target', () => {
  it.fails('COMPONENTS.PUBLICATION-8: every target is compiled with its own body, in the declared order', async () => {
    storeTargets(hero.uid, { second: targetOf('B'), first: targetOf('A') })

    const { record } = await publish()

    expect(language.calls.filter(([name]) => name === 'compile').map(([, { platform, body }]) => [platform, body]))
      .toEqual([['first', 'A'], ['second', 'B']])
    expect(publicationsOf()).toHaveLength(1)
    const { executables } = publicationOf(record.publicationId)
    expect(executables).toEqual([
      expect.objectContaining({ platform: 'first', executableCode: textBuild('A'), encoding: 'text', platformBound: true }),
      expect.objectContaining({ platform: 'second', executableCode: Buffer.from(bytesBuild('B')).toString('base64'), encoding: 'base64', platformBound: false })
    ])
    expect(new Uint8Array(Buffer.from(executables[1].executableCode, 'base64'))).toEqual(bytesBuild('B'))
  })

  it.fails('COMPONENTS.PUBLICATION-8, COMPONENTS.PUBLICATION-5: the pointer holds the builds', async () => {
    storeTargets(hero.uid, { second: targetOf('B'), first: targetOf('A') })

    await publish()

    expect(pointer().builds).toEqual([{ platform: 'first', platformBound: true }, { platform: 'second', platformBound: false }])
  })

  it.fails('COMPONENTS.PUBLICATION-8: a mistake in one target publishes nothing', async () => {
    storeTargets(hero.uid, BOTH)
    language.analysis.second = [fatal('bad thing')]
    const before = memory.snapshot()

    await expect(publish()).rejects.toThrow(/^second: bad thing$/)

    expect(memory.snapshot()).toEqual(before)
  })

  it.fails('COMPONENTS.PUBLICATION-8: with one target a refusal is as before', async () => {
    storeTargets(hero.uid, { second: targetOf('B') })
    language.analysis.second = [fatal('bad thing')]

    await expect(publish()).rejects.toThrow(/^bad thing$/)
  })

  it.fails('COMPONENTS.CODE-7: a target the adapter has ceased to declare cannot be published', async () => {
    storeTargets(hero.uid, { first: targetOf('A'), gone: targetOf('old') })
    const before = memory.snapshot()

    await expect(publish()).rejects.toThrow(/^components\/unknown-target: gone$/)

    expect(memory.snapshot()).toEqual(before)
  })
})

describe('what counts as a change among targets', () => {
  it.fails.each([
    { name: 'a target added', held: { first: targetOf('A') }, change: () => { changeStoredTargets(targets => { targets.second = targetOf('B') }) } },
    { name: 'a target removed', held: BOTH, change: () => { changeStoredTargets(targets => { delete targets.second }) } },
    { name: 'one body changed', held: BOTH, change: () => { changeStoredTargets(targets => { targets.second.body = 'B2' }) } },
    { name: 'one signature changed', held: BOTH, change: () => { language.signatures.second = 'another signature' } }
  ])('COMPONENTS.PUBLICATION-2: what counts as a change: $name', async ({ held, change }) => {
    storeTargets(hero.uid, held)
    await publish()

    change()

    await expect(publish()).resolves.toBeDefined()
    expect(publicationsOf()).toHaveLength(2)
  })

  it.fails('COMPONENTS.PUBLICATION-2: what counts as a change: nothing', async () => {
    storeTargets(hero.uid, BOTH)
    await publish()
    const before = memory.snapshot()

    await expect(publish()).rejects.toThrow(UNCHANGED)

    expect(memory.snapshot()).toEqual(before)
  })

  it.fails('COMPONENTS.CODE-8, COMPONENTS.PUBLICATION-2: a component published before targets can be published again', async () => {
    storeTargets(hero.uid, { first: targetOf('A') })
    await publish()
    const { builds: _builds, ...older } = pointer()
    memory.set(pointerPath(hero.uid), stringifyFlatted(older))
    memory.set(definitionPath(hero.uid), stringifyFlatted({
      uid: hero.uid, language: 'test', body: 'A', publishedBody: 'A', publishedSignature: signatureText('first')
    }))

    await expect(publish()).resolves.toBeDefined()

    expect(pointer().builds).toEqual([{ platform: 'first', platformBound: true }])
  })
})

describe('the warnings of targets', () => {
  it.fails.each([
    { name: 'the second of two targets', held: BOTH, expected: [{ platform: 'second', rule: 'w', message: 'careful' }] },
    { name: 'the only one', held: { second: targetOf('B') }, expected: [{ rule: 'w', message: 'careful' }] }
  ])('COMPONENTS.PUBLICATION-6: a warning names its platform among several: $name', async ({ held, expected }) => {
    storeTargets(hero.uid, held)
    language.analysis.second = [warning]

    const answer = await publishComponentRemote({ componentId: hero.uid, note: '' })

    expect(answer.status).toBe('success')
    expect(answer.warnings).toStrictEqual(expected)
  })
})

describe('the definition while publishing', () => {
  it.fails.each([
    {
      name: 'a body saved',
      held: { first: targetOf('A') },
      save: (targets: Parsed) => { targets.first.body = 'A2' },
      expected: { first: targetOf('A2', 'A', signatureText('first')) }
    },
    {
      name: 'a target added',
      held: { first: targetOf('A') },
      save: (targets: Parsed) => { targets.second = targetOf('') },
      expected: { first: publishedAs('first', 'A'), second: targetOf('') }
    },
    {
      name: 'a target removed',
      held: BOTH,
      save: (targets: Parsed) => { delete targets.second },
      expected: { first: publishedAs('first', 'A') }
    }
  ])('COMPONENTS.PUBLICATION-5: what is saved while publishing stays: $name', async ({ held, save, expected }) => {
    storeTargets(hero.uid, held)
    language.whileCompiling = () => { changeStoredTargets(save) }

    await publish()

    expect(storedTargets()).toEqual(expected)
    await expect(publish()).resolves.toBeDefined()
  })

  it.fails('COMPONENTS.PUBLICATION-5: a definition that keeps changing does not fail the publication', async () => {
    storeTargets(hero.uid, { first: targetOf('A') })
    const upload = memoryProviders.uploadObject
    let saves = 0
    vi.spyOn(memoryProviders, 'uploadObject').mockImplementation(async (reference, data, options) => {
      if (reference.name === definitionPath(hero.uid)) {
        const body = `saved ${++saves}`
        changeStoredTargets(targets => { targets.first.body = body })
      }
      await upload(reference, data, options)
    })
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { record } = await publish()

    expect(saves).toBe(3)
    expect(warned).toHaveBeenCalledOnce()
    expect(publicationsOf()).toHaveLength(1)
    expect(pointer().publicationId).toBe(record.publicationId)
    expect(storedTargets()).toEqual({ first: targetOf(`saved ${saves}`) })
  })
})
