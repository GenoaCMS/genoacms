import { describe, it, expect } from 'vitest'
import { Worker } from 'node:worker_threads'
import { GUARD_EXHAUSTED } from '@genoacms/internal/guards'
import type { Attribute, ComponentHeaderAttributes } from '@genoacms/internal/attributes'
import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import { assemble } from '../emit.js'
import type { GuardBudgets } from '@genoacms/internal/guards'
import { injectGuards, availableName } from './inject.js'
import { GUARD_FACTORY, GUARD_INSTANCE } from './runtime.js'
import adapter from '../index.js'

/**
 * The stage that puts the helper into a component, and takes nothing else away.
 *
 * Two claims, and the second is what the step exists for: the helper ends up in the artifact, and
 * every position in the author's body is where it was. A transform is exactly what breaks a
 * coordinate promise, so it is asserted before any guard depends on it.
 */

const attribute = (uid: string, name: string, type: Attribute['type']): Attribute =>
  ({ uid, name, type, schema: { title: name, description: '', required: false } } as Attribute)

const shapeOf = (...attributes: Attribute[]): ComponentShape => {
  const byUid: ComponentHeaderAttributes = {}
  for (const each of attributes) byUid[each.uid] = each
  return { attributes: byUid, attributeOrder: attributes.map(each => each.uid) }
}

const heading = shapeOf(attribute('a', 'heading', 'string'))

const CEILINGS: GuardBudgets = { fuel: 1_000_000, depth: 100, allocation: 10_000_000 }

const sourceFor = (body: string): string => assemble(body, heading).source

/** The prologue assembly reports, so a test can compare what injection reports against it. */
const prologueFor = (body: string): number => assemble(body, heading).prologueLines

const inject = (body: string) => injectGuards(sourceFor(body), CEILINGS, prologueFor(body))

const compile = (body: string) =>
  adapter.compileBundle({ body, shape: heading, platform: 'web-esmodule', ceilings: CEILINGS })

describe('putting the helper in', () => {
  it('declares it', () => {
    const { source, factory } = inject('return heading')

    expect(source).toContain(`function ${factory} (`)
  })

  it('leaves the author\'s body exactly where the reported prologue says it is', () => {
    // The claim the coordinate mapping rests on, asserted directly: subtract the prologue and you
    // are on the author's line. Written against the reported number rather than a fixed index, so
    // it fails if the two ever disagree.
    const body = 'const a = 1\nconst b = 2\nreturn heading'
    const { source, prologueLines } = inject(body)

    const lines = source.split('\n').slice(prologueLines, prologueLines + 3)

    expect(lines.map(one => one.trim())).toEqual(body.split('\n'))
  })

  it('costs exactly one line, and says so', () => {
    // The instantiation has to be inside the function, so it cannot be free. Reporting the new
    // prologue is what keeps the mapping back to author coordinates exact.
    const body = 'return heading'

    expect(inject(body).prologueLines).toBe(prologueFor(body) + 1)
  })

  it('produces the same bytes for the same source', () => {
    expect(inject('return heading').source).toBe(inject('return heading').source)
  })

  it('builds the guards inside the entry function, not beside it', () => {
    // Module scope would build them once however many times the component is placed on a page, so
    // twenty placements would share one budget.
    const { source, guards, factory } = inject('return heading')
    const entry = source.indexOf('function component')
    const built = source.indexOf(`const ${guards} = ${factory}(`)

    expect(built).toBeGreaterThan(entry)
  })

  it('writes the ceilings in as literals', () => {
    // Inside the source, and therefore inside the signature. A budget passed as an argument would
    // put the bound where a caller could choose it.
    expect(inject('return heading').source).toContain('fuel: 1000000')
  })
})

describe('a name the author cannot shadow', () => {
  it('uses the plain name when nothing is in the way', () => {
    expect(inject('return heading').factory).toBe(GUARD_FACTORY)
  })

  it('steps aside when the author declares it', () => {
    const { factory } = inject(`const ${GUARD_FACTORY} = 1\nreturn heading`)

    expect(factory).toBe(`${GUARD_FACTORY}_1`)
  })

  it('keeps stepping aside', () => {
    const body = `const ${GUARD_FACTORY} = 1\nconst ${GUARD_FACTORY}_1 = 2\nreturn heading`

    expect(inject(body).factory).toBe(`${GUARD_FACTORY}_2`)
  })

  it('declares whatever name it settled on, and only that one', () => {
    const { source, factory } = inject(`const ${GUARD_FACTORY} = 1\nreturn heading`)

    expect(source).toContain(`function ${factory} (`)
    expect(source).not.toContain(`function ${GUARD_FACTORY} (`)
  })

  it('says nothing to the author about it', async () => {
    const result = await compile(`const ${GUARD_FACTORY} = 1\nreturn heading`)

    expect(result.diagnostics).toEqual([])
  })

  it('is not fooled by a name that only appears in a string', () => {
    // Identifiers come from the AST, so a component printing the name does not push the helper to a
    // suffix nobody needed.
    const { factory } = inject(`return "${GUARD_FACTORY}"`)

    expect(factory).toBe(GUARD_FACTORY)
  })

  it('steps the guard binding aside as well', () => {
    const { guards } = inject(`const ${GUARD_INSTANCE} = 1\nreturn heading`)

    expect(guards).toBe(`${GUARD_INSTANCE}_1`)
  })

  it('declares each of its two names exactly once', () => {
    // Weaker than it looks if written as `guards !== factory`: the two preferred names cannot
    // collide, so that assertion holds however the code is written. What is worth pinning is that
    // the emitted source binds each name once, which a collision would break.
    const { source, factory, guards } = inject('return heading')
    const occurrences = (name: string) =>
      source.split(new RegExp(`\\b(?:function|const) ${name}\\b`)).length - 1

    expect([occurrences(factory), occurrences(guards)]).toEqual([1, 1])
  })
})

describe('choosing the name, on its own', () => {
  it('prefers the name it was given', () => {
    expect(availableName(new Set(['other']), '__g')).toBe('__g')
  })

  it('counts past every name already taken', () => {
    expect(availableName(new Set(['__g', '__g_1', '__g_2']), '__g')).toBe('__g_3')
  })

  it('skips no suffix that is free', () => {
    expect(availableName(new Set(['__g', '__g_2']), '__g')).toBe('__g_1')
  })
})

describe('what the author sees afterwards', () => {
  /*
   *     body line 3 ──▶ assembled line 3 + prologue ──▶ injected (nothing moves) ──▶ esbuild
   *                                                                                    │
   *     author reads line 3 ◀── minus prologue ◀───────────────────────────────────────┘
   */
  it('reports a fault on the line the author wrote it on', async () => {
    const result = await compile('const a = 1\nconst b = 2\nconst c = =\nreturn heading')

    expect(result.diagnostics).toMatchObject([{ severity: 'fatal', line: 3 }])
  })

  it('reports a fault on the first line as line one', async () => {
    // The line most easily lost: a prologue that grew would push it to zero, where a diagnostic is
    // dropped as belonging to emitted code and the author is told nothing.
    const result = await compile('const c = =\nreturn heading')

    expect(result.diagnostics).toMatchObject([{ severity: 'fatal', line: 1 }])
  })

  it('still compiles a component that is fine', async () => {
    const result = await compile('return heading')

    expect(result.diagnostics).toEqual([])
    expect(result.executableCode).toBeDefined()
  })
})

describe('what a consumer receives', () => {
  it('carries the helper inside the artifact', async () => {
    // Inside, and therefore inside the signature: removing the bounds changes signed bytes.
    const result = await compile('return heading')

    expect(result.executableCode).toContain(GUARD_FACTORY)
  })

  it('still exports the component as the default', async () => {
    const result = await compile('return heading')

    expect(result.executableCode).toContain('component as default')
  })

  it('carries no types into what runs', async () => {
    const result = await compile('return heading')

    expect(result.executableCode).not.toContain('interface')
    expect(result.executableCode).not.toContain('__GenoaBudgets')
  })
})

type EntryFunction = (heading: string, net: () => Promise<unknown>, bridge: undefined, dom: object, passthrough: object) => unknown

const DOM = { element: () => ({}), text: (value: string) => value, fragment: () => ({}) }

const moduleUrl = async (body: string, ceilings: Partial<GuardBudgets>): Promise<string> => {
  const request = { body, shape: heading, platform: 'web-esmodule', ceilings: { ...CEILINGS, ...ceilings }, fetchOrigins: [] }
  const { executableCode, diagnostics } = await adapter.compileBundle(request)
  if (typeof executableCode !== 'string') throw new Error(`no code: ${JSON.stringify(diagnostics)}`)
  return `data:text/javascript;base64,${Buffer.from(executableCode).toString('base64')}`
}

const executed = async (body: string, ceilings: Partial<GuardBudgets> = {}): Promise<unknown> => {
  const { default: component } = await import(/* @vite-ignore */ await moduleUrl(body, ceilings)) as { default: EntryFunction }
  return component('abc', async () => {}, undefined, DOM, {})
}

const exhaustedBy = (guard: string) => expect.objectContaining({ name: GUARD_EXHAUSTED, guard })

const countedExactly = async (body: string, count: number): Promise<void> => {
  await expect(executed(body, { fuel: count })).resolves.toBeDefined()
  await expect(executed(body, { fuel: count - 1 })).rejects.toEqual(exhaustedBy('fuel'))
}

const lines = (...each: string[]): string => each.join('\n')

const COUNTED_BEFORE = [
  { name: 'a loop', count: 3, body: lines('for (let i = 0; i < 3; i++) {}', 'return heading') },
  { name: 'a function', count: 2, body: lines('function f () {}', 'f()', 'f()', 'return heading') },
  { name: 'an arrow', count: 2, body: lines('const f = () => 1', 'f()', 'f()', 'return heading') },
  { name: 'a method', count: 2, body: lines('const a = { m () {} }', 'a.m()', 'a.m()', 'return heading') }
]

const NOT_COUNTED_BEFORE = [
  { name: 'a getter', count: 2, body: lines('const a = { get v () { return 1 } }', 'return String(a.v + a.v)') },
  { name: 'a setter', count: 2, body: lines('const a = { set v (value: number) {} }', 'a.v = 1', 'a.v = 2', 'return heading') },
  { name: 'a constructor', count: 2, body: lines('class A { constructor () {} }', 'new A()', 'new A()', 'return heading') },
  { name: 'a field', count: 2, body: lines('class A { v = heading.length }', 'new A()', 'new A()', 'return heading') },
  { name: 'a static field', count: 2, body: lines('class A { static v = heading.length; static w = heading.length }', 'return String(A.v + A.w)') },
  { name: 'a default', count: 3, body: lines('function f (n = heading.length) { return n }', 'f()', 'f(2)', 'return heading') },
  { name: 'a default in an object pattern', count: 3, body: lines('function f ({ n = heading.length }: { n?: number }) { return n }', 'f({})', 'f({ n: 2 })', 'return heading') },
  { name: 'a default in a nested array pattern', count: 2, body: lines('const f = ({ a: [n = heading.length] }: { a: number[] }) => n', 'f({ a: [] })', 'return heading') }
]

describe('what the limits count', () => {
  it.each(COUNTED_BEFORE)('COMPONENTS.CODE-10: each spends one: $name', async ({ body, count }) => {
    await countedExactly(body, count)
  })

  it.each(NOT_COUNTED_BEFORE)('COMPONENTS.CODE-10: each spends one: $name', async ({ body, count }) => {
    await countedExactly(body, count)
  })

  it.each([
    { name: 'a getter', body: lines('const a: { v: number } = { get v (): number { return this.v } }', 'return String(a.v)') },
    { name: 'a setter', body: lines('const a = { set v (value: number) { this.v = value } }', 'a.v = 1', 'return heading') },
    { name: 'a constructor', body: lines('class A { constructor () { new A() } }', 'new A()', 'return heading') },
    { name: 'a default', body: lines('function f (x: unknown = f()): unknown { return x }', 'f()', 'return heading') },
    { name: 'a default in a pattern', body: lines('function f ({ x = f({}) }: { x?: unknown }): unknown { return x }', 'f({})', 'return heading') },
    { name: 'a field without a constructor', body: lines('class A { x: unknown = new A() }', 'new A()', 'return heading') }
  ])('COMPONENTS.CODE-10: calls nest to the ceiling: $name', async ({ body }) => {
    await expect(executed(body, { depth: 8 })).rejects.toEqual(exhaustedBy('depth'))
  })

  it('COMPONENTS.CODE-10: a getter that reads itself twice is stopped', async () => {
    const body = lines(
      'let level = 0',
      'const a: { v: number } = { get v (): number { if (level === 40) return 0; level++; const sum = this.v + this.v; level--; return sum } }',
      'return String(a.v)'
    )
    const url = await moduleUrl(body, {})

    expect(await thrownWithin(url, 1000)).toEqual({ name: GUARD_EXHAUSTED, guard: 'fuel' })
  })

  it.each([
    { name: 'a body that only returns a node', body: 'return dom.text(heading)', value: 'abc' },
    { name: 'super() in a constructor', body: lines('class A { n: number; constructor (n: number) { this.n = n } }', 'class B extends A { constructor () { super(heading.length) } }', 'return new B().n'), value: 3 },
    { name: 'a field of this', body: lines('class A { one = heading.length; two = this.one * 2 }', 'return new A().two'), value: 6 },
    { name: 'defaults that use the parameter before', body: lines('function f (a: number, b = a * 3, c = b + a) { return c }', 'return f(2)'), value: 8 },
    { name: 'defaults that use this and arguments', body: lines('const a = { n: 2, f (x = this.n, y = arguments.length) { return x + y } }', 'return a.f()'), value: 2 },
    { name: 'the names of functions written as defaults', body: lines('function f (one = () => 1, { two = function () {} }: any = {}) { return one.name + two.name }', 'return f()'), value: 'onetwo' }
  ])('COMPONENTS.CODE-10: counting changes no value: $name', async ({ body, value }) => {
    expect(await executed(body)).toEqual(value)
  })
})

const RUN_IN_WORKER = `
const { parentPort, workerData } = require('node:worker_threads')
import(workerData).then(({ default: component }) => {
  try {
    component('abc', async () => {}, undefined, { text: value => value }, {})
    parentPort.postMessage({ returned: true })
  } catch (error) {
    parentPort.postMessage({ name: error.name, guard: error.guard })
  }
})
`

async function thrownWithin (url: string, milliseconds: number): Promise<unknown> {
  const worker = new Worker(RUN_IN_WORKER, { eval: true, workerData: url })
  let timer: NodeJS.Timeout | undefined
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => { resolve({ stillRunningAfter: milliseconds }) }, milliseconds)
      worker.once('message', resolve)
      worker.once('error', reject)
    })
  } finally {
    clearTimeout(timer)
    await worker.terminate()
  }
}
