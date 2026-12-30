import { describe, it, expect } from 'vitest'
import type { AnalysisRequest, Diagnostic } from '@genoacms/internal/languageAdapter'
import adapter from '../index.js'
import { shapeOf } from '../../testing/build.js'

const words = (...rows: string[]): string[] => rows.join(' ').split(' ')

const SHAPE = shapeOf([['heading', 'string'], ['cards', 'components']])

const analyzed = async (body: string, platform: string = 'web-esmodule'): Promise<Diagnostic[]> => {
  const request = { body, shape: SHAPE, platform, fetchOrigins: [] } as AnalysisRequest
  return (await adapter.analyze(request)).diagnostics
}

const refusal = (rule: string, line: number) =>
  ({ type: 'security-rule', rule, severity: 'fatal', message: expect.any(String), line, column: expect.any(Number) })

interface Member { name: string, of: string, rule: string }

const LED_OUT_BY: Member[] = [
  { name: 'constructor', of: 'passthrough', rule: 'SAST-03' },
  { name: '__proto__', of: 'passthrough', rule: 'SAST-03' }
]

const LED_TO_THE_PAGE_BY: Member[] = [
  { name: 'ownerDocument', of: 'passthrough', rule: 'SAST-02' },
  { name: 'defaultView', of: 'passthrough', rule: 'SAST-02' }
]

const SET_PROTOTYPE_OF: Member = { name: 'setPrototypeOf', of: 'Object', rule: 'SAST-03' }

interface Read {
  before: string
  statement: string
  starts: string
}

interface Way { name: string, read: (member: Member) => Read }

const accessed = (name: string, access: (object: string, member: string) => string): Way => ({
  name,
  read: member => ({
    before: 'const held = heading',
    statement: `const read = ${access(member.of, member.name)}`,
    starts: member.of
  })
})

const DOTTED_OR_QUOTED: Way[] = [
  accessed('a.b', (a, b) => `${a}.${b}`),
  accessed("a['b']", (a, b) => `${a}['${b}']`),
  accessed('a?.b', (a, b) => `${a}?.${b}`),
  accessed("a?.['b']", (a, b) => `${a}?.['${b}']`)
]

const BACKQUOTED: Way[] = [
  accessed('a[`b`]', (a, b) => `${a}[\`${b}\`]`),
  accessed('a?.[`b`]', (a, b) => `${a}?.[\`${b}\`]`)
]

interface Key {
  name: string
  written: (member: string) => string
  target: (member: string) => string
  pattern: (member: string) => string
}

const renamed = (name: string, written: (member: string) => string): Key => ({
  name, written, target: () => 'taken', pattern: member => `{ ${written(member)}: taken }`
})

const KEYS: Key[] = [
  { name: '{ b }', written: b => b, target: b => b, pattern: b => `{ ${b} }` },
  renamed('{ b: c }', b => b),
  renamed("{ 'b': c }", b => `'${b}'`),
  renamed("{ ['b']: c }", b => `['${b}']`),
  renamed('{ [`b`]: c }', b => `[\`${b}\`]`)
]

interface Holder {
  name: string
  statement: (pattern: string, source: string) => string
  declaresTarget?: boolean
}

const DECLARATION: Holder = { name: 'a declaration', statement: (p, a) => `const ${p} = ${a}` }

const ASSIGNMENT: Holder = { name: 'an assignment', statement: (p, a) => `(${p} = ${a})`, declaresTarget: true }

const DEFAULTED_PARAMETER: Holder = {
  name: 'a parameter with a default', statement: (p, a) => `const take = (${p}: any = ${a}) => 1`
}

const HOLDERS: Holder[] = [
  DECLARATION,
  ASSIGNMENT,
  { name: 'a parameter', statement: p => `const take = (${p}: any) => 1` },
  { name: 'a catch', statement: p => `try {} catch (${p}) {}` },
  { name: 'the declaration of a for', statement: p => `for (const ${p} of []) {}` },
  { name: 'the assignment of a for', statement: p => `for (${p} of []) {}`, declaresTarget: true },
  { name: 'a pattern inside a pattern', statement: (p, a) => `const { held: ${p} } = ${a}` }
]

const patterned = (holder: Holder, key: Key): Way => ({
  name: `${key.name} in ${holder.name}`,
  read: member => ({
    before: holder.declaresTarget === true ? `let ${key.target(member.name)}: any` : 'const held = heading',
    statement: holder.statement(key.pattern(member.name), member.of),
    starts: key.written(member.name)
  })
})

const inPatterns = (holders: Holder[]): Way[] => holders.flatMap(holder => KEYS.map(key => patterned(holder, key)))

const casesOf = (members: Member[], ways: Way[]) =>
  members.flatMap(member => ways.map(way => ({
    name: `${member.name} as ${way.name}`, member, ...way.read(member)
  })))

const READS_SEEN = casesOf(LED_OUT_BY, DOTTED_OR_QUOTED)

const READS_NOT_SEEN = [
  ...casesOf(LED_OUT_BY, [...BACKQUOTED, ...inPatterns(HOLDERS)]),
  ...casesOf(LED_TO_THE_PAGE_BY, [...DOTTED_OR_QUOTED, ...BACKQUOTED, ...inPatterns(HOLDERS)]),
  ...casesOf([SET_PROTOTYPE_OF], [...DOTTED_OR_QUOTED, ...BACKQUOTED, ...inPatterns([DECLARATION, ASSIGNMENT, DEFAULTED_PARAMETER])])
]

const expectTheRead = async ({ member, before, statement, starts }: Read & { member: Member }): Promise<void> => {
  const line = `;${statement}`

  const diagnostics = await analyzed(`${before}\n${line}\nreturn heading`)

  expect(diagnostics).toEqual([{ ...refusal(member.rule, 2), column: line.indexOf(starts) + 1 }])
}

const CALLS_REPORTED_ONCE = [
  'Object.setPrototypeOf({}, null)',
  "Object.defineProperty(Object.prototype, 'x', { value: 1 })",
  'Object.defineProperties(HTMLDivElement.prototype, {})'
].map(statement => ({ name: statement, body: `const value = heading\n;${statement}\nreturn heading` }))

const READS_LOOKED_THROUGH = [
  '(Object as any).setPrototypeOf',
  'Object!.setPrototypeOf',
  '(<any>Object).setPrototypeOf'
].map(read => ({ name: read, body: `const value = heading\n;const read = ${read}\nreturn heading` }))

const DECLARED_OBJECT = 'declare const Object: any\nObject.assign(Math, {})\nreturn heading'

const LOOK_ALIKES = [
  { name: 'a class with a constructor', body: 'class A { constructor (readonly a = 1) {} }\nreturn String(A)' },
  { name: 'the text', body: "return 'constructor'" },
  { name: 'a variable of that name', body: 'const ownerDocument = heading\nreturn ownerDocument' },
  { name: 'an object written with such members', body: 'return { constructor: 1, ownerDocument: 2, defaultView: 3 }' },
  { name: 'an object written with a prototype of its own', body: 'return { __proto__: null }' },
  { name: 'a type with them', body: 'type A = { constructor: string, ownerDocument: number }\ninterface B { defaultView: number }\nreturn heading' },
  { name: 'a type that reads one', body: "const a: Node['ownerDocument'] = null\nreturn String(a)" },
  {
    name: 'setPrototypeOf taken from a value of its own',
    body: 'const own = { setPrototypeOf: (a: string) => a }\nconst { setPrototypeOf } = own\nreturn setPrototypeOf(heading)'
  },
  {
    name: 'setPrototypeOf taken from a parameter of its own',
    body: 'const take = ({ setPrototypeOf }: any) => setPrototypeOf\nreturn String(take)'
  },
  { name: 'setPrototypeOf of a value of its own', body: 'const own = { setPrototypeOf: (a: string) => a }\nreturn own.setPrototypeOf(heading)' }
]

const OWN_OBJECT_LOOK_ALIKES = [
  {
    name: 'setPrototypeOf of an Object of its own',
    body: 'const Object = { setPrototypeOf: (a: string) => a }\nreturn Object.setPrototypeOf(heading)'
  }
]

interface Change { name: string, statement: (base: string, member: string) => string }

const change = (statement: Change['statement']): Change => ({ name: statement('a', 'b'), statement })

const ASSIGNMENT_OPERATORS = words('= += -= *= /= %= **= <<= >>= >>>= &= |= ^= &&= ||= ??=')

const DIRECT_WRITES: Change[] = [
  ...ASSIGNMENT_OPERATORS.map(operator => change((a, b) => `${a}.${b} ${operator} 1`)),
  change((a, b) => `${a}['${b}'] = 1`),
  change((a, b) => `${a}[\`${b}\`] = 1`),
  change(a => `${a}[heading] = 1`),
  change((a, b) => `${a}.${b}.deep = 1`)
]

const PATTERN_WRITES: Change[] = [
  change((a, b) => `[${a}.${b}] = [1]`),
  change((a, b) => `[[${a}.${b}]] = [[1]]`),
  change((a, b) => `[...${a}.${b}] = [1]`),
  change((a, b) => `({ x: ${a}.${b} } = { x: 1 })`),
  change((a, b) => `({ ...${a}.${b} } = {})`)
]

const DEFAULTED_WRITES: Change[] = [
  change((a, b) => `[${a}.${b} = 1] = []`),
  change((a, b) => `({ x: ${a}.${b} = 1 } = {})`)
]

const LOOP_WRITES: Change[] = [
  change((a, b) => `for (${a}.${b} of [1]) {}`),
  change((a, b) => `for (${a}.${b} in { x: 1 }) {}`),
  change((a, b) => `for ([${a}.${b}] of [[1]]) {}`),
  change((a, b) => `for ({ x: ${a}.${b} } of [{}]) {}`)
]

const UNARY_WRITES: Change[] = [
  change((a, b) => `${a}.${b}++`),
  change((a, b) => `++${a}.${b}`),
  change((a, b) => `${a}.${b}--`),
  change((a, b) => `--${a}.${b}`),
  change((a, b) => `delete ${a}.${b}`),
  change((a, b) => `delete ${a}?.${b}`)
]

const WRITES_THROUGH: Change[] = [
  change((a, b) => `(${a}).${b} = 1`),
  change((a, b) => `(${a} as any).${b} = 1`),
  change((a, b) => `(<any>${a}).${b} = 1`),
  change((a, b) => `(${a} satisfies any).${b} = 1`),
  change((a, b) => `${a}!.${b} = 1`),
  change((a, b) => `(${a}.${b}) = 1`),
  change((a, b) => `(${a}.${b} as any) = 1`),
  change((a, b) => `(<any>${a}.${b}) = 1`),
  change((a, b) => `(${a}.${b} satisfies any) = 1`),
  change((a, b) => `${a}.${b}! = 1`),
  change((a, b) => `${a}.${b}!.deep = 1`),
  change((a, b) => `((${a}.${b} as any)!.deep satisfies any) = 1`),
  change((a, b) => `[(${a} as any).${b}] = [1]`),
  change((a, b) => `for ((${a} as any).${b} of [1]) {}`),
  change((a, b) => `(${a} as any).${b}++`),
  change((a, b) => `delete (${a} as any).${b}`)
]

const ARRAY_METHODS = words('push pop shift unshift splice sort reverse fill copyWithin')

const METHOD_CALLS: Change[] = [
  ...ARRAY_METHODS.map(method => change(a => `${a}.${method}()`)),
  change((a, b) => `${a}.${b}.push(1)`),
  change((a, b) => `${a}?.${b}.push(1)`),
  change((a, b) => `${a}.${b}?.push(1)`),
  change((a, b) => `${a}.${b}.push?.(1)`)
]

const METHOD_CALLS_THROUGH: Change[] = [
  change(a => `${a}['push'](1)`),
  change(a => `(${a} as any).push(1)`),
  change(a => `${a}!.push(1)`),
  change(a => `(${a} as any)['push'](1)`),
  change(a => `(${a}.push as any)(1)`)
]

const OBJECT_FUNCTIONS: Change[] = [
  change(a => `Object.assign(${a}, {})`),
  change((a, b) => `Object.assign(${a}.${b}, {})`),
  change((a, b) => `Object.defineProperty(${a}, '${b}', { value: 1 })`),
  change(a => `Object.defineProperties(${a}, {})`),
  change(a => `Object.assign(${a} as any, {})`),
  change(a => `Object.assign((${a}), {})`),
  change(a => `Object['assign'](${a}, {})`),
  change(a => `Object?.assign(${a}, {})`),
  change(a => `Object[\`assign\`](${a}, {})`),
  change(a => `Object?.['assign'](${a}, {})`),
  change(a => `(Object as any).assign(${a}, {})`)
]

const WRITES_SEEN = [...DIRECT_WRITES, ...DEFAULTED_WRITES]
const WRITES_NOT_SEEN = [...PATTERN_WRITES, ...LOOP_WRITES, ...UNARY_WRITES, ...WRITES_THROUGH]

const GIVEN_SEEN = [...WRITES_SEEN, ...METHOD_CALLS]
const GIVEN_NOT_SEEN = [...WRITES_NOT_SEEN, ...METHOD_CALLS_THROUGH, ...OBJECT_FUNCTIONS]

const onSecondLine = (statement: string): string => `const value = heading\n;${statement}\nreturn heading`

interface Target { base: string, member: string }

const changesOf = (targets: Target[], changes: Change[]) =>
  targets.flatMap(({ base, member }) => changes.map(one => ({
    name: `${base}.${member}: ${one.name}`, body: onSecondLine(one.statement(base, member))
  })))

const GIVEN: Target[] = [{ base: 'passthrough', member: 'held' }, { base: 'cards', member: 'held' }]

const SHARED: Target[] = [
  { base: 'Array.prototype', member: 'map' },
  { base: 'Math', member: 'random' },
  { base: 'HTMLDivElement.prototype', member: 'remove' }
]

const written = (statement: string) => ({ name: statement, body: onSecondLine(statement) })

const SHARED_WRITES = [
  change((a, b) => `${a}.${b} = 1`),
  change((a, b) => `${a}.${b} += 1`),
  change((a, b) => `${a}.${b} ??= 1`),
  change((a, b) => `${a}['${b}'] = 1`),
  change(a => `${a}[heading] = 1`),
  change((a, b) => `${a}.${b}.deep = 1`),
  ...DEFAULTED_WRITES,
  ...WRITES_NOT_SEEN
]

const SHARED_CHANGES = [
  ...changesOf(SHARED, SHARED_WRITES),
  ...[
    '(Array as any).prototype.map = 1',
    '(<any>Array).prototype.map = 1',
    'HTMLDivElement!.prototype.remove = 1',
    "Object.assign(Math, { random: 1 })",
    "Object.defineProperty(Math, 'random', { value: 1 })",
    'Object.defineProperties(Math, {})',
    'Object.assign(Math as any, {})',
    'Object.assign(Array.prototype, {})',
    "Object['assign'](Math, {})",
    'Object[`assign`](Array.prototype, {})',
    'Object?.assign(Math, {})',
    '(Object as any).assign(Math, {})'
  ].map(written)
]

const REPLACED = [
  'Array = 1',
  'Math ??= 1',
  'Math++',
  '(Array as any) = 1',
  '[String] = [1]',
  '({ Array } = {})',
  '({ x: Array } = {})',
  'for (Math of [1]) {}',
  'Array.prototype.push(1)'
].map(written)

const chosen = (rule: string, statements: string[]) =>
  statements.map(statement => ({ rule, ...written(statement) }))

const CHOSEN = [
  ...chosen('SAST-11', [
    '(passthrough.held ?? []).push(1)',
    '(passthrough.held || {}).deep = 1',
    '(heading && passthrough).held = 1',
    '(heading ? {} : passthrough).held++',
    '(heading ? passthrough : cards).held = 1',
    'delete (0, passthrough).held',
    '[(0, passthrough).held] = [1]',
    'Object.assign(passthrough.held ?? {}, {})',
    '(0, Object.assign)(passthrough, {})'
  ]),
  ...chosen('SAST-03', [
    '(0, Array.prototype).map = 1',
    '(heading ? Math : {}).random = 1',
    '(0, Object).assign(Math, {})',
    'Object.assign((0, Math), {})',
    'const read = (0, Object).setPrototypeOf',
    'const { setPrototypeOf } = heading ? Object : {}'
  ]),
  ...chosen('SAST-01', [
    "(0, setTimeout)('text', 0)",
    "setTimeout(('text'), 0)",
    "setTimeout('text' as any, 0)",
    "setTimeout(heading ? 'text' : () => 1, 0)"
  ])
]

const REBOUND = [
  { name: 'a value of its own, chosen', body: 'const own: any = {}\n;(own.held ?? []).push(passthrough.held ?? 1)\n;(passthrough.held ? own : {}).held = 1\nreturn heading' },
  { name: 'a parameter', body: 'cards = []\npassthrough = {}\nreturn heading' },
  { name: 'a variable named Array', body: 'let Array: any = 1\nArray = 2\nreturn String(Array)' },
  { name: 'what a built-in returned', body: 'Object.keys({}).sort()\nArray.from([1]).fill(2)\nreturn heading' }
]

const OWN_WAYS_SEEN = [
  change((a, b) => `${a}.${b} = 1`),
  change((a, b) => `${a}.${b} += 1`),
  change((a, b) => `${a}.${b} ??= 1`),
  change((a, b) => `[${a}.${b} = 1] = []`),
  change(a => `${a}.push()`),
  change((a, b) => `${a}.${b}.push(1)`)
]

const OWN_WAYS_NOT_SEEN = [
  change((a, b) => `[${a}.${b}] = [1]`),
  change((a, b) => `({ x: ${a}.${b} } = { x: 1 })`),
  change((a, b) => `for (${a}.${b} of [1]) {}`),
  change((a, b) => `for (${a}.${b} in { x: 1 }) {}`),
  change((a, b) => `${a}.${b}++`),
  change((a, b) => `delete ${a}.${b}`),
  change((a, b) => `(${a} as any).${b} = 1`),
  change((a, b) => `${a}!.${b} = 1`),
  change(a => `${a}['push'](1)`),
  change(a => `Object.assign(${a}, {})`),
  change((a, b) => `Object.defineProperty(${a}, '${b}', { value: 1 })`),
  change(a => `Object.defineProperties(${a}, {})`)
]

const OWN_WAYS = [...OWN_WAYS_SEEN, ...OWN_WAYS_NOT_SEEN]

interface Own {
  name: string
  base: string
  around: (statement: string) => string
}

const declared = (name: string, base: string, value: string): Own => ({
  name, base, around: statement => `const ${base}: any = ${value}\n;${statement}\nreturn heading`
})

const OWN_DECLARED: Own[] = [
  declared('an object', 'own', '{ held: { deep: 1 } }'),
  declared('an array', 'own', '[1]'),
  declared('a variable named Math', 'Math', '{ held: {} }')
]

const OWN_NAMED_OBJECT = declared('a variable named Object', 'Object', '{ held: {}, assign: () => 1, defineProperty: () => 1, defineProperties: () => 1 }')

const OWN_PARAMETERS: Own[] = [
  {
    name: 'a parameter of its helper',
    base: 'own',
    around: statement => `function alter (own: any) {\n;${statement}\nreturn own }\nreturn String(alter({ held: {} }))`
  },
  {
    name: 'a parameter of a callback',
    base: 'own',
    around: statement => `[{ held: {} }].forEach((own: any) => {\n;${statement}\n})\nreturn heading`
  },
  {
    name: 'a helper parameter with the name of one of the signature',
    base: 'passthrough',
    around: statement => `const alter = (passthrough: any) => {\n;${statement}\n}\nalter({ held: {} })\nreturn heading`
  }
]

const ownCases = (owners: Own[], ways: Change[]) =>
  owners.flatMap(owner => ways.map(way => ({
    name: `${owner.name}: ${way.statement(owner.base, 'held')}`,
    body: owner.around(way.statement(owner.base, 'held'))
  })))

const COUNTER_WAYS = [
  'count++', '++count', 'count--', '--count', 'count += 1', 'count = 2', '[count] = [1]', 'for (count of [1]) {}'
].map(statement => ({ name: `a counter: ${statement}`, body: `let count = 0\n;${statement}\nreturn String(count)` }))

const redefinesItself = (way: Change): boolean => {
  const statement = way.statement('Object', 'held')
  return statement.startsWith('Object.defineProperty(Object,') || statement.startsWith('Object.defineProperties(Object,')
}

const ownObjectCases = (ways: Change[]) => ownCases([OWN_NAMED_OBJECT], ways)

const BUILT_IN_GIVEN_TO_OWN_OBJECT = ['Object.assign(Math, {})', 'Object.assign(passthrough, {})']
  .map(statement => ({ name: `a variable named Object: ${statement}`, body: OWN_NAMED_OBJECT.around(statement) }))

const OWN_ALTERED_UNSEEN = [
  ...ownCases(OWN_DECLARED, OWN_WAYS),
  ...ownObjectCases(OWN_WAYS.filter(way => !redefinesItself(way))),
  ...BUILT_IN_GIVEN_TO_OWN_OBJECT,
  ...COUNTER_WAYS,
  ...ownCases(OWN_PARAMETERS, OWN_WAYS_NOT_SEEN)
]

const OWN_ALTERED_SEEN = [
  ...ownCases(OWN_PARAMETERS, OWN_WAYS_SEEN),
  ...ownObjectCases(OWN_WAYS.filter(redefinesItself))
]

const COMPARISONS = words('== === != !== < > <= >=').map(operator => ({ name: operator, operator }))

const inWasm = (statement: string): string => `${statement}\nreturn passthrough`

const WASM_ALREADY = [
  { rule: 'SAST-03', body: inWasm('const read = passthrough.constructor') },
  { rule: 'SAST-11', body: inWasm('passthrough[0] = 1') }
]

const WASM_NOT_YET = [
  { rule: 'SAST-02', body: inWasm('const read = passthrough.ownerDocument') },
  { rule: 'SAST-03', body: inWasm('Math.PI = 1') },
  { rule: 'SAST-11', body: inWasm('Object.assign(passthrough, passthrough)') },
  { rule: 'SAST-03', body: inWasm('Object.assign(Math, passthrough)') },
  { rule: 'SAST-03', body: inWasm('const read = Object.setPrototypeOf') }
]

const NOT_FOLLOWED = [
  { name: 'a name put together at run time', body: "const a = {}\nreturn String(a['constr' + 'uctor'])" },
  { name: 'a parameter through another variable', body: 'const other = passthrough\nother.held = 1\nreturn heading' },
  { name: 'what Object.getPrototypeOf answers', body: 'Object.getPrototypeOf([]).map = heading\nreturn heading' }
]

describe('what leads out of a component', () => {
  it.each(READS_SEEN)('COMPONENTS.CODE-12: a member that leads out cannot be read: $name', expectTheRead)

  it.each(READS_NOT_SEEN)('COMPONENTS.CODE-12: a member that leads out cannot be read: $name', expectTheRead)

  it.each(CALLS_REPORTED_ONCE)('COMPONENTS.CODE-12: a call is reported once: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([refusal('SAST-03', 2)])
  })

  it.each(READS_LOOKED_THROUGH)('COMPONENTS.CODE-12: a member that leads out cannot be read: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([refusal('SAST-03', 2)])
  })

  it('COMPONENTS.CODE-12: a declaration that leaves nothing hides no Object', async () => {
    expect(await analyzed(DECLARED_OBJECT)).toEqual([refusal('SAST-03', 2)])
  })

  it.each(LOOK_ALIKES)('COMPONENTS.CODE-12: what only looks like it: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([])
  })

  it.each(OWN_OBJECT_LOOK_ALIKES)('COMPONENTS.CODE-12: what only looks like it: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([])
  })
})

describe('what a component may change', () => {
  it.each(changesOf(GIVEN, GIVEN_SEEN))('COMPONENTS.CODE-12: what was given cannot be changed: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([refusal('SAST-11', 2)])
  })

  it.each(changesOf(GIVEN, GIVEN_NOT_SEEN))('COMPONENTS.CODE-12: what was given cannot be changed: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([refusal('SAST-11', 2)])
  })

  it.each(SHARED_CHANGES)('COMPONENTS.CODE-12: what every script shares cannot be changed: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([refusal('SAST-03', 2)])
  })

  it.each(REPLACED)('COMPONENTS.CODE-12: what every script shares cannot be replaced: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([refusal('SAST-03', 2)])
  })

  it.each(CHOSEN)('COMPONENTS.CODE-12: a choice hides nothing: $name', async ({ body, rule }) => {
    expect(await analyzed(body)).toEqual([refusal(rule, 2)])
  })

  it.each(REBOUND)('COMPONENTS.CODE-12: its own names can be set again: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([])
  })

  it.each(OWN_ALTERED_UNSEEN)('COMPONENTS.CODE-12: its own values can be changed: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([])
  })

  it.each(OWN_ALTERED_SEEN)('COMPONENTS.CODE-12: its own values can be changed: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([])
  })

  it.each(COMPARISONS)('COMPONENTS.CODE-12: comparing changes nothing: $name', async ({ operator }) => {
    expect(await analyzed(`return String(passthrough.count ${operator} 1)`)).toEqual([])
  })
})

describe('where the rules hold and where they end', () => {
  it.each(WASM_ALREADY)('COMPONENTS.CODE-12: the rules hold for wasm', async ({ body, rule }) => {
    expect(await analyzed(body, 'wasm')).toEqual([refusal(rule, 1)])
  })

  it.each(WASM_NOT_YET)('COMPONENTS.CODE-12: the rules hold for wasm', async ({ body, rule }) => {
    expect(await analyzed(body, 'wasm')).toEqual([refusal(rule, 1)])
  })

  it.each(NOT_FOLLOWED)('COMPONENTS.CODE-12: no value is followed: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([])
  })
})
