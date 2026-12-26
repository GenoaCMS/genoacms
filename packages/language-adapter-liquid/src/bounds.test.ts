import { describe, it, expect } from 'vitest'
import type { Diagnostic } from '@genoacms/internal/languageAdapter'
import { compile, diagnosticsOf, rulesOf } from './testing/analyze.js'
import { number, string, type Limits, type Variable } from './testing/shapes.js'

type Limit = 'minimum' | 'maximum'
type Bound = 'first' | 'second'

// LIQUID.ADAPTER-6
const columnOf = (body: string, bound: Bound, name: string): number =>
  bound === 'first' ? body.indexOf(`(${name}..`) + 2 : body.indexOf(`..${name})`) + 3

const needs = (name: string, limit: Limit, column: number) => ({
  type: 'security-rule',
  rule: 'SAST-07',
  severity: 'fatal',
  message: `"${name}" decides how often a loop runs, so its attribute needs a ${limit}.`,
  line: 1,
  column
})

const unboundedPassthrough = (column: number) => ({
  type: 'security-rule',
  rule: 'SAST-07',
  severity: 'warning',
  message: 'A value of passthrough decides how often a loop runs, and nothing limits it.',
  line: 1,
  column
})

const analyzed = async (body: string, variables: Variable[]): Promise<Diagnostic[]> =>
  await diagnosticsOf(body, variables)

const expectAccepted = async (body: string, variables: Variable[]): Promise<void> => {
  expect(await analyzed(body, variables)).toStrictEqual([])
  expect(rulesOf(await analyzed(`${body}{{ nowhere }}`, variables))).toStrictEqual(['unknown-variable'])
}

const loop = (from: string, to: string): string => `{% for i in (${from}..${to}) %}{{ i }}{% endfor %}`

const LIMITS: Array<{ name: string, limits: Limits }> = [
  { name: 'no limit', limits: {} },
  { name: 'a minimum', limits: { minimum: 0 } },
  { name: 'a maximum', limits: { maximum: 0 } },
  { name: 'both limits', limits: { minimum: 0, maximum: 10 } }
]

const BOUNDS: Array<{ name: string, body: string, needed: Limit, column: number }> = [
  { name: 'the first bound', body: loop('n', '3'), needed: 'minimum', column: 14 },
  { name: 'the second bound', body: loop('1', 'n'), needed: 'maximum', column: 17 }
]

const EITHER_BOUND = BOUNDS.flatMap(bound => LIMITS.map(({ name, limits }) => ({
  name: `${bound.name} with ${name}`,
  body: bound.body,
  variables: [number('n', 0, limits)],
  expected: limits[bound.needed] === undefined ? [needs('n', bound.needed, bound.column)] : []
})))

const BOTH_BOUNDS = [
  { name: 'one number as both bounds, without limits', body: loop('n', 'n'), variables: [number('n')], expected: [needs('n', 'minimum', 14), needs('n', 'maximum', 17)] },
  { name: 'two numbers as bounds, without limits', body: loop('n', 'm'), variables: [number('n'), number('m')], expected: [needs('n', 'minimum', 14), needs('m', 'maximum', 17)] }
]

const n = number('n')

interface Way { name: string, body: string, variables: Variable[], missing: Array<[name: string, limit: Limit, bound: Bound, written: string]> }

const WAYS: Way[] = [
  { name: 'through assign', body: `{% assign a = n %}${loop('1', 'a')}`, variables: [n], missing: [['n', 'maximum', 'second', 'a']] },
  { name: 'through two assigns', body: `{% assign a = n %}{% assign b = a %}${loop('1', 'b')}`, variables: [n], missing: [['n', 'maximum', 'second', 'b']] },
  {
    name: 'two numbers through assign',
    body: `{% assign a = n %}{% assign b = m %}${loop('a', 'b')}`,
    variables: [n, number('m')],
    missing: [['n', 'minimum', 'first', 'a'], ['m', 'maximum', 'second', 'b']]
  },
  {
    name: 'through a filter',
    body: `{% assign a = n | plus: 1 %}${loop('1', 'a')}`,
    variables: [n],
    missing: [['n', 'minimum', 'second', 'a'], ['n', 'maximum', 'second', 'a']]
  },
  {
    name: 'as the argument of a filter',
    body: `{% assign a = 1 | plus: n %}${loop('1', 'a')}`,
    variables: [n],
    missing: [['n', 'minimum', 'second', 'a'], ['n', 'maximum', 'second', 'a']]
  },
  {
    name: 'through a filter, with a maximum only',
    body: `{% assign a = n | plus: 1 %}${loop('1', 'a')}`,
    variables: [number('n', 0, { maximum: 3 })],
    missing: [['n', 'minimum', 'second', 'a']]
  },
  {
    name: 'through capture',
    body: `{% capture a %}{{ n }}{% endcapture %}${loop('1', 'a')}`,
    variables: [n],
    missing: [['n', 'minimum', 'second', 'a'], ['n', 'maximum', 'second', 'a']]
  },
  {
    name: 'through an assign later in a loop',
    body: '{% assign a = 1 %}{% for i in (1..2) %}{% for j in (1..a) %}x{% endfor %}{% assign a = n %}{% endfor %}',
    variables: [n],
    missing: [['n', 'maximum', 'second', 'a']]
  }
]

const FOUND_ON_THE_WAY = WAYS.map(({ name, body, variables, missing }) => ({
  name,
  body,
  variables,
  expected: missing.map(([attribute, limit, bound, written]) => needs(attribute, limit, columnOf(body, bound, written)))
}))

const LIMITED_ON_THE_WAY = FOUND_ON_THE_WAY.map(each => ({
  ...each,
  name: `${each.name}, with both limits`,
  variables: each.variables.map(declared => number(declared.name, 0, { minimum: 0, maximum: 3 })),
  expected: []
}))

const NO_LOOP_BOUND = '{{ n }}{% if n > 1 %}x{% endif %}{% for i in (1..3) limit: n offset: n %}{{ i }}{% endfor %}'

describe('the security rules', () => {
  it.fails.each([...EITHER_BOUND, ...BOTH_BOUNDS])('LIQUID.ADAPTER-6: a number that bounds a loop needs its limit: $name', async ({ body, variables, expected }) => {
    if (expected.length === 0) return await expectAccepted(body, variables)

    expect(await analyzed(body, variables)).toEqual(expected)
  })

  it.fails.each([...FOUND_ON_THE_WAY, ...LIMITED_ON_THE_WAY])('LIQUID.ADAPTER-6: a bound is found on its way: $name', async ({ body, variables, expected }) => {
    if (expected.length === 0) return await expectAccepted(body, variables)

    const diagnostics = await analyzed(body, variables)

    for (const diagnostic of expected) expect(diagnostics).toContainEqual(diagnostic)
    expect(diagnostics).toHaveLength(expected.length)
  })

  it.fails.each([
    { name: 'the first bound', body: loop('passthrough.n', '3'), column: 14 },
    { name: 'the second bound', body: loop('1', 'passthrough.n'), column: 17 },
    { name: 'through assign', body: `{% assign a = passthrough.n %}${loop('a', '3')}`, column: 44 }
  ])('LIQUID.ADAPTER-6: a bound from passthrough is a warning: $name', async ({ body, column }) => {
    const diagnostics = await analyzed(body, [])
    const compiled = await compile(body, [])

    expect(diagnostics).toEqual([unboundedPassthrough(column)])
    expect(compiled.diagnostics).toEqual([unboundedPassthrough(column)])
    expect(compiled.executableCode).toEqual(expect.any(String))
  })

  it.fails('LIQUID.ADAPTER-6: a number that bounds no loop needs no limit', async () => {
    const variables = [number('n'), string('title')]

    await expectAccepted(NO_LOOP_BOUND, variables)
  })
})
