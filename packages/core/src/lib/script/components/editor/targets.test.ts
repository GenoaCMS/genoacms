import { describe, it, expect } from 'vitest'
import { targetOf } from '#lib/script/testing/testLanguage.js'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

const targetsModule = async (): Promise<Parsed> => await importModule('#lib/script/components/editor/targets')

const PLATFORMS = ['first', 'second']
const REQUIRED = { code: 'components/target-required', message: 'components/target-required: a dynamic component needs at least one target.' }
const unknown = (platform: string) => ({ code: 'components/unknown-target', message: `components/unknown-target: ${platform}` })
const exists = (platform: string) => ({ code: 'components/target-exists', message: `components/target-exists: ${platform}` })

const definitionWith = (...platforms: string[]) => ({
  uid: '7d2e8f63-7a5f-4a58-8e1f-2b3c4d5e6f70',
  language: 'test',
  targets: Object.fromEntries(platforms.map(platform => [platform, targetOf(`body of ${platform}`)]))
})

const refusalOf = (run: () => unknown): { code?: string, message: string } => {
  try {
    run()
  } catch (error) {
    const { code, message } = error as { code?: string, message: string }
    return { code, message }
  }
  throw new Error('nothing was refused')
}

describe('the targets of a new component', () => {
  it.fails.each([
    { name: 'absent', requested: undefined, expected: ['first'] },
    { name: 'one', requested: ['second'], expected: ['second'] },
    { name: 'both in the wrong order', requested: ['second', 'first'], expected: ['first', 'second'] }
  ])('COMPONENTS.CODE-7, COMPONENTS.CATALOG-6: the targets of a new component: $name', async ({ requested, expected }) => {
    const { chosenTargets } = await targetsModule()

    expect(chosenTargets(requested, PLATFORMS)).toEqual(expected)
  })

  it.fails.each([
    { name: 'none', requested: [], refusal: REQUIRED },
    { name: 'an unknown one', requested: ['third'], refusal: unknown('third') },
    { name: 'constructor', requested: ['constructor'], refusal: unknown('constructor') }
  ])('COMPONENTS.CODE-7, COMPONENTS.CATALOG-6: the targets of a new component: $name', async ({ requested, refusal }) => {
    const { chosenTargets } = await targetsModule()

    expect(refusalOf(() => chosenTargets(requested, PLATFORMS))).toEqual(refusal)
  })
})

describe('the order of targets', () => {
  it.fails('COMPONENTS.CODE-7: targets stand in the declared order, a dropped one last', async () => {
    const { targetsInOrder } = await targetsModule()

    expect(targetsInOrder(definitionWith('gone', 'second', 'first').targets, PLATFORMS)).toEqual(['first', 'second', 'gone'])
  })

  it.fails.each([
    { name: 'named', requested: 'second', expected: 'second' },
    { name: 'absent', requested: null, expected: 'first' },
    { name: 'one the component lacks', requested: 'third', expected: 'first' }
  ])('COMPONENTS.CODE-7: the shown target: $name', async ({ requested, expected }) => {
    const { shownTarget } = await targetsModule()

    expect(shownTarget(requested, PLATFORMS)).toBe(expected)
  })
})

describe('changing the targets', () => {
  it.fails.each([
    { name: 'adding', change: 'withTarget', held: ['first'], target: 'second', expected: { first: targetOf('body of first'), second: targetOf('') } },
    { name: 'removing', change: 'withoutTarget', held: ['first', 'second'], target: 'second', expected: { first: targetOf('body of first') } }
  ])('COMPONENTS.CODE-7: changing the targets: $name', async ({ change, held, target, expected }) => {
    const changes = await targetsModule()
    const given = definitionWith(...held)

    const changed = changes[change](given, target, PLATFORMS)

    expect(changed).toEqual({ ...definitionWith(), targets: expected })
    expect(given).toEqual(definitionWith(...held))
  })

  it.fails.each([
    { name: 'adding a held one', change: 'withTarget', held: ['first'], target: 'first', refusal: exists('first') },
    { name: 'adding an unknown one', change: 'withTarget', held: ['first'], target: 'third', refusal: unknown('third') },
    { name: 'removing the last', change: 'withoutTarget', held: ['first'], target: 'first', refusal: REQUIRED },
    { name: 'removing one it lacks', change: 'withoutTarget', held: ['first'], target: 'second', refusal: unknown('second') }
  ])('COMPONENTS.CODE-7: changing the targets: $name', async ({ change, held, target, refusal }) => {
    const changes = await targetsModule()
    const given = definitionWith(...held)

    expect(refusalOf(() => changes[change](given, target, PLATFORMS))).toEqual(refusal)
    expect(given).toEqual(definitionWith(...held))
  })
})
